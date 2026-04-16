import type { BotConfig } from './config.js';
import type { EnemySnake, GameState, MapBoundary, PlayerSnake } from './state.js';

export type DecisionReason = 'avoid' | 'avoid-edge' | 'food' | 'idle-sweep';

export interface Decision {
  targetAngle: number;
  reason: DecisionReason;
  threats: number;
  foodScore: number;
  distToEdge: number;
}

interface BlockedBand {
  center: number;
  halfWidth: number;
}

const TWO_PI = Math.PI * 2;

function normalize(a: number): number {
  let x = a;
  while (x <= -Math.PI) x += TWO_PI;
  while (x > Math.PI) x -= TWO_PI;
  return x;
}

function angularDist(a: number, b: number): number {
  return Math.abs(normalize(a - b));
}

function inBand(angle: number, band: BlockedBand): boolean {
  return angularDist(angle, band.center) <= band.halfWidth;
}

/**
 * Returns true if `angle` falls inside any blocked band.
 */
function blocked(angle: number, bands: BlockedBand[]): boolean {
  return bands.some((b) => inBand(angle, b));
}

/**
 * Find the nearest angle to `desired` that falls outside all blocked bands.
 * Walks outward in 5° steps on both sides; returns `desired` if already clear.
 */
function nearestClear(desired: number, bands: BlockedBand[]): number {
  if (!blocked(desired, bands)) return desired;
  const step = (5 * Math.PI) / 180;
  for (let i = 1; i <= 72; i++) {
    const offset = i * step;
    const a = normalize(desired + offset);
    if (!blocked(a, bands)) return a;
    const b = normalize(desired - offset);
    if (!blocked(b, bands)) return b;
  }
  // Entire circle blocked — return opposite of the densest blocked direction.
  return normalize(desired + Math.PI);
}

/**
 * Compute blocked angular bands from enemy snake head + body segments
 * within the avoidance radius. Each segment produces a band whose
 * half-width grows as the threat approaches.
 */
function computeThreats(
  player: PlayerSnake,
  enemies: EnemySnake[],
  avoidanceWorldRadius: number,
  playerSegRadius: number,
  lookaheadTicks: number,
  tickIntervalMs: number,
): BlockedBand[] {
  const bands: BlockedBand[] = [];
  // Approximate tick length in seconds for velocity projection.
  const dt = (tickIntervalMs / 1000) * lookaheadTicks;

  for (const e of enemies) {
    const enemySegWorldRadius = 29 * (e.scale ?? 1); // slither segment ≈29 world units at scale 1
    const safetyBuffer = enemySegWorldRadius + playerSegRadius + 60;

    const points: Array<{ x: number; y: number; weight: number }> = [];

    // Current head — heaviest weight, it's the only part that actively chases.
    points.push({ x: e.x, y: e.y, weight: 1.8 });

    // Projected future head position (lead-target). Helps us dodge snakes
    // heading straight at us before their current position enters our band.
    const vx = Math.cos(e.angle) * e.speed;
    const vy = Math.sin(e.angle) * e.speed;
    points.push({ x: e.x + vx * dt, y: e.y + vy * dt, weight: 1.5 });

    for (const s of e.segments) {
      points.push({ x: s.x, y: s.y, weight: 1.0 });
    }

    for (const p of points) {
      const dx = p.x - player.x;
      const dy = p.y - player.y;
      const dist = Math.hypot(dx, dy);
      if (dist > avoidanceWorldRadius) continue;
      if (dist < 1) continue;
      const angle = Math.atan2(dy, dx);
      const half = Math.min(Math.atan2(safetyBuffer, dist) * p.weight, Math.PI / 2);
      bands.push({ center: angle, halfWidth: half });
    }
  }
  return bands;
}

/**
 * Pick the best food direction by angular bucketing. Each food contributes
 * size/distance^0.5 to its bucket; buckets whose center angle falls inside
 * any blocked band are zeroed before ranking so food never pulls us into
 * a threat cone.
 */
