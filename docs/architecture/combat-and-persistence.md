# Combat and persistence architecture

**Status:** Draft — based on the product and architecture workshop in [Part 3](../reports/2026-11-29_10-35-50_part-03-product-and-architecture-workshop.md). This describes the agreed target direction, not the current implementation.

## Scope and boundary

The first architecture slice is a private player-versus-NPC encounter with one controlling browser session, resumable state, a base attack, and an NPC response when it survives. Vue owns input and presentation. The server owns identity, authorization, combat decisions, deadlines, and durable outcomes. Inventory, shared play, pricing, and movement remain follow-up work.

The battle is the consistency boundary for active combat: it owns in-encounter HP, action readiness, catalog snapshot, and ordered effects. The player profile owns durable level and XP. A completed encounter transfers the settled progression result to the profile in the same durable operation that records the terminal battle result and progression history.

## Ownership and archetypes

| Concern | Owner / archetype | Responsibility |
|---|---|---|
| Hero, NPC, skill definitions | Catalog (Product) | Stable IDs and versioned gameplay definitions. A battle pins relevant values or an immutable revision at start. |
| Active encounter | Battle | Encounter HP, pinned NPC stats, cooldown readiness, state/version, ordered exchange effects, outcome, and session lifecycle. |
| Eligibility and effects | Rules | Validate targets, level gates, cooldowns, inactivity and settlement policies; calculate effects and progression. Timing and defeat penalty values are configurable. |
| Durable progression | Player | Persisted level and XP progress between encounters. |
| Observable history | Accounting lens | Attribute each signed HP change and XP adjustment to actor, target/action or settlement reason, and battle/command. This is explanatory history, not a currency ledger. |
| Browser state | Vue/Vuex and Canvas | Capture intent, render authoritative snapshots/events, animate presentation, and show server-reported readiness. Client time never decides acceptance. |

These are responsibilities, not a prescription to add one service or collection per row. Preserve the existing domain model where practical and put invariants behind application operations and persistence constraints.

## Command and recovery flow

```mermaid
sequenceDiagram
    actor Player
    participant Vue as Vue / Canvas
    participant RPC as gRPC-Web service
    participant App as Application + Rules
    participant Store as Durable store
    participant Feed as Battle event stream

    Player->>Vue: Choose attack
    Vue->>RPC: Submit command (battle, commandId, expectedVersion, action)
    RPC->>App: Authenticate principal and authorize owner/session
    App->>Store: Load current battle and pinned definitions
    App->>App: Validate state, target, level, shared interval and skill cooldown
    App->>App: Resolve player effect and NPC response
    App->>Store: Atomically commit exchange, readiness and ordered effects
    Store-->>RPC: Committed version and sequence
    RPC-->>Vue: Command result
    Store-->>Feed: Committed event
    Feed-->>Vue: Ordered authoritative update

    Note over Vue,Store: On reconnect Vue requests a snapshot and resumes after its sequence cursor.
```

Use unary gRPC-Web commands, a server-streaming feed for committed battle changes, and a unary snapshot for initial load and recovery. A command carries a stable command ID and expected battle version. A retry with the same ID returns the original result; stale versions are rejected with a recoverable conflict. Publish only after durable commit. Snapshot sequence/version and the stream cursor must meet without a gap or duplicate application.

An accepted command commits its full player/NPC exchange as one unit. For competing distinct commands, the first eligible command to commit wins; cooldown rejection does not buffer input. A skill command uses a stable skill GUID. Base attacks and skills share a minimum attack interval, and each skill also has its own cooldown. The server evaluates both and persists updated readiness with the exchange. Cooldowns continue elapsing while the browser is closed if the encounter remains resumable.

## Persistence invariants

The implementation must preserve these invariants regardless of whether the chosen storage operation is a MongoDB transaction or a conditional write plus an outbox/reconciliation mechanism:

1. **One accepted command, one result.** `(battleId, commandId)` is unique; reusing the ID with a different payload is rejected. A committed retry returns the original outcome.
2. **One version step per accepted action.** Battle version and per-battle event sequence advance monotonically. Optimistic concurrency prevents two commands from both applying to the same version.
3. **Exchange is indivisible.** Player and NPC HP changes, ordered effects, accepted action, cooldown deadlines, and resulting battle state commit together. No partial counterattack or readiness update is visible.
4. **History describes committed state.** Each effect records actor, target, action, and actual signed HP delta in exchange order. Event publication follows commit; no stream subscriber sees an uncommitted effect.
5. **Terminal settlement is indivisible.** Outcome, durable XP/level change, and corresponding progression history commit together before result publication. Streaming and external calls stay outside the short persistence transaction.
6. **Ownership is checked on every operation.** Authenticated identity comes from the principal, not request-supplied user IDs. Snapshot, stream, command, completion, and takeover paths verify battle ownership and authorized controlling session.
7. **At most one controller.** One browser tab controls an open battle. A takeover is explicit and allowed only after the server determines prior control has expired; stale-session commands are rejected. Read-only status may be exposed to secondary tabs.

