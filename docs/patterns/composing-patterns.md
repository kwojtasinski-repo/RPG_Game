# Choosing patterns for an application change

**Status: Draft**

Begin with a sentence that can fail in the running game. For example, “two requests spending the same attack opportunity produce exactly one exchange.” Identify the owner of that opportunity, the facts it uses, the writes that must succeed together and the observation that proves the rule held. This gives each pattern a specific job in the existing application.

## Worked change: introduce a level-gated skill

Suppose a designer adds a skill that unlocks at level 2 and has a longer cooldown than the basic attack. Trace these steps through the application:

1. **Catalog supplies facts.** Give the skill a stable identity, unlock requirement, effect and cooldown. Resolve its effective definition when preparing the encounter. A balance edit can then affect new battles while a returning player resumes with the same rules. [Preparation recipe](recipes/01-prepare.md)
2. **Rules decides eligibility; Battle owns the opportunity.** The application handler obtains the authenticated actor and controlling session. Battle evaluates the pinned definition against the actor's working level, active opponent and both readiness deadlines. Return a reason and remaining duration for a cooling skill. No exchange is produced on rejection. [Eligibility recipe](recipes/02-action.md)
3. **Accounting describes what changed.** An accepted attack against a wolf with 5 HP can deal at most 5 actual HP loss. Record the target, action, signed change and position in the exchange. This one fact explains the health bar and contributes to the summary. [Effects recipe](recipes/03-effects.md)
4. **Command identity and optimistic concurrency protect the write.** Scope a command result to the actor, battle and intent. Commit effects, new HP, readiness, version and outcome together, checking current control at write time. A duplicate ID can retrieve the saved result. A different eligible request racing for the same version can win only once. [Commit recipe](recipes/05-commit.md)
5. **A projection delivers the result.** Vue consumes the committed change. If the response and notification are lost, a snapshot and its covered sequence restore current state. The consumer can recover without running the damage calculation again. [Recovery recipe](recipes/06-recover.md)

**First evidence of success:** start just below level 2, defeat the first wolf, use the new skill on the second, then refresh. Expect the new skill to be usable on reaching level 2, the same second wolf HP after refresh and the remaining server cooldown. Repeat the accepted command ID and verify one HP movement for that hit.

## Choose collaborators by the requested change

| Task | Who decides and what crosses the boundary | Required consistency and first check |
|---|---|---|
| Change the defeat penalty | Player progression evaluates a **policy** against starting progress, provisional progress and outcome. Battle supplies terminal facts. | A **unit of work** commits terminal state, durable profile and actual XP movement. Check a loss with an advance and a loss without one. [Settlement recipe](recipes/04-progress.md) |
| Recover exclusive control after a disconnect | Session control applies **availability** to one encounter. It returns a holder revision. Battle uses that revision at command commit. | A delayed command from an expired holder cannot change HP. Reopen after battle expiry and expect the terminal summary. |
| Show damage totals on the summary | A **read projection** groups committed **accounting** effects by battle and target. Include the terminal sequence before showing the final result. | Re-reading the same sequence cannot inflate totals. Independent summary requests should add no work to the attack transaction. |
| Add a potion in a future release | **Inventory** owns the stack, **Rules** evaluates use, Battle computes actual healing and **Accounting** links consumption to its effect. | Decide how cancellation affects consumption first. Then prove that racing for the last unit yields one decrement and one heal. |
| Add shared loot in a future release | **Availability** resolves the exclusive claim. **Inventory** accepts ownership. Introduce a reservation only for a distinct confirmation step. | Simultaneous claims for one sword produce one owner and one movement. Retrying the successful request after response loss cannot award another item. |

## Where to begin in this repository

Trace the [attack handler](../../src/RPG_GAME.Application/Commands/Battles/Handlers/AddBattleEventHandler.cs) into the [battle manager](../../src/RPG_GAME.Application/Managers/BattleManager.cs) before moving the write boundary. The manager writes combat state inside strike resolution. A transaction covering only the handler's later event and battle writes can leave HP ahead of its history. First list all writes for the scenario, then choose a single owner for each calculation and an application operation that can commit the complete result.

In the proposed modular monolith, Core calculates domain outcomes, Application coordinates owners, Infrastructure implements the conditional MongoDB writes and gRPC contract, and Vue renders the outcome. Use the narrowest change that satisfies the scenario. A new damage formula should exercise a rule test; a new guarantee against double spending needs a concurrent persistence check. Adding API replicas makes a process-local lock insufficient. Measure conflict rates for one contested battle separately from throughput across independent battles. [Runtime architecture and scaling](../architecture/application-composition.md)
