# Session and transport

**Status: Draft** · [Architecture overview](README.md)

This draft describes the browser battle connection, authoritative updates, recovery, and single-tab control. It follows the runtime-flow style used in the RobotDispatcher architecture docs: show a concrete sequence, state the UI behavior, then list unresolved decisions. The product and lifecycle decisions come from [Part 3](../reports/2026-11-29_10-35-50_part-03-product-and-architecture-workshop.md); transport constraints and audit findings come from [Part 1](../reports/2026-11-29_02-41-41_part-01-battle-transport-audit.md). These are design recommendations, not a claim that the proposed stream and session behavior already exist.

## Browser transport contract

Vue uses unary gRPC-Web requests for player intent and queries, and a server-streaming RPC for committed battle updates. The browser gRPC-Web client supports unary and server-streaming calls; it does not support client or bidirectional streaming. Native clients may use bidirectional gRPC later, but that does not shape the browser contract.

- `SubmitBattleCommand`: unary; includes battle ID, command ID, control/session credential, expected version, and an action (base attack initially; skill ID in a later stage).
- `WatchBattle`: server stream; authorized for the controlling session, with a cursor/version from which to continue. Emits committed battle updates and lifecycle/status updates needed by the view.
- `GetBattleSnapshot`: unary; authorized for the controlling session; returns authoritative HP, battle status, version/sequence, remaining cooldowns, and server-evaluated session/timer state.
- `CheckSession` (proposed): read-only control status for a secondary tab. It does not acquire control or count as activity.
- `TakeControl` (proposed): explicit command from the secondary tab after the prior session expires. The server rechecks resumability and changes the control revision atomically.

Authentication identifies the player; the server checks battle ownership and the active control revision on every snapshot, stream, and command. A stale session is denied even if it still has a live network connection. Return stable machine-readable status/reason codes; Vue owns localized English and Polish copy, with English fallback.

## Initial exchange and refresh recovery

The first delivery slice is a base attack, NPC counterattack, atomic persistence of the exchange and shared cooldown, committed stream update, and refresh recovery. One accepted command produces a version advance and ordered combat effects. Battle state owns encounter HP, cooldown readiness, and exchange history. The durable player profile remains separate until terminal settlement.

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser / Vue
    participant G as gRPC-Web API
    participant R as Battle rules
    participant DB as Battle persistence
    participant S as WatchBattle

    B->>G: SubmitBattleCommand(commandId, expectedVersion, attack)
    G->>R: authenticate, authorize owner and control revision
    R->>DB: validate version/readiness; commit attack, counter, effects and cooldown atomically
    DB-->>R: committed version and sequence
    R-->>G: command outcome
    G-->>B: accepted outcome (or stable rejection)
    DB-->>S: committed event notification
    S-->>B: ordered update(version, sequence, effects, HP, readiness)
    Note over B: Apply only newer authoritative versions; animate presentation from committed effects

    Note over B: On refresh or lost response plus lost stream update
    B->>G: GetBattleSnapshot(battleId)
    G->>DB: read authoritative state and latest cursor
    DB-->>G: snapshot(version, sequence, HP, readiness, status)
    G-->>B: snapshot
    B->>S: WatchBattle(after sequence)
    S-->>B: later committed updates
```

Commands use stable IDs so retrying an uncertain request returns the original outcome rather than applying the attack twice. Distinct eligible commands race through the conditional commit: the first eligible command to commit wins, with no promised arrival ordering or separate queue. A command received during cooldown is rejected immediately with remaining duration; it is never buffered. Concurrent actions cannot bypass the common interval. Reading a snapshot or opening a stream is not an attack and does not reset inactivity.

On recovery, Vue installs the snapshot as its baseline, then applies only updates newer than that version/sequence. If history cannot be continued from the cursor, the server sends a fresh snapshot/resync baseline before later updates. If the browser missed exchanges, it renders current HP and cooldown immediately and skips their animations. Vue never automatically replays an attack after reconnect. If no commit occurred, the player may choose to attack again; a command ID protects retries where the outcome is uncertain.

## Stream lifecycle and session control

A battle may be open in one browser tab at a time. The active session alone can read the live snapshot and stream or submit commands. Other tabs can query control status and present **Take control**; they cannot view live battle state before the server grants control. Takeover is explicit and only succeeds after the server considers the previous session expired and confirms the battle remains resumable. It creates a new control revision. The new controller then loads a fresh snapshot. The previous session's delayed requests fail the revision check. Takeover preserves battle inactivity and action cooldown deadlines.

```mermaid
stateDiagram-v2
    [*] --> Connected
    Connected --> ReconnectReserved : stream loss detected
    ReconnectReserved --> Connected : same session reconnects in window
    ReconnectReserved --> SessionExpired : reconnect window expires
    SessionExpired --> TakeoverPending : another tab explicitly selects Take control
    TakeoverPending --> Connected : server grants control; new revision and fresh snapshot
    TakeoverPending --> SessionExpired : not resumable or grant rejected
    Connected --> OfflineDeadline : server determines controller inactive
    ReconnectReserved --> OfflineDeadline : offline limit reached
    SessionExpired --> Interrupted : offline limit expires without recognized return
    OfflineDeadline --> Interrupted : no recognized return before deadline
    OfflineDeadline --> ResumePrompt : return recognized before offline deadline
    ResumePrompt --> Connected : accepted attack confirms resumption
    ResumePrompt --> Interrupted : resume deadline expires
    Connected --> Settled : victory or defeat
    Connected --> Cancelled : accepted manual cancellation
