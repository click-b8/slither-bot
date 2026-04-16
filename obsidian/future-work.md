# Future work

Scoped enough that someone can pick one up cold. Each item has:
why it matters, what "done" looks like, where to start.

## CDP streaming for sub-33 ms ticks {#cdp-streaming}

#architecture #fragility

**Why.** The 33 ms tick floor is set by `page.evaluate` round-trip
through Playwright. That's also the source of the residual ~1
unknown death per 5 lives (see [[fragilities#tick-floor]]). Fast
enemy heads can cross the blind window.

**What "done" looks like.** Tick interval < 20 ms, no increase in
unknown deaths.

**Approach sketch.** Two candidates, both avoid per-tick `evaluate`:

1. **CDP direct** — use `page.context().newCDPSession(page)` and
   `Runtime.evaluate` with a pre-compiled expression id
   (`Runtime.compileScript` once, `Runtime.runScript` per tick).
   Skips Playwright's IPC layer.
2. **Injected WebSocket** — inject a script at navigation that
   opens a WebSocket to a local Node server, pushes state every
   `requestAnimationFrame`. Pure push; Node just reads.

Prototype (1) first — simpler, no server plumbing. Budget: 1 day.
If it doesn't clear ~15 ms, fall back to (2).

**Starting points.** `src/state.ts#StateTracker.read` is where the
current `page.evaluate` lives — swap out the body. `src/launcher.ts`
already calls `page.addInitScript` which is where the injected
script for (2) would go.

## Speed-boost logic {#boost-decisions}

#decision

**Why.** Holding left-click or tapping W triggers slither.io's
speed boost, which burns length but multiplies speed. We never
use it. Two high-value cases: escaping a tight encirclement
(see below), catching a kill on a larger snake whose head we
can orbit and cut off.

**What "done" looks like.** Opt-in config flag `boostEnabled`,
measured survival boost on encirclement events. Start conservative —
only boost when `corridor_deg ≤ 30°` AND length > 30 segments.

**Starting points.**

- Steering uses OS mouse; for boost, Playwright's
  `page.mouse.down({button: 'left'})` / `.up()` is the input.
- `src/decision.ts` returns a `Decision`. Extend with `boost: boolean`.
- `encirclement.corridorDeg` from the existing detector is the
  obvious input signal; might need re-tuning
  `encirclementRadiusPx` to get graceful readings (see
  [[fragilities#encirclement-saturation]]).

## Better encirclement sensor {#better-encirclement}

#observability #decision

**Why.** Current detector saturates to 0° constantly — binary
signal. If any downstream logic wants to distinguish "tight squeeze"
from "totally trapped," this needs fixing first. Blocker for
[[#boost-decisions]].

**What "done" looks like.** `min_corridor_deg` distribution
across 5 lives has meaningful spread — e.g., see values at 45°,
90°, 150° rather than 0° every time.

**Approach sketch.** Two candidates:

1. Smaller `encirclementRadiusPx` — currently 600 px. At 300
   we'd pick up fewer segments. But that's also our avoidance
   radius, so we'd be measuring the same thing twice.
2. Weight buckets by proximity/speed of the nearest segment
   instead of binary presence. A bucket with a far static body
   doesn't restrict us the way one with a close head does.

(2) is more principled. `computeEncirclement` is ~40 lines;
revise in place. Keep the original available behind a flag until
the new version is validated.

## Lead-target prediction {#lead-target}

#decision

**Why.** We project enemy heads forward by
`lookaheadSec = interTickSec * collisionLookaheadTicks`, currently
14 × 33 ms = 460 ms. Enemies can turn in that window; our
projection is a straight line. For kills or aggressive plays
(see [[#boost-decisions]]), knowing _where_ the enemy head will be
in 200 ms matters.

**What "done" looks like.** Estimate enemy `wantedAngle` trajectory
— they're steered by mouse too, so their `ang` drifts toward
something. Short-term prediction should be achievable.

**Starting points.** `slither.wang` ("wanted angle") is exposed;
check if it's also on `slithers[i]`. If yes, simple model: enemy
is rotating toward `wang` at bounded rate, integrate forward.

## Server picker {#server-picker}

#fragility

**Why.** Survival swings 3× depending on server crowding; see
[[fragilities#servers]]. For reproducible benchmarking of
future changes, we want consistent conditions.

**What "done" looks like.** Config option to prefer
low-population servers. One option: `i.slither.io` shows server
lists; pick the one with fewest players.

**Risk.** Anti-bot detection might pattern on unusual server
selection. Worth a few runs to check that survival isn't being
cut short by moderation.

## Map-edge death cause — tighten detection {#edge-detection-tighten}

#observability

**Why.** See [[fragilities#edge-detection]]. Currently 0
`map_edge` deaths across all runs — haven't validated the
labeler on positives. If edge avoidance ever regresses, we
want the CSV to reliably say so.

**What "done" looks like.** A synthetic test: drive the bot
straight at the wall (disable edge avoidance), confirm the
resulting death is labeled `map_edge`. 30-line test script.

## See also

- [[iteration-log]] — historical context
- [[fragilities]] — the problems these would address
- [[decision-layer]] — where most of this code would land
