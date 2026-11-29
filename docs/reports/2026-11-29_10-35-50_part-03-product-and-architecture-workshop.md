# Part 3 — Product and architecture workshop

**Status:** Final workshop record
**Started:** 2026-11-29 10:35:50 (Europe/Warsaw)  
**Source baseline:** `858363faf44d32932df4ce36ee6f1a285c515fd1`. Static review. Runtime behavior was not exercised.

This report records the workshop decisions and the remaining implementation questions. The workshop is complete; open items below are follow-up decisions, not blockers to this record.

## Current game

| State | Player path and evidence |
|---|---|
| Wired in source | Register or sign in, create a player profile by choosing a hero, open Game, and choose a map. The fight entry requires a player profile and an available map. [Routes](../../src/RPG_GAME.UI/src/router.js), [profile](../../src/RPG_GAME.UI/src/pages/Profiles/ProfilePage.vue), [fight selection](../../src/RPG_GAME.UI/src/pages/Fights/StartFightPage.vue). |
| Wired in source | `PrepareBattle` prepares a map encounter and stores the response in Vuex. The battle screen calls `StartBattle` and `GetBattleState` and uses the Vuex map to render the Canvas fight. An attack invokes `AddBattleEvent`. The server resolves combat, records the event and battle changes in separate writes, and updates durable player progression on victory. The browser applies the response to the local fight and displays victory or defeat. [Battle screen](../../src/RPG_GAME.UI/src/pages/Battles/BattleStartPage.vue), [browser battle service](../../src/RPG_GAME.UI/src/services/BattleService.js), [battle rules](../../src/RPG_GAME.Application/Managers/BattleManager.cs), [persistence path](../../src/RPG_GAME.Application/Commands/Battles/Handlers/AddBattleEventHandler.cs). |
| Partial | Game queries in-progress battles and enables Resume when one exists. The resume page is a placeholder, and refreshing the battle route loses the in-memory map payload. Battle events are persisted and the history screen is a placeholder. `CompleteBattle` exists on the server without a wired browser call. [Game menu](../../src/RPG_GAME.UI/src/pages/Battles/BattlePage.vue), [resume](../../src/RPG_GAME.UI/src/pages/Battles/BattleResumePage.vue), [history](../../src/RPG_GAME.UI/src/pages/Battles/BattleHistoryPage.vue), [RPC contract](../../src/RPG_GAME.Infrastructure/Grpc/Protos/battle.proto). |
| Proposed | Shared play, loot claims, persistent inventory and item movements, pricing, and a committed server event feed are design candidates. The current battle path models one player against map enemies. The battle RPC contract currently uses unary calls. |

## Agreed constraints and rationale

