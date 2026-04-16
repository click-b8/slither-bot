/**
 * Map-boundary discovery. Scans window globals for numeric constants
 * that look like map radius/center, and logs everything matching
 * common slither.io conventions (grd, mscps, etc.).
 */
import { enterGame, launchBrowser } from './launcher.js';
import { logger } from './logger.js';

async function main(): Promise<void> {
  const { browser, page } = await launchBrowser();

  try {
    await enterGame(page);
    await page.waitForTimeout(2000);

    const report = await page.evaluate(() => {
      const w: any = window;

      // Known historical slither.io constants
      const known: Record<string, unknown> = {};
      for (const k of [
        'grd',
        'mscps',
        'sector_size',
        'MAX_SNAKE_LENGTH_MEGA',
        'high_quality',
        'want_quality',
        'view_dist',
        'vfr',
        'xmount',
        'ymount',
      ]) {
        if (k in w) known[k] = w[k];
      }

      // Any top-level numeric globals larger than 10_000 (likely map-scale)
      const bigNumbers: Record<string, number> = {};
      for (const k of Object.keys(w)) {
        let v: any;
        try {
          v = w[k];
        } catch {
          continue;
        }
        if (typeof v === 'number' && Math.abs(v) > 10_000 && Math.abs(v) < 100_000) {
          bigNumbers[k] = v;
        }
      }

      // Player & viewport for cross-reference
      const slither = w.slither;
      const player = slither
        ? { x: slither.xx, y: slither.yy, ang: slither.ang }
        : null;
      const view = { x: w.view_xx, y: w.view_yy, scale: w.gsc };

      // Most food pellets are scattered across the whole map — their
      // bounding box tells us the effective play area.
      const foods = Array.isArray(w.foods) ? w.foods.filter((f: any) => f) : [];
      let minX = Infinity,
        maxX = -Infinity,
        minY = Infinity,
        maxY = -Infinity;
      let sumX = 0,
        sumY = 0;
      for (const f of foods) {
        minX = Math.min(minX, f.xx);
        maxX = Math.max(maxX, f.xx);
        minY = Math.min(minY, f.yy);
        maxY = Math.max(maxY, f.yy);
        sumX += f.xx;
        sumY += f.yy;
      }
      const foodBbox = foods.length
        ? {
            count: foods.length,
            minX: Math.round(minX),
            maxX: Math.round(maxX),
            minY: Math.round(minY),
            maxY: Math.round(maxY),
            avgX: Math.round(sumX / foods.length),
            avgY: Math.round(sumY / foods.length),
          }
        : null;

      return { known, bigNumbers, player, view, foodBbox };
    });

    logger.info('--- map constants discovery ---');
    console.log(JSON.stringify(report, null, 2));

    await page.waitForTimeout(3000);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  logger.error('inspect failed', err);
  process.exit(1);
});
