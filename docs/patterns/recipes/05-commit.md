# Commit one exchange and recover its result

**Status: Draft.** Illustrative C# fragment. The named collaborators express proposed contracts.

## Player scenario

Two distinct attacks reach a ready battle. A response is lost after commit. Exactly one exchange must survive.

## Suggested operation

```csharp
var key = new CommandKey(actor.Id, command.BattleId, command.Id);
var prior = await store.FindOutcome(key);
if (prior != null) return prior.ForMatchingIntent(command);
var result = battle.Resolve(command, clock.Now, rolls);
return await store.TryCommitExchange(key, command, result,
    expectedBattleVersion, expectedControlRevision);
```

## Why this boundary exists

Authorize the caller before reading the result. TryCommitExchange is a proposed atomic storage boundary: compare holder, version and timing eligibility, write state, effects, sequence and outcome together. On a conflict re-read the key: a matching retry receives the original outcome, another intent receives a conflict or cooldown result. Include profile and history in the terminal MongoDB transaction. Network publication follows commit.

## Where to start in this repository

Inspect the manager's internal state write as well as the handler's event and battle writes. A transaction wrapped only around the last two calls leaves a partial-write path. [AddBattleEventHandler.cs](../../../src/RPG_GAME.Application/Commands/Battles/Handlers/AddBattleEventHandler.cs)

## Acceptance example

Submit two distinct IDs concurrently, then retry the winning ID after losing its response. Expect one cooldown and one exchange. A failure before commit leaves no visible effect.
