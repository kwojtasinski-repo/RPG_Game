# RPG Game architecture

**Status: Draft**

The base release follows one character through a private NPC encounter. The player chooses a map, attacks, sees the counterattack, and can return to the same battle after refreshing. A closed encounter produces a short localized summary. The four delivery stages and their acceptance scenarios are recorded in [the workshop decisions](../reports/2026-11-29_10-35-50_part-03-product-and-architecture-workshop.md).

## Target design

### Current application and stack

Players sign in, choose a hero and map, and fight map enemies on a Canvas. Vue 3, Vue Router and Vuex manage screens and in-memory state. Axios retrieves profile and map data over HTTP. Generated gRPC-Web clients call unary battle RPCs. The ASP.NET Core API targets .NET 6, dispatches work to the C# application layer and persists battle, event and player documents through MongoDB repositories. Resume and history screens are partial. The diagram below describes the proposed committed event stream. [UI dependencies](../../src/RPG_GAME.UI/package.json) · [API project](../../src/RPG_GAME.Api/RPG_GAME.Api.csproj) · [Source audit](../reports/2026-11-29_02-41-41_part-01-battle-transport-audit.md)

Use the [context map](context-map.md) for domain ownership and cross-context writes, and the [pattern catalog](../patterns/catalog.md) for implementation sketches and future mechanics.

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
| What owns encounter HP, skill readiness, progression and history? What must commit together? | [Combat and persistence](combat-and-persistence.md) |
| Who controls the fight, which deadline applies, and what does a returning browser see? | [Sessions and transport](session-and-transport.md) |
| Where should an implementation agent start, and which reference patterns fit the first attack? | [RPG pattern guide](../patterns/README.md) |

## Research and implementation checks

- ECommerceApp uses the repository README to connect application features with visual examples. Here the overview connects one player journey to focused design documents and executable-style examples. [ECommerceApp](https://github.com/kwojtasinski-repo/ECommerceApp)
- The official JavaScript gRPC-Web client supports unary requests and server streams in text mode. Validate that two separately committed events reach Vue through the intended proxy before the stream ends. [gRPC-Web streaming support](https://github.com/grpc/grpc-web#streaming-support)
- Verify a transaction-capable MongoDB topology before settlement work. Measure transaction duration, write conflicts and retries across simultaneous independent battles. Keep network delivery outside the transaction. [MongoDB production considerations](https://www.mongodb.com/docs/manual/core/transactions-production-consideration/)

The [transport audit](../reports/2026-11-29_02-41-41_part-01-battle-transport-audit.md) records the current implementation. The [domain archetype comparison](../reports/2026-11-29_02-49-51_part-02-domain-archetypes.md) provides background for later item ownership, availability and trade decisions.
