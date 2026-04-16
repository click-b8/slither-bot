import { chromium, type Browser, type Page } from 'playwright';
import { config } from './config.js';
import { logger } from './logger.js';

export interface LaunchHandles {
  browser: Browser;
  page: Page;
}

export async function launchBrowser(): Promise<LaunchHandles> {
  const browser = await chromium.launch({
    headless: config.headless,
    slowMo: config.slowMoMs,
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  // tsx/esbuild emits `__name` helpers inside page.evaluate bodies; polyfill
  // it in the page context so the functions run without ReferenceError.
  await page.addInitScript(() => {
    (globalThis as any).__name = (fn: any) => fn;
  });
  return { browser, page };
}

async function dismissConsent(page: Page): Promise<void> {
  // slither.io's CMP (when shown) typically exposes a button with text like
  // "AGREE", "Consent", or "Accept All". Frames vary by region. Search shallowly.
  const tries: Array<() => Promise<boolean>> = [
    async () => {
      const btn = page.locator('button:has-text("AGREE")').first();
      if (await btn.isVisible().catch(() => false)) {
        await btn.click();
        return true;
      }
      return false;
    },
    async () => {
      const btn = page.locator('button:has-text("Accept")').first();
      if (await btn.isVisible().catch(() => false)) {
        await btn.click();
        return true;
      }
      return false;
    },
    async () => {
      for (const frame of page.frames()) {
        const btn = frame.locator('button:has-text("AGREE"), button:has-text("Accept")').first();
        if (await btn.isVisible().catch(() => false)) {
          await btn.click();
          return true;
        }
      }
      return false;
    },
  ];
  for (const attempt of tries) {
    if (await attempt().catch(() => false)) {
      logger.info('Dismissed consent banner');
      return;
    }
  }
  logger.debug('No consent banner present (or already dismissed)');
}

async function clickPlayAndWaitForSpawn(page: Page): Promise<void> {
  const playSelector = '#playh .btnt.sadg1, div.btnt.sadg1';
  await page.waitForSelector(playSelector, { state: 'visible', timeout: 30_000 });
  await page.click(playSelector);
  logger.info('Clicked Play');

  await page.waitForFunction(
    () => {
      const w = window as any;
      return w.slither && typeof w.slither === 'object';
    },
    { timeout: 20_000 },
  );
  logger.info('In-game: window.slither is live');
}

export async function enterGame(page: Page): Promise<void> {
  logger.info('Navigating to', config.url);
  await page.goto(config.url, { waitUntil: 'domcontentloaded' });

  await page.waitForSelector('#nick', { state: 'visible', timeout: 30_000 });
  await dismissConsent(page);

  logger.info('Entering nickname', config.nickname);
  await page.fill('#nick', config.nickname);

  await clickPlayAndWaitForSpawn(page);
}

/**
 * After death, the landing UI comes back. Click Play again and wait
 * for the next snake to spawn. Nickname field stays populated.
 */
export async function respawn(page: Page): Promise<void> {
  await page.waitForSelector('#nick', { state: 'visible', timeout: 30_000 });
  // Refill the nickname defensively — some server resets clear it.
  const current = await page.inputValue('#nick').catch(() => '');
  if (!current) await page.fill('#nick', config.nickname);
  await clickPlayAndWaitForSpawn(page);
}