function bestFoodAngle(
  player: PlayerSnake,
  foods: GameState['foods'],
  foodWorldRadius: number,
  blockedBands: BlockedBand[],
): { angle: number; score: number } | null {
  const BUCKETS = 36;
  const bucketScore = new Array<number>(BUCKETS).fill(0);

  for (const f of foods) {
    const dx = f.x - player.x;
    const dy = f.y - player.y;
    const dist = Math.hypot(dx, dy);
    if (dist > foodWorldRadius || dist < 1) continue;
    const angle = Math.atan2(dy, dx);
    const bucket = Math.floor(((angle + Math.PI) / TWO_PI) * BUCKETS) % BUCKETS;
    bucketScore[bucket] += (f.size || 1) / Math.sqrt(dist);
  }

  // Mask buckets whose center angle is blocked.
  for (let i = 0; i < BUCKETS; i++) {
    const center = normalize(((i + 0.5) / BUCKETS) * TWO_PI - Math.PI);
    if (blocked(center, blockedBands)) bucketScore[i] = 0;
  }

  let bestBucket = -1;
  let bestScore = 0;
  for (let i = 0; i < BUCKETS; i++) {
    if (bucketScore[i] > bestScore) {
      bestScore = bucketScore[i];
      bestBucket = i;
    }
  }
  if (bestBucket < 0) return null;

  const angle = normalize(((bestBucket + 0.5) / BUCKETS) * TWO_PI - Math.PI);
  return { angle, score: bestScore };
}

/**
 * Distance from the player to the nearest map-edge point.
 * Returns positive when inside the disk, 0 when on the edge, negative outside.
 */
export function distanceToEdge(player: PlayerSnake, map: MapBoundary): number {
  const dx = player.x - map.centerX;
  const dy = player.y - map.centerY;
  const distFromCenter = Math.hypot(dx, dy);
  return map.radius - distFromCenter;
}

/**
 * When the player nears the map edge, block the outward-facing angular
 * arc. Safety distance maps to band half-width: the closer to the wall,
 * the wider the blocked arc.
 */
function computeEdgeBand(
  player: PlayerSnake,
  map: MapBoundary,
  safetyWorldUnits: number,
): BlockedBand | null {
  const distToEdge = distanceToEdge(player, map);
  if (distToEdge > safetyWorldUnits) return null;

  // Outward direction = from map center toward player.
  const outward = Math.atan2(player.y - map.centerY, player.x - map.centerX);

  // As distToEdge → 0, band grows toward a ±π/2 arc (half-plane blocked).
  // Linear ramp: at distToEdge = safety → π/6 (30°); at distToEdge ≤ 0 → π/2 (90°).
  const t = Math.max(0, Math.min(1, distToEdge / safetyWorldUnits));
  const halfWidth = Math.PI / 2 - t * (Math.PI / 3);

  return { center: outward, halfWidth };
}

/**
 * Pure decision function. Takes a game-state snapshot and returns the
 * target heading angle plus the reason for the decision.
 */
export function decide(state: GameState, config: BotConfig, idlePhase: number): Decision {
  if (!state.player) {
    return { targetAngle: 0, reason: 'idle-sweep', threats: 0, foodScore: 0, distToEdge: Infinity };
  }
  const player = state.player;

  // Convert pixel radii to world units via viewport scale.
  const scale = state.viewport.scale || 1;
  const avoidanceWorldR = config.avoidanceRadiusPx / scale;
  const foodWorldR = config.foodRadiusPx / scale;

  // Approximate player segment radius (pixels scaled into world).
  const playerSegRadius = 29 * (player.scale ?? 1);

  const enemyBands = computeThreats(
    player,
    state.enemies,
    avoidanceWorldR,
    playerSegRadius,
    config.collisionLookaheadTicks,
    config.tickIntervalMs,
  );

  // Map-edge avoidance treated as another blocked band. Allow config override.
  const mapCenter = config.mapCenterOverride ?? { x: state.map.centerX, y: state.map.centerY };
  const mapRadius = config.mapRadiusOverride ?? state.map.radius;
  const mapBoundary: MapBoundary = {
    centerX: mapCenter.x,
    centerY: mapCenter.y,
    radius: mapRadius,
  };
  const edgeBand = computeEdgeBand(player, mapBoundary, config.mapEdgeSafetyWorldUnits);
  const distToEdge = distanceToEdge(player, mapBoundary);

  const allBands = edgeBand ? [...enemyBands, edgeBand] : enemyBands;

  // Start with current heading.
  const idle = normalize(player.angle + idlePhase);
  let desired = idle;
  let reason: DecisionReason = 'idle-sweep';
  let foodScore = 0;

  const food = bestFoodAngle(player, state.foods, foodWorldR, allBands);
  if (food) {
    desired = food.angle;
    reason = 'food';
    foodScore = food.score;
  }

  const finalAngle = nearestClear(desired, allBands);
  if (finalAngle !== desired) {
    // Distinguish edge-only deflection from enemy deflection, so logs
    // and stats can tell the two apart.
    const enemyClear = !blocked(desired, enemyBands);
    reason = enemyClear && edgeBand ? 'avoid-edge' : 'avoid';
  }

  return {
    targetAngle: finalAngle,
    reason,
    threats: enemyBands.length + (edgeBand ? 1 : 0),
    foodScore,
    distToEdge,
  };
}
