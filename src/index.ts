import type { Page } from 'playwright';
import { config } from './config.js';
import { decide, type EncirclementState } from './decision.js';
import { enterGame, launchBrowser, respawn } from './launcher.js';
import { logger } from './logger.js';
import { StateTracker, type GameState } from './state.js';
import { getCanvasRect, steer, type CanvasRect } from './steering.js';
import {
  appendCsvRow,
  ensureCsv,
  inferDeathCause,
  summarize,
  type LifeRecord,
} from './stats.js';

interface LifeOutcome {
  ticks: number;
  finalLength: number;
  seconds: number;
  lastLiveState: GameState | null;
  meanTickMs: number;
  minCorridorDeg: number;
  encirclementEvents: number;
}

async function playOneLife(
  page: Page,
  canvas: CanvasRect,
  tracker: StateTracker,
): Promise<LifeOutcome> {
  tracker.resetForNewLife();
  let ticks = 0;
  let idlePhase = 0;
  let lastLength = 0;
  let lastLiveState: GameState | null = null;
  let minCorridorDeg = 360;
  let encirclementEvents = 0;
  let lastEncState: EncirclementState = 'safe';
  const lifeStart = performance.now();

  for (;;) {
    const state = await tracker.read(page);
    if (!state.alive || !state.player) {
      return {
        ticks,
        finalLength: lastLength,
        seconds: (performance.now() - lifeStart) / 1000,
        lastLiveState,
        meanTickMs: tracker.meanTickMs(),
        minCorridorDeg,
        encirclementEvents,
      };
    }
    lastLiveState = state;
    lastLength = state.player.length;

    idlePhase += config.idleSweepRadians;
    const decision = decide(state, config, idlePhase, tracker.meanTickMs() || undefined);
    await steer(page, decision.targetAngle, canvas);
    ticks++;

    // Encirclement bookkeeping.
    const enc = decision.encirclement;
    if (enc.corridorDeg < minCorridorDeg) minCorridorDeg = enc.corridorDeg;
    if (enc.state !== lastEncState) {
      logger.info('encirclement state', {
        from: lastEncState,
        to: enc.state,
        corridorDeg: enc.corridorDeg.toFixed(1),
        corridorAngle: enc.corridorCenterAngle.toFixed(2),
      });
      if (enc.state === 'encircled') encirclementEvents++;
      lastEncState = enc.state;
    }

    logger.debug('corridor', { t: ticks, deg: enc.corridorDeg.toFixed(1), state: enc.state });

    if (ticks % 30 === 0) {
      logger.debug('tick', {
        t: ticks,
        reason: decision.reason,
        target: decision.targetAngle.toFixed(2),
        ang: state.player.angle.toFixed(2),
        len: state.player.length,
        enemies: state.enemies.length,
        threats: decision.threats,
        food: decision.foodScore.toFixed(2),
        edge: decision.distToEdge.toFixed(0),
        corridor: enc.corridorDeg.toFixed(0),
        tickMs: tracker.meanTickMs().toFixed(1),
      });
    }

    await page.waitForTimeout(config.tickIntervalMs);
  }
}

async function main(): Promise<void> {
  const { browser, page } = await launchBrowser();
  const records: LifeRecord[] = [];
  const tracker = new StateTracker();

  ensureCsv(config.csvPath);

  try {
    await enterGame(page);
    const canvas = await getCanvasRect(page);
    logger.info('canvas rect', canvas);

    for (let i = 1; i <= config.maxRestarts; i++) {
      logger.info(`life ${i}/${config.maxRestarts} starting`);
      const outcome = await playOneLife(page, canvas, tracker);

      const deathCause = inferDeathCause(outcome.lastLiveState);
      const record: LifeRecord = {
        lifeIndex: i,
        survivalSeconds: outcome.seconds,
        finalLength: outcome.finalLength,
        deathCause,
        minCorridorDeg: outcome.minCorridorDeg,
        encirclementEvents: outcome.encirclementEvents,
        tickIntervalActualMs: outcome.meanTickMs,
      };
      appendCsvRow(config.csvPath, record);
      records.push(record);
      logger.info(`life ${i} ended`, record);

      if (i < config.maxRestarts) {
        await page.waitForTimeout(1500);
        try {
          await respawn(page);
        } catch (err) {
          logger.error('respawn failed', err);
          break;
        }
      }
    }

    const s = summarize(records);
    logger.info('session summary', {
      livesPlayed: records.length,
      meanSeconds: s.mean.toFixed(1),
      minSeconds: s.min.toFixed(1),
      maxSeconds: s.max.toFixed(1),
      mapEdgeDeaths: s.edgeDeaths,
      csv: config.csvPath,
    });

    await page.waitForTimeout(2000);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  logger.error('fatal', err);
  process.exit(1);
});
