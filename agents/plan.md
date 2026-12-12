# Plan a slice

Start at the player action or other observable outcome in the request. Trace the existing entry point and its tests using the repository map in [AGENTS.md](../AGENTS.md). For combat, identify which parts run today and which exist only in the V2 sketch or the workshop design.

Copy the [plan template](../plans/template.md) to `plans/NN-topic-implementation.md`. Its four-line header feeds the [progress watcher](progress.md). Record the expected outcome, files or symbols to revisit, and one independently observable check per acceptance criterion. For a change across the browser and server, include the request, persisted effect and player-visible result wherever they are in scope.

Identify product decisions still needed from the author. List what can proceed independently. Leave the next session a concrete first step and enough context to take it from a fresh checkout.
