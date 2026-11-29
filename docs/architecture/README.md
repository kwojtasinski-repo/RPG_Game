# RPG Game architecture

**Status: Draft**

The base release follows one character through a private NPC encounter. The player chooses a map, attacks, sees the counterattack, and can return to the same battle after refreshing. A closed encounter produces a short localized summary. The four delivery stages and their acceptance scenarios are recorded in [the workshop decisions](../reports/2026-11-29_10-35-50_part-03-product-and-architecture-workshop.md).

## Application overview

### Current application and stack

Players sign in, choose a hero and map, and fight map enemies on a Canvas. Vue 3, Vue Router and Vuex manage screens and in-memory state. Axios retrieves profile and map data over HTTP. Generated gRPC-Web clients call unary battle RPCs. The ASP.NET Core API targets .NET 6, dispatches work to the C# application layer and persists battle, event and player documents through MongoDB repositories. Resume and history screens are partial. The diagram below describes the proposed committed event stream. [UI dependencies](../../src/RPG_GAME.UI/package.json) · [API project](../../src/RPG_GAME.Api/RPG_GAME.Api.csproj) · [Source audit](../reports/2026-11-29_02-41-41_part-01-battle-transport-audit.md)

Use the [context map](context-map.md) for domain ownership and cross-context writes, and the [pattern catalog](../patterns/catalog.md) for implementation sketches and future mechanics.

### Proposed runtime architecture

```mermaid
flowchart LR
    UI[Vue and Canvas] -->|Unary intent| API[gRPC-Web]
    API --> App[Application command handler]
    App --> Battle[Battle]
    App --> Session[Session control]
    Battle --> Rules[Rules]
    Rules --> Catalog[Pinned catalog definitions]
    App --> Player[Player progression]
    App -->|Commit exchange or settlement| DB[(MongoDB)]
    DB -->|Ordered committed changes| Feed[Battle subscription]
    Feed -->|Server stream| UI
```

The boxes describe responsibilities within the application. Deployment boundaries and a test harness remain open. The existing API serves account, profile and map workflows. The proposed work begins at the existing battle boundary.

| Design question | Detailed draft |
|---|---|
| How does Canvas render committed effects, and what happens when the network or database fails? | [Graphs and resilience](../patterns/vue-graphs-and-resilience.md) |
| How does Vue use the same patterns while the server owns durable decisions? | [Vue and server responsibilities](../patterns/vue-and-server.md) |
| How do the components collaborate, scale across battles and isolate future changes? | [Application composition](application-composition.md) |
| What does a hero own, how do world rules constrain heroes and NPCs, and how does a kill become progression? | [Characters, world rules and progression](game-domain.md) |
| What owns encounter HP, skill readiness, progression and history? What must commit together? | [Combat and persistence](combat-and-persistence.md) |
| Who controls the fight, which deadline applies, and what does a returning browser see? | [Sessions and transport](session-and-transport.md) |
| Where should an implementation agent start, and which reference patterns fit the first attack? | [RPG pattern guide](../patterns/README.md) |

## Research and implementation checks

### How the existing layers can carry the first slice

| Layer | Current entry point | Proposed change and observable result |
|---|---|---|
| Vue and Canvas | [Browser attack service](../../src/RPG_GAME.UI/src/services/BattleService.js) | Send the intent, keep input pending, and apply a committed exchange once. After refresh show the snapshot and remaining cooldown. |
| Transport | [gRPC service](../../src/RPG_GAME.Infrastructure/Grpc/Services/BattleService.cs) | Authenticate commands, snapshot reads and subscriptions. Map the caller to the controlling session and return stable reason codes for English and Polish. |
| Application and domain | [Attack handler](../../src/RPG_GAME.Application/Commands/Battles/Handlers/AddBattleEventHandler.cs) and [battle manager](../../src/RPG_GAME.Application/Managers/BattleManager.cs) | Trace writes inside both classes. Move the durable commit behind one application operation so no partial exchange escapes when the event write fails. |
| Persistence and read side | [Battle repository](../../src/RPG_GAME.Infrastructure/Mongo/Repositories/BattleRepository.cs) and [event repository](../../src/RPG_GAME.Infrastructure/Mongo/Repositories/BattleEventRepository.cs) | Conditional writes enforce one winner. Store ordered effects and a recoverable command result. Read the snapshot sequence and resume the stream from the following change. |

### Failure cases that determine the shape

| What happens | What the player should see | Design implication |
|---|---|---|
| The MongoDB commit succeeds but both response and notification are lost | Reconnect shows updated HP and cooldown. The player decides the next action. | Snapshot and periodic feed catch-up read durable state. A duplicate command ID resolves to the saved outcome. |
| An accepted hit competes with interruption | One committed outcome and a matching history | Evaluate the deadline, tolerance and expected state together. Exercise the exact boundary with a controlled clock. The tolerance formula is open. |
| The owner refreshes while the stream is catching up | Current state without replayed animations | Snapshot coverage and a per-battle cursor must close the gap between the read and subscription. |
| A second player account requests another owner's stream | Access denied, including historical effects | Check principal and ownership on reads as well as writes. A battle ID alone conveys no authority. |

### Delivery evidence

Begin with one nonterminal attack against a surviving NPC. Verify HP and cooldown in persistent state, from the open browser stream and again after refresh. Then add session deadlines, terminal settlement and finally the skill path in workshop order. Measure transaction duration and retry rate with independent battles as well as competing requests for the same battle. Environment topology, retained stream history, timeout calibration and harness selection remain implementation review items. [Acceptance scenarios](../reports/2026-11-29_10-35-50_part-03-product-and-architecture-workshop.md)

### Infrastructure checks

- The official JavaScript gRPC-Web client supports unary requests and server streams in text mode. Validate that two separately committed events reach Vue through the intended proxy before the stream ends. [gRPC-Web streaming support](https://github.com/grpc/grpc-web#streaming-support)
- Verify a transaction-capable MongoDB topology before settlement work. Measure transaction duration, write conflicts and retries across simultaneous independent battles. Keep network delivery outside the transaction. [MongoDB production considerations](https://www.mongodb.com/docs/manual/core/transactions-production-consideration/)

The [transport audit](../reports/2026-11-29_02-41-41_part-01-battle-transport-audit.md) records the current implementation. The [domain archetype comparison](../reports/2026-11-29_02-49-51_part-02-domain-archetypes.md) provides background for later item ownership, availability and trade decisions.
