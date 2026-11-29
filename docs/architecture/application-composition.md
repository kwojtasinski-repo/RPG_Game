# Composing the RPG application

**Status: Draft.** The proposed starting point is a modular monolith backed by MongoDB. Keep the first attack inside one process and one consistency boundary. The main scaling opportunity is parallel work on independent battles and independent delivery to browsers. The following design describes a target to verify during implementation.

## How one command crosses the application

Use the [pattern composition guide](../patterns/composing-patterns.md) to apply these component boundaries to a specific mechanic.

```mermaid
sequenceDiagram
    participant UI as Vue
    participant API as gRPC endpoint
    participant H as Attack handler
    participant B as Battle and rules
    participant P as Player progression
    participant DB as MongoDB
    participant F as Stream reader
    UI->>API: Submit intent with command identity
    API->>H: Authenticated actor and intent
    H->>DB: Load control, snapshot and prior outcome
    H->>B: Resolve against pinned values and server time
    B-->>H: New state and ordered effects
    opt Encounter ends
        H->>P: Calculate settlement from starting and earned progress
        P-->>H: Profile adjustment and reason
    end
    H->>DB: Conditional atomic commit
    DB-->>H: Outcome and covered sequence
    H-->>API: Command result
    F->>DB: Read committed changes after cursor
    F-->>UI: Deliver ordered updates
```

Catalog participates at preparation. During an attack the handler supplies the already resolved definition values. Rules can therefore evaluate a skill without fetching live definitions, and a catalog edit does not create a network dependency for every active fight. Accounting contributes the shape of the effects written by Battle and Player. The stream and summary consume those facts without invoking combat rules again.

## Contracts that limit the cost of a change

| Component and owner | Takes in and produces | What can evolve independently |
|---|---|---|
| Catalog, at preparation | Hero, map and rules revisions → immutable encounter inputs | Balance editing and caching can change while existing battles continue to use their pinned values. |
| Rules, called by Battle or Player | Typed state, settings and time → decision, effects or rejection reason | A new XP penalty can be tested against settlement examples without booting Vue, MongoDB or a gRPC server. |
| Session control | Authenticated owner and session → control status and revision | Takeover and reconnect UI can change. The attack commit must still check current authority. |
| Battle | Eligible intent and working state → next state, health movements and terminal facts | An NPC attack-selection policy can change without teaching storage or Vue how damage is calculated. |
| Player progression | Starting profile, provisional progress and terminal facts → durable change | Battle can award a provisional level during play. Settlement owns which gains survive defeat. |
| Application and persistence | Decisions from the owners → one durable outcome | MongoDB layout can evolve behind the commit contract. Its writer enforces concurrency and deduplication. |
| Feed and summary | Authorized cursor or battle ID → committed updates or summary | UI copy, aggregation and fan-out can change without increasing the duration of the attack transaction. |

Keep wire messages in the transport adapter and database document types in Infrastructure. The Application handler translates the command, coordinates Core decisions and passes the resulting writes to persistence. Prefer explicit inputs over letting one context open another context's repository. A stable skill ID belongs in the command; localized names belong in the presentation. Implementation entry points today are the [attack handler](../../src/RPG_GAME.Application/Commands/Battles/Handlers/AddBattleEventHandler.cs), [battle manager](../../src/RPG_GAME.Application/Managers/BattleManager.cs) and [gRPC adapter](../../src/RPG_GAME.Infrastructure/Grpc/Services/BattleService.cs).

## Consistency when several instances are running

- **Same battle.** Two API instances may both evaluate a ready attack. At commit, check the expected battle version and control revision against durable state. Store the command identity, outcome and effects together. On conflict, a matching retry reads its original result; a different intent receives the applicable rejection. Process-local locks alone cannot provide this guarantee across instances.
- **Different battles.** Scope indexed writes and ordered sequence reads to the battle ID. One-open-battle-per-character also needs an atomic character-scoped constraint at creation. Keep stream clients, timers waiting for expiry and network calls outside database transactions.
- **Final exchange.** Include terminal battle state, effects, XP adjustment, history and the command outcome in the settlement transaction. A stream reader publishes committed data. A lost wake-up is recoverable by reading after the last sequence. An in-memory broadcast can improve latency; durable sequence order provides recovery.
- **Deadlines and readers.** Multiple workers may discover the same expired deadline. Compare the expected state and deadline when persisting interruption so only one transition wins. Bound per-subscriber buffering. A slow or disconnected subscriber can recover from a fresh snapshot and cursor. Clock authority and retention need deployment decisions.

## Changes to try against the design

| Change or load symptom | First place to work | Evidence that the boundary holds |
|---|---|---|
| A designer adds a skill with a longer cooldown | Catalog definition and Battle eligibility policy | A new battle picks it up, a running battle keeps its revision, and stream clients render the existing readiness fields. |
| Many users refresh after a short network outage | Snapshot query and authorized feed reader | Measure snapshot latency and sequence lag. Check that reconnect traffic does not materially increase independent attack commit latency. |
| Distinct battles slow down during settlement | MongoDB indexes, transaction contents and topology | Compare independent battles with a hot single battle. Measure write conflicts, retries and transaction duration before choosing a deployment split. |
| A potion is added later | Inventory owns quantity, Battle owns healing, and an application use case coordinates both | Racing for the final potion heals once. Settle cancellation and consumption semantics before deciding the write boundary. |
| Summary traffic dominates reads | Build a summary projection from committed effects, with a checkpoint per battle | Rebuild it from retained records and compare totals to settlement. A closed summary must reflect the terminal sequence before display. |

## First implementation checkpoint

Trace every write reachable from the current attack handler, including the state update inside the manager. Extract the calculation behind a testable domain operation. Replace the scattered writes with the conditional commit, then connect stream recovery. Prove duplicate delivery, simultaneous attacks, failure before commit and refresh after commit using the same fixture. Measure the read and write paths separately before extracting a service or introducing a broker. For additional deployment units, document the owner, contract, failure recovery and measured reason for the split.
