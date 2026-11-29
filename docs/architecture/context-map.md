# Bounded contexts and model ownership

Read [Characters, world rules and progression](game-domain.md) for the player-facing meaning of these boundaries.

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

## Integration and consistency

### Contracts at the boundaries

These candidate contracts describe the values a caller needs. Their names are provisional. The owner decides how to store its own entities.

| Interaction | Inputs and authority | Output for the caller | Consistency requirement |
|---|---|---|---|
| Prepare an encounter | Authenticated character, selected map, effective catalog and rules | Battle ID, starting progression, resolved NPC roster and revision | Enforce one open battle per character even across simultaneous starts. Persist the resolved roster so refresh can rebuild the scene. |
| Submit an attack | Battle ID, action GUID, command ID and control revision. Resolve actor from the account. | Accepted sequence or rejection reason and remaining cooldown | Verify ownership, live control, target, level and readiness at commit. A result belongs to one actor and one intent. |
| Settle a defeat | Terminal exchange, starting profile and provisional progress | Outcome, durable level, XP delta and summary | The strike that determines defeat must agree with terminal settlement. Include the final exchange in the transaction or design and verify a recoverable intermediate state before exposing the outcome. |
| Read a closed encounter | Authorized owner and battle ID | Outcome, damage dealt and received, XP delta and reason | Read committed terminal facts. A subsequent catalog or policy edit cannot change the summary. |
| Cancel and start elsewhere | Explicit confirmation naming the old battle and new map | Cancellation outcome followed by a separate start result | Cancellation is final even if the new start fails. Bind the request to the old battle ID so a retry cannot cancel a newer encounter. |

### One exchange across two meanings of “player”

Suppose the profile starts with 20 XP. The hero hits the first NPC, gains provisional XP without leveling up, then loses to the second NPC. Battle needs the provisional XP while choosing legal actions. Player needs the starting XP to apply the configured defeat deduction. With a deduction of 8, the durable profile ends at 12. If the first kill unlocked a new level, settlement instead preserves that level and applies the deduction to progress on it. A single mutable XP field shared by both models would erase information required by one of those cases.

```sequenceDiagram
    participant H as Application handler
    participant B as Battle
    participant P as Player progression
    participant D as MongoDB
    participant F as Authorized battle feed
    participant V as Vue
    H->>B: Resolve action against encounter state
    B-->>H: Ordered effects and terminal facts
    H->>P: Apply settlement policy to starting and earned progress
    P-->>H: Durable level and actual XP movement
    H->>D: Commit final exchange, result, profile and history
    D-->>H: Committed sequence
    F->>D: Read committed records after cursor
    F-->>V: Deliver outcome and accounting effects
```

### Boundaries to challenge during implementation

- **Battle and session control.** Control has its own lifecycle, yet every accepted attack depends on the holder. Possible storage shapes are a control field on a battle document or a separate record inside a conditional transaction. Prove that an expired session cannot win a write after takeover before choosing the latter.
- **Catalog and Rules.** A definition describes a skill and its unlock requirement. The policy evaluates that requirement against the hero's current encounter level. A pinned definition revision is useful only if the revision can still be retrieved. Copy effective values at preparation when the catalog cannot provide that guarantee.
- **Battle history and delivery.** HP effects can feed a damage summary. Session events such as takeover carry separate facts and access rules. A shared envelope can carry battle ID and sequence while keeping distinct payloads. Decide retention and replay behavior before exposing the feed as a general history API.
- **Progression and future inventory.** A kill can change provisional XP immediately. An item transfer introduces ownership and retry invariants that survive a browser session. Before adding potions, decide whether a consumed potion remains consumed after interruption and cancellation. That decision determines which data must be committed during the exchange.

## Future boundaries

Inventory becomes an owner when players hold items. A potion command would coordinate a quantity decrement with healing. Shared drop availability becomes relevant when two eligible claimants can compete for an item. A trading context could own an accepted offer and coordinate price, payment and delivery. Introduce these boundaries when the corresponding scenario enters scope. [Pattern catalog](../patterns/catalog.md)
