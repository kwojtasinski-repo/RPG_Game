# Verification

Run commands from the repository root. Select the checks for the changed path.

| Scope | Command |
|---|---|
| C# solution | `dotnet build RPG_GAME.sln` |
| Domain, handlers and services | `dotnet test tests/RPG_GAME.UnitTests/RPG_GAME.UnitTests.csproj` |
| V2 encounter sketch | `dotnet test tests/RPG_GAME.UnitTests/RPG_GAME.UnitTests.csproj --filter FullyQualifiedName~EncounterTests` |
| HTTP and gRPC with MongoDB | `dotnet test tests/RPG_GAME.IntegrationTests/RPG_GAME.IntegrationTests.csproj` |
| Vue unit tests | `npm --prefix src/RPG_GAME.UI run test:unit -- --runInBand` |
| Vue production build | `npm --prefix src/RPG_GAME.UI run build` |
| Agent instructions and tool adapters | `node agents/setup.mjs --check` |

The C# test assemblies target .NET 6. For Vue, install dependencies with `npm --prefix src/RPG_GAME.UI install` on a fresh checkout. The UI scripts are defined in [package.json](../src/RPG_GAME.UI/package.json).

The integration suite needs a reachable MongoDB instance with a disposable test database. Verify the effective test settings before running it. The [test application factory](../tests/RPG_GAME.IntegrationTests/Common/TestApplicationFactory.cs) drops the configured database on disposal. The checked-in defaults live in [appsettings.test.json](../src/RPG_GAME.Api/appsettings.test.json).
