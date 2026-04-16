# Architecture

#architecture

The bot has three layers plus a main loop. The seams are deliberate:
each layer has one job and all cross-layer data flows through
typed interfaces, never through shared globals.

```
       ┌────────────────┐
       │   launcher.ts  │  Playwright: open, consent, enter game
       └───────┬────────┘
               │ Page
               ▼
       ┌────────────────┐      ┌────────────┐
       │   state.ts     │◄─────│ inspect.ts │  one-off probe
       │ StateTracker   │      └────────────┘
       └───────┬────────┘
               │ GameState (pure data)
               ▼
       ┌────────────────┐
       │  decision.ts   │  PURE: GameState → Decision
       └───────┬────────┘
               │ targetAngle
               ▼
       ┌────────────────┐
       │  steering.ts   │  page.mouse.move()
       └────────────────┘
```

The main loop (`src/index.ts`) is the only place that owns time:
it reads, decides, steers, sleeps, and tracks per-life stats.

## Pure vs side-effectful

- **Pure:** `decision.ts`, most of `stats.ts` (the compute parts),
  `state.ts` type definitions and the `worldToScreen` helper,
  `steering.ts#getCanvasRect` is pure-read.
- **Side-effectful:**
  - `launcher.ts` — navigates, clicks.
  - `state.ts#readGameState` — `page.evaluate`; reads live page state.
  - `state.ts#StateTracker` — mutable per-enemy velocity history
    (module-local state, not global).
  - `steering.ts#steer` — OS mouse move.
  - `stats.ts#appendCsvRow` — filesystem write.

The strong rule: `decide()` is a pure function. Given the same
`GameState`, it always returns the same `Decision`. No `performance.now()`,
no random, no file IO. This is what lets us iterate on behavior
confidently — see [[iteration-log]] for why this matters.

## Why `StateTracker` exists

Velocity needs prior position. The naive place to keep "last position
per enemy" would be module-level mutable state in `state.ts`, but
then tests of `decide()` couldn't get it. Instead, `StateTracker`
is an **instantiated** class — `index.ts` creates one per session,
passes it around. Its internal map of `id → {x, y, t}` is private.

`readGameState` stays pure-ish (side-effect is the `evaluate` call,
not a state mutation). `StateTracker.read(page)` wraps it and
injects measured `vx/vy` into each enemy before returning.

See [[fragilities]] for why we measure velocity instead of trusting
`slither.sp` — the v1 units bug cost us significant survival time.

## Why `__name` polyfill in `launcher.ts`

tsx (esbuild) emits `__name(...)` wrappers around named functions
in the compiled output. When that compiled JS runs inside
`page.evaluate`, the helper isn't there and you get
`ReferenceError: __name is not defined`. We define a no-op
`window.__name = (fn) => fn` via `page.addInitScript` before any
navigation. Don't remove it — all `page.evaluate` bodies will break.

## Tick pipeline (one iteration)

```
tracker.read(page)          ~30 ms (page.evaluate + serialization)
  → GameState
decide(state, config, ...)  <1 ms (pure JS)
  → Decision
steer(page, target, canvas) ~0.5 ms (OS mouse move)
waitForTimeout(config)      ~5 ms (configured)
                            ─────
                            ≈33 ms per tick, locked to game's 30 fps
```

The floor is `page.evaluate`. Going below that requires Chrome
DevTools Protocol streaming or injecting a persistent WebSocket —
see [[future-work]].

## See also

- [[game-internals]] for what's inside `GameState`
- [[decision-layer]] for how `Decision` is produced
- [[fragilities#velocity-units-bug]] for why `StateTracker` matters