The current `AddBattleEventHandler` writes the event, battle, and (on victory) player separately; that path does not yet satisfy the atomicity and idempotency invariants. MongoDB transaction availability must be verified against the deployment topology.

## Progression and encounter snapshots

At encounter start, pin combat-relevant catalog definitions, including NPC stats and skill damage, and calculate all NPC stats from the player's starting level. Keep those NPC stats for the whole encounter. A level gained mid-encounter immediately unlocks eligible skills for later actions, but does not rescale remaining NPCs. New encounters use the player's then-current level and catalog revision.

Keep provisional encounter XP separate from durable profile XP until terminal settlement. Victory applies earned XP and level changes. Defeat applies the configurable penalty against XP progress at encounter start when the player did not level during the encounter; provisional XP is discarded and progress is floored at zero. If the player leveled during the encounter, preserve that level on defeat and subtract the ordinary penalty from progress toward the next level, floored at zero. Such a defeat is exempt from the future level-downgrade policy. The penalty formula is open and must be chosen during implementation; illustrative scenario amounts are not defaults.

The initial release includes the XP penalty and a history entry that explains it. Repeated-loss warnings and level downgrades are a later follow-up. The policy will live in Rules, with level 1 as the floor; thresholds and streak reset behavior remain undecided.

Interruption preserves HP and XP from before the encounter and awards no XP. Victory keeps the existing normal-fight behavior of recalculating hero stats and resetting HP. Manual cancellation resets HP and records a Cancelled outcome; no XP change is the working interpretation. Exact reset baseline if profiles can later have partial HP remains open.

## Timing and resumability

The server clock governs command acceptance and deadline transitions. Vue uses server-reported durations with a local monotonic clock for smooth display, then resynchronizes from snapshots or the stream. Reading state or subscribing does not count as an accepted attack.

The ordinary inactivity delay starts at 30 seconds; an awaiting-continuation window starts at 15 seconds. An eligible attack within the continuation window confirms continuation, resolves its exchange, and restarts inactivity together. After expiry and configured latency grace, the battle is interrupted and cannot reopen. Timing settings are pinned to each battle. The exact tolerance calculation and action-specific expiry semantics remain open.

Session disconnect handling has separate timers: an initial reconnect reservation and a five-minute offline limit. A recognized return before the offline limit opens a fresh 30-second resume window, even if that extends past the offline deadline. A return after interruption cannot reopen the battle. The exact timer anchor, silent-disconnect detection, repeated-disconnect behavior, and cross-instance clock strategy remain implementation questions. Resume preserves both inactivity and action cooldown deadlines.

## Archetype references and evidence

The accounting archetype contributes attributable, ordered facts that let an outcome be reconciled; it does not imply importing a financial ledger or storing verbose calculation traces. The Product/Catalog archetype contributes stable definition identity and pinned revisions. Rules owns eligibility and tunable policy. Availability, Inventory, and Pricing are intentionally deferred until shared loot, item ownership, or purchases exist.

Reference evidence reviewed for this design:

- [Part 1 — Battle transport and persistence audit](../reports/2026-11-29_02-41-41_part-01-battle-transport-audit.md): unary command plus server stream and snapshot recovery, authorization, idempotency, versioning, and current separate writes.
- [Part 2 — Domain archetypes](../reports/2026-11-29_02-49-51_part-02-domain-archetypes.md): Product/Catalog, Rules, and Accounting application to the RPG; source code links and review notes for ArchetypesCourse and RobotDispatcher.
- [Part 3 — Product and architecture workshop](../reports/2026-11-29_10-35-50_part-03-product-and-architecture-workshop.md): decisions and remaining questions captured above.
- Current implementation evidence: [BattleManager](../../src/RPG_GAME.Application/Managers/BattleManager.cs), [AddBattleEventHandler](../../src/RPG_GAME.Application/Commands/Battles/Handlers/AddBattleEventHandler.cs), [battle.proto](../../src/RPG_GAME.Infrastructure/Grpc/Protos/battle.proto), and [BattleService.js](../../src/RPG_GAME.UI/src/services/BattleService.js).
- Local archetype examples reviewed: `C:/Projekty/ArchetypesCourse/product` (`CatalogEntry` / `ProductType`), `rules`, and `accounting` (`Entry`). See also the mapped references in Part 2. Gradebook docs were reviewed for architecture documentation organization and decision/status conventions; they are a documentation pattern reference, not a domain source.

## Delivery order

1. Base attack, NPC response, atomic exchange/cooldown, committed event stream, snapshot and refresh recovery.
2. Inactivity, interruption, reconnect and control takeover.
3. Victory/defeat settlement, XP penalty and atomic outcome/progression history.
4. Level-gated skills with per-skill cooldowns on the shared attack interval.

Acceptance scenarios and detailed open questions remain in [Part 3](../reports/2026-11-29_10-35-50_part-03-product-and-architecture-workshop.md) to avoid treating unresolved choices as settled architecture.
