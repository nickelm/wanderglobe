/**
 * Planned settlements in the browser (WP-2.4a): opens the app at a town (`?goto=`), as the
 * free camera's Places jump does, and reports what the city layer holds while it loads (plans,
 * chunks, triangles, pending work), then writes a frame read back through the WebGPU device.
 * A machine without a GPU wants MODE=lavapipe and a WORLD from tools/browser.world.preview.ts.
 *
 *   npm run build && npm run preview        (in another shell)
 *   WORLD=tools/out/browser/world-1983 MODE=lavapipe node tools/browser.city.mjs
 *
 * Env: APP (http://localhost:4173/wanderglobe/), SEED (1983), GOTO (town:0; any `?goto=`),
 * WORLD, MODE (gpu, lavapipe), MINUTES (to wait for buildings, 20), W, H (960 × 540), OFF
 * (layers off, as `?off=`), QUERY (more URL switches, as `debug=edits`),
 * OUT (tools/out/browser). Exits 1 if no building was drawn.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './browser/launch.mjs';
import { askFor, capture, importWorld, probe } from './browser/page.mjs';

const env = process.env;
const APP = env.APP ?? 'http://localhost:4173/wanderglobe/';
const SEED = env.SEED ?? '1983';
const GOTO = env.GOTO ?? 'town:0';
const OUT = env.OUT ?? join(fileURLToPath(new URL('.', import.meta.url)), 'out', 'browser');
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(4)} s]`, ...a);

const { context, page, mode } = await launch({
  mode: env.MODE,
  width: Number(env.W ?? 960),
  height: Number(env.H ?? 540),
});
page.on('pageerror', (e) => log('page error:', e.message.slice(0, 300)));
page.on('console', (m) => log(`console ${m.type()}:`, m.text().slice(0, 300)));
let drawn = false;
try {
  log(`Chromium with WebGPU from ${mode}`);
  if (env.WORLD) log(await importWorld(page, APP, env.WORLD));
  await page.addInitScript(probe);
  const query = new URLSearchParams({ seed: SEED, goto: GOTO });
  query.set('dev', '');
  askFor(query, env.WORLD);
  if (mode !== 'gpu') query.set('software', '');
  if (mode !== 'gpu' && env.ALIGN !== '1') query.set('align', '0');
  // OFF=trees,cover,…: layers off by the benchmark's names (?off=), to spare a software GPU.
  if (env.OFF) query.set('off', env.OFF);
  // QUERY=debug=edits&…: more of the app's URL switches.
  for (const [k, v] of new URLSearchParams(env.QUERY ?? '')) query.set(k, v);
  await page.goto(`${APP}?${query.toString()}`, { waitUntil: 'commit', timeout: 600_000 });
  await page.waitForFunction(() => Boolean(window.wanderglobe), null, {
    timeout: 40 * 60_000,
    polling: 2000,
  });
  log('app up');
  // The world from the browser's cache: log what the page shows until the terrain is ready.
  for (let t = 0; ; t++) {
    const st = await page.evaluate(() => ({
      ready: window.wanderglobe.globe.terrainReady === true,
      text: document.body.innerText.replace(/\s+/g, ' ').slice(0, 240),
    }));
    if (st.ready) break;
    if (t % 6 === 0) log('waiting:', st.text);
    if (t > 40 * 6) throw new Error('the world never became ready');
    await page.waitForTimeout(10_000);
  }
  log('world ready; mode', await page.evaluate(() => window.wanderglobe.mode()));
  const until = Date.now() + Number(env.MINUTES ?? 20) * 60_000;
  let quiet = 0;
  while (Date.now() < until) {
    await page.waitForTimeout(15_000);
    const s = await page.evaluate(() => {
      const g = window.wanderglobe.globe;
      const c = g.cities;
      return {
        frames: window.__probe.frames,
        mode: window.wanderglobe.mode(),
        citiesOn: g.citiesOn,
        enabled: c.enabled,
        hasWorld: c.hasWorld,
        visible: c.group.visible,
        structures: g.structures.enabled,
        stats: { ...c.stats },
        meshes: c.group.children.length,
        shown: c.group.children.filter((m) => m.visible).length,
        terrainPending: g.terrain.stats.pending,
      };
    });
    log(JSON.stringify(s));
    if (s.stats.triangles > 0) drawn = true;
    if (drawn && s.stats.pending === 0 && s.terrainPending === 0 && ++quiet >= 2) break;
  }
  const frame = await capture(page, 600_000);
  mkdirSync(OUT, { recursive: true });
  const file = join(OUT, `city-${SEED}-${GOTO.replace(/[^a-z0-9]+/gi, '-')}.png`);
  writeFileSync(file, frame.png);
  log(`frame → ${file}; buildings drawn: ${drawn}`);
} catch (err) {
  log('error:', err);
} finally {
  await context.close();
}
process.exit(drawn ? 0 : 1);
