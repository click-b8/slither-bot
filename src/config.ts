export interface BotConfig {
  nickname: string;
  url: string;

  maxRestarts: number;

  tickIntervalMs: number;

  avoidanceRadiusPx: number;
  foodRadiusPx: number;

  /** Wider sphere used for encirclement detection (2× avoidance). */
  encirclementRadiusPx: number;
  /** Number of angular buckets for encirclement scan. */
  encirclementBuckets: number;

  collisionLookaheadTicks: number;

  idleSweepRadians: number;

  // Map boundary. If null, read live from window.grd; otherwise use these
  // values (for testing or if the global ever changes name).
  mapCenterOverride: { x: number; y: number } | null;
  mapRadiusOverride: number | null;

  // Start pulling away from the wall when within this many world units.
  mapEdgeSafetyWorldUnits: number;

  csvPath: string;

  headless: boolean;
  slowMoMs: number;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
}

export const config: BotConfig = {
  nickname: 'claude-bot',
  url: 'https://slither.io',

  maxRestarts: 5,
  tickIntervalMs: 5,

  avoidanceRadiusPx: 300,
  foodRadiusPx: 500,
  encirclementRadiusPx: 600,
  encirclementBuckets: 24,

  collisionLookaheadTicks: 14,
  idleSweepRadians: 0.03,

  mapCenterOverride: null,
  mapRadiusOverride: null,
  mapEdgeSafetyWorldUnits: 1500,

  csvPath: 'stats.csv',

  headless: false,
  slowMoMs: 0,
  logLevel: 'info',
};
