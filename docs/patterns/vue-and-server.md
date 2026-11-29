# Applying RPG patterns in Vue and on the server

**Status: Draft.** Vue owns input, presentation and the lifetime of a browser subscription. The server owns decisions that must agree across tabs, retries and refreshes. A shared action ID, reason code or battle sequence lets both sides describe the same fact.

## What the browser does today

Map selection calls unary PrepareBattle and puts the result in Vuex. The battle screen starts the fight and reads player state. HeroService turns skills into names. HeroStateService reads a numbered key as an array index and dispatches an attack by name. BattleService calls unary AddBattleEvent, updates local actor health and dispatches the player to Vuex. Canvas draws frames from those local actors. Resume has a menu entry and a placeholder screen. These are findings from source inspection. The feed and projections below are proposed changes. [Map selection](../../src/RPG_GAME.UI/src/pages/Fights/StartFightPage.vue) · [Hero actor](../../src/RPG_GAME.UI/src/services/HeroService.js) · [Keyboard and animation](../../src/RPG_GAME.UI/src/services/HeroStateService.js) · [Attack response](../../src/RPG_GAME.UI/src/services/BattleService.js) · [Resume screen](../../src/RPG_GAME.UI/src/pages/Battles/BattleResumePage.vue)

## Decide where each responsibility lives

| Pattern | Vue use and benefit | Backend use and benefit |
|---|---|---|
| Product / Catalog | Build action slots from the encounter's skill IDs, labels and unlock information. Bind key 1 to the first visible slot. Translation or a different display order can then change without changing command identity. | Own definitions and resolve the pinned revision at preparation. Validate the submitted action ID against the actual character and target. |
| Rules and Quantity | Display locked, cooling, pending and available states. Format remaining milliseconds as a countdown using monotonic elapsed time. Map reason codes to Polish or English. The player sees why a click is unavailable. | Evaluate the pinned level, shared interval and skill deadline at acceptance. Return remaining duration from the server clock. This enforces the same rule under concurrent requests. |
| Accounting and projection | Show a damage animation from one accepted effect. Render the closed summary from committed totals. Distinct HP and XP fields keep the two units meaningful on screen. | Record actual ordered HP movements and durable XP settlement. Compute totals against a known sequence. This preserves the summary even if the tab missed half the fight. |
| Availability | Present controlling, reconnecting, waiting for takeover and closed views from session status. Expose the takeover action when eligible. | Decide who may read the live fight or act. Recheck the control revision during the write. A stale button in a second tab cannot transfer control. |
| Command identity, snapshot and feed | Associate local pending input with its command. Apply each committed sequence once; after refresh load the current view and skip old animations. | Deduplicate commands, commit the winning exchange and serve a snapshot with its covered sequence. Catch up missing notifications from durable storage. |
| Future inventory and pricing | Display stack counts, enable applicable item actions and show a quote breakdown. A pending purchase can be shown while its outcome is unknown. | Own stock, quote validity, payment and item transfer. Only a committed result changes the displayed durable balance. |

## One proposed route through the UI

See [Drawing a battle and handling a broken connection](vue-graphs-and-resilience.md) for the Canvas transition graph, skill graph and failure handling on both sides of the API.

1. In the battle page, convert the authorized snapshot to a small Vuex battle view containing actor HP, skill slots, readiness and covered sequence. Decode protobuf values at the transport boundary. Keep animation frame counters local to Canvas.
2. Translate keyboard or button input into the same action intent. Generate one command ID. A pending indicator gives immediate feedback. The unary reply can clear a rejection or report acceptance; use the committed feed to advance HP. This avoids applying damage once from the reply and again from the stream.
3. Apply events for the current battle in sequence. Ignore already covered sequences. On a gap, recover before applying later changes. On a lost response, reload the authoritative state and return control to the player. On route exit, cancel the subscription, input listeners and animation loop so an old view cannot consume new input.

For example, a view initialized at sequence 19 receives exchange 20 twice. The first copy advances the view and animates the exchange once. The second has no visual effect. Refreshing from a snapshot covering 20 restores HP without animation. This behavior can be verified with a Vue store test and a fake transport, while a separate server-side concurrency test checks that only one exchange was committed. [Vuex store](../../src/RPG_GAME.UI/src/vuex.js) · [Canvas component](../../src/RPG_GAME.UI/src/components/Battles/BattleComponent.vue) · [Session and transport contract](../architecture/session-and-transport.md)
