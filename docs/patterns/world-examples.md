# C# patterns for items, trade and progression graphs

**Status: Draft.** These optional recipes document how a future mechanic could work. Each snippet is an independent model sketch with illustrative collaborators. Introducing one of these mechanics requires a product scenario. The [workshop](../reports/2026-11-29_10-35-50_part-03-product-and-architecture-workshop.md) defines release scope.

## Quantity — encode the unit and allowed range

```csharp
public sealed record ItemCount
{
    public int Value { get; }
    public ItemCount(int value) => Value = value >= 0
        ? value : throw new ArgumentOutOfRangeException(nameof(value));
}
```

Inventory accepts item counts. A wallet accepts money with a currency. Rates and percentages belong to pricing or progression policies. Validate a strictly positive amount for a transfer even though an empty stack may legitimately hold zero. **Check:** reject a negative count and a payment in the wrong currency before writing either balance.

## Inventory — stack versus instance

```csharp
public sealed record Stack(Guid OwnerId, Guid DefinitionId, ItemCount Count);
public sealed record Sword(Guid InstanceId, Guid OwnerId, Guid DefinitionId, int Durability);

var after = new ItemCount(stack.Count.Value - 1);
var consumption = new ItemConsumed(commandId, stack.OwnerId, stack.DefinitionId, 1);
```

A potion stack shares a definition; each sword has independent durability and identity. The handler checks ownership and usable quantity, then saves the decrement, healing and movement under one command. **Check:** two uses compete for the last potion. Exactly one succeeds and heals the player.

## Reservation — hold before confirmation

```csharp
public sealed record Hold(Guid Id, Guid ResourceId, Guid HolderId, DateTimeOffset ExpiresAt);
bool CanConfirm(Hold hold, Guid actor, DateTimeOffset now) =>
    hold.HolderId == actor && now < hold.ExpiresAt;
```

For multistep trade, confirm a live hold with a conditional state transition. Store the result with the transfer and guard against concurrent expiry. Immediate pickup can use a single claim. **Check:** a failed or expired confirmation leaves stock available according to the agreed release rule.

## Party — roles and relationships

```csharp
public sealed record GuildRole(Guid GuildId, Guid CharacterId, GuildRoleKind Kind);
bool MayListGuildItem(GuildRole role, Guid owningGuild) =>
    role.GuildId == owningGuild && role.Kind == GuildRoleKind.Quartermaster;
```

Use this archetype if guilds or merchants introduce roles scoped to a relationship. Identity authenticates an account; membership identifies which character may act for a guild. **Check:** a quartermaster in guild A cannot list a sword owned by guild B. Decide whether revoking a role invalidates pending offers.

## Pricing — issue a reproducible quote

```csharp
public sealed record Quote(Guid Id, Guid ItemId, int BaseGold, int DiscountGold,
    int FinalGold, int PolicyRevision, DateTimeOffset ValidUntil);
```

Pricing takes the catalog entry, buyer context and server time. For a 100-gold sword and a 10-gold discount it returns 90 with a breakdown. Acceptance checks expiry and currency before debit. **Check:** a catalog edit after quoting follows the agreed validity rule; the stored purchase explains the amount actually charged.

## Ordering — acceptance and fulfillment

```csharp
var order = Order.Place(buyerId, quote.Id, itemId, count);
order.Confirm(paymentReference);
order.Fulfill(deliveryReference);
```

Use a lifecycle when confirmation and delivery are distinct business facts. Let the aggregate validate transitions and remember delivery identity. The application coordinates payment, inventory and the transfer record. **Check:** confirming an expired quote fails; retrying fulfillment does not deliver a second sword. For a one-step NPC shop, evaluate whether one atomic purchase already satisfies the mechanic.

## Graphs — skill prerequisites

```csharp
public sealed record Prerequisite(Guid RequiredSkill, Guid Unlocks);
bool MeetsPrerequisites(Guid skill, IReadOnlySet<Guid> learned,
    IEnumerable<Prerequisite> edges) =>
    edges.Where(edge => edge.Unlocks == skill)
         .All(edge => learned.Contains(edge.RequiredSkill));
```

This sketch uses AND semantics. Catalog validates endpoints and detects cycles before publishing a prerequisite revision. Rules combines prerequisites with level and cooldown against encounter state. **Check:** a skill requiring A and B stays locked with only A. Decide separately whether future skills allow alternative paths.

## Plan versus execution — compare intent with observed progress

```csharp
public sealed record Objective(Guid QuestId, Guid EnemyType, int RequiredKills);
public sealed record ConfirmedKill(Guid EventId, Guid QuestId, Guid EnemyType);
```

If quests arrive, the objective captures the plan. A projection consumes committed kills that match the quest and enemy type, deduplicating event IDs. Derive remaining kills from the difference. **Check:** a target of three with two distinct kills leaves one; replaying either kill leaves one. Decide whether abandonment discards progress. Tutorial previews belong to simulation and produce no confirmed kills.

## Difficulty-specific selection — policy over candidate actions

```csharp
public interface IInputSelectionPolicy
{
    ActionId Choose(IReadOnlyList<EligibleAction> candidates, EncounterView state);
}
```

A future assist mode could rank eligible inputs by expected damage. Define the collection window, ranking and tie breaker before using this contract. The base release accepts the first eligible commit and discards input during cooldown. **Check:** a selection policy cannot choose a locked skill even when its nominal damage is highest.

See the [implementation guide](README.md) for the base-release patterns.