- The workshop determines mechanics and release scope before committing to module boundaries. Boundaries must be justified by agreed player scenarios.
- The user's browser transport starting point is unary gRPC-Web commands with a server stream of committed events. Evaluate browser-to-server streaming separately if a specific mechanic needs it. A snapshot and stream cursor are recovery proposals from Part 1.
- A server event stream is required for the first release. The browser subscribes once and receives battle updates, including the inactivity prompt and final interruption without polling. The official gRPC-Web JavaScript client supports server streaming in `grpcwebtext` mode.
- The stream reads committed battle changes from durable storage in per-battle sequence order. Notifications can wake the stream promptly, and a periodic server-side catch-up check recovers lost notifications. Return the covered sequence with a fresh snapshot so live delivery can continue after it without a gap or duplicate application.
- The workshop may compare local reference projects when an agreed gameplay problem calls for a pattern.
- The existing entry flow matches the intended experience: sign in, choose a hero and map, fight an NPC, and see the result.
- Allow resume for player-versus-NPC combat. The user considered dropping resume and chose to keep it for NPC encounters. For any future player-versus-player combat, resume is disallowed. NPC reconnect and offline interruption behavior is specified in this report; any future PvP disconnect outcome remains open.
- Use the accounting archetype as a lens for combat history so players or operators can trace how an outcome arose. The required history queries and data granularity remain open.
- Prioritize responsive combat. Map traversal is outside the current design focus. The proposed graph represents player and NPC abilities and their restrictions, such as prerequisites or follow-up actions.
- For the first release, the NPC waits for the player and responds within the same exchange if it survives. Record individual effects in order and commit the exchange as a unit.
- During an active connection, 30 seconds without an accepted action starts the awaiting-continuation prompt; an attack in the following 15 seconds confirms continuation, resolves the exchange, and resets inactivity in one transition. A mandatory Continue button is not required. If this ordinary prompt expires, interrupt the encounter with no XP award or post-battle healing or fractional HP adjustment. Resume behavior after a detected disconnect follows the separate session policy below.
- Refreshing or reopening an encounter preserves its inactivity deadline. For example, reopening at second 40 leaves about five seconds to act. A player can start a new encounter after interruption. Revisit special handling of internet connection problems later.
- The ordinary inactivity delay and continuation window are separately configurable in server-side Rules. Their initial values are 30 seconds and 15 seconds. They follow the timing configuration pinned at battle start.
- Allow a small latency tolerance at the end of the inactivity window. This revises the strict 45-second cutoff proposal. The tolerance percentage, its base and any cap are open. Proposal: derive a bounded grace period from the 15-second continuation window and measure receipt with the server clock. Final interruption occurs after grace expires, so an accepted attack never reopens a finalized encounter. Client timestamps alone cannot establish when an attack was sent.
- The latency tolerance is always configurable in server-side Rules. This applies both to a common tolerance and to any future connection-adjusted policy. The value, units and policy scope are open. The previously discussed 300 ms is an example.
- Timing tolerances may differ by action. Each battle pins its timing rules at start and keeps them through resume. Configuration changes apply to new battles. Persist the effective settings or a reference to an immutable rules revision. The mapping from actions to tolerances and the expiry behavior when tolerances differ remain open.
- Pin combat-relevant catalog definitions at battle start, including skill damage and NPC stat definitions. Catalog value changes apply only to new battles. Any in-battle recalculation uses the pinned definitions.
- Use one reusable timing-tolerance mechanism in Rules, configured by category. Each timed rule that uses it selects its category on the server. Categories may have different margins. Keep the rule-specific semantics explicit, including which deadline is checked and whether tolerance can extend it. In particular, an interruption grace period must not implicitly allow an attack before its cooldown expires.
- On interruption, retain the HP and XP from before the encounter. Keep existing combat behavior as the baseline for normal fights, including the victory stat recalculation and its HP reset. This supersedes the earlier direction to carry remaining HP after victory. The earlier preference for full HP after defeat is consistent with the standard full-HP profile path. Confirm whether defeat should explicitly restore full HP if a future mechanic allows a battle to start with partial HP.
- Add a defeat XP penalty so the next level takes longer to reach. The working interpretation is that ordinary penalties stop at zero progress for the current level. If repeated defeats at zero are classified as deliberate, warn the player and downgrade their level if the behavior continues. The user wants a heuristic. The penalty formula, qualifying signals, warning threshold, downgrade threshold, counter reset, and effects on XP, stats, and unlocked abilities remain open.
- Keep an action history. A proposed progression record links defeat penalties, warnings, and downgrades to the relevant battles and the rule that triggered them.
- Level 1 is the minimum. At level 1, a downgrade penalty leaves the player at level 1 with zero XP progress. This is interpreted as a penalty floor so the player can still earn XP and advance normally. The user expects recovery after a downgrade because NPCs scale to the player's level. A new encounter should use the player's post-downgrade level.

### Current HP handling

- A new battle loads the persisted player into its in-action state. The first strike uses that hero's HP. Subsequent strikes in the same encounter load its combat state by battle ID. The regular attack path persists the player profile on victory only, after recalculating hero stats. On defeat the next encounter therefore starts from the previously persisted profile. [Start handler](../../src/RPG_GAME.Application/Commands/Battles/Handlers/StartBattleHandler.cs), [combat manager](../../src/RPG_GAME.Application/Managers/BattleManager.cs), [attack handler](../../src/RPG_GAME.Application/Commands/Battles/Handlers/AddBattleEventHandler.cs).
- `Battle.EndBattle` returns the preparation snapshot for non-wins. The explicit completion handler can persist that returned player through the manager, but the Vue flow does not call that endpoint. The new inactivity deadline and interruption policy are workshop decisions.

