# Part 1 — Battle transport and persistence audit

**Audit date:** 2026-11-29 02:41:41 (Europe/Warsaw)  
**Repository revision:** `634ec897eb223f315204c612cff6ce561e06583b`  
**Scope:** Static review of the checked-out repository. No implementation changes were made.

## Executive summary

The project already uses Vue 3, Vuex, Canvas rendering, Protocol Buffers, and gRPC-Web from the browser. The server exposes six unary battle RPCs, and the JavaScript client attaches a bearer token through a unary interceptor. This is a useful foundation for a gRPC-first battle flow.

Keep gRPC as the primary transport. For the browser, use a unary `SubmitBattleCommand` request and a server-streaming `WatchBattle` feed, with a unary `GetBattleSnapshot` recovery path. Browser gRPC-Web supports unary and server-streaming calls, but not client-streaming or bidirectional-streaming calls. Native gRPC clients can use bidirectional streaming if a future native client needs it. Consider SignalR only if browser-to-server streaming is a demonstrated requirement; it is not needed for the recommended command-plus-server-feed design.

The most important risks are authorization based on client-supplied identity, non-atomic multi-document battle updates, lack of command idempotency/version checks, and local UI state that can diverge from server state. The audit also found duplicated proto sources and generated code, .NET 6 target frameworks, a non-functional resume page, event-listener lifecycle leaks, and numeric/date/identifier mapping hazards.

## Browser streaming support

