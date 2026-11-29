using System;

namespace RPG_GAME.Core.Entities.V2;

/// <summary>XP is progress within Level. The starting and working values can coexist.</summary>
public sealed record PlayerProgress
{
    public PlayerProgress(int level, decimal xp)
    {
        if (level < 1 || xp < 0) throw new ArgumentOutOfRangeException();
        Level = level;
        Xp = xp;
    }

    public int Level { get; }
    public decimal Xp { get; }

    public PlayerProgress Earn(decimal reward, IProgressionRules rules)
    {
        if (reward < 0) throw new ArgumentOutOfRangeException(nameof(reward));
        var level = Level;
        var remaining = Xp + reward;
        while (true)
        {
            var threshold = rules.RequiredXp(level);
            if (threshold <= 0) throw new InvalidOperationException("XP threshold must be positive.");
            if (remaining < threshold) return new PlayerProgress(level, remaining);
            remaining -= threshold;
            level = checked(level + 1);
        }
    }
}

/// <summary>Immutable encounter policy, resolved together with the catalog revision.</summary>
public interface IProgressionRules
{
    decimal RequiredXp(int level);
    decimal DefeatPenalty(PlayerProgress basis);
    int MaximumHealth(int level);
}

public enum EncounterOutcome { Active, Victory, Defeat, Interrupted, Cancelled }

public sealed record ProfileSettlement(PlayerProgress Progress, int Health, decimal XpPenalty);