### Current player skills

- A hero has a variable list of assigned skills. Each assignment has an ID, name and attack value. The battle manager resolves base attack or a skill by name. The skill model and command path have no per-skill cooldown. Level recalculation can change skill damage. [Assignment](../../src/RPG_GAME.Core/Entities/Players/SkillHeroAssign.cs), [battle rules](../../src/RPG_GAME.Application/Managers/BattleManager.cs).
- Vue maps all skill names into an array but only handles Enter for the base attack and key 1 for a skill. Key 1 indexes the array at 1, so it selects the second entry and does nothing when only one skill is assigned. The animation temporarily locks input and normally resets after a one-second delay once the animation reaches its last frame. This delay is client-side presentation timing. [Skill list mapping](../../src/RPG_GAME.UI/src/services/HeroService.js), [input and animation](../../src/RPG_GAME.UI/src/services/HeroStateService.js).

### Progression policy scope

- Active losses at zero XP count toward the warning and downgrade policy. This supersedes the earlier working requirement to classify a loss as deliberate before counting it. Preserve observable action history so the policy can use more signals later. Keep the policy in Rules and defer its heuristic, thresholds and implementation while defining the first architectural slice.

## First playable release

- Show a short player-facing summary after the encounter closes: outcome, damage dealt and received, and XP change. For cancellation or interruption, also show the reason. Record compact combat effects from the first exchange. A live history view and detailed history presentation are outside the base release.
- If the player selects Take control and the encounter has already ended, show its standard post-battle summary. A timed-out encounter displays the interruption reason.

- When a character has a resumable battle and the player selects another map, Vue asks whether to cancel the existing battle and start a new one. Declining preserves the existing battle. On confirmation, the server commits cancellation before attempting to start the new encounter and maintains one open encounter per character. A failed start leaves the old battle cancelled. This supersedes the proposed all-or-nothing replacement because confirmed cancellation is final. Manual cancellation resets HP and records a Cancelled outcome. No XP change is the working interpretation. The exact reset baseline if partial profile HP becomes possible is open. Idle interruption retains its previously agreed settlement.

- Ship Polish and English in the base release. After takeover, a superseded tab shows a localized loss-of-control message and current session status instead of stale battle HP. gRPC returns stable status and reason codes with structured data; Vue renders the translated player-facing messages. Use English by default and as the fallback. Store the player's explicit choice in a browser cookie and reuse it on later visits. This supersedes the proposal to detect the browser language on first visit.

- Calculate NPC combat stats using the player's level at encounter start and keep those stats for all NPCs in that encounter. An in-encounter level-up immediately unlocks eligible skills without rescaling the remaining NPCs. New encounters scale to the player's then-current level. This deliberately differs from the current manager's in-encounter recalculation path.

### Delivery plan

The user approved these four delivery stages for the base release:

1. Base attack, NPC counterattack, atomic exchange and cooldown persistence, committed gRPC-Web stream, and refresh recovery.
2. Inactivity prompts, interruption, reconnect and control takeover after session expiry.
3. Victory and defeat settlement, including the XP penalty and atomic persistence of outcome, XP change and history.
4. Level-gated skills and their individual cooldowns on top of the common action interval.

- Prioritize stabilizing the combat engine. Defer items and inventory to a separate follow-up. A potion is a candidate for the first item interaction because its consumption changes both inventory quantity and battle HP.

- After the initial exchange-and-resume slice, ship victory and defeat settlement, including an XP penalty on defeat and a history entry showing the deduction. The exact XP penalty formula remains open. The next planned follow-up is the full repeat-loss rule, including warnings, level downgrades with a level-1 floor, and stat recalculation. Thresholds and streak reset behavior remain open.

