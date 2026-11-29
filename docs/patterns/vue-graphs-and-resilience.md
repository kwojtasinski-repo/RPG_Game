# Drawing a battle and handling a broken connection

**Status: Draft.** The current Canvas component drives animation frames, and the current generated client setup attaches credentials through a unary interceptor. The monitor, streamed projection and database breaker described below are proposed additions. [Canvas lifecycle](../../src/RPG_GAME.UI/src/components/Battles/BattleComponent.vue) · [Client setup](../../src/RPG_GAME.UI/src/grpc-client/grpc-client-setup.js)

## What Vue can decide on its own

Give Vue a battle view and a separate presentation state. The battle view contains the latest confirmed HP, visible skill IDs, readiness and covered sequence. Presentation state contains frame number, sprite position, animation queue and highlighted skill. For example, exchange 20 changes wolf HP from 17 to 5 and hero HP from 30 to 25. Apply the authoritative values once. Canvas may draw a lunge, a damage number and a counterattack in order even though both hits committed together. A duplicate sequence adds no animation. A fresh snapshot draws the final values immediately. A lethal hit with one recorded effect animates just that hit. Damage numbers come from committed movements.

**Two different uses of graphs**

| Graph | Server responsibility | Vue responsibility | First verification |
|---|---|---|---|
| Skill prerequisites, if branching skills enter scope | Publish the encounter's allowed catalog view with stable node IDs, typed edges, eligibility and reason codes. Validate prerequisites and action eligibility when accepting commands. | Lay out nodes, route edges, highlight the selected path and explain locks in the chosen language. Use labeled states so meaning survives a color change. Render the repertoire for this hero. Use only disclosed information for NPCs. | If skill C requires A and B, learning A highlights one edge. C remains locked until the server confirms eligibility. Reordering the layout preserves action IDs. |
| Animation state transitions, useful in the first slice | Supply ordered combat effects and resulting actor state. | Represent idle, attack, impact, counter and defeat as presentation states with explicit transitions. A compact transition table is enough. On refresh discard queued transitions and initialize from the snapshot. | Interrupt an animation by leaving the route. Returning shows the current pose and HP once, with no duplicate hit or second input listener. |

A base attack plus one level-gated skill can use a simple action bar. Introduce a visible prerequisite graph when there are actual paths for the player to understand. Future tutorial previews can share the graph layout while using a separate preview state.

## Browser circuit breaker and connection monitor

Place one monitor beside the battle transport client for the active browser session. Publish its state into Vuex so the action bar and Canvas overlay agree. Route disposal cancels stream subscriptions, probe timers and pending callbacks. Ignore late callbacks from an older battle. Keep three independent facts: reachability of the API, freshness of the battle projection, and the server's control grant for this tab. A successful network probe alone cannot authorize an attack.

| Step | Concrete behavior |
|---|---|
| Closed, normal operation | Send permitted intents. Observe unary outcomes, stream status and a bounded liveness signal. Healthy battles can be silent while the NPC waits. Ordinary silence requires an explicit heartbeat or a read-only health check before counting it as a fault. |
| First suspected loss | Mark the view stale and pause action submission if its result or stream continuity is uncertain. Show the last confirmed frame and a localized reconnect indicator. Browser online/offline events can trigger checks. They cannot prove the API or database is reachable. |
| Open, repeated transport failures | Count eligible failures in a configurable time window. Examples include unavailable responses and expired transport deadlines. Skip normal calls while open. Cooldown rejection, loss of control, unauthenticated responses and intentional stream cancellation have their own UI paths. |
| Half-open after backoff | Permit one bounded, read-only probe, with jitter across clients. Do not probe by attacking. Failure opens the breaker again. A successful response permits recovery of that service path. |
| Synchronize | Check server session status, fetch the authorized snapshot and subscribe after its sequence. A successful unary read can coexist with a broken stream; keep the battle view stale until synchronization succeeds. Enable input only when control, battle state and cooldown permit it. A closed encounter leads to its summary. |

**Example:** the user clicks once and Wi-Fi disappears. Mark the pending outcome unknown. Leave HP at its last confirmed value until a snapshot arrives. The monitor can run while the player reads the overlay. Reconnection never automatically submits the click again. Connection probes do not reset inactivity, renew a control grant by implication or extend the offline deadline. Thresholds, probe intervals and backoff caps are configuration choices to test under realistic latency. [Circuit breaker state model](https://learn.microsoft.com/en-us/azure/architecture/patterns/circuit-breaker)

## Backend breaker when MongoDB is unavailable

Scope a breaker to the failing dependency operation in Infrastructure. Give reads and transactional writes separate health signals where their failure modes differ. Use bounded driver timeouts and coordinate the retry budget with driver retries. An open write circuit fails new writes quickly with a temporary-unavailability response. Keep contention, stale versions, invalid actions and authentication failures outside its failure count. A read or ping may show connectivity while the deployment still cannot commit a transaction. Re-enable settlement traffic gradually with a write-capability check appropriate to the deployment.

| Failure point | Required outcome |
|---|---|
| Storage unavailable before admitting a command | Return unavailable. Preserve any already displayed snapshot as last known. Offer recovery once storage is reachable. |
| Connection lost around transaction commit | Treat the outcome as unknown. Follow driver handling for an unknown commit result; reconcile using the durable command identity and outcome. Publish only confirmed effects. A timeout alone cannot establish that the transaction aborted. |
| Commit succeeded and notification failed | A feed reader resumes from its durable sequence. The hit, XP or ownership transfer remains committed once. |
| Deadlines passed during the outage | Recover persisted deadlines and evaluate state with the server clock before accepting new actions. Whether a service-wide outage grants extra time is an open product decision. Persist any such policy explicitly. |

**Where should writes go during the outage?** For this release, keep MongoDB as the sole authoritative writer. RAM on API instance A can disappear on restart; instance B cannot see its cooldown or takeover. A local SQLite database survives one process restart on durable disk, but different instances can still accept conflicting hits and divergent XP. Replaying either store later would require ordering and conflict rules for facts already shown to players. A cache may serve an authorized, clearly stale view if policy permits it. Keep input disabled until authoritative state is recovered. A future durable queue could acknowledge *receipt* of suitable asynchronous work; executing delayed attacks would change the agreed gameplay. Evaluate alternative authoritative storage only as a separate failover design with one active writer, durable replication and tested recovery. [MongoDB transaction error handling](https://www.mongodb.com/docs/manual/core/transactions-in-applications/)

## Checks for implementation

- Kill connectivity after sending a command, restore it, and verify one exchange at most, no automatic attack retry and one synchronized view.
- Make unary probes succeed while blocking the stream. The UI should explain synchronization and withhold attack controls.
- Disconnect and let another tab take over. On return, show the localized status screen even if the browser breaker is closed.
- Make MongoDB writes fail while reads work. Concurrent clients must see no newly confirmed hits, XP or ownership grants from a fallback store. Recover and compare snapshot, history and command outcomes.
- Record breaker transitions, probe results, synchronization duration and unknown commit outcomes separately. Distinguish a slow NPC animation from network latency by tracing the command and committed sequence.
