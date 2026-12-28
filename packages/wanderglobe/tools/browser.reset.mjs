/**
 * The app under a reset (WP-2.153): opens Nornir in Chromium at a phone's or a tablet's size with
 * touch, ends the page's process at each step of a build in turn (what a browser does to a page
 * that asks for too much), opens it again, and reads what the start screen says: the step, the
 * button that loads the saved world, and no build started on its own. Then it loses the graphics
 * device and reads the page's message. Pictures and `reset-<TAG>.json` go to OUT.
 *
 *   npm run build -w nornir && npm run preview
 *   xvfb-run -a node packages/wanderglobe/tools/browser.reset.mjs
 *
 * Env: APP, DEVICE (iphone, tablet), STEPS (in the build's order: `planet,terrain` without a
 * world; `reading,terraces,scenes,checks,map,walk` with one), WORLD (as tools/browser.memory.mjs:
 * a world put into the cache first), ALIGN=1, QUERY, LOST=0 (leave the lost device out), TAG, OUT,
 * TIMEOUT (minutes a step, 20). On a software driver the tile kernel is a stand-in: the frames
 * are not the app's.
 *
 * The tool ends the page's process itself; how WebKit ends and reloads one is
 * for the device to show.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './browser/launch.mjs';
import { askFor, importWorld, probe } from './browser/page.mjs';
import { paceFrames, standInTiles } from './browser/memory.mjs';

const env = process.env;
const APP = env.APP ?? 'http://localhost:4173/wanderglobe/';
const OUT = env.OUT ?? join(fileURLToPath(new URL('.', import.meta.url)), 'out', 'wp2153');
const DEVICES = {
  iphone: { width: 402, height: 874, scale: 3 },
  tablet: { width: 1280, height: 800, scale: 2 },
};
const name = env.DEVICE ?? 'iphone';
const device = DEVICES[name];
const tag = env.TAG ?? name;
const timeout = Number(env.TIMEOUT ?? 20) * 60_000;
const steps = (env.STEPS ?? 'planet,terrain').split(',').filter(Boolean);
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(5)} s]`, ...a);
mkdirSync(OUT, { recursive: true });

const profile = env.PROFILE ?? join(OUT, `profile-reset-${tag}`);
const { context, page: first } = await launch({
  mode: env.MODE,
  headed: true,
  width: device.width,
  height: device.height,
  deviceScaleFactor: device.scale,
  hasTouch: true,
  profile,
  args: ['--disable-gpu-watchdog', '--disable-hang-monitor'],
});
const query = new URLSearchParams({ seed: env.SEED ?? '1983', dev: '', software: '' });
askFor(query, env.WORLD);
if (env.ALIGN !== '1') query.set('align', '0');
for (const [k, v] of new URLSearchParams(env.QUERY ?? '')) query.set(k, v);
const url = `${APP}?${query}`;
const results = [];
let failed = 0;
const check = (what, ok, seen) => {
  results.push({ what, ok, seen });
  if (!ok) failed++;
  log(ok ? 'ok  ' : 'FAIL', what, ok ? '' : `(${JSON.stringify(seen)})`);
};

const open = async () => {
  const page = await context.newPage();
  page.setDefaultTimeout(timeout);
  page.on('pageerror', (e) => log('page error:', e.message.slice(0, 200)));
  // A step that holds the main thread (`scenes`) is over before a poll could see it: the page
  // stops in the write of the step it is to end at, and says so.
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      set.call(this, k, v);
      const at = window.__resetAt;
      if (k !== 'nornir.visit' || !at || JSON.parse(v).step !== at) return;
      console.info(`[reset] ${v}`);
      const t0 = performance.now();
      while (performance.now() - t0 < 60_000);
    };
  });
  await page.addInitScript(probe);
  await page.addInitScript(paceFrames);
  if (env.REAL !== '1') await page.addInitScript(standInTiles);
  await page.goto(url);
  return page;
};
const reach = (page, step) =>
  page.waitForFunction(
    (s) => JSON.parse(localStorage.getItem('nornir.visit') ?? 'null')?.step === s,
    step,
    { polling: 50 },
  );
/** Ends the page's process where it stands, as a system short of memory does. */
const crash = async (page) => {
  const gone = new Promise((r) => page.once('crash', r));
  for (const pid of readdirSync('/proc').filter((p) => /^\d+$/.test(p))) {
    try {
      const args = readFileSync(`/proc/${pid}/cmdline`, 'utf8');
      if (args.includes(`--user-data-dir=${profile}`) && args.includes('--type=renderer'))
        process.kill(Number(pid), 'SIGKILL');
    } catch {
      // The process ended between the two reads.
    }
  }
  await gone;
  await page.close().catch(() => {});
};
const said = (page) =>
  page.evaluate(() => ({
    text: document.querySelector('.wg-last-visit div')?.textContent ?? null,
    button: document.querySelector('.wg-last-visit button')?.textContent ?? null,
    building: !(document.querySelector('.build-screen')?.hidden ?? true),
  }));

try {
  if (env.WORLD) log(await importWorld(first, APP, env.WORLD));
  let page = await open();
  // An earlier run's record would hold the first build.
  await page.waitForFunction(() => document.querySelector('.wg-start') !== null);
  for (const step of steps) {
    const reached = page.waitForEvent('console', (m) => m.text().startsWith('[reset] '));
    await page.evaluate((s) => (window.__resetAt = s), step);
    const button = page.locator('.wg-last-visit button');
    if (await button.count()) await button.tap();
    if (step === 'walk') {
      await reach(page, 'map');
      await page.evaluate(() => {
        const w = window.wanderglobe;
        const s = w.stations()[0];
        w.enterWalk(s.point, undefined, s.facing);
      });
    }
    const at = (await reached).text().slice('[reset] '.length);
    await crash(page);
    log(`ended the page at "${step}"`, at);
    page = await open();
    await page.waitForSelector('.wg-last-visit');
    // Long enough for a build that starts on its own to show itself.
    await page.waitForTimeout(3000);
    const s = await said(page);
    log(' ', s.text, '|', s.button);
    check(`${step}: the start screen says where the visit ended`, s.text !== null, s);
    check(`${step}: nothing is built until the button`, !s.building, s);
    results.at(-1).text = s.text;
    results.at(-1).button = s.button;
    if (step === steps[0] || step === 'scenes')
      await page.screenshot({ path: join(OUT, `reset-${tag}-${step}.png`) });
  }
  if (env.LOST !== '0') {
    await page.evaluate(() => window.__probe.device.destroy());
    await page.waitForSelector('.wg-device-lost button', { timeout: 60_000 });
    check(
      'a lost device: the page says so',
      (await page.textContent('.wg-device-lost h1')) === 'The graphics device was lost',
      await page.textContent('.wg-device-lost'),
    );
    await page.screenshot({ path: join(OUT, `reset-${tag}-lost.png`) });
    let loads = 0;
    page.on('load', () => loads++);
    await page.waitForTimeout(3000);
    check('a lost device: the page does not reload itself', loads === 0, loads);
    const loaded = page.waitForEvent('load');
    await page.locator('.wg-device-lost button').tap();
    await loaded;
    check('a lost device: the button reloads the page', true, loads);
  }
  await page.close();
} catch (e) {
  log('error:', e.message);
  failed++;
} finally {
  writeFileSync(join(OUT, `reset-${tag}.json`), JSON.stringify({ device: name, results }, null, 1));
  await context.close();
}
log(failed ? `${failed} failed` : 'all as expected');
process.exitCode = failed ? 1 : 0;
