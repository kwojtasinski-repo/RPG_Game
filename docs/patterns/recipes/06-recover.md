# Resume control and resume delivery

**Status: Draft.** Illustrative C# fragment. The named collaborators express proposed contracts.

## Player scenario

A connection returns just before the offline deadline. Another tab wants control. Session ownership and the availability of a resumable battle answer separate questions.

## Suggested operation

```csharp
if (now >= offlineDeadline)
    return Transition.Interrupt();
return Transition.AwaitResume(now + pinned.ResumePromptDuration);

// After authorization and successful recovery of control:
var snapshot = await battles.ReadSnapshot(battleId);
await view.SendSnapshot(snapshot);
await feed.DeliverAfter(battleId, snapshot.CoveredSequence, view);
```

## Why this boundary exists

Evaluate the first branch only for a recognized return from the offline state. Ordinary refresh preserves the existing inactivity deadline. Persist the transition before publication. The snapshot and its cursor describe the same committed point; catch-up from storage bridges a lost notification. Control expiry enables explicit takeover. A status read alone grants no control.

## Where to start in this repository

The existing resume page is a starting point for presentation. Validate session ownership at the server, including for the live stream. Preserve the terminal summary path when takeover arrives too late. [BattleResumePage.vue](../../../src/RPG_GAME.UI/src/pages/Battles/BattleResumePage.vue)

## Acceptance example

Return at 4:50 of a configured five-minute offline window: receive a fresh 30 seconds. Return after expiry: see the closed summary. Refresh after a committed attack: show current HP and remaining cooldown, skip old animations and give the next move to the player.