- Start with the base attack available. Heroes have skills that become usable at a higher level. A level gained after defeating an NPC unlocks eligible skills immediately against the next NPC in the same encounter, using the catalog revision pinned at battle start. Exact unlock levels remain open.
- Keep a level earned during the encounter in the durable player profile even if the encounter ends in defeat. The user chose this to reward progress and maintain motivation. For a defeat after a level-up, subtract the ordinary penalty from progress toward the next level, floored at zero. Persist the level with the terminal outcome, XP settlement, and history in the same transaction.
- A defeat in which the hero leveled up is exempt from level downgrade. A defeat without a level-up can contribute to the later downgrade policy when repeated losses at zero XP meet the heuristic. The level-1 floor still applies. The XP penalty ships in the base release. Warnings and downgrades remain a planned follow-up.
- On defeat without a level-up, discard XP earned during the encounter and subtract the ordinary penalty from XP progress at encounter start, floored at zero. For example, 20 starting XP minus an 8 XP penalty leaves 12 XP regardless of provisional XP earned in the encounter.
- The defeat XP penalty is a configurable Rules policy. Choose the formula during implementation. Candidates include a fixed amount, a percentage, or a fixed amount up to a level threshold followed by a percentage. Scenario values illustrate settlement and do not set production defaults.
- Identify a skill in commands by its stable GUID. Vue owns input and presentation. The server owns eligibility and cooldown enforcement so a second client or a direct request cannot bypass the rules.
- Enforce both a shared minimum interval between attacks, including the base attack, and a separate cooldown for each skill. An accepted skill attack uses both. Vue reflects the action pacing in animation and shows readiness. The server checks cooldowns against its clock and commits the exchange and updated readiness together, so concurrent commands cannot bypass the interval. Durations remain open.
- Cooldowns keep elapsing while the browser is closed, provided the encounter is still resumable. Persist server-side readiness deadlines and return remaining durations evaluated by the server. Vue drives the countdown with a monotonic elapsed-time source and owns the latency adjustment for display. On reconnect, refresh the displayed durations from authoritative state. The precise latency correction is open. Client time never determines acceptance.
- Proposal: Catalog owns the skill definition, including its unlock requirement and cooldown duration where applicable. Rules evaluates the hero's level and readiness. Battle owns the active cooldown state, restores it on resume, and records accepted actions. The inactivity deadline and action cooldown are separate rules.

The initial focus is the existing player-versus-NPC path, one attack, and resume. Treat a private encounter as the working assumption until shared mechanics are clarified. Inventory is expected in the product, with its release timing open. Progression exists in the current path, with future XP and level rules open.

## Agreed architecture direction and later candidates

