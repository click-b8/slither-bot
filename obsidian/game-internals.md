# slither.io JS internals

#game-internals #fragility

Everything we pull off the page lives under `window.*`. Field names
are minified and have changed between game versions. Values below
were verified against the live site during v1/v2 development — if
any stop returning expected data, run `npm run inspect` and update
`src/state.ts`.

## Top-level globals

| Global         | Type   | Meaning                                       |
|----------------|--------|-----------------------------------------------|
| `slither`      | object | Player snake. `null` after death.             |
| `slithers`     | array  | **All** snakes including player. Filter `id`. |
| `foods`        | array  | Food pellets (sparse — skip falsy slots).     |
| `preys`        | array  | Ejected mass / medium pellets. Usually empty. |
| `sectors`      | array  | Grid sectors. Length 0 in modern builds — don't rely on this for enemies. |
| `view_xx`      | number | Viewport center world-x.                      |
| `view_yy`      | number | Viewport center world-y.                      |
| `gsc`          | number | Global scale factor (world → screen).         |
| `grd`          | number | Map radius (and map center = `(grd, grd)`). ≈ 32550. |
| `flux_grd`     | number | Food spawn radius. Don't use for boundary.    |

### Map geometry

The world is a disk of radius `grd` centered at `(grd, grd)`. We
read `grd` dynamically every tick (with a fallback constant of
`32550`) so we adapt if a future update changes it. See
`src/state.ts#readGameState` and `src/decision.ts#distanceToEdge`.

## Snake fields (player or enemy)

Used on both `slither` and each `slithers[i]`.

| Field  | Meaning                                                 |
|--------|---------------------------------------------------------|
| `id`   | Numeric id. Stable within a life.                       |
| `nk`   | Nickname string.                                        |
| `xx`   | Head world-x.                                           |
| `yy`   | Head world-y.                                           |
| `ang`  | Current heading (radians, atan2: 0=east, +π/2=south).   |
| `wang` | Wanted heading (derived from mouse position).           |
| `sp`   | Speed — **units per tick at ~30 fps, NOT per second.** See [[fragilities#velocity-units-bug]]. |
| `sc`   | Scale (size multiplier; grows with eating).             |
| `pts`  | Body segments. Each has `xx`, `yy`, `dying`.            |

### `pts` — the segment ring

`pts` is a ring buffer, not a dense list of "current" segments.
Expect entries with `dying: true` — these are recycled / stale
slots. Filter them out when using `pts` as the body. See
`src/state.ts#readGameState`.

## Food pellet fields

Each `foods[i]` (skip null/undefined slots):

| Field  | Meaning                                              |
|--------|------------------------------------------------------|
| `xx`   | World-x.                                             |
| `yy`   | World-y.                                             |
| `sz`   | Size/value. Basic pellet ≈ 4.8; bigger bits > 9.     |

## Rediscovery procedure

`npm run inspect` runs `src/inspect.ts`, which:

1. Launches the game and enters it under the current bot nickname.
2. Waits a few seconds for sectors / food to populate.
3. Scans all top-level window keys for **arrays whose elements look
   like snakes** (have `xx`, `yy`, `ang`, `pts`) — finds `slithers`
   by signature, not by name.
4. Reports back the field names of `slither`, `slithers[0]`,
   `foods[0]`, and known numerical constants (`grd`, `flux_grd`, ...).

If a game update renames `xx`/`yy` to `a`/`b`, the signature probe
will still find the right array; update the mapping in `src/state.ts`.

## The `__name` gotcha

tsx/esbuild injects `__name(fn, "name")` helpers. When a
`page.evaluate(() => {...})` body contains named arrow expressions
or destructuring, the compiled output may reference `__name` which
doesn't exist inside the page context. We polyfill it in
`src/launcher.ts`:

```ts
await page.addInitScript(() => {
  (globalThis as any).__name = (fn: any) => fn;
});
```

If a new `evaluate` body starts throwing `ReferenceError: __name`,
this is why — make sure `launcher.ts` ran `addInitScript` before
the evaluate. Navigation resets init scripts, so the `addInitScript`
call must happen before every `page.goto`.

## See also

- [[architecture]] for where these reads happen in the pipeline
- [[fragilities]] for how game updates break this list
- `src/state.ts` — canonical mapping of these fields to our types
- `src/inspect.ts` — the rediscovery probe
