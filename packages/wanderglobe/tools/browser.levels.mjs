/**
 * WP-3.21 in the browser: the realms on the start screen, the levels on the map, one click on a realm
 * to the walk, and the area's title over it.
 *
 *   npm run build && npm run preview        (in another shell)
 *   WORLD=packages/wanderglobe/tools/out/browser/world-1983 MODE=lavapipe node packages/wanderglobe/tools/browser.levels.mjs
 *
 * The world is one `browser.world.preview.ts` wrote with GIVEN (Nornir's `levels.preview.ts`,
 * STEP=ask) and GIVEN_KEY (`historyKey`). Env: SEED (1983), REALM (0), APP, WALK=0 stops at the map, WAIT (0) seconds
 * between the title and its picture, SHOTS=walk leaves out the map's.
 * Output: tools/out/levels-*.png; `-page` is the page over the frame, the other the frame alone.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch } from './browser/launch.mjs';
import { capture, importWorld, probe } from './browser/page.mjs';

const { env } = process;
const APP = env.APP ?? 'http://localhost:4173/wanderglobe/';
const SEED = env.SEED ?? '1983';
const OUT = join(import.meta.dirname, 'out');
mkdirSync(OUT, { recursive: true });
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(4)} s]`, ...a);
const long = { timeout: 1_800_000, polling: 1000 };

const { context, page, mode } = await launch({ mode: env.MODE, width: 1440, height: 900 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning' || env.CONSOLE) log(m.text().slice(0, 300));
});
/** The canvas's frame, and the page over it as a player sees it: lavapipe's canvas is empty in a screenshot. */
const shot = async (name) => {
  const { png } = await capture(page, 1_800_000);
  writeFileSync(join(OUT, `levels-${name}.png`), png);
  await page.evaluate(
    (src) => {
      const under = Object.assign(new Image(), { id: 'under', src });
      under.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:0';
      document.body.prepend(under);
      const style = Object.assign(document.createElement('style'), { id: 'under-style' });
      style.textContent = 'canvas{opacity:0!important}.lil-gui{display:none!important}';
      document.head.append(style);
      return under.decode();
    },
    `data:image/png;base64,${Buffer.from(png).toString('base64')}`,
  );
  await page.screenshot({ path: join(OUT, `levels-${name}-page.png`), timeout: 300_000 });
  await page.evaluate(() => {
    for (const id of ['under', 'under-style']) document.getElementById(id)?.remove();
  });
  log('shot', name);
};
try {
  if (env.WORLD) log(await importWorld(page, APP, env.WORLD));
  await page.addInitScript(probe);
  const query = new URLSearchParams({ seed: SEED, dev: '' });
  if (mode !== 'gpu') {
    query.set('software', '');
    query.set('align', '0');
  }
  await page.goto(`${APP}?${query}`);
  await page.waitForFunction(() => Boolean(window.wanderglobe), null, long);
  await page.waitForTimeout(3000);
  await page.evaluate(() =>
    [...document.querySelectorAll('button')]
      .find((b) => /Build the world again|Load the saved world/.test(b.textContent))
      ?.click(),
  );
  await page.waitForFunction(() => window.wanderglobe.globe.terrainReady === true, null, long);
  log('world ready');
  await page.waitForSelector('.wg-realm', { timeout: long.timeout, state: 'attached' });
  log(
    'realms:',
    await page.$$eval('.wg-realm', (all) => all.map((b) => b.innerText.replace(/\n/g, ' | '))),
  );
  // The cells for the map come a few seconds after the realms.
  await page.waitForTimeout(20_000);
  if (!env.SHOTS || env.SHOTS.includes('map')) {
    // Pointing at a realm turns the map to its way.
    await page.evaluate(
      (k) =>
        document.querySelectorAll('.wg-realm')[k].dispatchEvent(new PointerEvent('pointerenter')),
      Number(env.REALM ?? 0),
    );
    await page.waitForTimeout(25_000);
    await shot('map');
  }
  if (env.WALK !== '0') {
    await page.evaluate(
      (k) => document.querySelectorAll('.wg-realm')[k].click(),
      Number(env.REALM ?? 0),
    );
    await page.waitForFunction(() => window.wanderglobe.mode() === 'walk', null, long);
    log('walking');
    await page.waitForSelector('.wg-area-on', { timeout: long.timeout, state: 'attached' });
    log('title:', await page.$eval('.wg-area', (e) => e.innerText.replace(/\n/g, ' | ')));
    await page.waitForTimeout(1500);
    await shot('title');
    if (env.WAIT) {
      await page.waitForTimeout(1000 * Number(env.WAIT));
      // The title once more, over the ground that has come by now.
      await page.$eval('.wg-area', (e) => e.classList.add('wg-area-on'));
      await page.waitForTimeout(3000);
      await shot('walk');
    }
  }
  const p = await page.evaluate(() => ({ e: window.__probe.gpuErrors, lost: window.__probe.lost }));
  log(
    'page errors',
    errors.length,
    errors.slice(0, 3),
    'GPU errors',
    p.e.length,
    p.e.slice(0, 2),
    p.lost ?? '',
  );
} finally {
  await context.close();
}