- Agreed first vertical slice: Vue submits a base attack via unary gRPC-Web. The server resolves the attack and counterattack, atomically saves the exchange and cooldown, and streams the committed result to Vue. Refresh restores the same combat HP and server-calculated remaining cooldown. Terminal settlement and profile XP changes are follow-up slices.
- For concurrent distinct attack commands from the controlling session, the first eligible command to commit atomically wins. Basic attacks and skills have equal priority. This avoids introducing a separate per-battle arrival queue. Receipt order is not guaranteed. A competing attack or skill cannot replace the accepted action or bypass the common cooldown. A duplicate command ID still returns the original outcome.
- Reject input during cooldown immediately, with no buffering for a later attack. Returning the remaining cooldown is the proposed UI contract.
- Later Rules candidate: difficulty modes may arbitrate a burst of distinct eligible inputs, choosing a stronger action to assist a player or a weaker action in hard mode. This would require defining the grouping window and ranking criteria. The first release uses first successful commit.
- Record compact, attributable combat effects so HP changes can be reconciled using the accounting archetype. Detailed calculation traces are outside the initial history scope to limit storage. Proposed minimal entries contain actor, target, action, and the actual signed HP change in exchange order, with starting and current HP in battle state. Save the effects with the state and cooldown in the same commit.
- Confirmed ownership: Battle owns in-encounter HP, cooldowns, and ordered exchange history. Player owns durable XP and level. At terminal settlement, use a short MongoDB transaction to commit the battle outcome, durable XP change, and associated history entry atomically before publishing the result. Keep the transaction limited to indexed reads and writes required by settlement, with streaming and external calls outside it. Verify transaction support in the target topology and test contention across independent battles. The current attack handler performs separate writes.
- If Vue loses both the attack response and its streamed update, reconnect by loading an authoritative snapshot and restoring the subscription. Show current HP and cooldown immediately after synchronization. Skip animations for missed exchanges. Vue does not automatically replay the attack. If it committed, the snapshot includes its effects. If it never committed, the player can choose to attack again. A command ID still protects against applying a duplicate command.
- A battle can be open in exactly one browser tab at a time. Only its authorized session may open the battle view, read its live snapshot and stream, or submit attacks. A secondary tab can read control status and show the takeover affordance. The server allows takeover after it determines that the prior session has expired, superseding immediate takeover. After acquiring control, the new tab opens the battle with a fresh snapshot. Takeover preserves inactivity and cooldown deadlines. The server rejects stale requests from the expired session. A control revision is a proposed implementation detail.
- Proposal: keep encounter HP and pending XP separate from the durable profile until completion. Record ordered combat effects, XP changes and their reasons, and the interruption reason. Commit terminal result and its profile changes together. Let the server own the inactivity deadline and serialize confirmation or attack with expiry.
- Catalog defines hero, NPC and attack types. Rules determine valid targets, effects, and progression. Availability can represent a time-sensitive or contended opportunity to act when mechanics require it. For a single NPC fight, target legality can start as a combat rule.
- Inventory owns item holdings when the first item mechanic appears. Correlate item movements and combat effects when one action changes both. Pricing and ordering in the commercial sense become relevant when a purchase or another multistep fulfillment flow appears. Battle action order is an independent concern and can use a per-battle sequence.
- Later ideas: use a graph for ability relationships once multiple abilities and restrictions justify it. Keep ability definitions in the catalog and live eligibility in combat rules. A tutorial could simulate possible actions from a battle snapshot. Introduce a simulation time step only if time affects decisions, such as cooldowns or timed effects.

## Open questions and implementation follow-ups

The controlling session has a short, configurable reconnect window after the server detects stream loss. During that window the same session can recover control, and another session must wait. After expiry, a second tab acquires control only after the player explicitly selects Take control and the server confirms that the battle is still resumable. Expiry alone does not open the battle in the second tab. The server records stream loss, successful reconnect, expiry, and takeover as session lifecycle events. Stream loss alone does not end the battle. While the session is considered inactive, a separate offline limit of up to five minutes governs interruption and takes precedence over the ordinary 30-second inactivity plus 15-second prompt. If the player is recognized as returned before the offline limit expires, the battle enters the post-reconnect prompt described below. The short reservation for control and the offline limit serve separate purposes. Start and reset semantics for the offline timer remain open. Interruption, whether caused by the ordinary prompt or offline limit, awards no XP and performs no post-battle HP adjustment.

Use timing on both sides. Backend checks, transitions, and command acceptance use an authoritative clock. Vue uses server-reported durations and a local monotonic clock for responsive countdowns, and resynchronizes through `WatchBattle`, snapshots, or the proposed read-only `CheckSession`. Neither reading nor subscribing counts as an accepted attack. For multiple backend instances, choose how to ensure consistent deadline decisions despite clock skew. A single authoritative time source for the conditional write is a proposal.

The offline limit is configurable. Five minutes is the initial compromise. The server must recognize the player's return before that deadline. At expiry without a recognized return it interrupts the battle, and a later return cannot reopen it. A recognized return before expiry transitions to a fresh 30-second resume window, even when that window extends beyond the original offline deadline. For example, return at 4:50 gives the player until 5:20 to resume. This supersedes the proposal to cap the window at the remaining offline time.

An accepted attack during the post-reconnect prompt confirms resumption, resolves the exchange, and restarts the ordinary inactivity timer, as it does during the ordinary inactivity prompt. No separate Resume command is required. Treat the post-reconnect prompt duration as a separate configurable setting with an initial value of 30 seconds, pending confirmation if configuration granularity needs to differ.

Tentative edge-case policy: if the connection drops again during the post-reconnect prompt, preserve the existing absolute resume deadline. Example: a second disconnect after 10 seconds leaves 20 seconds on the original 30-second window. Revisit if playtesting shows this is too strict.

