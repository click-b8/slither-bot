import fs from 'node:fs';
import path from 'node:path';
import type { GameState, PlayerSnake } from './state.js';
import { distanceToEdge } from './decision.js';

export type DeathCause = 'enemy_collision' | 'map_edge' | 'unknown';

export interface LifeRecord {
  lifeIndex: number;
  survivalSeconds: number;
  finalLength: number;
  deathCause: DeathCause;
  minCorridorDeg: number;
  encirclementEvents: number;
  tickIntervalActualMs: number;
}

/**
 * Infer death cause from the last observed live state. Priority:
 * - If player's head was within `mapEdgeThreshold` of the map boundary,
 *   it's map_edge (walls kill on contact in slither.io).
 * - Else if any enemy segment was within `enemyContactThreshold` of
 *   the player's head, it's enemy_collision.
 * - Else unknown.
 */
export function inferDeathCause(
  lastState: GameState | null,
  mapEdgeThreshold = 80,
  enemyContactThreshold = 120,
): DeathCause {
  if (!lastState || !lastState.player) return 'unknown';
  const p: PlayerSnake = lastState.player;

  const distEdge = distanceToEdge(p, lastState.map);
  if (distEdge < mapEdgeThreshold) return 'map_edge';

  for (const e of lastState.enemies) {
    const points: Array<{ x: number; y: number }> = [{ x: e.x, y: e.y }, ...e.segments];
    for (const pt of points) {
      const d = Math.hypot(pt.x - p.x, pt.y - p.y);
      if (d < enemyContactThreshold) return 'enemy_collision';
    }
  }
  return 'unknown';
}

const CSV_HEADER =
  'life_index,survival_seconds,final_length,death_cause,min_corridor_deg,encirclement_events,tick_interval_actual_ms\n';

export function ensureCsv(csvPath: string): void {
  const abs = path.resolve(csvPath);
  if (!fs.existsSync(abs)) {
    fs.writeFileSync(abs, CSV_HEADER);
  }
}

export function appendCsvRow(csvPath: string, r: LifeRecord): void {
  const abs = path.resolve(csvPath);
  const line =
    `${r.lifeIndex},${r.survivalSeconds.toFixed(2)},${r.finalLength},${r.deathCause},` +
    `${r.minCorridorDeg.toFixed(1)},${r.encirclementEvents},${r.tickIntervalActualMs.toFixed(1)}\n`;
  fs.appendFileSync(abs, line);
}

export function summarize(records: LifeRecord[]): {
  mean: number;
  min: number;
  max: number;
  edgeDeaths: number;
} {
  if (records.length === 0) return { mean: 0, min: 0, max: 0, edgeDeaths: 0 };
  const secs = records.map((r) => r.survivalSeconds);
  return {
    mean: secs.reduce((s, x) => s + x, 0) / secs.length,
    min: Math.min(...secs),
    max: Math.max(...secs),
    edgeDeaths: records.filter((r) => r.deathCause === 'map_edge').length,
  };
}
