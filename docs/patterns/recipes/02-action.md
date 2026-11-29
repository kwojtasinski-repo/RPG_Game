# Decide whether a skill may run

**Status: Draft.** Illustrative C# fragment. The named collaborators express proposed contracts.

## Player scenario

A player hits a locked skill, then an available one. Only the accepted action gives the NPC an opportunity to counter.

## Suggested operation

```csharp
if (!hero.Repertoire.TryGetValue(command.ActionId, out var action))
    return Decision.UnknownAction();
if (hero.EncounterLevel < action.RequiredLevel)
    return Decision.LevelTooLow(action.RequiredLevel);
var readyAt = readiness.NextUse(action.Id); // maximum of both deadlines
if (now < readyAt)
    return Decision.CoolingDown(readyAt - now);
return Decision.Accept(action);
```

## Why this boundary exists

The repertoire answers ownership, level answers eligibility and the server clock answers readiness. Naming the rejection lets Vue translate it. The same combat rule can evaluate the base attack using its defined identity and a zero individual cooldown. Only an accepted exchange advances shared readiness.

## Where to start in this repository

Today GetPlayerDamage resolves names and falls through to zero damage. Move eligibility before damage and validate the current target. Keep session authorization in the command boundary. [BattleManager.cs](../../../src/RPG_GAME.Application/Managers/BattleManager.cs)

## Acceptance example

At the exact readiness deadline a correctly targeted attack can proceed. An unknown skill causes zero exchanges, zero counterattacks and zero new cooldowns.
