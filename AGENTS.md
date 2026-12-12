# Working on RPG_Game

Talk to the author in Polish. Write repository documents, code and comments in English, following local naming conventions.

## Find the right entry point

| Work | Start here |
|---|---|
| Current web game, layers and running code | [Architecture overview](docs/architecture/README.md) and its table of current entry points |
| Gameplay ownership or a new mechanic | [Context map](docs/architecture/context-map.md) and [pattern guide](docs/patterns/README.md) |
| Experimental encounter rules | [V2 model and integration boundaries](src/RPG_GAME.Core/Entities/V2/README.md) and [encounter tests](tests/RPG_GAME.UnitTests/Entities/V2/EncounterTests.cs) |
| Fight screen or a change to the attack contract | Trace [Vue battle service](src/RPG_GAME.UI/src/services/BattleService.js) through the [server contract](src/RPG_GAME.Infrastructure/Grpc/Protos/battle.proto), [gRPC service](src/RPG_GAME.Infrastructure/Grpc/Services/BattleService.cs) and [handler](src/RPG_GAME.Application/Commands/Battles/Handlers/AddBattleEventHandler.cs). Locate all consumers with `rg --files -g battle.proto`. |
| Build and test | [Verification commands and prerequisites](agents/verification.md) |

The solution targets .NET 6. The Vue 3 client builds separately. The [documentation index](docs/README.md) links to workshop decisions and architecture drafts. Verify current behavior in the source and tests before using a draft as a baseline. The V2 model has executable domain tests, while the web battle still uses the original entities.

## Working together

The delivery roles are **implementer → final-validator**. The implementer can plan, make the change and run targeted tests. One independent session gives the final verdict. The author chooses when to hand work over. Match verification to the affected behavior and the acceptance criteria. The author excluded mutation testing from this project.

Handle a small, well-defined change directly. For work spanning sessions, keep the goal, acceptance criteria, progress and final review together in a tracked file under [plans](plans/template.md). Read the [current handoff](agents/project-state.md) when resuming work.

| Task | Shared procedure |
|---|---|
| Prepare a slice | [Plan](agents/plan.md) |
| Pick up an existing plan | [Implement](agents/implement.md) |
| Review a completed slice | [Validate](agents/validate.md) |

Domain, API, persistence and Vue tasks have [area-specific guidance](agents/areas.md). Use the [monitoring guide](agents/progress.md) during planned work. Report which checks ran and any remaining blockers. Commit or push when the author requests it. For changes to the setup, use the [maintenance guide](agents/README.md).
