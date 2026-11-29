using System;
using System.Collections.Generic;
using System.Collections.Immutable;
using System.Linq;

namespace RPG_GAME.Core.Entities.V2;

/// <summary>One effective action in a combatant's pinned repertoire.</summary>
public sealed record ActionDefinition
{
    public ActionDefinition(Guid id, int requiredLevel, int damage, TimeSpan cooldown)
        : this(id, requiredLevel, damage, cooldown, ImmutableDictionary<int, int>.Empty) { }

    public ActionDefinition(Guid id, int requiredLevel, int damage, TimeSpan cooldown,
        IReadOnlyDictionary<int, int> damageByLevel)
    {
        if (id == Guid.Empty || requiredLevel < 1 || damage < 1 || cooldown < TimeSpan.Zero)
            throw new ArgumentException("An action needs an identity, positive level and damage, and a nonnegative cooldown.");
        Id = id;
        RequiredLevel = requiredLevel;
        Damage = damage;
        Cooldown = cooldown;
        DamageByLevel = damageByLevel.ToImmutableSortedDictionary();
        if (DamageByLevel.Any(pair => pair.Key < requiredLevel || pair.Value < 1))
            throw new ArgumentException("Invalid damage progression.");
    }

    public Guid Id { get; }
    public int RequiredLevel { get; }
    public int Damage { get; }
    public TimeSpan Cooldown { get; }
    public ImmutableSortedDictionary<int, int> DamageByLevel { get; }

    public int DamageAt(int level)
    {
        var effective = Damage;
        foreach (var tier in DamageByLevel)
        {
            if (tier.Key > level) break;
            effective = tier.Value;
        }
        return effective;
    }
}

/// <summary>Effective stats of one map spawn, scaled at preparation.</summary>
public sealed class EnemySpawn
{
    public EnemySpawn(Guid instanceId, Guid definitionId, int health, decimal rewardXp,
        IEnumerable<ActionDefinition> counters)
    {
        if (instanceId == Guid.Empty || definitionId == Guid.Empty || health < 1 || rewardXp < 0)
            throw new ArgumentException("Invalid NPC spawn.");
        InstanceId = instanceId;
        DefinitionId = definitionId;
        Health = health;
        RewardXp = rewardXp;
        Counters = counters.ToImmutableDictionary(action => action.Id);
        if (Counters.Count == 0)
            throw new ArgumentException("A surviving NPC needs a counterattack.");
    }

    public Guid InstanceId { get; }
    public Guid DefinitionId { get; }
    public int Health { get; }
    public decimal RewardXp { get; }
    public ImmutableDictionary<Guid, ActionDefinition> Counters { get; }
}

public sealed class EncounterDefinitions
{
    public EncounterDefinitions(string revision, TimeSpan sharedCooldown,
        IEnumerable<ActionDefinition> actions, IEnumerable<EnemySpawn> roster)
    {
        if (string.IsNullOrWhiteSpace(revision) || sharedCooldown <= TimeSpan.Zero)
            throw new ArgumentException("A revision and a positive attack interval are required.");
        Revision = revision;
        SharedCooldown = sharedCooldown;
        Actions = actions.ToImmutableDictionary(action => action.Id);
        Roster = roster.ToImmutableArray();
        if (!Actions.Values.Any(action => action.RequiredLevel == 1 && action.Cooldown == TimeSpan.Zero))
            throw new ArgumentException("The hero needs a level-one base action.");
        if (Roster.IsEmpty || Roster.Select(enemy => enemy.InstanceId).Distinct().Count() != Roster.Length)
            throw new ArgumentException("The encounter needs distinct NPC spawn identities.");
    }

    public string Revision { get; }
    public TimeSpan SharedCooldown { get; }
    public ImmutableDictionary<Guid, ActionDefinition> Actions { get; }
    public ImmutableArray<EnemySpawn> Roster { get; }
}
