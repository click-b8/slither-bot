# slither.io bot — project wiki

#index

Internal reference for anyone about to touch this code. Written for
future-us — assume the reader has never seen slither.io before.

## Reading order

Start here, in order. Each note is ≤300 lines and links forward.

1. [[architecture]] — the three-layer seam (state → decision → steering),
   what runs in Node vs what runs inside the page, what's pure vs
   side-effectful.
2. [[game-internals]] — which `window.*` globals we read, what the
   minified field names mean, how to rediscover them with
   `npm run inspect` when a game update breaks things.
3. [[decision-layer]] — the priority stack inside `decide()`, every
   config knob and what it actually controls, what we tried and
   removed.
4. [[fragilities]] — every way this bot can quietly break. Read this
   before you touch production behavior. The velocity-units bug
   story lives here.
5. [[iteration-log]] — v1 vs v2 measurements, what each ablation
   proved. The reason we trust (or don't trust) specific claims in
   the other notes.
6. [[future-work]] — things we deliberately didn't build. Scoped
   enough that you can pick one up cold.

## How to test "was this wiki written right?"

If you clone the repo, read this page, and **can safely touch
`decision.ts` within an hour**, the wiki's doing its job. If you
find yourself guessing at what a config knob does or whether a
field name is stable, fix the note — don't just work around it.

## Tag legend

- `#architecture` — structural decisions, seam choices
- `#decision` — behavior policy inside `decide()`
- `#observability` — logs, CSV, corridor metric, stats
- `#fragility` — ways this can silently break
- `#game-internals` — slither.io's own JS objects
- `#measurement` — claims backed by a specific ablation run

## File map

```
src/
  config.ts      tunables — read before tweaking
  state.ts       typed page-reader + StateTracker (velocity)
  decision.ts    pure decide(state) → targetAngle
  steering.ts    canvas-relative mousemove
  launcher.ts    Playwright: open, consent, play, respawn
  stats.ts       CSV writer + death-cause inference
  inspect.ts     discovery probe (one-off, not in loop)
  index.ts       main loop: spawn → tick → die → respawn
obsidian/        this wiki
```

## See also

- `README.md` at repo root — install & run instructions, public-facing
  fragilities list. This wiki goes deeper than that.
