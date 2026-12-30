/**
 * The browser smoke test: the app as a player uses it, in Chromium with WebGPU. It opens the
 * app, waits for a world (generated, or imported into the browser's world cache from a file
 * written by tools/browser.world.preview.ts), clicks a spot on the map, presses Walk here,
 * walks forward for a few seconds, and checks that the walker moved, that a frame was drawn
 * and that no WebGPU error, device loss or page error occurred. Exits 1 on a failure.
 *
 *   npm run build && npm run preview        (in another shell)
 *   npm run smoke            (once per machine: npx playwright install chromium)
 *
 * Env: APP (http://localhost:4173/wanderglobe/), SEED (1983), GRES (the app's default),
 * WORLD (prefix of a world from tools/browser.world.preview.ts, e.g.
 * tools/out/browser/world-1983; imported before the app opens, so no generation runs),
 * MODE (gpu, lavapipe; see tools/browser/launch.mjs), ALIGN (0 skips the road alignment;
 * the default on lavapipe, whose tab runs out of memory aligning), WALK (seconds, 6), TIMEOUT (minutes to
 * wait for the world, 40: a global pass on lavapipe takes a quarter of an hour), OUT
 * (tools/out/browser), CONSOLE=1 (prints the page's console). A machine without a GPU wants
 * MODE=lavapipe and a WORLD.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './browser/launch.mjs';
import { askFor, button, capture, importWorld, probe } from './browser/page.mjs';

const env = process.env;
const APP = env.APP ?? 'http://localhost:4173/wanderglobe/';
const SEED = env.SEED ?? '1983';
const OUT = env.OUT ?? join(fileURLToPath(new URL('.', import.meta.url)), 'out', 'browser');
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(4)} s]`, ...a);

const failures = [];
const check = (name, ok, detail = '') => {
  log(`${ok ? 'pass' : 'FAIL'}  ${name}${detail ? `: ${detail}` : ''}`);
  if (!ok) failures.push(name);
};

const { context, page, mode } = await launch({ mode: env.MODE, width: 1280, height: 720 });
const pageErrors = [];
page.on('pageerror', (e) => {
  pageErrors.push(e.message);
  log('page error:', e.message.slice(0, 200));
});
if (env.CONSOLE) page.on('console', (m) => log(m.text().slice(0, 600)));
try {
  log(`Chromium with WebGPU from ${mode}`);
  if (env.WORLD) log(await importWorld(page, APP, env.WORLD));
  await page.addInitScript(probe);
  const query = new URLSearchParams({ seed: SEED });
  query.set('dev', '');
  askFor(query, env.WORLD);
  if (mode !== 'gpu') query.set('software', '');
  if (env.GRES) query.set('gres', env.GRES);
  // Aligning every road takes the software driver longer than the tab's memory lasts: on
  // lavapipe the roads stay coarse unless ALIGN=1.
  if (env.ALIGN === '0' || (mode !== 'gpu' && env.ALIGN !== '1')) query.set('align', '0');
  await page.goto(`${APP}?${query.toString()}`);
  await page.waitForFunction(() => Boolean(window.wanderglobe), null, { timeout: 300_000 });
  const adapter = await page.evaluate(async () => {
    const a = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
    if (!a) return null;
    const i = a.info ?? {};
    return {
      name: [i.vendor, i.architecture, i.description].filter(Boolean).join(' ') || 'unknown',
      software: i.isFallbackAdapter === true || a.isFallbackAdapter === true,
    };
  });
  log(`adapter: ${adapter ? adapter.name : 'none'}${adapter?.software ? ' (software)' : ''}`);
  if (mode === 'gpu' && adapter?.software) {
    log(
      'warning: a software adapter in gpu mode; headless Chromium may not reach the GPU. Try HEADED=1.',
    );
  }
  // After a run that was cut short the app asks, a moment later, before it opens the world again.
  await page.waitForTimeout(3000);
  for (const again of ['Build the world again', 'Load the saved world']) {
    if (!(await page.evaluate((t) => document.body.innerText.includes(t), again))) continue;
    log(`the last visit was cut short: ${again}`);
    await button(page, again);
  }
  log('app up; waiting for the world');
  await page.waitForFunction(() => window.wanderglobe.globe.terrainReady === true, null, {
    timeout: Number(env.TIMEOUT ?? 40) * 60_000,
    polling: 2000,
  });
  log('world ready');

  // A spot on the map, left of the start screen's panel (with ?dev the debug panel stands to
  // its right): the map opens over the main continent, so the globe fills that part.
  // Clicked again every few seconds: right after a fresh build the map is still easing to its
  // opening view, and a click then can count as a drag, not a pick.
  const panel = await page.$eval('.wg-start', (e) => e.getBoundingClientRect().left);
  const walkable = () =>
    page.evaluate(() => !document.querySelector('.wg-walk')?.hasAttribute('disabled'));
  for (let tries = 0; !(await walkable()); tries++) {
    if (tries >= 24) throw new Error('No spot picked after 2 minutes of clicks on the map');
    await page.mouse.click(Math.round(panel / 2), 360);
    await page.waitForTimeout(5000);
  }
  const spot = await page.$eval('.wg-spot', (e) => e.textContent);
  log('picked', spot);
  // Through the DOM: Playwright's click waits for two steady frames, seconds each on lavapipe.
  await button(page, 'Walk here');
  await page.waitForFunction(() => window.wanderglobe.mode() === 'walk', null, { timeout: 60_000 });
  const place = () =>
    page.evaluate(() => {
      const s = window.wanderglobe.walker.spot;
      return [s.x, s.y, s.z];
    });
  // The world view's first frames compile its shaders: minutes on lavapipe. Walk once it draws.
  const timeout = Number(env.TIMEOUT ?? 40) * 60_000;
  const frames = () => page.evaluate(() => window.__probe.frames);
  const f0 = await frames();
  await page.waitForFunction((f) => window.__probe.frames > f + 2, f0, { timeout, polling: 2000 });
  log('the world view draws');
  const before = await place();
  const f1 = await frames();
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(Number(env.WALK ?? 6) * 1000);
  // At least a few frames of walking, however slow they come.
  await page.waitForFunction((f) => window.__probe.frames > f + 10, f1, { timeout, polling: 1000 });
  // And until the cover is off: under it the walker stands still, however many frames are drawn.
  await page
    .waitForFunction(
      ([x, y, z]) => {
        const { spot: s, radius } = window.wanderglobe.walker;
        return Math.hypot(s.x - x, s.y - y, s.z - z) * radius > 1;
      },
      before,
      { timeout: 120_000, polling: 1000 },
    )
    .catch(() => {});
  await page.keyboard.up('KeyW');
  const after = await place();
  const radius = await page.evaluate(() => window.wanderglobe.walker.radius);
  const moved =
    Math.hypot(after[0] - before[0], after[1] - before[1], after[2] - before[2]) * radius;
  check('the walker walks', moved > 1, `${moved.toFixed(1)} m`);

  const frame = await capture(page, timeout);
  mkdirSync(OUT, { recursive: true });
  const file = join(OUT, `smoke-${SEED}.png`);
  writeFileSync(file, frame.png);
  const brightness = frame.mean.reduce((a, b) => a + b, 0) / 3;
  check('a frame was drawn', brightness > 5, `mean color ${frame.mean.join(', ')}, ${file}`);

  const p = await page.evaluate(() => ({
    errors: window.__probe.gpuErrors,
    lost: window.__probe.lost,
  }));
  check('no WebGPU errors', p.errors.length === 0, p.errors.slice(0, 3).join(' | '));
  check('the device was not lost', !p.lost, p.lost ?? '');
  check('no page errors', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
} catch (err) {
  failures.push(String(err));
  log('error:', err);
} finally {
  await context.close();
}
log(failures.length ? `FAILED: ${failures.join('; ')}` : 'smoke test passed');
process.exit(failures.length ? 1 : 0);
