# RPG Game documentation

| Reader's question | Start here |
|---|---|
| How should application components work together under concurrency and growth? | [Application composition](architecture/application-composition.md) |
| How do character properties, skills, world rules and XP fit together? | [Game domain](architecture/game-domain.md) |
| What does the web game do today and what powers it? | [Architecture overview](architecture/README.md) |
| Where does a gameplay change belong? | [Bounded contexts and model ownership](architecture/context-map.md) |
| Which pattern fits this change? | [First attack walkthrough](patterns/README.md) and [pattern catalog](patterns/catalog.md) |
| Which operations must commit together? | [Combat and persistence](architecture/combat-and-persistence.md) |
| How do session takeover, deadlines and refresh work? | [Session and transport](architecture/session-and-transport.md) |
| What did the workshop decide? | [Scope, delivery stages and Gherkin](reports/2026-11-29_10-35-50_part-03-product-and-architecture-workshop.md) |
| What evidence led to those decisions? | [Transport audit](reports/2026-11-29_02-41-41_part-01-battle-transport-audit.md) and [archetype comparison](reports/2026-11-29_02-49-51_part-02-domain-archetypes.md) |

The workshop records product decisions. The architecture drafts translate them into candidate models. The pattern guides show how those models could fit the existing code.
