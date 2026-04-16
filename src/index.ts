import type { Page } from 'playwright';
import { config } from './config.js';
import { decide } from './decision.js';
import { enterGame, launchBrowser, respawn } from './launcher.js';
import { logger } from './logger.js';
import { readGameState, type GameState } from './state.js';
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
}

async function playOneLife(page: Page, canvas: CanvasRect): Promise<LifeOutcome> {
  let ticks = 0;
  let idlePhase = 0;
  let lastLength = 0;
  let lastLiveState: GameState | null = null;

  for (;;) {
    const state = await readGameState(page);
    if (!state.alive || !state.player) {
      return {
        ticks,
        finalLength: lastLength,
        seconds: (ticks * config.tickIntervalMs) / 1000,
        lastLiveState,
      };
    }
    lastLiveState = state;
    lastLength = state.player.length;

    idlePhase += config.idleSweepRadians;
    const decision = decide(state, config, idlePhase);
    await steer(page, decision.targetAngle, canvas);
    ticks++;

    if (ticks % 20 === 0) {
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
      });
    }

    await page.waitForTimeout(config.tickIntervalMs);
  }
}

async function main(): Promise<void> {
  const { browser, page } = await launchBrowser();
  const records: LifeRecord[] = [];

  ensureCsv(config.csvPath);

  try {
    await enterGame(page);
    const canvas = await getCanvasRect(page);
    logger.info('canvas rect', canvas);

    for (let i = 1; i <= config.maxRestarts; i++) {
      logger.info(`life ${i}/${config.maxRestarts} starting`);
      const outcome = await playOneLife(page, canvas);

      const deathCause = inferDeathCause(outcome.lastLiveState);
      const record: LifeRecord = {
        lifeIndex: i,
        survivalSeconds: outcome.seconds,
        finalLength: outcome.finalLength,
        deathCause,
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
