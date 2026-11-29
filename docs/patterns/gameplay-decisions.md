# What the patterns buy us in play

**Status: Draft.** Start with a question a player or designer might ask. The names below describe useful distinctions in the game. Several of them can belong to the same battle model. [Agreed mechanics and release scope](../reports/2026-11-29_10-35-50_part-03-product-and-architecture-workshop.md)

## Follow one fight

A level-1 hero enters a map with two wolves. Defeating the first brings the hero to level 2 and unlocks a skill. The hero uses it against the second wolf and eventually loses. These questions describe the same encounter from different perspectives.

| Question | Domain decision | What the player or designer gains |
|---|---|---|
| **A designer increased wolf HP while I was fighting. How much HP does my second wolf have?** | **Product and Catalog.** A wolf definition describes a kind of enemy. Each wolf in this battle has its own health. Battle uses the values resolved for the map when the hero entered. | The designer can rebalance future fights. The player can learn from the first wolf and rely on that knowledge against the second. |
| **Why can I use my new skill here? Why is it greyed out again after one hit?** | **Rules.** The character has a repertoire. Reaching the required level grants eligibility immediately. The common attack interval and the skill's own cooldown determine readiness for the next use. | The level-up gives the player a new choice during this run. The designer can tune pacing separately from the level at which that choice becomes available. |
| **The wolf had 5 HP and my attack dealt up to 12. What counts toward my damage summary?** | **Quantity and Accounting.** Actual HP lost is 5. Attribute that movement to the hero, target and action. Each actor's starting HP plus signed movements must reconcile with its final HP, including any healing. | The summary agrees with the health bar. A balance designer can distinguish the skill's nominal power from the damage it actually contributed. |
| **I lost the fight. What did killing the first wolf earn me?** | **Progression policy and settlement.** The earned level and its skill survive defeat. The penalty reduces progress on the new level down to a floor of zero. Without an advance, defeat deducts from the XP brought into the fight. | The first kill can yield lasting progress even on a losing run. A player can understand the XP line in the summary using the outcome and whether they leveled up. |
| **I refreshed after clicking. Did I hit the wolf once or twice?** | **Command identity and committed history.** One accepted intent produces one exchange. Restore current HP, cooldown and sequence. Distinct inputs competing for the same attack opportunity are resolved by the first eligible commit. | A network failure cannot grant another strike. The player returns to the result and chooses their next move without replaying inputs. |
| **Can another tab act while I am trying to return?** | **Availability.** One session holds control over one encounter. Losing the stream starts a configurable reservation for that session. After it expires the owner can explicitly take over a still-resumable fight. | A temporary disconnect leaves a way back. The character has one controller and one coherent action history. |

### What the designer should decide before tuning a number

Suppose a wolf has a bite and a howl. “Howl 30%” could mean 30% of **all counters**, or a 30% chance **after howl is selected**. Those meanings produce different fights as soon as the wolf gains another skill. The current selector picks a candidate and then tests its probability. Write down the intended meaning before balancing wolves or exposing that setting in an editor. Product describes the available actions, Rules selects among them, and history records the action that occurred. The exact future probability policy is open. [NPC action selection](../../src/RPG_GAME.Application/Managers/EnemyAttackManager.cs)

## When future mechanics earn their patterns

These scenarios are candidates beyond the base release. The open question in each row determines whether the added model pays for itself.

| Possible mechanic | What the pattern gives the game | Product question to answer first |
|---|---|---|
| Use the last potion during a fight | **Inventory** says who holds how many. **Accounting** explains where one unit went. Link consumption and healing so a retry produces a single use. | If the fight is later cancelled, does the spent potion stay spent? |
| Two players reach one sword | **Shared availability** can award one eligible claimant exclusive ownership. **Reservation** adds value if the winner needs a second step to confirm. | Is loot personal or shared? Is a successful pickup final, or can a held drop expire? |
| Buy an item from a merchant | **Pricing** explains the amount offered. **Ordering** tracks acceptance and fulfillment if payment and delivery happen separately. | Is this an immediate exchange at a fixed price, or can a quote expire before delivery? |
| Sell an item from a guild vault | **Party** gives authority a scope. Being a quartermaster for one guild can permit selling that guild's items. | Who owns the item and whose permission must still be valid at acceptance? |
| Learn a skill with several prerequisites | A **graph** expresses paths and dependencies shared by multiple skills. Rules evaluates the character's learned skills against the chosen path. | Does a skill require both predecessors or either one? A single level threshold already fits the existing policy. |
| Preview the next two moves in a tutorial | **Simulation** uses the encounter rules on a copy of the state. It can demonstrate why an action helps while leaving HP, XP and cooldowns intact. | Is the preview an exact outcome or one possible outcome when an NPC has random actions? |
| Complete a quest to defeat three wolves | **Plan versus execution** keeps the objective and observed kills distinct. Count committed, qualifying kills once, even after reconnect. | Does a kill in an ultimately lost encounter count toward the quest? |

For a new mechanic, start by naming the decision, the actor who owns it and the example that would expose a mistake. Then choose the smallest pattern that can explain the outcome. Use the [worked recipes](README.md) for code shapes and the [context map](../architecture/context-map.md) for write ownership.
