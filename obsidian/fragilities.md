# Fragilities

#fragility

Every way this bot can silently break. Read before touching
production behavior. Each entry has: what it is, how it bites,
what to check.

## Velocity units bug (v1, fixed v2) {#velocity-units-bug}

#measurement

**What it was.** v1 computed enemy velocity as
`vx = cos(e.angle) * e.speed` and used it with
`dt = (tickIntervalMs / 1000) * lookahead`. That treats `e.speed`
as units-per-second. But **`slither.sp` is units-per-tick at
~30 fps** — so the projection was under-weighted by a factor of
≈30–60×. The ghost-band for head lead-targeting sat ~2 world
units ahead of the current position. Effectively no projection.

**How it bit.** Enemy heads closed on us inside the blind window
between polls without any band widening — v1's projection never
saw them moving. It looked like "fast random deaths to enemies"
in the CSV; the bug hid behind normal attrition.

**How we caught it.** When implementing measured velocity in v2,
the magnitudes of `vx`/`vy` came out ~30× larger than the old
formula predicted for the same snake. The baseline survival
bumped dramatically once measured velocity was used.

**The fix.** `src/state.ts#StateTracker.read` now measures
`vx/vy` from world-position deltas across real tick intervals:

```
dt = (now - prev.t) / 1000          // seconds
e.vx = (e.x - prev.x) / dt          // world-units per second
e.vy = (e.y - prev.y) / dt
```

Units are correct by construction. `decide()` takes
`measuredTickMs` and computes `lookaheadSec = interTickSec * config.collisionLookaheadTicks`,
which stays honest even if the actual tick interval varies.

**Don't re-introduce** `cos(angle) * sp` as a seconds-based
velocity. It's only correct as the per-tick displacement of the
current frame.

**See also:** [[iteration-log#v1-to-v2-perception-tightening]].

## Minified field names {#minified-names}

#game-internals

slither.io's JS is minified. Names like `xx`, `yy`, `ang`, `sp`,
`pts`, `sc`, `nk`, `slithers`, `foods`, `grd` are what we
currently read — but they've changed between game versions
before. If state extraction starts returning `undefined`, run:

```
npm run inspect
```

The probe (`src/inspect.ts`) scans top-level window globals for
**arrays whose elements look like snakes** (have `xx`, `yy`,
`ang`, `pts`). It finds `slithers` by signature, not by name,
so minification renames won't hide it. Update `src/state.ts`
with new names as needed.

See [[game-internals]] for the full field mapping.

## 33 ms tick floor {#tick-floor}

#architecture

`page.evaluate` round-trip through Playwright is ~30 ms per call.
With decide + steer + sleep overhead, one tick ≈ 33 ms, which
happens to match slither.io's own 30 fps render rate. This is
the floor for the current architecture.

**What this means:**

- An enemy head moving at max speed can cover ~15–30 world units
  between two of our ticks. Heads-on collisions can still happen
  inside that blind window — the v2 interpolation guard helps
  but doesn't eliminate them. This is the "1 unknown death per
  5 lives" residual in the stats.
- `tickIntervalMs` in config is the **sleep**, not the tick. Setting
  it to 5 gets us ~33 ms; setting it to 30 gets us ~66 ms (v1
  behavior). Don't set it higher unless you want to slow the bot
  down intentionally.

**To go lower** you'd need to eliminate `page.evaluate` — stream
state via CDP `Runtime.evaluate` with pre-compiled expressions, or
inject a persistent WebSocket from the page to our process. See
[[future-work#cdp-streaming]].

## Encirclement detector saturates {#encirclement-saturation}

#observability #decision

The corridor metric (`min_corridor_deg` in CSV) hits 0° on almost
every life (saw one exception at 60° in the v2-strip run — life 5).
With 24 × 15° buckets at a 600 px encirclement radius, once
enemies are anywhere near, every bucket usually has at least one
segment in it. The signal is mostly all-or-nothing, not graceful.

**Why it's not a bug per se:** the metric is still useful as an
"events" counter — 0° crossings happen meaningfully more in hot
fights than cruising. See [[iteration-log#v2-encirclement-experiment]]
for the ablation that shows this.

**If you want graceful 60°/120° readings**, smaller
`encirclementRadiusPx`, more buckets, or weighting by segment
proximity (not just presence) would help. But don't bother until
there's a downstream consumer — future boost logic might want
this. See [[future-work#boost-decisions]].

## Map-edge death detection is distance-based {#edge-detection}

#observability

`inferDeathCause` labels a death `map_edge` if the last-live-tick
player position is within 80 world units of the boundary. This
has two failure modes:

1. If the last-live state was captured 30 ms before death and the
   snake was moving fast radially outward, it can be just inside
   80 units at last read but actually hit the wall — we'll still
   log `map_edge`. Probably correct.
2. If the snake dies to an enemy while near the edge, we label
   it `map_edge` over `enemy_collision`. Rare because our edge
   avoidance keeps us away from the perimeter, but possible.

Current stats show 0 `map_edge` deaths across all runs, so this
hasn't bitten. If it starts mislabeling, tighten the 80-unit
threshold or check enemy proximity first.

## `__name` polyfill is load-bearing {#__name-polyfill}

#architecture

`src/launcher.ts` calls `page.addInitScript` to define
`window.__name = fn => fn` on every navigation. tsx/esbuild emits
references to `__name` inside `page.evaluate` bodies. Remove the
polyfill and `readGameState` throws `ReferenceError: __name is
not defined` immediately.

## Consent banner handling {#consent}

Our IP hasn't seen a consent banner during dev. Defensive handling
tries "AGREE" / "Accept" buttons on the top frame and every subframe,
but a new CMP (cookie management platform) with different copy will
silently fail. Symptom: nickname input never becomes fillable.
Add a new case to `dismissConsent` in `src/launcher.ts`.

## Server selection {#servers}

We don't pick servers. slither.io routes us to whatever is nearest,
and server crowding dramatically affects survival time. A quiet server
at 3 AM vs a packed one at 7 PM is the difference between length
200 and length 30 even with the same code. Be mindful when comparing
runs across time.

## See also

- [[iteration-log]] for measurements that exposed these
- [[decision-layer]] for what uses what
- [[future-work]] for fixes scoped as projects
