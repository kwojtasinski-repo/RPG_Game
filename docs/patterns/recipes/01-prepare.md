# Prepare a stable encounter

**Status: Draft.** Illustrative C# fragment. The named collaborators express proposed contracts.

## Player scenario

A player enters a map with two enemies of the same type. Tomorrow a designer can change that type. Today the second enemy must still have the HP promised when the encounter started.

## Suggested operation

```csharp
var profile = await players.GetStartingProfile(characterId);
var definitions = await catalog.ResolveMap(mapId, profile.HeroId);
var enemies = definitions.Groups.SelectMany(group =>
    Enumerable.Range(0, group.Count).Select(slot => new Spawn(
        Guid.NewGuid(), group.Enemy.Id,
        scaling.MaxHp(group.Enemy, profile.Level)))).ToArray();
var prepared = Encounter.Prepare(profile.StartingProgress, enemies,
    definitions.SkillRules, definitions.TimingRules);
```

## Why this boundary exists

Resolve all values from a coherent revision. Store effective values or an immutable retrievable revision. Give every spawn its own identity so damage to one copy cannot mutate its sibling. Product definitions describe gameplay properties. A future shop listing adds seller, price and validity around a definition.

## Where to start in this repository

Start by inspecting which values Prepare already copies. Remove live catalog dependencies from strike resolution only once the snapshot contains the values that resolution needs. [PrepareBattleHandler.cs](../../../src/RPG_GAME.Application/Commands/Battles/Handlers/PrepareBattleHandler.cs)

## Acceptance example

Publish a stronger mob after preparation. Refresh and kill the first mob. The second keeps the original HP. A newly prepared map uses the stronger definition.