ASP.NET Core gRPC-Web supports server streaming over HTTP/1.1 and HTTP/2. The official JavaScript client supports streaming responses in `grpcwebtext` mode. This repository already enables the ASP.NET Core middleware and generates the Vue client with `options.format = 'text'`. Browser client streaming and bidirectional streaming remain unsupported, including over HTTP/2. Native gRPC supports both over HTTP/2. [ASP.NET Core gRPC-Web](https://learn.microsoft.com/en-us/aspnet/core/grpc/grpcweb) · [Official gRPC-Web JavaScript client](https://github.com/grpc/grpc-web#streaming-support) · [Server configuration](../../src/RPG_GAME.Infrastructure/Grpc/Extensions.cs) · [Generated browser client](../../src/RPG_GAME.UI/src/grpc-client/battle_grpc_web_pb.js)

Protocol support and repository configuration were verified from documentation and source. The end-to-end check for the proposed `WatchBattle` is to open it in a real browser through the deployment proxy, trigger two events at different times, and verify each arrives before the RPC closes. This checks for proxy buffering along the actual request path.

## Current state

### Existing architecture

The UI uses Vue 3 and Vuex, while the fight scene is drawn through Canvas-oriented services. The browser creates generated gRPC-Web clients in [`grpc-client-setup.js`](../../src/RPG_GAME.UI/src/grpc-client/grpc-client-setup.js) and sends `PrepareBattle`, `AddBattleEvent`, and `GetCurrentBattles` unary requests. The server contract in [`battle.proto`](../../src/RPG_GAME.Infrastructure/Grpc/Protos/battle.proto) currently defines six unary methods: `PrepareBattle`, `StartBattle`, `CompleteBattle`, `AddBattleEvent`, `GetCurrentBattles`, and `GetBattleState`.

The `AddBattleEvent` UI flow awaits a unary result and then mutates local actor health and experience. The implementation is visible in [`BattleService.js`](../../src/RPG_GAME.UI/src/services/BattleService.js). On the backend, [`BattleService.cs`](../../src/RPG_GAME.Infrastructure/Grpc/Services/BattleService.cs) dispatches commands and queries to application handlers.

### Recommended target request and event flow

```text
BEFORE
Browser (Vue / Canvas) -- unary AddBattleEvent --> gRPC-Web service
       |                                          |
       +-- local health / XP mutation             +-- separate Mongo writes
       +-- Vuex state lost on refresh                   event, battle, player

AFTER
Browser (Vue / Canvas) -- unary SubmitBattleCommand --> gRPC-Web service
       |                         {battleId, commandId,
       |                          expectedVersion, action}
       |                                               |
       |                                  authenticate + authorize owner
       |                                  validate version / deduplicate
       |                                  apply transition and persist
       |                                               |
       +<-- server-streaming WatchBattle ------------+
       |    ordered authoritative BattleEvent / BattleSnapshot
       |
       +-- on reconnect: unary GetBattleSnapshot --> current state + version

Native gRPC client (if introduced) may use bidi streaming where useful.
```

The browser sends player intent as a command; the server remains authoritative for combat outcome, battle version, progression, and event order. A server stream pushes committed updates to connected clients. If a stream drops, the client requests a snapshot and resumes from its sequence/version cursor. Keep the existing Canvas render loop and Vue/Vuex presentation structure; feed authoritative state into them.

## Findings and recommendations

### 1. Transport fit and command model

The current contract is entirely unary. That works for discrete actions, but the browser client currently sends an `AddBattleEventRequest` whose fields include client-provided `playerId`, `enemyId`, and an action string. The server responds with an event payload that the client uses to calculate and apply visible state. A better boundary is an explicit command with an idempotency key and expected battle version, followed by server-published authoritative events.

**Recommendation:** Add `SubmitBattleCommand` as a unary RPC and `WatchBattle` as a server-streaming RPC. Keep `GetBattleSnapshot` unary for initial state and stream recovery. Use a stable command ID so a retry after a timeout cannot apply the same attack twice. Include a monotonic battle version or event sequence in each response/event, reject stale expected versions, and return the current version on conflict. A future native client may use native gRPC bidirectional streaming; do not design the browser contract around it because the browser gRPC-Web client does not support bidi streaming.

The [official ASP.NET Core gRPC-Web guidance](https://learn.microsoft.com/en-us/aspnet/core/grpc/grpcweb) describes the browser limitation and recommends unary and server-streaming RPCs. SignalR is a possible fallback only if requirements later demand ongoing browser-to-server streaming, which is not necessary for player-initiated battle commands.

### 2. Authentication, principal identity, and ownership

Only `PrepareBattle` currently has `[Authorize]`. `StartBattle`, `CompleteBattle`, `AddBattleEvent`, `GetCurrentBattles`, and `GetBattleState` do not. The request messages carry `userId` and `playerId`, and the handler uses the submitted IDs rather than deriving identity from the authenticated principal. [`PrepareBattleHandler.cs`](../../src/RPG_GAME.Application/Commands/Battles/Handlers/PrepareBattleHandler.cs) verifies that the supplied user exists, but existence is not proof that the authenticated caller owns that user or battle. [`AddBattleEventHandler.cs`](../../src/RPG_GAME.Application/Commands/Battles/Handlers/AddBattleEventHandler.cs) loads a player but does not establish that this player belongs to the battle owner.

**Recommendation:** Require authentication at the service or endpoint mapping level, then authorize each battle operation against the authenticated principal. Resolve user identity from claims, not from a trusted request field. Check that the battle belongs to the principal and that any supplied player/enemy/action is valid for the current battle state. Apply the same ownership check to snapshots, current battles, completion, and streaming subscriptions. The [ASP.NET Core gRPC authentication and authorization guide](https://learn.microsoft.com/en-us/aspnet/core/grpc/authn-and-authz) documents method-level authorization and access to the call principal.

### 3. Atomic persistence, ordering, and replay safety

`AddBattleEventHandler` first creates an event and then separately updates the battle. If the battle is won, it then separately updates player progression. The repositories persist these operations independently: see [`AddBattleEventHandler.cs`](../../src/RPG_GAME.Application/Commands/Battles/Handlers/AddBattleEventHandler.cs), [`BattleEventRepository.cs`](../../src/RPG_GAME.Infrastructure/Mongo/Repositories/BattleEventRepository.cs), and [`BattleRepository.cs`](../../src/RPG_GAME.Infrastructure/Mongo/Repositories/BattleRepository.cs). A process failure between writes can leave the event log, battle state, and player XP inconsistent. Retrying the request can also duplicate an action because there is no command idempotency key or expected version in the proto.

**Recommendation:** Define the write invariant for one accepted command: exactly one command outcome, a single version advance, and a corresponding ordered event. Implement the write using a MongoDB transaction where deployment topology supports it, or use a conditional single-document state transition plus an outbox/reconciliation design where a multi-document transaction is unavailable or undesirable. Enforce a unique `(battleId, commandId)` key, a unique `(battleId, sequence)` key, and optimistic concurrency on battle version. Add indexes for battle ownership/status lookup and ordered history reads. The transaction choice depends on the deployed MongoDB topology and its operational cost; verify it against the actual deployment.

MongoDB [transaction documentation](https://www.mongodb.com/docs/drivers/csharp/current/fundamentals/transactions/) explains transaction support and requirements. Transactions are one implementation option, not a substitute for idempotent commands or concurrency control.

### 4. Snapshot and event stream recovery

The project has battle state and event persistence concepts, but no client subscription stream or documented sequence/replay cursor. A server stream should publish only committed updates, preserve order per battle, and honor cancellation when a client disconnects. Use a bounded queue or `System.Threading.Channels` with explicit backpressure so a slow subscriber cannot cause unbounded memory growth. A snapshot response should contain the authoritative current state and latest sequence/version; the client can then ignore already-seen events and resume from the next sequence.

An in-process Rx.NET observable may be useful to represent time-based game signals inside the application, such as timers or scheduled effects, but it is optional and should not replace persisted battle events or the transport contract. Async enumerables or Channels are a simpler starting point for server-side streaming and cancellation.

### 5. Proto and generated-code drift

The battle proto is copied in four locations: [`src/RPG_GAME.Infrastructure/Grpc/Protos/battle.proto`](../../src/RPG_GAME.Infrastructure/Grpc/Protos/battle.proto), [`src/RPG_GAME/Protos/battle.proto`](../../src/RPG_GAME/Protos/battle.proto), [`src/RPG_GAME.UI/src/protos/battle.proto`](../../src/RPG_GAME.UI/src/protos/battle.proto), and [`tests/RPG_GAME.IntegrationTests/Common/Protos/battle.proto`](../../tests/RPG_GAME.IntegrationTests/Common/Protos/battle.proto). The browser also checks in generated files [`battle_pb.js`](../../src/RPG_GAME.UI/src/grpc-client/battle_pb.js) and [`battle_grpc_web_pb.js`](../../src/RPG_GAME.UI/src/grpc-client/battle_grpc_web_pb.js). Maintaining multiple contract copies increases the chance that clients, server, and tests use different field or service definitions.

**Recommendation:** Establish one canonical proto source and generate server, browser, and test artifacts through a repeatable build/script. Add a drift check to the normal validation workflow. Preserve protobuf field numbers and use additive evolution for schema changes.

### 6. Browser client resilience and authoritative UI state

`BattleService.makeAttack` waits for a response before updating the canvas actors, but there is no explicit pending-command state, duplicate-input suppression, retry policy, reconnect recovery, or stale-response handling. Vuex stores the current battle in memory; [`BattleResumePage.vue`](../../src/RPG_GAME.UI/src/pages/Battles/BattleResumePage.vue) is only a placeholder, while [`BattleStartPage.vue`](../../src/RPG_GAME.UI/src/pages/Battles/BattleStartPage.vue) lists current battles and routes to resume. Refreshing or losing the connection therefore lacks a complete state restoration path.

**Recommendation:** Represent commands as pending until accepted/rejected; disable duplicate action input while a command is outstanding or reconcile through idempotency. Apply only increasing versions/sequences. On timeout or reconnect, query a snapshot and reattach the stream. Persist only appropriate UI preferences locally; restore battle state from the server. Keep rendering smooth by interpolating presentation between authoritative state updates, while never treating local animation as game truth.

### 7. UI lifecycle, mapping, and gameplay usability

`BattleService` registers document event handlers and removes those handlers in `destroy()`. However, `InputHandler` registers anonymous `keydown` and `keyup` callbacks and has no disposal path, so those listeners cannot be removed through the battle service lifecycle. The service also uses a module-global `service` reference, which makes multiple instances or overlapping route transitions fragile.

In `mapBattleEventResponse`, `id` is populated from `response.getLevel()` instead of an event identifier. Decimal conversion concatenates integer units and nanos as a decimal string; nanos are a billionths component and require sign-aware scaling, so this can produce incorrect values. Timestamp access should consistently handle protobuf timestamps and invalid/missing data. The proto's decimal representation documents nanos as `10^-9`, which should be reflected in a shared conversion helper with range and sign tests.

**Recommendation:** Give `InputHandler` named callbacks and a `destroy()` method, call it from `BattleService.destroy()`, and remove the module-global singleton coupling. Map event IDs from the event ID field and use one tested decimal/timestamp mapping layer. Add clear pending, reconnecting, rejected-command, and resumed states to the UI. Keep the Canvas battle scene, and improve controls and status feedback without coupling them to transport implementation details.

### 8. Framework support and repository documentation

The project targets .NET 6 in its project files; that release reached end of support on 2024-11-12. The repository was reviewed on 2026-11-29, when .NET 10 is the current LTS line, supported through November 2028. Plan a migration to .NET 10 LTS and validate package compatibility. See Microsoft's [release and support policy](https://learn.microsoft.com/en-us/dotnet/core/releases-and-support).

The root [`README.md`](../../README.md) describes an older console application and XML data format, which does not explain the current Vue/API/gRPC/Mongo architecture or how to run the application. The integration test data initializer should also be reviewed because test fixtures can target a configured Mongo database; document safe test configuration and avoid accidental use of a developer or production database.

## Suggested roadmap

| Phase | Work | Exit condition |
|---|---|---|
| 1. Contract and security | Define command ID, expected version, event sequence, snapshot, and server-stream RPC. Require auth for every battle RPC; derive user from the principal and enforce battle ownership. | Unauthorized and cross-owner requests fail consistently; proto has a reviewed compatibility plan. |
| 2. Durable command processing | Add idempotency, optimistic concurrency, event sequence and indexes. Make battle state, event, and progression updates atomic or recoverable through an outbox. | Concurrent/retried commands produce one result and no state/event divergence. |
| 3. Browser stream and recovery | Implement server stream, bounded subscriber queues, cancellation, snapshot recovery and cursor resume. Refactor Vue state to consume authoritative events. | Disconnect/reconnect restores the same battle version with no duplicated or missing actions. |
| 4. UI correctness | Implement resume, pending/error/reconnecting states, listener disposal, and shared timestamp/decimal/ID mappings. Preserve Canvas rendering. | Refresh and route changes do not leak handlers or lose authoritative battle state. |
| 5. Modernization and contract hygiene | Consolidate proto generation, migrate to .NET 10 LTS, update README and safe test database setup. | One proto source generates all clients; documented clean setup and supported build path. |

## English Gherkin acceptance scenarios

```gherkin
Feature: Authoritative battle commands over gRPC-Web

  Scenario: A player submits an attack and receives committed state
    Given an authenticated player owns an in-progress battle at version 12
    And the browser is subscribed to that battle from sequence 40
    When the browser submits an attack with command ID "cmd-abc" and expected version 12
    Then the server validates the player, target, and action against the battle state
    And the command is committed exactly once
    And the battle version advances to 13
    And the server stream publishes the committed event at sequence 41
    And the browser renders the authoritative health and progression values

  Scenario: A retried command does not apply twice
    Given command "cmd-abc" was already committed for the battle
    When the browser retries "cmd-abc" after a network timeout
    Then the server returns the original command outcome
    And the battle version does not advance again
    And no duplicate event is appended

  Scenario: A stale command is rejected with a recoverable version conflict
    Given the battle is at version 13
    When the browser submits a command with expected version 12
    Then the server rejects the command as stale
    And the response includes the current version or directs the client to a snapshot
    And the browser reloads authoritative state before accepting another action

  Scenario: A user cannot read or change another player's battle
    Given an authenticated user does not own the requested battle
    When the user requests its snapshot, stream, or submits a command
    Then the server denies each request
    And no battle state, event history, or player progression is changed

  Scenario: A browser resumes after losing its stream
    Given the browser last applied event sequence 41
    And the browser loses its gRPC-Web server stream
    When the browser reconnects and requests a snapshot from sequence 41
    Then the server returns an authoritative snapshot and current sequence
    And subsequent streamed events are ordered and do not duplicate applied events

  Scenario: Persistence failure does not publish an uncommitted event
    Given a battle command requires updating battle state and appending an event
    When persistence fails before the command is fully committed
    Then the command is reported as failed or safely retryable
    And no subscriber receives an event that is absent from durable history
    And retrying the same command ID cannot apply the action twice
```

## Audit method and verification limits

This report records a static repository audit at commit `634ec897eb223f315204c612cff6ce561e06583b`. No code was implemented and no tests were run. A `dotnet build --no-restore` attempt could not complete because `NETSDK1004` reported missing `project.assets.json` files. The environment had only the .NET 10 runtime available. The UI dependencies were not installed, so no frontend build or tests were run. The findings describe repository code and configuration, not a running deployment; Mongo topology, runtime behavior, authorization setup, and operational stream limits need deployment-level confirmation.
