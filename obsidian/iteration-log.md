# Iteration log

#measurement

The measurement trail behind every claim made elsewhere in this wiki.
Each entry: what changed, how we measured, what it proved (or didn't).

## v1 baseline {#v1-baseline}

**What shipped.** First complete bot: Playwright launcher, state
reader over `window.slither` / `slithers` / `foods`, decision stack
(avoid / food / idle), map-edge avoidance, respawn, CSV stats.
5-life validation run committed on `main`.

**Stats** (`stats-baseline.csv`):

| life | sec   | len | cause           |
|------|-------|-----|-----------------|
| 1    | 82.60 | 48  | enemy_collision |
| 2    | 114.95| 116 | enemy_collision |
| 3    | 64.85 | 65  | enemy_collision |
| 4    | 109.15| 86  | enemy_collision |
| 5    | 107.40| 88  | unknown         |

Mean 95.79s, min 64.85s, max 114.95s. Hit the original ≥60 s goal.
Tick interval: measured ~66 ms (we only inferred this later — v1
had no tick-duration observability).

**Known problems at handoff.** (1) 1 unknown death/5 — inter-tick
blind window. (2) No resistance to encirclement by larger snakes.
(3) Lead-target projection used `cos(angle) * sp` with dt in
seconds, which we didn't yet know was wrong.

## v1 → v2 — perception tightening {#v1-to-v2-perception-tightening}

#fragility

**Hypothesis.** Halving the tick interval and replacing the
derived-from-`sp` velocity with measurement should give more
reaction time and honest lead-targeting.

**What changed.**

- `config.tickIntervalMs` 50 → 5 (sleep target; effective tick
  dropped from ~66 ms to 33 ms — the `page.evaluate` floor).
- `StateTracker` introduced; per-enemy `{x, y, t}` history feeds
  measured `vx/vy` into each `EnemySnake`. First observation
  falls back to `cos(angle) * sp` (still wrong in units, but
  only used until the second observation overwrites it).
- `computeThreats` now uses measured velocity × actual tick dt.
- Interpolation guard: if `(e.x + vx * interTickSec, ...)` is
  inside the avoidance radius, emit a high-weight band there —
  addresses the unknown-death failure mode.

**Discovery during this work.** Measured `|vx|` + `|vy|` magnitudes
came out ~30× larger than `cos(angle) * sp` predicted. That was
the moment we realized `slither.sp` is units-per-tick at ~30 fps,
not units-per-second. v1's `dt = seconds` × `sp = per-tick` gave
a lookahead that was ~30× too small. Projected ghost-head was
basically on top of the current head. See [[fragilities#velocity-units-bug]].

**2-life smoke test** (Part A alone): 52.5 s and 63.2 s.
Concerning on its face — below baseline mean. But 2 lives is
not enough signal; variance across baseline was 64–115 s.

## v2 — encirclement experiment {#v2-encirclement-experiment}

#decision #observability

**Hypothesis.** Reactive avoidance can't see an encirclement
form. Detecting angular coverage with a wider scan and overriding
to the corridor center should let the bot escape before it's
terminal.

**What was added.**

- `computeEncirclement` — 24 × 15° buckets, longest unblocked run
  = corridor, classify safe / cautious / encircled.
- Decision override: if `encircled`, desired = corridor center.
  If `cautious`, blend corridor center with food angle (0.3 lerp).
- CSV enrichment: `min_corridor_deg`, `encirclement_events`,
  `tick_interval_actual_ms`.

**5-life stats (`stats.csv` at time of v2 commit):**

| life | sec    | len | cause           | min_corridor | events | tick_ms |
|------|--------|-----|-----------------|--------------|--------|---------|
| 1    | 133.98 | 57  | enemy_collision | 0.0          | 4      | 33.4    |
| 2    | 83.77  | 45  | enemy_collision | 0.0          | 2      | 33.3    |
| 3    | 149.40 | 68  | unknown         | 0.0          | 6      | 33.3    |
| 4    | 87.46  | 81  | enemy_collision | 0.0          | 6      | 33.4    |
| 5    | 285.83 | 117 | enemy_collision | 0.0          | 22     | 33.3    |

Mean 148.09 s, min 83.77 s, max 285.83 s. vs baseline: +55% mean,
+149% max. Target of ≥110 s mean cleared.

**But the autopsy.** Every life has `min_corridor_deg = 0.0`.
The detector saturates — once enemies are near, every 15° bucket
has at least one segment. `corridorCenterAngle` degenerates to
bucket 0 = west when saturated, so the override's "desired" was
an arbitrary direction. Then `nearestClear` overwrote it.

**The test.** We couldn't cleanly ablate (Part A alone) within
that run, so two possibilities:

1. Part A (tick halving + measured velocity + interpolation guard)
   is doing all the work; the override is noise.
2. The override genuinely helps despite saturation — the
   arbitrary direction + `nearestClear` combination escapes
   situations Part A alone couldn't.

**Decision:** strip the override in a follow-up, re-run 5 lives.
If Part A alone clears ≥110 s mean, (1) is correct. If it
regresses, (2) was carrying load. Either way we know which.

## v2-strip — Part A alone {#v2-strip}

#measurement

**What changed.** Removed encirclement override + cautious bias.
Kept the detector and its CSV columns (observability is cheap).

**5-life stats (`stats.csv` after strip):**

| life | sec    | len | cause           | min_corridor | events | tick_ms |
|------|--------|-----|-----------------|--------------|--------|---------|
| 1    | 74.50  | 54  | enemy_collision | 0.0          | 3      | 33.3    |
| 2    | 228.04 | 127 | enemy_collision | 0.0          | 16     | 33.5    |
| 3    | 132.90 | 113 | enemy_collision | 0.0          | 1      | 33.4    |
| 4    | 98.20  | 122 | enemy_collision | 0.0          | 3      | 33.3    |
| 5    | 88.17  | 51  | enemy_collision | **60.0**     | 2      | 33.3    |

Mean 124.36 s, min 74.50 s, max 228.04 s.

**What it proves.**

- **Part A alone clears the ≥110 s target** (124 s vs 96 s baseline,
  +30%). Tick halving + measured velocity + interpolation guard
  account for most of the v1→v2 lift. The override was carrying
  marginal additional weight (v2-with-override: 148 s; v2-strip:
  124 s) — worth noting but not worth the code complexity given
  the saturation pathology.
- **Zero unknown deaths** in this 5-life run (baseline: 1; v2 with
  override: 1). Small-sample, but the interpolation guard is
  plausibly doing its job.
- **Life 5 had `min_corridor_deg = 60.0`** — first observation of a
  non-saturated corridor in any v2 run. "Always saturates to 0°"
  was slightly too strong; "saturates to 0° on almost every life"
  is accurate. Raises the possibility that a revised encirclement
  sensor (see [[future-work#better-encirclement]]) could produce
  usable gradient signal some of the time.
- **High variance** (74 s → 228 s across 5 lives) remains; server
  crowding and first-spawn conditions still dominate. See
  [[measurement-rigor]].

## Measurement rigor {#measurement-rigor}

Notes for future ablations:

- **5 lives minimum.** 2 lives is noise: the baseline's first two
  lives (82.6, 115.0) would have told completely different stories
  from the last two (109.2, 107.4). Don't claim anything from
  a 2-life smoke test.
- **Same time of day matters.** Server crowding swings survival
  dramatically — see [[fragilities#servers]]. If comparing two
  branches, run them back-to-back, not hours apart.
- **One change per ablation.** v2 bundled perception + encirclement;
  we had to strip and re-run to separate their effects. Don't
  repeat that mistake.

## See also

- [[decision-layer]] for the current priority stack
- [[fragilities]] for the bugs these runs exposed
- [[future-work]] for the experiments we deliberately deferred
