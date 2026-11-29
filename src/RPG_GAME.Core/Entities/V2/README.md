# V2 domain model draft

These types form an executable design sketch inside Core. The existing Vue, gRPC and MongoDB paths still use the original entities. Review [the domain decisions](../../../../docs/architecture/game-domain.md) alongside this model.

| Concept | Responsibility |
|---|---|
| EncounterDefinitions, EnemySpawn, ActionDefinition | Immutable effective roster, skill GUIDs, unlock levels, damage and cooldowns. Each spawn has an instance identity and a catalog identity. Preparation resolves the character's repertoire, NPC scaling and revision before constructing these values. |
| PlayerProgress | Level and decimal progress toward its next threshold. Earn handles an exact threshold and rewards that cross several levels. The same type represents the starting and provisional values independently. |
| IProgressionRules | The caller supplies a deterministic, pinned progression policy for thresholds, maximum HP and defeat penalties. The application must retain effective values or an immutable revision across reloads. A mutable live settings provider would violate this contract. |
| Encounter | One working character against a fixed roster. Validates target, level and readiness. Returns the next state and ordered exchange. The caller supplies NPC action selection from the pinned repertoire. A lethal strike skips the counter. A level-up restores HP, unlocks eligible skills and preserves the next NPC's starting stats. |
| Exchange, HealthMovement | Stable command reference, version, actual signed HP changes, provisional kill XP and outcome. A level-up restoration has its own reason. Terminal profile adjustments belong to settlement history. |
| ProfileSettlement | Final progress, HP and actual XP deduction. Victory settles working progress. Defeat with an advance preserves that level. Ordinary defeat without an advance uses starting XP. Interruption restores the entry state. Cancellation resets HP; using full starting-level HP and preserving entry XP is an illustrative choice pending the final cancellation policy. |
| ControlLease | Exclusive holder, control revision and a short reconnect reservation. Expiry permits an explicit takeover. The offline encounter deadline and the post-return attack prompt are separate lifecycle rules. |
| EncounterWindow and TimingPolicy | Effective server deadlines for inactivity, configurable grace, offline return and resumption. A repeated disconnect during the resume prompt keeps its existing deadline. Only a committed attack restarts ordinary inactivity. |

## Walk a command through the model

1. Authenticate the owner. Load the battle and lease and verify their battle IDs match. Check the control revision, active session, inactivity and offline deadlines. Resolve a prior matching command outcome before evaluating a new intent.
2. Call Attack with server time and the submitted target and action IDs. Keep the proposed next state isolated until the write commits. Choose the counter once for this attempt. A successful retry returns the committed outcome.
3. For a terminal exchange calculate Settle on the proposed state. Atomically save the state, movements, command identity and terminal profile/history using the expected battle version and current control revision. Concurrent losers discard their proposed states.
4. Publish only committed changes. Refresh reads a durable snapshot plus sequence. A repository implementation needs an explicit snapshot/rehydration contract covering readiness, spawn position, both progress values and pinned policies.

## Review boundaries

Hero damage uses pinned level tiers and skill eligibility uses working level. NPC counters use their effective spawn values. Counter selection is injected so an implementation can apply the pinned NPC selection policy. Typed rejection codes, timer scheduling, idempotency storage, atomic commits and rendering are follow-up integration points. Skill graphs, inventory, trade and repeated-loss downgrade remain future mechanics. Treat the model as a candidate for review and migration in slices.

For a timing fixture use 30 seconds idle, a 15-second prompt, a configured grace, five minutes offline and 30 seconds after return. A return at 4:50 produces a new deadline at 5:20 relative to disconnect. At exactly the offline deadline this draft expires the window. Read-only checks use At and leave the deadline intact. Save the window returned by AfterAcceptedAttack only if the exchange commits. A disconnected tab still needs a valid lease even if the resume window is open.
