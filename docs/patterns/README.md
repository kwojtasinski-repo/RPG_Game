# Patterns for the RPG engine

**Status: Draft**

For an application task, use [Choosing patterns for an application change](composing-patterns.md). It walks a skill through its owners, commit boundary and read side, then maps other tasks to the combinations they need.

Start with [what the patterns buy us in play](gameplay-decisions.md). It follows a hero through a two-wolf encounter and explains which player or designer question each pattern answers. The recipes below translate those decisions into illustrative C#.

Start with the player action in the task. For the first slice, a hero hits one surviving NPC, takes a counterattack, and refreshes the page. The player should see both resulting HP values and the remaining cooldown. The [workshop record](../reports/2026-11-29_10-35-50_part-03-product-and-architecture-workshop.md) owns the release scope and acceptance scenarios. The patterns below explain where to implement those decisions in this repository.

## Trace one attack before changing it

For UI work, see [Applying RPG patterns in Vue and on the server](vue-and-server.md) for existing frontend entry points, responsibility boundaries and a refresh example.

For the application perspective, follow [one command across the components](../architecture/application-composition.md). It connects archetype ownership to transaction scope, scaling and the cost of changing a mechanic.

### Worked implementation recipes

Read these in order to trace one encounter, or start at the invariant your task changes. Each recipe explains the business reason, sketches C#, identifies a current entry point and supplies a concrete acceptance example.

1. [Prepare a stable encounter](recipes/01-prepare.md)
2. [Decide whether a skill may run](recipes/02-action.md)
3. [Record what a hit actually changed](recipes/03-effects.md)
4. [Settle earned levels and provisional XP](recipes/04-progress.md)
5. [Commit one exchange and recover its result](recipes/05-commit.md)
6. [Resume control and resume delivery](recipes/06-recover.md)

Start with the [C# examples for combat and shared building blocks](combat-examples.md) or the [C# examples for items, trade and progression graphs](world-examples.md). Each example includes a boundary case to test. The [catalog](catalog.md) identifies release scope.

For model placement, consult the [context map](../architecture/context-map.md). For current and future mechanics, use the [pattern catalog](catalog.md).

1. Follow the browser request from [BattleService.js](../../src/RPG_GAME.UI/src/services/BattleService.js) to the [gRPC service](../../src/RPG_GAME.Infrastructure/Grpc/Services/BattleService.cs). The current browser uses a unary result to update local actors.
2. Read the [attack handler](../../src/RPG_GAME.Application/Commands/Battles/Handlers/AddBattleEventHandler.cs) together with [BattleManager](../../src/RPG_GAME.Application/Managers/BattleManager.cs). The manager already writes current combat state while resolving a strike. The handler then writes the event, battle and, on victory, player profile separately. Moving only the handler's writes into a transaction would leave the manager's write outside it unless it also participates.
3. Compare that path with [combat and persistence](../architecture/combat-and-persistence.md) and [session and transport](../architecture/session-and-transport.md). In the target flow, the application accepts a command from the controlling session, commits its effects, and feeds Vue from committed state. Names for new commands, storage schemas and the test harness remain implementation choices.

## Pick the pattern by its invariant

| Player scenario | Pattern and owner | What the implementation must preserve |
|---|---|---|
| A catalog edit changes an NPC's base HP during a fight. | **Catalog** supplies definitions. Battle pins their revision or effective values at start. | Remaining NPCs keep their starting stats. A later encounter can use the edited definition. See [HeroAssign](../../src/RPG_GAME.Core/Entities/Players/HeroAssign.cs) and [EnemyAssign](../../src/RPG_GAME.Core/Entities/Maps/EnemyAssign.cs). |
| A player clicks a skill while it is cooling down. | **Rules** evaluates the pinned policy, current encounter level and server time. Battle owns readiness. | Reject the attempt without queuing a move. Vue displays the remaining duration. Use typed policy definitions and default resolution for the shared interval and individual skill cooldowns. |
| One attack produces damage in both directions. | **Accounting** records actual effects in exchange order. Battle owns the combat history. | If the hero starts at 30 HP and takes 5 damage, the hero's entry is −5 and the resulting HP is 25. Correlate both actors' entries to the exchange. Sum changes per actor. The two damage amounts can differ. |
| Two distinct commands reach a ready battle together. | **Conditional write and command identity** protect the exchange. The application coordinates persistence. | First eligible commit wins. Persist HP, effects, cooldown and command outcome atomically. A duplicate of the winning command returns its saved result. Publish only after commit. |
| A second tab tries to take control. | **Availability** models exclusive control of a battle. Session control owns the current holder and reservation deadline. | Check ownership and expiry on the server when the player explicitly takes control. Reject stale commands. An expiring control session and an interrupted battle have separate deadlines. |

## Verify the first slice

- Submit two distinct attacks while the same battle is ready. Expect one exchange, one counterattack and one cooldown update. Retry the winning command ID and verify the HP totals again.
- Lose the response after commit. Refresh and recover HP, remaining cooldown and the sequence covered by the snapshot. Resume the stream after that sequence. Vue skips missed animations and leaves the next attack to the player.
- Verify that a failed exchange leaves health, history and readiness consistent. Later, when implementing terminal settlement, apply the same check to the short MongoDB transaction covering battle outcome, durable progression and history.

Inventory and item movements start with the later potion scenario. Shared loot availability needs competing eligible claimants. Pricing needs a purchase, and commercial ordering needs an order lifecycle. Combat event sequence is already handled within Battle. The ability graph and tutorial simulation remain later design candidates.
