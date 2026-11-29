# Pattern catalog

**Status: Draft.** The first table applies to the agreed base release. Type shapes are proposals. The second table identifies the gameplay trigger for each later pattern. [Ownership map](../architecture/context-map.md) · [Code walkthrough](README.md)

## Base release

For implementation examples see the [combat recipes](combat-examples.md) and [world and economy recipes](world-examples.md). The latter also covers Party and Plan versus Execution as exploratory models.

| Pattern | How to shape the code | First check |
|---|---|---|
| Product / Catalog and snapshot | Resolve hero, map, skill and NPC definitions at encounter start. Capture an immutable revision or effective values. Keep working HP in Battle. | Editing mob HP affects the next encounter. Remaining NPCs retain their starting stats. |
| Rules / Policy | Give outcome calculations typed inputs for level, pinned parameters, encounter state and authoritative time. Return eligibility with a reason or a calculated effect. Apply this to cooldowns, timing margins, skill unlocks and XP penalties. | A level-up unlocks its skill against the next mob. A skill on cooldown produces no exchange. |
| Accounting / movement history | Record ordered effects with actor, target, action, exchange ID and signed change. Aggregate movements per actor and unit. Record the actual XP adjustment at settlement. | A hero starting at 30 HP who takes 5 damage ends at 25. The summary reconciles with committed state. |
| Availability / exclusive control | Associate a holder, expiry and control revision with the encounter. Check eligibility on explicit takeover and check the holder again when committing an action. | A delayed command from an expired session cannot hit the NPC. |
| Aggregate and application handler | Put exchange calculation in the battle model. Return effects to an application handler that coordinates persistence. Supply time as an input. | A lethal hit produces one kill and no counterattack. |
| Command identity and optimistic concurrency | Persist a command's result with its conditional state change. Distinct commands compete for the current version. Return the saved result for a duplicate. | Two distinct attacks in one cooldown window commit one exchange. Retrying its ID leaves HP unchanged. |
| Snapshot, projection and ordered feed | Store a per-battle sequence. Return the sequence covered by the snapshot. Stream later committed changes, using wake-up notifications and periodic catch-up. | Refresh restores current HP and remaining cooldown without replaying animations. |
| Unit of work | Commit the terminal Battle outcome, Player progression and history together. Publish the change after commit. | A failed settlement leaves profile, battle and history consistent. |

For the first slice, follow the existing manager's writes before extracting the exchange operation. Core can express the domain calculation, Application coordinates commands, Infrastructure handles gRPC and MongoDB, and Vue presents the outcome. Several patterns can live in one operation.

## Follow-ups

| Pattern | When it earns its place | Model sketch and decision still needed |
|---|---|---|
| Progression policy for repeated losses | Warnings and downgrade after repeated defeats at zero XP | Track streak and warning state. Set thresholds and reset conditions. Respect the level-1 floor and level-up exception. |
| Inventory and quantity | First persistent item | Holding has owner, item definition, instance ID or stack key, and quantity. A potion links consumption and healing to one command. |
| Shared availability | Two players can claim one drop | Drop has identity, eligible claimants and claim state. Decide who qualifies and commit a successful claim with inventory credit. |
| Reservation | A claim or purchase has separate confirmation | Store holder, expiry and confirmation. Decide the winner when expiry and confirmation race. |
| Transfer ledger | Items or currency move between owners | Record source, destination, unit, quantity, reason and transaction ID. Correlate a sale's payment and item transfer. |
| Pricing | Shop or market offers | A quote captures item, currency, amount and applicable adjustments. Decide validity and whether stock is reserved. |
| Ordering | Purchase requires acceptance and fulfillment | An order records lines and lifecycle. Define the point at which fulfillment transfers ownership. Battle message ordering already uses a per-battle sequence. |
| Graph | Skills have prerequisites, exclusions or follow-up moves | Catalog defines typed edges between skills. Rules evaluates the current actor's eligible moves. Decide what makes a definition invalid. |
| Simulation | Tutorial previews possible actions | Run the same rules on a copied snapshot with controlled time and randomness. Choose a preview horizon. Simulated effects stay outside durable history. |
| Difficulty-specific input arbitration | A mode assists or penalizes rapid input | Introduce a grouping window and action ranking only after their gameplay meaning is agreed. The basic release uses first successful commit. |

The harness and exact policy formulas remain open. Shared-world or co-op mechanics require their own ownership scenarios. [Workshop decisions](../reports/2026-11-29_10-35-50_part-03-product-and-architecture-workshop.md)
