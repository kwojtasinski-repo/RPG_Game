# Bounded contexts and model ownership

**Status: Draft.** These logical boundaries fit the existing C# application. Type and operation names below are illustrative. Separate deployment and project layout are implementation decisions.

```mermaid
flowchart LR
    Identity -->|Authenticated owner| Control[Session control]
    Catalog -->|Pinned definitions| Battle
    Player -->|Starting profile| Battle
    Control -->|Authority to act| Battle
    Battle -->|Settlement facts| Player
    Battle -->|Ordered effects| Summary[Summary and stream]
```

| Candidate context or supporting module | Existing anchor | Proposed contents and responsibilities |
|---|---|---|
| Identity | [User](../../src/RPG_GAME.Core/Entities/Users/User.cs), RefreshToken | Authenticates the account. Application handlers use the principal to authorize reads and writes. Session control determines which tab of that account can act. |
| Catalog | [Hero](../../src/RPG_GAME.Core/Entities/Heroes/Hero.cs), Enemy, Map, SkillHero | Owns definition IDs, values and revisions. A map specifies NPC types and quantities. At preparation, resolve definitions and scale NPCs against starting level. Battle retains the effective values through refresh. |
| Player progression | [Player](../../src/RPG_GAME.Core/Entities/Players/Player.cs), HeroAssign, SkillHeroAssign | Owns durable XP, level and hero stats. A settlement policy takes starting progress, provisional gains and outcome and returns the durable change. Settlement preserves a level earned even in defeat. |
| Battle | [Battle](../../src/RPG_GAME.Core/Entities/Battles/Battle.cs), BattleState, CurrentBattleState, BattleEvent | Owns encounter HP, provisional progress, pinned definitions, readiness and sequence. An exchange operation accepts an action and time and produces ordered effects, new readiness and outcome. Rules resolve eligibility, damage and a surviving NPC's counterattack. |
| Session control | Battle RPC entry points | Candidate supporting module at the battle boundary. A control record tracks battle ID, holder, revision and reconnect deadline. It grants one tab authority, exposes status to other tabs and rejects stale commands at write time. |

Rules and Accounting belong with the state they govern. Battle owns HP effects and timing rules. Player owns the XP policy. The summary projects committed effects. The application handler coordinates these owners when the player action requires one durable result.

## Example handoffs

1. Preparation reads Catalog and Player and establishes one open encounter per character. Catalog edits apply to new encounters. Mid-encounter level-up unlocks a skill using the pinned definition.
2. An attack checks authority, cooldown and version, then commits the exchange, updated HP, readiness and command identity together. Live delivery starts after commit.
3. On defeat, the handler coordinates Battle and Player in a short MongoDB transaction. Defeat without an advance deducts from starting XP. Defeat after an advance preserves the level and deducts from progress on that level. Store the history entry with the settlement.
4. A returning browser reads the snapshot and its sequence and subscribes from that point. Vue owns localization, animation and the displayed countdown.

## Future boundaries

Inventory becomes an owner when players hold items. A potion command would coordinate a quantity decrement with healing. Shared drop availability becomes relevant when two eligible claimants can compete for an item. A trading context could own an accepted offer and coordinate price, payment and delivery. Introduce these boundaries when the corresponding scenario enters scope. [Pattern catalog](../patterns/catalog.md)
