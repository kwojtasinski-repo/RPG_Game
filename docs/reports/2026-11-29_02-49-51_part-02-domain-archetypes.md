# Part 2 — Domain archetypes for characters, loot, and the economy

Recorded at **2026-11-29 02:49:51 +01:00 (Europe/Warsaw)**. This report follows [Part 1 — Battle transport and persistence audit](2026-11-29_02-41-41_part-01-battle-transport-audit.md). It compares the current RPG code with local examples from ArchetypesCourse and AISoftwareEngineer-RobotDispatcher. New loot, inventory, pricing, and ledger behavior below is proposed design. This was a source review with no implementation or runtime tests.

## Recommended boundaries

| Archetype | Domain question | RPG example | When to introduce it |
|---|---|---|---|
| Product / Catalog | What is this thing? | A hero class, enemy archetype, skill, or potion definition has a stable ID and a gameplay revision. A player character and an item instance reference those definitions. | Now. RPG already has definitions and assignments. Define which stats are copied into a battle and which can change outside it. |
| Availability | Can this specific thing be claimed now? | There is one sword drop in a battle. Two eligible players can see it, and only one can claim it. | With shared loot. Model eligibility separately from whether the supply remains available. |
| Inventory | Who holds what, and in what quantity? | A player owns a unique sword and a stack of four potions. | With the first item interaction. Unique items have instance identity. Stackable items need a stack key and quantities in integer units. |
| Accounting | What moved, between which accounts, and why? | One sword moved from the battlefield to Alice. Two potions moved from Alice to a consumed-items account. | Add an append-only movement history with the first persistent transfer. Extend it to balanced currency postings once an economy needs reconciliation. |
| Rules | Under what conditions is an action valid and what does it do? | Loot eligibility, class restrictions, consumption limits, armor mitigation, or a quest modifier. | Start with typed, tested C# rules. Make values configurable and versioned where balancing or live tuning needs it. |
| Pricing | What is the quote and how was it calculated? | Sword base price 100 gold, faction discount 10 gold, final quote 90 gold. | When an NPC shop or trade exists. Start with fixed prices. Add price components when discounts or other adjustments appear. |

## What the reference repositories contribute

| Source | Design to carry over | How it applies to RPG |
|---|---|---|
| ArchetypesCourse `product`, `CatalogEntry` and `ProductType` | Keep catalog identity and reusable definitions explicit. | Build around the RPG's existing `Hero` / `HeroAssign` and `Enemy` / `EnemyAssign` split. Save the effective revision or relevant values used by active battles and replays. The RPG battle manager still loads live hero and enemy definitions at runtime, so review those lookups when defining the version policy. |
| ArchetypesCourse `inventory`, `InventoryEntry` and `ReservationFacade` | A reservation has its own lifecycle and purpose when allocation takes time. | Pick up ordinary loot in one operation. Add a timed hold when a flow introduces a second step, such as confirming a trade or completing checkout. Define how expiry races against confirmation. |
| ArchetypesCourse `accounting`, `Entry` | Credit/debit entries share a transaction ID and record effective and occurrence times. | Start with a movement represented as source, destination, quantity, actor, reason, and correlation ID. Item units and gold use separate units of account. Add formal postings for gold when transfers, fees, sources, and sinks need reconciliation. |
| ArchetypesCourse `pricing` tests and `rules` examples | Calculation breakdowns and composable conditions can be tested directly. | When a price has several components, return the applied components and final amount. When several tunable combat modifiers combine, give them a defined order and test that order. |
| RobotDispatcher `ResourceAvailability.Grant` and `IsFree` | One domain operation owns the invariant for a resource. The repo also tests concurrent operations. | Put the exclusive claim rule behind one operation and enforce it in persistence. A permanent item pickup has no time window. RobotDispatcher's interval and lock lifecycle become relevant only for actual time-based holds. |
| RobotDispatcher ADR 0009 | Versionable behavior can be expressed as data, with deterministic outcomes under seeded randomness. Exact rules still govern locks and concurrency. | Start with explicit policies such as eligibility, then configure frequently tuned combat effects. Make repeatable simulations possible by injecting randomness. Keep ownership and nonnegative quantities enforced as exact invariants. |

Current RPG source references include [HeroAssign](../../src/RPG_GAME.Core/Entities/Players/HeroAssign.cs), [EnemyAssign](../../src/RPG_GAME.Core/Entities/Maps/EnemyAssign.cs), [BattleManager](../../src/RPG_GAME.Application/Managers/BattleManager.cs), and [BattleEvent](../../src/RPG_GAME.Core/Entities/Battles/BattleEvent.cs). The external references were reviewed locally at `C:/Projekty/ArchetypesCourse` and `C:/Projekty/AISoftwareEngineer-RobotDispatcher`. Key relative reference paths within those workspaces are `product/src/main/java/com/softwarearchetypes/product/CatalogEntry.java`, `inventory/src/main/java/com/softwarearchetypes/inventory/reservation/ReservationFacade.java`, `accounting/src/main/java/com/softwarearchetypes/accounting/Entry.java`, `src/RobotDispatcher.Domain/Locks/ResourceAvailability.cs`, and `docs/adr/0009-configurable-simulation-rules.md`.

