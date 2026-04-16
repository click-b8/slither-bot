# Decision layer

#decision #architecture

`decide(state, config, idlePhase, measuredTickMs?)` is a pure
function. Its job: pick the next `targetAngle` given a game-state
snapshot. Everything in this note is policy — the mechanism
(threats → blocked angular bands → nearestClear) is in
`src/decision.ts`.

## Priority stack

Evaluated every tick, in order. Later layers override earlier ones
only when they have something to say.

```
 1. idle sweep            desired = player.angle + idlePhase
 2. food seeking          desired = best unblocked food bucket
 3. avoid (sliding)       nearestClear(desired, allBlockedBands)
```

**Key invariant:** whatever `desired` we end up with, it is always
passed through `nearestClear(desired, allBands)` as the last step.
`nearestClear` is the thing that keeps us alive; the earlier steps
just influence the starting direction.

### Layer 1 — idle sweep

`player.angle + idlePhase`, where `idlePhase` drifts by
`config.idleSweepRadians` each tick. Ensures we never hold a dead-
straight line into empty space — introduces a gentle curve when
nothing else applies.

### Layer 2 — food seeking

`bestFoodAngle` bins foods in `foodRadiusPx` into 36 angular buckets
(10°). Each food contributes `size / √distance` to its bucket.
Then every bucket whose center angle falls inside a blocked band is
**zeroed** before the max is taken. This is important: without the
pre-mask, food would tug us into a threat cone and we'd depend on
`nearestClear` to salvage it, which is brittle if the cone is wide.

Returns `null` when no food is in range (rare).

### Layer 3 — avoid (not really "a layer")

`nearestClear(desired, bands)` walks outward from `desired` in 5°
steps on both sides, returning the first angle outside every band.
If every angle is blocked, returns `desired + π` (run away from the
densest cone). See `src/decision.ts#nearestClear`.

## Blocked bands — what makes something a threat

Every threat produces one `BlockedBand = {center, halfWidth}`.
Collectively these form the "no-go" arcs.

### Enemy snake (`computeThreats`)

Per enemy, we emit bands for:

1. **Current head** — weight `1.8`.
2. **Projected future head** — `(head.x + vx*lookaheadSec, head.y + vy*lookaheadSec)`,
   weight `1.5`. `vx/vy` are the **measured** velocity from
   `StateTracker`, not derived from `sp`. See
   [[fragilities#velocity-units-bug]].
3. **Interpolation guard** — if the head's position one tick from
   now (`now + interTickSec`) falls inside the avoidance radius,
   emit a band at that next-tick position with weight `2.0`.
   Addresses the "enemy closes between polls" failure mode.
4. **Each body segment** — weight `1.0`.

Half-width = `atan2(safetyBuffer, dist) * weight`, clamped to π/2.
That's the apparent angular size of an object of radius `safetyBuffer`
seen from `dist` away, scaled by priority weight. Closer = wider.

### Map edge (`computeEdgeBand`)

When `distToEdge < mapEdgeSafetyWorldUnits`, emit a band centered
on the outward direction (`atan2(player - mapCenter)`). Half-width
ramps linearly: at full safety distance = 30°, right at the edge =
90° (half-plane blocked).

## Encirclement detector — observability only

`computeEncirclement` runs every tick. It bins the `encirclementRadiusPx`
circle around us into 24 buckets of 15°, marks any bucket touched by
a threat segment as blocked, finds the longest contiguous unblocked
run, and classifies:

| corridorDeg | state       |
|-------------|-------------|
| > 120°      | safe        |
| 60–120°     | cautious    |
| ≤ 60°       | encircled   |

**It does not affect steering.** The v2 override variant (see
[[iteration-log#v2-encirclement-experiment]]) always saturated to 0°
and its chosen angle was always overwritten by `nearestClear`; we
stripped the override in post-v2. The metric stays because `min_corridor_deg`
and `encirclement_events` are the only observability we have into
"how surrounded was the bot," and future boost work will care.

## Config knobs

In `src/config.ts`. Everything below in world units unless suffixed `Px`.

| Knob                        | Current | What it controls                                  |
|-----------------------------|---------|---------------------------------------------------|
| `tickIntervalMs`            | `5`     | Sleep between polls. Effective tick ≈ 33 ms floor.|
| `avoidanceRadiusPx`         | `300`   | Enemy segments inside this create blocked bands.  |
| `foodRadiusPx`              | `500`   | Food outside this is ignored by the bucketer.     |
| `encirclementRadiusPx`      | `600`   | Wider scan for corridor metric only.              |
| `encirclementBuckets`       | `24`    | 15° resolution for the corridor scan.             |
| `collisionLookaheadTicks`   | `14`    | Multiplier on `measuredTickMs` → ghost-band horizon. |
| `mapEdgeSafetyWorldUnits`   | `1500`  | Start pulling away from the wall at this distance.|
| `idleSweepRadians`          | `0.03`  | Per-tick idle drift (prevents dead-straight runs).|
| `mapCenterOverride` / `mapRadiusOverride` | `null` | Force map geometry; normally read from `window.grd`. |

**Don't tune blind.** Change one thing at a time and run at least
5 lives. Smaller runs are too noisy to interpret — see
[[iteration-log#measurement-rigor]].

## What was tried and removed

- **Encirclement override + cautious bias (v2).** Steered toward
  corridor center when `state ∈ {encircled, cautious}`. Removed
  post-v2 because the detector saturates instantly (corridor drops
  to 0° constantly) and `nearestClear` was doing the real work. See
  [[iteration-log#v2-encirclement-experiment]].

## See also

- [[architecture]] for where `decide` sits in the pipeline
- [[fragilities]] for velocity-units, map-edge, tick-floor
- [[iteration-log]] for what each experiment measured
- `src/decision.ts` — the implementation this note describes
