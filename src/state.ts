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
