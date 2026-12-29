/**
 * The terrain benchmark in Chromium (P-017, WP-1.11c): opens the app with ?bench=, which
 * flies the camera paths of tools/bench/paths/ in real time on the machine's GPU
 * (src/app/bench/browserBench.ts), waits for the run, and writes each path's frames and
 * summary to tools/out/bench-<path>-<date>-browser[-QUERY][-TAG][-n].json (n counts runs that would
 * otherwise overwrite an earlier file) and a table to the console.
 *
 *   npm run build && npm run preview        (in another shell)
 *   npm run bench            (once per machine: npx playwright install chromium)
 *
 * The window opens headed on a GPU (HEADED=0 runs headless, where Chromium may pace frames
 * differently): keep it in front and uncovered while the paths run, since Chromium slows the
 * frames of a hidden window. The same run works by hand: open
 * http://localhost:4173/wanderglobe/?bench=all in Chrome, wait for the table, and press
 * "Save results".
 *
 * Env: APP (http://localhost:4173/wanderglobe/), PATHS (all, or walk,summit,gorge,glide),
 * the size (headed on a GPU, full screen at the screen's own pixel ratio by default, D-134;
 * SIZE=small, or W and H, a fixed viewport at a pixel ratio of 1: 1280×704 as the headless
 * runs and the series of 2026-11), MODE (gpu, lavapipe; see
 * tools/browser/launch.mjs), WORLD (a world from tools/browser.world.preview.ts, imported
 * first so no generation runs; on lavapipe a must), ALIGN (0 skips the road alignment; the
 * default on lavapipe), TIMESTAMPS (0: no GPU timestamp queries), OFF (layers switched off
 * for the run, e.g. cover,trees; their names are BENCH_LAYERS in src/app/bench/benchStats.ts;
 * the files then end in -off-<layers>), TRY (trials switched on, e.g. prepass: BENCH_TRIALS
 * there; -try-<trials>; TRY=micro turns the micro-facets on), SETTLE (seconds at a path's
 * first pose at most, 120), TIMEOUT
 * (minutes for the whole run, 60; on lavapipe hours), QUERY (more of the app's URL switches,
 * e.g. cdlod=0 or prepass=1&holes=0; with TAG to tell the files apart), TAG (added to the file
 * names), OUT
 * (tools/out), ARGS (more Chromium switches, e.g. --force_high_performance_gpu; launch.mjs).
 *
 * Every result names its adapter (D-120): `machine.adapterFacts` with the class (discrete,
 * integrated, software or unknown) and every field the browser gives, and
 * `machine.lowPowerAdapter`, what the low-power preference offers. Chromium hides the
 * adapter's description unless chrome://flags/#enable-webgpu-developer-features is on.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultMode, launch } from './browser/launch.mjs';
import { askFor, importWorld, probe } from './browser/page.mjs';

const env = process.env;
const APP = env.APP ?? 'http://localhost:4173/wanderglobe/';
const OUT = env.OUT ?? join(fileURLToPath(new URL('.', import.meta.url)), 'out');
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(5)} s]`, ...a);

const mode = env.MODE ?? defaultMode();
const headed = mode === 'gpu' ? env.HEADED !== '0' : env.HEADED === '1';
// Full screen by default on a GPU (D-134); SIZE=small, or W and H, give a fixed viewport,
// 1280×704 for the series of 2026-11 (P-017's appendix).
const fullScreen = headed && mode === 'gpu' && env.SIZE !== 'small' && !env.W && !env.H;
const { context, page } = await launch({
  mode,
  width: Number(env.W ?? 1280),
  height: Number(env.H ?? 704),
  fullScreen,
  headed,
});
const pageErrors = [];
page.on('pageerror', (e) => {
  pageErrors.push(e.message);
  log('page error:', e.message.slice(0, 200));
});
// The app's start fails on a layer or trial its build does not know (BENCH_LAYERS, BENCH_TRIALS):
// main() logs it and shows it on the page, and the benchmark never appears.
const appErrors = [];
page.on('console', (m) => {
  if (m.type() === 'error') appErrors.push(m.text());
});
let failed = false;
try {
  log(`Chromium with WebGPU from ${mode}, ${fullScreen ? 'full screen' : 'a fixed viewport'}`);
  if (env.WORLD) log(await importWorld(page, APP, env.WORLD));
  await page.addInitScript(probe);
  const query = new URLSearchParams({ bench: env.PATHS ?? 'all' });
  askFor(query, env.WORLD);
  if (mode !== 'gpu') query.set('software', '');
  if (env.ALIGN === '0' || (mode !== 'gpu' && env.ALIGN !== '1')) query.set('align', '0');
  if (env.SETTLE) query.set('benchSettle', env.SETTLE);
  if (env.TIMESTAMPS === '0') query.set('timestamps', '0');
  if (env.OFF) query.set('benchOff', env.OFF);
  if (env.TRY) query.set('benchTry', env.TRY);
  for (const [k, v] of new URLSearchParams(env.QUERY ?? '')) query.set(k, v);
  await page.goto(`${APP}?${query.toString()}`);
  for (const start = Date.now(); ;) {
    if (await page.evaluate(() => Boolean(window.wanderglobeBench))) break;
    const unknown = appErrors.find((e) => /Unknown (layer|trial)/.test(e));
    if (unknown)
      throw new Error(
        `The app at ${APP} does not know a name in OFF or TRY (${unknown.slice(0, 300)}). ` +
          'Its build is older than the switch: pull, run npm run build, restart npm run preview, and run again.',
      );
    if (Date.now() - start > 300_000) throw new Error('the benchmark did not start in 300 s');
    await page.waitForTimeout(1000);
  }
  // An app built before the layer switch ignores ?benchOff= and would measure the whole scene.
  if (env.OFF || env.TRY) {
    const [off, trials] = await page.evaluate(() => [
      window.wanderglobeBench.off,
      window.wanderglobeBench.trials,
    ]);
    if (off !== (env.OFF ?? '') || trials !== (env.TRY ?? ''))
      throw new Error(
        `The app at ${APP} does not apply OFF and TRY (it reports ${JSON.stringify([off, trials])}): ` +
          'build it from a branch that has the switch (npm run build), restart npm run preview, and run again.',
      );
  }
  const deadline = Date.now() + Number(env.TIMEOUT ?? 60) * 60_000;
  let said = '';
  for (;;) {
    const s = await page.evaluate(() => ({
      status: window.wanderglobeBench.status,
      done: window.wanderglobeBench.done,
      lost: window.__probe.lost,
      errors: window.__probe.gpuErrors.length,
    }));
    if (s.status !== said) log(s.status);
    said = s.status;
    if (s.done) break;
    if (s.lost) throw new Error(`device lost: ${s.lost}`);
    if (Date.now() > deadline) throw new Error('TIMEOUT reached before the run finished');
    await page.waitForTimeout(5000);
  }
  const { results, table } = await page.evaluate(() => ({
    results: window.wanderglobeBench.results,
    table: window.wanderglobeBench.table(),
  }));
  mkdirSync(OUT, { recursive: true });
  for (const r of results) {
    const off =
      (r.off?.length ? `-off-${r.off.join('-')}` : '') +
      (r.trials?.length ? `-try-${r.trials.join('-')}` : '');
    // The app's URL switches name the run too, and a second run never overwrites the first
    // (Niklas, 2026-12-02: two runs on one day left only the newer file).
    const query = env.QUERY
      ? `-${env.QUERY.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '')}`
      : '';
    const stem = `bench-${r.path}-${r.date}-browser${off}${query}${env.TAG ? `-${env.TAG}` : ''}`;
    let file = join(OUT, `${stem}.json`);
    for (let n = 2; existsSync(file); n++) file = join(OUT, `${stem}-${n}.json`);
    writeFileSync(file, JSON.stringify(r) + '\n');
    log(`${r.path}: ${file}`);
    // The camera's way (frames carry the eye since the WP-2.74 follow-up): a path that moves
    // must show it.
    if (r.summary.moved !== undefined)
      log(`${r.path}: the eye moved ${r.summary.moved} m over ${r.summary.frames} frames`);
    const g = r.summary.gpu;
    if (g) {
      const top = Object.entries(g.passes)
        .slice(0, 6)
        .map(([k, v]) => `${k} ${v.mean}`)
        .join('; ');
      log(`${r.path}: GPU passes, mean ms: ${top}`);
    }
  }
  // The adapter check (D-120): which GPU the run used, and what low-power would have given.
  const m = results[0]?.machine;
  const f = m?.adapterFacts;
  log(`adapter: ${m?.adapter}, GPU timestamps: ${m?.timestamps}`);
  if (f) log(`adapter class: ${f.class} (${f.note}); fields: ${JSON.stringify(f.info)}`);
  if (m?.lowPowerAdapter)
    log(`low-power preference offers: ${m.lowPowerAdapter.name} [${m.lowPowerAdapter.class}]`);
  if (f && f.class !== 'discrete')
    log(
      `note: the run's adapter is not known to be a discrete GPU (D-077 names the RTX 5070 Ti); ` +
        'see P-022, appendix, for how to choose the GPU on the G14',
    );
  console.log(`\n${table}\n`);
  const errors = await page.evaluate(() => window.__probe.gpuErrors);
  if (errors.length) log(`WebGPU errors: ${errors.slice(0, 3).join(' | ')}`);
  if (pageErrors.length) log(`page errors: ${pageErrors.slice(0, 3).join(' | ')}`);
} catch (err) {
  failed = true;
  log('error:', err);
} finally {
  await context.close();
}
process.exit(failed ? 1 : 0);
