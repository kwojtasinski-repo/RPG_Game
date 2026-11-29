using System;
using System.Collections.Immutable;

namespace RPG_GAME.Core.Entities.V2;

public enum HealthReason { Attack, Counterattack, LevelUp }
public sealed record HealthMovement(Guid Actor, Guid Target, Guid? Action, int Delta, HealthReason Reason);
public sealed record Exchange(Guid CommandId, long Version, ImmutableArray<HealthMovement> Effects,
    decimal EarnedXp, EncounterOutcome Outcome);

/// <summary>Copy-on-write combat state. Persist the proposed next state and exchange together.</summary>
public sealed record Encounter
{
    private readonly EncounterDefinitions definitions;
    private readonly IProgressionRules rules;
    private ImmutableDictionary<Guid, DateTimeOffset> readiness = ImmutableDictionary<Guid, DateTimeOffset>.Empty;

    public Encounter(Guid id, Guid playerId, PlayerProgress startingProgress, int startingHealth,
        EncounterDefinitions definitions, IProgressionRules rules)
    {
        if (id == Guid.Empty || playerId == Guid.Empty || startingHealth < 1)
            throw new ArgumentException("Invalid encounter identity or starting HP.");
        this.definitions = definitions ?? throw new ArgumentNullException(nameof(definitions));
        this.rules = rules ?? throw new ArgumentNullException(nameof(rules));
        StartingProgress = startingProgress ?? throw new ArgumentNullException(nameof(startingProgress));
        if (startingProgress.Xp >= rules.RequiredXp(startingProgress.Level) ||
            startingHealth > rules.MaximumHealth(startingProgress.Level))
            throw new ArgumentException("Starting values exceed the level bounds.");
        Id = id;
        PlayerId = playerId;
        Progress = startingProgress;
        StartingHealth = HeroHealth = startingHealth;
        EnemyHealth = CurrentEnemy.Health;
    }

    public Guid Id { get; }
    public Guid PlayerId { get; }
    public long Version { get; private init; }
    public PlayerProgress StartingProgress { get; }
    public PlayerProgress Progress { get; private init; }
    public int StartingHealth { get; }
    public int HeroHealth { get; private init; }
    public int EnemyHealth { get; private init; }
    public int SpawnIndex { get; private init; }
    public EnemySpawn CurrentEnemy => definitions.Roster[SpawnIndex];
    public DateTimeOffset SharedReadyAt { get; private init; }
    public EncounterOutcome Outcome { get; private init; }

    public DateTimeOffset ReadyAt(Guid actionId) =>
        readiness.TryGetValue(actionId, out var skillReadyAt) && skillReadyAt > SharedReadyAt
            ? skillReadyAt : SharedReadyAt;

    public (Encounter Next, Exchange Exchange) Attack(Guid commandId, Guid target, Guid actionId,
        DateTimeOffset now, Func<EnemySpawn, Guid> chooseCounter)
    {
        if (Outcome != EncounterOutcome.Active || target != CurrentEnemy.InstanceId || commandId == Guid.Empty)
            throw new InvalidOperationException("Invalid attack for current encounter.");
        if (!definitions.Actions.TryGetValue(actionId, out var action) || action.RequiredLevel > Progress.Level)
            throw new InvalidOperationException("Action unavailable.");
        if (now < ReadyAt(actionId)) throw new InvalidOperationException("Action cooling down.");

        var effects = ImmutableArray.CreateBuilder<HealthMovement>();
        var damage = Math.Min(EnemyHealth, action.DamageAt(Progress.Level));
        effects.Add(new HealthMovement(PlayerId, target, action.Id, -damage, HealthReason.Attack));
        var next = this with { EnemyHealth = EnemyHealth - damage, Version = checked(Version + 1),
            SharedReadyAt = now + definitions.SharedCooldown };
        next.readiness = readiness.SetItem(actionId, now + action.Cooldown);
        decimal earned = 0;
        if (next.EnemyHealth == 0)
        {
            earned = CurrentEnemy.RewardXp;
            var progress = Progress.Earn(earned, rules);
            next = next with { Progress = progress };
            if (progress.Level > Progress.Level)
            {
                var restored = rules.MaximumHealth(progress.Level);
                if (restored < 1) throw new InvalidOperationException("Invalid level health.");
                effects.Add(new HealthMovement(PlayerId, PlayerId, null, restored - HeroHealth, HealthReason.LevelUp));
                next = next with { HeroHealth = restored };
            }
            if (SpawnIndex + 1 == definitions.Roster.Length)
                next = next with { Outcome = EncounterOutcome.Victory };
            else
                next = next with { SpawnIndex = SpawnIndex + 1, EnemyHealth = definitions.Roster[SpawnIndex + 1].Health };
        }
        else
        {
            var counter = CurrentEnemy.Counters[chooseCounter(CurrentEnemy)];
            var loss = Math.Min(HeroHealth, counter.Damage);
            effects.Add(new HealthMovement(target, PlayerId, counter.Id, -loss, HealthReason.Counterattack));
            next = next with { HeroHealth = HeroHealth - loss };
            if (next.HeroHealth == 0) next = next with { Outcome = EncounterOutcome.Defeat };
        }
        return (next, new Exchange(commandId, next.Version, effects.ToImmutable(), earned, next.Outcome));
    }

    public Encounter Close(EncounterOutcome reason)
    {
        if (Outcome != EncounterOutcome.Active ||
            (reason != EncounterOutcome.Interrupted && reason != EncounterOutcome.Cancelled))
            throw new InvalidOperationException("Invalid closure.");
        return this with { Outcome = reason, Version = checked(Version + 1) };
    }

    public ProfileSettlement Settle()
    {
        if (Outcome == EncounterOutcome.Interrupted)
            return new ProfileSettlement(StartingProgress, StartingHealth, 0);
        if (Outcome == EncounterOutcome.Cancelled)
            return new ProfileSettlement(StartingProgress, rules.MaximumHealth(StartingProgress.Level), 0);
        if (Outcome == EncounterOutcome.Victory)
            return new ProfileSettlement(Progress, rules.MaximumHealth(Progress.Level), 0);
        if (Outcome != EncounterOutcome.Defeat) throw new InvalidOperationException("Battle is open.");
        var basis = Progress.Level > StartingProgress.Level ? Progress : StartingProgress;
        var requested = rules.DefeatPenalty(basis);
        if (requested < 0) throw new InvalidOperationException("Penalty must be nonnegative.");
        var deduction = Math.Min(basis.Xp, requested);
        return new ProfileSettlement(new PlayerProgress(basis.Level, basis.Xp - deduction),
            rules.MaximumHealth(basis.Level), deduction);
    }
}
