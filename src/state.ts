import type { Page } from 'playwright';

export interface Segment {
  x: number;
  y: number;
}

export interface EnemySnake {
  id: number;
  name: string;
  x: number;
  y: number;
  angle: number;
  speed: number;
  scale: number;
  segments: Segment[];
  /** Measured world-units/sec velocity from position delta across ticks.
   *  Falls back to angle*speed on first observation of this enemy. */
  vx: number;
  vy: number;
  /** True when vx/vy came from a real position delta (not the fallback). */
  velocityMeasured: boolean;
}

export interface PlayerSnake {
  id: number;
  name: string;
  x: number;
  y: number;
  angle: number;
  wantedAngle: number;
  speed: number;
  scale: number;
  length: number;
}

export interface FoodPellet {
  x: number;
  y: number;
  size: number;
}

export interface Viewport {
  x: number;
  y: number;
  scale: number;
  width: number;
  height: number;
}

export interface MapBoundary {
  centerX: number;
  centerY: number;
  radius: number;
}

export interface GameState {
  alive: boolean;
  player: PlayerSnake | null;
  enemies: EnemySnake[];
  foods: FoodPellet[];
  viewport: Viewport;
  canvas: { width: number; height: number } | null;
  map: MapBoundary;
}

/**
 * Reads a full game-state snapshot from the page. Must be called after
 * the player is in-game (window.slither populated).
 *
 * If window.slither becomes null (player dead), returns { alive: false }.
 */
export async function readGameState(page: Page): Promise<GameState> {
  return page.evaluate(() => {
    const w: any = window;

    const grd = typeof w.grd === 'number' ? w.grd : 32550;
    const map = { centerX: grd, centerY: grd, radius: grd };

    const me = w.slither;
    if (!me || typeof me.xx !== 'number') {
      return {
        alive: false,
        player: null,
        enemies: [],
        foods: [],
        viewport: { x: w.view_xx ?? 0, y: w.view_yy ?? 0, scale: w.gsc ?? 1, width: 0, height: 0 },
        canvas: null,
        map,
      };
    }

    // Canvas: slither.io's main game canvas is the largest canvas in the DOM.
    const canvasEls = Array.from(document.querySelectorAll('canvas')) as HTMLCanvasElement[];
    const mainCanvas = canvasEls.reduce(
      (best, c) => (!best || c.width * c.height > best.width * best.height ? c : best),
      null as HTMLCanvasElement | null,
    );

    const player = {
      id: me.id,
      name: me.nk,
      x: me.xx,
      y: me.yy,
      angle: me.ang,
      wantedAngle: me.wang,
      speed: me.sp,
      scale: me.sc,
      length: Array.isArray(me.pts) ? me.pts.length : 0,
    };

    const slithers: any[] = Array.isArray(w.slithers) ? w.slithers : [];
    const enemies = slithers
      .filter((s) => s && s.id !== me.id && typeof s.xx === 'number')
      .map((s) => ({
        id: s.id,
        name: s.nk ?? '',
        x: s.xx,
        y: s.yy,
        angle: s.ang ?? 0,
        speed: s.sp ?? 0,
        scale: s.sc ?? 1,
        segments: Array.isArray(s.pts)
          ? s.pts
              .filter((p: any) => p && typeof p.xx === 'number' && !p.dying)
              .map((p: any) => ({ x: p.xx, y: p.yy }))
          : [],
        // Velocity is filled in by StateTracker after the evaluate returns.
        vx: 0,
        vy: 0,
        velocityMeasured: false,
      }));

    const rawFoods: any[] = Array.isArray(w.foods) ? w.foods : [];
    const foods = rawFoods
      .filter((f) => f && typeof f.xx === 'number')
      .map((f) => ({ x: f.xx, y: f.yy, size: f.sz ?? 0 }));

    const viewport = {
      x: w.view_xx ?? 0,
      y: w.view_yy ?? 0,
      scale: w.gsc ?? 1,
      width: mainCanvas?.width ?? 0,
      height: mainCanvas?.height ?? 0,
    };

    return {
      alive: true,
      player,
      enemies,
      foods,
      viewport,
      canvas: mainCanvas ? { width: mainCanvas.width, height: mainCanvas.height } : null,
      map,
    };
  });
}

/**
 * Stateful wrapper around readGameState: tracks per-enemy positions
 * across ticks so we can report measured velocity and records tick
 * durations for observability.
 */
export class StateTracker {
  private lastEnemyPositions = new Map<number, { x: number; y: number; t: number }>();
  private lastTickT = 0;
  private tickDurationsMs: number[] = [];

  async read(page: Page): Promise<GameState> {
    const state = await readGameState(page);
    const now = performance.now();

    if (this.lastTickT > 0) {
      this.tickDurationsMs.push(now - this.lastTickT);
    }
    this.lastTickT = now;

    for (const e of state.enemies) {
      const prev = this.lastEnemyPositions.get(e.id);
      if (prev) {
        const dt = (now - prev.t) / 1000;
        if (dt > 0 && dt < 0.5) {
          e.vx = (e.x - prev.x) / dt;
          e.vy = (e.y - prev.y) / dt;
          e.velocityMeasured = true;
        } else {
          e.vx = Math.cos(e.angle) * e.speed;
          e.vy = Math.sin(e.angle) * e.speed;
        }
      } else {
        e.vx = Math.cos(e.angle) * e.speed;
        e.vy = Math.sin(e.angle) * e.speed;
      }
      this.lastEnemyPositions.set(e.id, { x: e.x, y: e.y, t: now });
    }

    // Drop entries for enemies no longer visible (out of view / despawned).
    const alive = new Set(state.enemies.map((e) => e.id));
    for (const id of this.lastEnemyPositions.keys()) {
      if (!alive.has(id)) this.lastEnemyPositions.delete(id);
    }

    return state;
  }

  /** Mean measured wall-clock tick interval in ms. Starts empty. */
  meanTickMs(): number {
    if (this.tickDurationsMs.length === 0) return 0;
    const sum = this.tickDurationsMs.reduce((s, x) => s + x, 0);
    return sum / this.tickDurationsMs.length;
  }

  /** Call at life boundary so the next life's tick stats don't include the
   *  big gap during respawn. Keeps lifetime-history off. */
  resetForNewLife(): void {
    this.lastEnemyPositions.clear();
    this.lastTickT = 0;
    this.tickDurationsMs = [];
  }
}

/**
 * Convert a world coordinate to a screen (canvas-relative) pixel.
 * slither.io's transform: screen = canvas_center + (world - view) * scale.
 */
export function worldToScreen(
  worldX: number,
  worldY: number,
  vp: Viewport,
): { x: number; y: number } {
  return {
    x: vp.width / 2 + (worldX - vp.x) * vp.scale,
    y: vp.height / 2 + (worldY - vp.y) * vp.scale,
  };
}
