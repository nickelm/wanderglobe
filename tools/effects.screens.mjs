/**
 * Screenshots of the effects sandbox in Chromium with WebGPU:
 * the built sandbox page (`effects.html`), driven through `window.wanderglobeEffects`, each shot
 * stepped to its time and read back through the WebGPU device (tools/browser/page.mjs), so it
 * works on lavapipe too. Writes PNGs to OUT (tools/out/effects/browser by default).
 *
 *   npm run build && npm run preview      (another shell)
 *   node tools/effects.screens.mjs        env: MODE (gpu, lavapipe), SHOTS, W, H, OUT, URL
 *
 * A sequence (several times) writes one PNG per time: `<shot>-<seconds>s.png`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch } from './browser/launch.mjs';
import { capture, probe } from './browser/page.mjs';

const W = Number(process.env.W ?? 960);
const H = Number(process.env.H ?? 540);
const OUT = process.env.OUT ?? 'tools/out/effects/browser';
const URL = process.env.URL ?? 'http://localhost:4173/wanderglobe/effects.html';

/** Each shot: a camera station, what to set off (in the page), and the times to capture. */
const SHOTS = {
  'air-burst': {
    view: 'field',
    setup:
      's.lookFrom(s.local(-160, -240, 170), s.local(0, 0, 225)); s.effects.explode(s.local(0, 0, 230), 160e6, "air")',
    at: [0.08, 0.5, 1.5, 5],
  },
  'ground-burst': {
    view: 'field',
    setup: 's.effects.explode(s.local(0, 40, 0), 350e6, "ground")',
    at: [0.06, 0.4, 1.2, 3, 8, 20],
  },
  'oil-store': {
    view: 'store',
    setup: 's.effects.spawnPreset("fuel-fire", s.site("store"), "store")',
    at: [5],
  },
  'burning-building': { view: 'works', setup: 's.spawn("burning-building")', at: [5] },
  'chimney-row': { view: 'works', setup: 's.spawn("chimney"); s.spawn("cooling-tower")', at: [3] },
  campfire: {
    view: 'field',
    setup: 's.lookFrom(s.local(-12, -18, 2.2), s.local(0, 0, 1.2), 45); s.spawn("campfire")',
    at: [6],
  },
  mist: { view: 'overview', setup: 's.spawn("waterfall-mist")', at: [6] },
  'night-fire': {
    view: 'field',
    sun: [-12, 220],
    setup:
      's.effects.explode(s.local(0, 40, 0), 1700e6, "ground"); s.effects.spawnPreset("fuel-fire", s.local(-120, 160, 0), "night-fire")',
    at: [0.1, 6],
  },
  stress: { view: 'overview', setup: 's.stress()', at: [4] },
};

mkdirSync(OUT, { recursive: true });
const { context, page, mode } = await launch({ width: W, height: H });
await page.addInitScript(probe);
page.on('console', (m) => {
  if (m.type() === 'error') console.log(`console: ${m.text()}`);
});
page.on('pageerror', (e) => console.log(`page error: ${e.message}`));
await page.goto(URL, { timeout: 120_000 });
await page.waitForFunction(() => window.wanderglobeEffects && window.wanderglobeEffectsPage, null, {
  timeout: 300_000,
});
console.log(`effects sandbox up (${mode})`);
const names = process.env.SHOTS?.split(',') ?? Object.keys(SHOTS);
for (const name of names) {
  const shot = SHOTS[name];
  if (!shot) throw new Error(`no shot ${name}`);
  await page.evaluate(
    ([view, sun, setup]) => {
      const s = window.wanderglobeEffects;
      window.wanderglobeEffectsPage.pause(true);
      s.reset();
      s.setSun(sun[0], sun[1]);
      s.setView(view);
      window.wanderglobeEffectsPage.step(1 / 30);
      new Function('s', setup)(s);
    },
    [shot.view, shot.sun ?? [35, 220], shot.setup],
  );
  let t = 0;
  for (const at of shot.at) {
    await page.evaluate((dt) => window.wanderglobeEffectsPage.step(dt), at - t);
    t = at;
    const frame = await capture(page);
    const file = join(OUT, shot.at.length > 1 ? `${name}-${at}s.png` : `${name}.png`);
    writeFileSync(file, frame.png);
    const stats = await page.evaluate(() => window.wanderglobeEffects.effects.stats);
    console.log(`${name} at ${at} s: ${stats.live} puffs, ${stats.emitters} emitters → ${file}`);
  }
}
await context.close();
