# Record what a hit actually changed

**Status: Draft.** Illustrative C# fragment. The named collaborators express proposed contracts.

## Player scenario

The hero deals 12 nominal damage to a mob with 5 HP. The history must reconcile with the HP bar and explain why there was no counterattack.

## Suggested operation

```csharp
Hit ApplyHit(Guid actor, Guid target, int before, int damage)
{
    if (before <= 0 || damage < 0)
        throw new InvalidOperationException();
    var lost = Math.Min(before, damage);
    return new Hit(actor, target, before - lost, -lost);
}
var first = ApplyHit(hero.Id, npc.Id, npc.Hp, action.Damage);
effects.Add(first);
if (first.RemainingHp > 0)
    effects.Add(ResolveNpcCounter(npc, hero, pinnedRules, rolls));
```

## Why this boundary exists

Store actual signed movement, actor, target, action and position under one exchange ID. The two HP deltas refer to different targets. Accounting here is per-actor reconciliation. One operation yields the next HP and its evidence, avoiding a second calculation in Vue.

## Where to start in this repository

Trace HP mutations in both CurrentBattleState and the in-action player. Establish a single source of encounter HP before building summaries. [CurrentBattleState.cs](../../../src/RPG_GAME.Core/Entities/Battles/CurrentBattleState.cs)

## Acceptance example

Overkill yields HP 0 and delta −5. Against a surviving NPC there are two ordered effects. An injected roll makes the chosen NPC action repeatable in a test.
