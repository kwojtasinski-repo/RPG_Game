# Routing work in the RPG

| Area | How to approach the change |
|---|---|
| Core / gameplay | Identify the owning entity and the inputs that determine the outcome. For V2, use the [sketch and its integration boundaries](../src/RPG_GAME.Core/Entities/V2/README.md). Exercise the specific invariant with deterministic combat inputs. |
| Application | Follow the command handler into its manager and repository interfaces. For timing behavior, start at [IClock](../src/RPG_GAME.Application/Time/IClock.cs) and its test stub. Distinguish application refusals from persistence or transport failures using the existing conventions. |
| Persistence / read models | Inspect the [Mongo repositories](../src/RPG_GAME.Infrastructure/Mongo/Repositories) and their callers. For a document shape change, specify how an existing save loads. For a multi-write rule, trace the partial failure and retry against the proposed [consistency boundary](../docs/architecture/combat-and-persistence.md). Exercise concurrency that depends on storage using MongoDB. |
| API / gRPC | Use [Program.cs](../src/RPG_GAME.Api/Program.cs) for composition. Compare each affected protobuf consumer, including the browser, console and integration suite, before updating bindings. Preserve field numbers and verify the wire behavior through the matching client. |
| Vue / Canvas | Trace input from the page to the Vue service, then back to the rendered state. Check pending input, server rejection, loading and refresh where relevant. Identify whether the screen uses stubs or live endpoints. Use [Vue patterns](../docs/patterns/vue-and-server.md) for design and [UI unit tests](../src/RPG_GAME.UI/tests/unit) for component behavior. |
| Tests | Start with the narrowest test that observes the behavior. An in-memory test can prove an encounter calculation. An API contract or persisted state needs a check at its boundary. Use the [verification commands](verification.md). |
| Architecture and docs | Keep current behavior, a workshop decision and a proposed design identifiable. Link the owning document from [the docs index](../docs/README.md) when adding a durable decision. |