1. Confirm the cancellation race behavior: if the encounter settles before cancellation is accepted, preserve and show its result and XP, then let the player explicitly start the selected map.
2. Choose the configured defeat penalty formula, including any level threshold and percentage base and rounding. Settlement balances are agreed.
3. Confirm repeated-disconnect behavior, the offline timer anchor, and detection of silent disconnects.
4. Confirm the initial timing-tolerance category, calculation and boundary, and which accepted operations reset inactivity. Decide whether prompt and interruption transitions use scheduled work or timestamp-derived state plus timely stream delivery.
5. Clarify whether any system outside the initial NPC encounter is shared with other players.
6. Define remaining progression rules, inventory timing, required combat and movement history, write invariants, and acceptance scenarios for later slices.
7. For the follow-up repeat-loss policy, define warning and downgrade thresholds, reset behavior, and any additional behavioral inputs.

## Acceptance scenarios for the agreed progression behavior

```gherkin
Feature: Persist and resume a player-versus-NPC exchange

  Scenario: A refresh restores the committed exchange
    Given the controlling session has an active battle ready for a base attack
    And the NPC will survive the attack and counter
    When the player submits a base attack through unary gRPC-Web
    Then the server commits both HP changes and the common cooldown together
    And Vue receives the committed exchange through the battle stream
    When the player refreshes before the cooldown expires
    Then Vue shows the committed HP of both combatants and the remaining server cooldown
    And Vue does not replay the previous attack or its animation

  Scenario: A level-up unlocks a skill during the same encounter
    Given the next level unlocks a skill in the encounter's pinned catalog revision
    And at least one NPC will remain after the current NPC is defeated
    When defeating the current NPC raises the hero to that level
    Then the server allows the skill against the next NPC when the action cooldown permits
    And the next NPC retains the stats set at encounter start

  Scenario: Defeat preserves a level earned during the encounter
    Given the hero entered the encounter at level 1
    And defeating an NPC raised the hero to level 2
    And the hero earned 20 XP toward level 3
    And the configured defeat penalty for this scenario is 8 XP
    When the hero loses to a later NPC
    Then settlement records the defeat and its XP effect
    And the player's durable level is 2
    And the player has 12 XP toward level 3

  Scenario: Defeat without a level-up deducts XP from starting progress
    Given the hero entered the encounter with 20 XP toward the next level
    And the hero earned provisional XP without leveling up
    And the configured defeat penalty for this scenario is 8 XP
    When the hero loses the encounter
    Then the player's durable XP progress is 12 XP
    And the history records an 8 XP defeat penalty

  Scenario: A recognized return starts a fresh resume prompt
    Given the controlling session has disconnected
    And the battle's five-minute offline limit has not expired
    When the server recognizes that session's return
    Then the battle remains resumable for a fresh 30-second prompt
    And an accepted attack during the prompt confirms resumption and resolves the exchange
    And the ordinary inactivity timer restarts

  Scenario: Offline expiry interrupts the battle
    Given the controlling session is inactive
    When the five-minute offline limit expires without a recognized return
    Then the server closes the battle as interrupted
    And no XP or post-battle HP adjustment is applied
    And a later return cannot reopen the battle

  Scenario: Takeover requires an explicit request after session expiry
    Given another tab owns the battle control session
    And that session's reconnect reservation has expired
    When the player selects Take control
    And the server confirms that the battle is still resumable
    Then the new tab receives control and a fresh authoritative snapshot
    And the inactivity and cooldown deadlines are preserved
    And requests from the old session are rejected

  Scenario: Natural settlement wins a cancellation race
    Given the player confirmed cancellation to start a different map
    And the current encounter settles before cancellation is accepted
    When the server processes the cancellation request
    Then it preserves and displays the settled outcome and XP
    And it does not automatically start the selected map
    And the player may explicitly start that map afterward
```

## Background reports

- [Part 1 — Battle transport and persistence audit](2026-11-29_02-41-41_part-01-battle-transport-audit.md)
- [Part 2 — Domain archetypes](2026-11-29_02-49-51_part-02-domain-archetypes.md)
- [Architecture documentation index](../architecture/README.md)
