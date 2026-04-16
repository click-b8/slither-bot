import type { Page } from 'playwright';

export interface CanvasRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Get the bounding rect of the main game canvas on the viewport, in CSS
 * pixels. Playwright's mouse methods use viewport coords.
 */
export async function getCanvasRect(page: Page): Promise<CanvasRect> {
  return page.evaluate(() => {
    const canvases = Array.from(document.querySelectorAll('canvas')) as HTMLCanvasElement[];
    // The main game canvas is the largest one — same heuristic as state.ts.
    const main = canvases.reduce(
      (best, c) => (!best || c.width * c.height > best.width * best.height ? c : best),
      null as HTMLCanvasElement | null,
    );
    if (!main) throw new Error('No canvas element found');
    const r = main.getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  });
}

/**
 * Steer the snake toward targetAngle (radians, atan2 convention:
 * 0 = east, +π/2 = south/down). Moves the OS-level mouse via
 * Playwright into a point off-center in the chosen direction.
 *
 * Uses a radius proportional to the canvas size so the vector from
 * canvas-center to mouse is unambiguously in the chosen direction.
 */
export async function steer(
  page: Page,
  targetAngle: number,
  canvas: CanvasRect,
): Promise<void> {
  const cx = canvas.x + canvas.width / 2;
  const cy = canvas.y + canvas.height / 2;
  const r = Math.min(canvas.width, canvas.height) * 0.35;
  const mx = cx + Math.cos(targetAngle) * r;
  const my = cy + Math.sin(targetAngle) * r;
  await page.mouse.move(mx, my);
}
