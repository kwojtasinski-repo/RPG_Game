# Settle earned levels and provisional XP

**Status: Draft.** Illustrative C# fragment. The named collaborators express proposed contracts.

## Player scenario

A hero wins the first exchange, gains XP and loses to a later enemy. The player should understand which progress survives defeat.

## Suggested operation

```csharp
var gainedLevel = working.Level > starting.Level;
var settledLevel = gainedLevel ? working.Level : starting.Level;
var balance = gainedLevel ? working.ProgressXp : starting.ProgressXp;
decimal requested = policy.DefeatPenalty(settledLevel, balance);
if (requested < 0) throw new InvalidOperationException();
decimal deducted = Math.Min(balance, requested);
return new Settlement(settledLevel, balance - deducted, deducted);
```

## Why this boundary exists

Starting progress, working progress and durable settlement serve three different questions. Keeping all three prevents a per-kill reward from leaking into a lost encounter while preserving an earned level. Record both the applied penalty and the level transition. Derive stats from pinned bases and level so recalculation on victory is repeatable.

## Where to start in this repository

Use the existing Player state as the durable baseline. Exercise exact-threshold and multi-level awards before reusing the current XP arithmetic. The ordinary penalty formula and later downgrade thresholds are configuration decisions. [Player.cs](../../../src/RPG_GAME.Core/Entities/Players/Player.cs)

## Acceptance example

Enter with 20 XP, gain provisional XP without leveling and lose 8: persist 12. Gain a level and have 20 XP beyond its threshold, then lose 8: persist 12 on the higher level. The new skill was usable before settlement.