```

The UI should distinguish connection health from battle state and control ownership:

| UI state | Meaning and behavior |
|---|---|
| Connecting | Initial snapshot/stream synchronization is in progress; do not offer attack input yet. |
| Live | Stream is delivering updates; render authoritative battle state. |
| Reconnecting | Stream is down within the short reconnect reservation; show status and let the same tab reconnect. |
| Resume prompt | The server recognized return after an inactive period; show the remaining resume window. An accepted attack both confirms resumption and resolves the exchange. |
| Control held elsewhere | Secondary tab shows current session status and takeover affordance, without stale battle HP. |
| Control lost | Superseded tab shows a localized loss-of-control message and current session status, not stale battle HP. |
| Interrupted / settled / cancelled | Render terminal reason and standard post-battle summary; later return cannot reopen an interrupted battle. |
| Sync required | Snapshot/resync is being applied; disable actions until authoritative version and control are confirmed. |

Vue owns presentation, input, and countdown display. It applies only increasing versions/sequences, suppresses duplicate input while an action is pending, and shows server rejection reasons. Keep Canvas animation and Vue/Vuex presentation; treat animation as presentation, never as game truth. After route leave or component destruction, dispose input handlers and stream subscriptions so an old battle view cannot submit or render updates.

## Timing and authority

Backend acceptance, lifecycle transitions, and deadline comparisons use an authoritative server clock. Vue displays server-reported durations using a local monotonic elapsed-time source and refreshes those values from `WatchBattle`, `GetBattleSnapshot`, or read-only `CheckSession`. Client wall-clock time never decides whether an attack or takeover is valid.

| Timer / duration | Initial design | Effect |
|---|---|---|
| Reconnect reservation | Short and configurable; exact duration remains open | Reserves control for the same session after detected stream loss. Another tab waits through this window. |
| Offline limit | Configurable, initial compromise of five minutes | If no return is recognized before expiry, server interrupts the battle; a later return cannot reopen it. This is separate from the reconnect reservation. |
| Post-return resume prompt | Separate configurable duration, initially 30 seconds | A recognized return before offline expiry starts a fresh 30-second window, even if that extends past the offline deadline (return at 4:50 allows until 5:20). An accepted attack confirms resume. |
| Action cooldown | Persisted server readiness deadline | Elapses while the browser is closed if the battle remains resumable. Returned remaining durations are evaluated by the server. |
| Ordinary inactivity prompt | Separate from connection reservation and action cooldown | Accepted attack during the prompt resolves the exchange and restarts ordinary inactivity. Exact duration/reset categories remain open. |

Tentative repeated-disconnect policy: if the connection drops during the post-return prompt, keep the existing absolute resume deadline; a second disconnect after ten seconds leaves twenty seconds. Confirm during implementation. Also unresolved are the offline timer anchor, silent-disconnect detection, prompt/interruption scheduling mechanism, exact inactivity reset operations, cross-instance clock-skew handling, and precise display latency correction. A conditional write using a single authoritative time source is a proposal. These choices must not make snapshot reads or stream subscriptions count as player activity.

The RobotDispatcher docs provide useful implementation patterns, not behavior to copy blindly: their runtime-flow pages pair Mermaid sequence diagrams with prose about bootstrap, cursors, replay/resync and visible connection states; their connection monitor names state transitions and retry thresholds explicitly; their simulation page separates business time from technical time. For this game, use those patterns to make cursor recovery and clock ownership explicit, while keeping combat cooldowns and session deadlines as separate server rules. Do not import RobotDispatcher's SSE protocol or retry intervals into the RPG design.

## Delivery boundaries and open points

The approved sequence is: (1) base exchange, atomic commit, stream and refresh recovery; (2) inactivity prompts, interruption, reconnect and takeover; (3) victory/defeat settlement with XP penalty and atomic outcome/profile/history persistence; (4) level-gated skills with individual cooldowns layered on the common action interval. The detailed lifecycle design above records workshop decisions and tentative policies; unresolved tuning remains open. Catalog revision is pinned at battle start, and a level earned in an encounter can unlock eligible skills against the next NPC without recalculating that NPC's start stats.

Before implementation, settle reconnect-window duration, offline timer anchor and silence detection, repeated-disconnect policy, prompt timing/transition delivery, cross-instance deadline consistency, and whether any non-attack operation resets inactivity. Keep the exact defeat penalty formula and skill/cooldown durations in their respective implementation decisions. Do not treat this draft as closing the workshop: Part 3 says finalization requires an explicit workshop end.