## Shared loot and durable history

Define “first” as **the first eligible claim successfully committed by the server**. Client timestamps and animation timing do not determine the winner. If game design later demands a server-side queue, specify how accepted commands are ordered and how ties are resolved. If loot is personal, grant each player their own entitlement and skip the shared race.

~~~text
[Vue A] -- ClaimLoot(drop X, command A) --+
                                         +--> [gRPC-Web unary]
[Vue B] -- ClaimLoot(drop X, command B) --+            |
                                                      v
                                      [identify actor and check eligibility]
                                                      |
                                                      v
                                     [conditional claim of available drop X]
                                                      |
                         +----------------------------+-------------------+
                         |                                                |
                    winner commits                                   drop taken
                         |                                                |
                         v                                                v
       [ownership + inventory + movement + command result]         [claim rejected]
                         |
                         v
             [gRPC-Web stream delivers committed change]
~~~

- **One atomic commit.** The drop transitions from available to claimed, the winner receives the item, and the movement and command result are persisted. If using separate MongoDB documents, use a transaction and a conditional update or equivalent constraint. A domain check by itself cannot arbitrate two competing requests. When the losing request retries, it should receive the appropriate business outcome for an already claimed drop.
- **Stable command identity.** A timeout after a successful commit can be retried with the same command ID and actor. Return the original result. Reject reuse of the same ID with a different payload. Keep the movement and client event correlated to the command and publish only committed changes.
- **Movement and visibility.** Capture an item instance or stack key, quantity, source, destination, actor, reason, timestamp, and command or battle reference. Use compensating movements for reversals. The battle UI can show eligible players that the drop is gone. A player's private inventory and full account history require their own authorization.
- **Versioned catalog.** A balance change to the sword definition should have an explicit effect on existing instances and active battles. A practical starting policy is to snapshot combat-relevant parameters at battle start while allowing safe display metadata such as a localized name to change independently.
- **Keep combat and item accounting distinct.** Record the opponent, damage, affected HP, and cause in the battle history. Record ownership and quantity movements in the inventory ledger. If a combat action consumes a potion, use the same command or battle reference to trace both. This lets you answer both who dealt damage and where the potion went.
- **gRPC-first transport.** Keep unary gRPC-Web for the claim and extend the Part 1 stream when loot belongs to the battle. Use an authorized inventory view when the player needs their own balances. Reuse the snapshot and sequence approach from Part 1 so reconnects recover state without duplicating grants. Keep the domain operations independent of the transport.

## When pricing becomes useful

For a purchase, save a quote with the item, currency, amount, applied adjustments, applicable rules or catalog revision, and expiry if the offer can change. On acceptance, check the quote and availability, then commit the payment and item transfer together. For example, the item costs 100 gold, a named faction discount reduces it by 10, and the buyer pays 90. If the shop is a game-generated source or sink, give the movement an explicit source or destination so balances and history can be reconciled. The first shared loot feature needs neither a priced offer nor a general-purpose rules engine.

## Implementation sequence

| Step | Deliverable | Verification |
|---|---|---|
| 1 | Reuse the battle command, snapshot, and stream foundation from Part 1. Document catalog definitions versus runtime instances. | Update a combat definition while a battle is in progress and verify the intended version policy. |
| 2 | Add one unique drop, atomic `ClaimLoot`, player inventory, and a movement record. | Run a race against the real database and simulate a timeout after commit. Verify one owner and one movement. |
| 3 | Add stacks, usage, transfer history and authorized inventory views. | Verify that quantities stay nonnegative and every transfer has matching source and destination data. |
| 4 | Introduce timed holds, configurable rule sets, and pricing as their gameplay requires them. | Cover hold expiry versus confirmation, rule revision reproducibility, and atomic purchase failure. |

~~~gherkin
Feature: Shared loot and player inventory

  Scenario: Two eligible players race for one item
    Given a battle has one unclaimed sword drop
    And both players are eligible to claim it
    When both players submit a claim concurrently
    Then exactly one claim succeeds
    And only the winning inventory contains the sword
    And one movement shows the transfer from the battle to the winner

  Scenario: A winning claim is retried after a timeout
    Given a claim committed but the client did not receive its response
    When the same player retries the same command
    Then the server returns the original result
    And no additional item or movement is recorded

  Scenario: A failed claim leaves inventory and history consistent
    Given an eligible player requests an unclaimed item
    When persistence fails before the claim commits
    Then the item remains unclaimed
    And no inventory credit or movement is visible

  Scenario: A player uses a potion during combat
    Given the player has three potions
    When the player uses one potion successfully
    Then the inventory contains two potions
    And the movement records consumption of one potion
    And the movement and the battle effect reference the same command

  Scenario: A definition changes during an active battle
    Given an active battle uses enemy definition revision 4
    When revision 5 changes that enemy's base health
    Then the existing battle keeps its recorded combat parameters
    And a new battle uses revision 5
~~~
