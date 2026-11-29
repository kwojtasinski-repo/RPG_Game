# Characters, world rules and progression

**Status: Draft.** The player's goal is to clear a map, develop a character across encounters and gain new choices in combat. A designer's goal is to tune that challenge without changing the terms of a fight already in progress. These two goals explain why the model distinguishes a character definition, a character owned by a player, and a combatant in one encounter.

## The same hero in three contexts

For a worked encounter connecting these contexts to concrete player and designer decisions, see [what the patterns buy us in play](../patterns/gameplay-decisions.md).

| Context and business question | Facts it owns | How those facts change |
|---|---|---|
| **Catalog and world configuration** — What can exist on this map? | Hero and NPC definitions, skill identities and effects, growth parameters, map roster, quantities and applicable balance settings. | A designer edits definitions for subsequent encounters. At preparation the application resolves a coherent set of values. |
| **Player progression** — What has this character achieved? | Character identity and owner, assigned hero, durable level, XP toward the next level, required XP, derived stats and skill entitlements. | The player chooses a hero. Progression applies the settled outcome of a fight. In the draft, level-granted skills may be derived from the assigned skill list and level. A separately learned skill would need a durable grant if introduced. |
| **Battle** — What can this actor do right now? | Starting profile, current hero HP, provisional level and XP, effective skill values, cooldown deadlines, remaining NPCs and each spawned opponent's combat state. | An accepted exchange changes HP and readiness. A kill can advance the encounter level and unlock a skill. The encounter settles once. |

**Rules** supply the decisions within those contexts. A skill definition says what the skill does. The character's assignment and level establish entitlement. The battle determines whether the entitled actor can use it against this target at this instant. **Session control** establishes who may issue the intent. It owns no character stats or XP.

Today's `Player` contains its owner, assigned hero, level, current XP and required XP. The assigned hero carries health, attack and a list of assigned skills. NPC skill definitions also carry attack probability and growth. Per-skill readiness, pinned balance settings and the ownership model above describe the target. [Player](../../src/RPG_GAME.Core/Entities/Players/Player.cs) · [Hero assignment](../../src/RPG_GAME.Core/Entities/Players/HeroAssign.cs) · [NPC skill](../../src/RPG_GAME.Core/Entities/Enemies/SkillEnemy.cs)

## Configurable constraints for heroes and NPCs

The following configuration shape is a proposal. A world ruleset supplies defaults. An actor definition can specialize a value where the mechanic calls for it. At preparation, validate references and ranges and persist effective values or immutable revisions. The source of every value must still be available after refresh.

| Designer's decision | Hero application | NPC application | When to evaluate |
|---|---|---|---|
| Which actions belong to this actor? | Base attack plus the hero's assigned skills, identified by GUID. | The NPC definition supplies its repertoire and selection parameters. | Resolve both repertoires at start. Check the hero's current encounter level at each use. |
| How strong is this actor? | Derive stats from the hero definition and level. Recalculate at an earned level-up. | Scale each map enemy from its definition and the player's **starting** level. | Pin growth definitions at start. A later hero level-up leaves the remaining NPC stats intact. |
| What limits action frequency? | The common interval applies to every accepted attack. Skills can add an individual cooldown. | In the base release a surviving NPC counters within the player's exchange. Independent NPC timers would be a new mechanic. | Store server readiness in Battle. Reject early inputs, including after refresh. |
| How fast does the character advance? | Award XP for a kill, evaluate thresholds and unlock eligible skills. Apply the defeat policy at settlement. | An NPC can supply a reward value. The recipient's progression rules determine its effect. | Use pinned reward and threshold settings for the encounter. Exact awards, thresholds and penalty formula remain tuning decisions. |

For example, a designer could configure a hero skill to unlock at level 2 and change an NPC skill's selection probability in the next world revision. A level-1 hero in the current fight can reach level 2 and use its newly eligible skill. The remaining NPCs keep the original selection settings. These are two independent changes: one to the actor's state and one to the world's definitions.

## From a defeated NPC to a durable outcome

```mermaid
flowchart LR
    Catalog[World and actor definitions] -->|Effective combat values| Battle
    Profile[Player profile] -->|Starting level and XP| Battle
    Battle -->|Kill and provisional XP| Unlock[Evaluate level and skills]
    Unlock -->|Eligible actions for next opponent| Battle
    Battle -->|Starting values plus earned progress and outcome| Settlement[Progression settlement]
    Settlement -->|Durable level and XP| Profile
    Settlement -->|Actual adjustment and reason| History[Encounter summary]
```

| Outcome | Business consequence |
|---|---|
| Victory | Settle earned progress, recalculate hero stats and reset HP according to the victory rule. |
| Defeat without a level-up | Discard provisional XP and deduct the configured penalty from starting progress, floored at zero. Starting at 20 XP with an 8 XP penalty leaves 12 XP. |
| Defeat after a level-up | Keep the earned level and unlock. Deduct the penalty from progress on the new level. With 20 XP toward the following level and an 8 XP penalty, 12 XP remains **on the new level**. |
| Inactivity interruption | Preserve pre-encounter HP and XP and record the reason. |
| Manual cancellation | Reset HP and record cancellation. No XP adjustment is the working interpretation. The reset baseline for a partially wounded profile remains open. |

An exchange records attributable HP effects. Settlement records the terminal outcome, durable profile change and XP history together. The player can therefore see both who dealt the damage and why the profile changed. The later repeat-loss policy can use settled defeats at zero XP, with a level-1 floor and protection for a level earned in the losing encounter.

## Review during implementation

- Decide which skills are derived solely from level and which, if any, require an explicit grant. The base release only needs level-gated skills.
- Specify which settings may vary per hero, NPC, map or difficulty and how conflicts resolve before publishing a rules revision. Separate durations, probabilities, HP and XP into typed values with appropriate validation.
- Include fixtures for changing a world definition mid-fight, crossing a level threshold between two mobs, and resolving the two defeat examples above. The identical numeric XP totals in those examples belong to different levels.

See the [context contracts](context-map.md), [implementation patterns](../patterns/catalog.md) and [workshop decisions](../reports/2026-11-29_10-35-50_part-03-product-and-architecture-workshop.md).
