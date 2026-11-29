# C# patterns for combat

**Status: Draft.** These independent sketches use C# records and domain-specific types. Names such as `Battle`, `rules` and `store` refer to the collaborators described around each example. Repository calls express required write semantics. Check existing entities before introducing a type. [Ownership map](../architecture/context-map.md)

## Product / Catalog — definition versus encounter instance

Catalog owns the reusable definition. Battle captures effective values during preparation. Two mobs can share a definition while taking damage independently.

```csharp
public sealed record EnemyDefinition(Guid Id, int Revision, int BaseHp);
public sealed record SpawnedEnemy(Guid InstanceId, Guid DefinitionId, int Revision, int Hp);

SpawnedEnemy Spawn(EnemyDefinition definition, int startingLevel) =>
    new(Guid.NewGuid(), definition.Id, definition.Revision,
        scaling.CalculateHp(definition.BaseHp, startingLevel));
```

**Check:** spawn two enemies from revision 4, wound one, then publish revision 5. Its sibling keeps its original HP. A new encounter can use revision 5.

## Rules — compose eligibility and calculate effects

Battle passes the current encounter level, pinned unlock requirement and server time into a typed policy. Return a reason code that Vue can translate. Keep mutation in the accepted command path.

```csharp
AttackDecision Evaluate(Skill skill, Battle battle, DateTimeOffset now)
{
    if (battle.Level < skill.UnlockLevel)
        return AttackDecision.Locked(skill.Id);

    var readyAt = battle.ReadyAtFor(skill.Id); // later of shared and skill deadlines
    return now < readyAt
        ? AttackDecision.CoolingDown(readyAt - now)
        : AttackDecision.Allowed();
}
```

**Check:** when the shared interval has elapsed but the skill still needs 200 ms, return 200 ms. The rejected input causes no damage and reserves no future action. Apply the same policy style to XP penalties with separate inputs and configuration.

### Progression policy example

```csharp
var leveledUp = encounter.Level > startingProfile.Level;
var level = leveledUp ? encounter.Level : startingProfile.Level;
var progress = leveledUp ? encounter.XpTowardNext : startingProfile.XpTowardNext;
var deduction = Math.Min(progress, penaltyPolicy.Calculate(level, progress));
var result = new DefeatSettlement(level, progress - deduction, deduction);
```

The policy returns a nonnegative penalty. Settlement records the actual deduction. Starting with 20 XP, losing without leveling up and receiving an 8 XP penalty leaves 12 XP even if provisional kills granted more. A later repeated-loss policy may downgrade after warnings at zero. A level gained in the losing encounter is protected. The floor is level 1.

## Accounting — record an actual change

The compact ledger records the effect on a specific target. Use health before and after resolution so an overkill hit records only HP actually lost.

```csharp
public sealed record HpEffect(Guid ExchangeId, int Position, Guid Actor,
    Guid Target, Guid ActionId, int Delta);

var remaining = Math.Max(0, enemyHp - damage);
var hit = new HpEffect(exchangeId, 0, heroId, enemyId, attackId, remaining - enemyHp);
```

**Check:** a hit for 12 against 5 HP records −5. A surviving NPC's counterattack gets position 1 and targets the hero. XP movements use XP units. For a later item transfer record source, destination, quantity and reason under one transfer ID.

## Availability — guard exclusive control

A holding record can represent a controlling tab now and a claimable drop later. Their lifetimes differ. Scope the state transition to the resource, expected revision and eligible actor.

```csharp
var grant = await control.TryTakeOverExpiredAsync(
    battleId, authenticatedOwner, requestingSession, expectedControlRevision, serverNow);
```

This operation verifies battle ownership and resumability and conditionally replaces the expired holder. Validate the resulting control revision again at attack commit. A future loot claim instead changes an available drop to permanently claimed and credits Inventory atomically.

**Check:** two tabs try to take over one expired session. One obtains control. A delayed hit from the previous holder produces no change.

## Common — command identity, version and publication

A command ID identifies a retry. A battle version arbitrates concurrent writes. A stream sequence tells a subscriber how far it has read. Give them separate meanings even if a particular storage layout shares a counter.

```csharp
public sealed record SubmitAttack(Guid BattleId, Guid CommandId, long ExpectedVersion,
    long ControlRevision, Guid ActionId);
```

The application handler authenticates the actor, checks for a saved outcome, evaluates the exchange, then conditionally commits HP, readiness, effects and the command outcome. On a write conflict, check the command ID again to distinguish a duplicate from a competing action. Bind a saved result to its actor and payload. Deliver committed records after the snapshot cursor. **Check:** retry after loss of the response yields one exchange; an independent command cannot retrieve that result as its own. [Transaction and stream examples](../architecture/combat-and-persistence.md)

## Domain service and simulation — reuse one transition

```csharp
var preview = resolver.Resolve(snapshot, candidateAction, simulatedTime, seededRolls);
var outcome = resolver.Resolve(snapshot, submittedAction, serverTime, liveRolls);
```

Give the resolver the snapshot and explicit sources of time and randomness. Only the accepted live path can commit an outcome. A later tutorial can branch from the same snapshot without affecting HP or cooldowns. **Check:** repeating a preview with identical inputs yields identical effects and leaves the persisted sequence unchanged.
