/**
 * The app's memory by part (WP-2.153): opens Nornir in Chromium at a device's size, generates or
 * loads a world, stands on the map and then on the ground, and at each stop lists what the page
 * asked of WebGPU (tools/browser/memory.mjs), the main thread's heap, the typed arrays the scene
 * holds, and the memory of the page's and the GPU's process, sampled ten times a second between
 * the stops. Writes OUT/memory-<TAG>.json and prints tables.
 *
 *   npm run build -w nornir -- --minify false && npm run preview      (names in the stacks)
 *   xvfb-run -a node packages/wanderglobe/tools/browser.memory.mjs
 *
 * Env: APP, DEVICE (desktop 1280 × 720, iphone 402 × 874 at 3, tablet 1280 × 800 at 2), WORLD
 * (prefix of a world from tools/browser.world.preview.ts: loaded, not generated), SEED (1983),
 * QUERY (more of the app's switches: `device=1`), STOPS (map,walk), ALIGN=1 (roads aligned: a
 * software driver leaves them out by default), REAL=1 (the real tile kernel, not its stand-in),
 * THREADS (what the page is told of the hardware's threads: the alignment pool's size), TAG,
 * OUT (tools/out/wp2153), TIMEOUT (minutes, 60).
 *
 * What it can and cannot say: the page's WebGPU bytes are what any browser is asked for. The
 * processes are Chromium's, over lavapipe on a machine without a GPU, where the GPU process's
 * memory holds the driver's compiler and every texture; WebKit's heap and driver differ.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './browser/launch.mjs';
import { askFor, button, capture, importWorld, probe } from './browser/page.mjs';
import { countGpu, paceFrames, reachableArrays, standInTiles } from './browser/memory.mjs';

const env = process.env;
const APP = env.APP ?? 'http://localhost:4173/wanderglobe/';
const OUT = env.OUT ?? join(fileURLToPath(new URL('.', import.meta.url)), 'out', 'wp2153');
const DEVICES = {
  desktop: { width: 1280, height: 720, scale: 1, touch: false },
  iphone: { width: 402, height: 874, scale: 3, touch: true },
  tablet: { width: 1280, height: 800, scale: 2, touch: true },
};
const name = env.DEVICE ?? 'iphone';
const device = DEVICES[name];
const tag = env.TAG ?? name;
const timeout = Number(env.TIMEOUT ?? 60) * 60_000;
const MIB = 2 ** 20;
const mib = (b) => (b / MIB).toFixed(1).padStart(8);
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(5)} s]`, ...a);
mkdirSync(OUT, { recursive: true });

const { context, page } = await launch({
  mode: env.MODE,
  headed: true,
  width: device.width,
  height: device.height,
  deviceScaleFactor: device.scale,
  hasTouch: device.touch,
  profile: env.PROFILE ?? join(OUT, `profile-${tag}`),
  args: ['--disable-gpu-watchdog', '--disable-hang-monitor'],
});
page.setDefaultTimeout(timeout);
const told = new Set();
page.on('pageerror', (e) => {
  if (!told.has(e.message)) log('page error:', e.message.slice(0, 300));
  told.add(e.message);
});
page.on('crash', () => log('THE PAGE CRASHED'));
page.on('console', (m) => {
  if (/\[memory\]|World cache|lost|Could not|generated in|loaded from/.test(m.text()))
    log('console:', m.text().slice(0, 200));
});

/** The page's and the GPU's process, by the browser's own list. */
const browserCdp = await context.newCDPSession(page);
const processes = async () => {
  const b = await context
    .browser()
    ?.newBrowserCDPSession()
    .catch(() => null);
  const s = b ?? browserCdp;
  const { processInfo } = await s
    .send('SystemInfo.getProcessInfo')
    .catch(() => ({ processInfo: [] }));
  return processInfo;
};
/** A process's own memory: anonymous and shared pages, not files (bytes). */
const rss = (pid) => {
  try {
    const s = readFileSync(`/proc/${pid}/status`, 'utf8');
    const kb = (k) => Number(new RegExp(`${k}:\\s+(\\d+)`).exec(s)?.[1] ?? 0);
    return (kb('RssAnon') + kb('RssShmem')) * 1024;
  } catch {
    return 0;
  }
};

const steps = [];
let step = null;
let pids = {};
let sampling = null;
const begin = (label) => {
  if (step?.label === label) return;
  if (step) log(`${step.label}: page ${mib(step.page)} MiB, GPU process ${mib(step.gpu)}`);
  step = { label, at: (Date.now() - t0) / 1000, page: 0, gpu: 0 };
  steps.push(step);
};
const sample = () => {
  if (!step) return;
  step.page = Math.max(step.page, rss(pids.page));
  step.gpu = Math.max(step.gpu, rss(pids.gpu));
};

const stops = [];
/** Every ten seconds: the time, what is asked of the GPU and what the processes hold (MiB). */
const timeline = [];
const stop = async (label) => {
  const cdp = await context.newCDPSession(page);
  await cdp.send('HeapProfiler.collectGarbage').catch(() => {});
  const heap = await cdp.send('Runtime.getHeapUsage');
  const gpu = await page.evaluate(() => {
    const g = window.__gpu;
    return {
      buffers: g.buffers,
      textures: g.textures,
      peak: g.peak,
      peakStep: g.peakStep,
      parts: [...g.parts].map(([k, p]) => ({ part: k, ...p })).filter((p) => p.bytes > 0),
      workers: g.workers.filter((w) => w.live).map((w) => w.url),
      canvas: [...document.querySelectorAll('canvas')].map((c) => `${c.width}x${c.height}`),
    };
  });
  gpu.parts.sort((a, b) => b.bytes - a.bytes);
  const arrays = await page.evaluate(reachableArrays);
  const own = await page.evaluate(() => window.wanderglobe?.memory?.() ?? null);
  const s = { label, heap, gpu, arrays, own, page: rss(pids.page), gpuProcess: rss(pids.gpu) };
  stops.push(s);
  log(
    `${label}: GPU asked ${mib(gpu.buffers + gpu.textures)} MiB (buffers ${mib(gpu.buffers)}, ` +
      `textures ${mib(gpu.textures)}; most ${mib(gpu.peak)} at "${gpu.peakStep}"); heap ` +
      `${mib(heap.usedSize)}, array buffers ${mib(heap.backingStorageSize ?? 0)}; processes: page ` +
      `${mib(s.page)}, GPU ${mib(s.gpuProcess)}; workers ${gpu.workers.join(', ') || 'none'}; canvas ${gpu.canvas.join(', ')}`,
  );
  for (const p of gpu.parts.slice(0, Number(env.TOP ?? 24)))
    console.log(`  ${mib(p.bytes)}  ${String(p.count).padStart(5)}  ${p.part.slice(0, 200)}`);
  for (const [k, b] of arrays.slice(0, 16)) console.log(`  ${mib(b)}  arrays ${k}`);
};
const shot = async (label) => {
  try {
    const f = await capture(page, 600_000);
    writeFileSync(join(OUT, `memory-${tag}-${label}.png`), f.png);
  } catch (e) {
    log(label, 'no picture:', e.message);
  }
};

try {
  if (env.WORLD) log(await importWorld(page, APP, env.WORLD));
  await page.addInitScript(probe);
  await page.addInitScript(countGpu);
  if (env.THREADS)
    await page.addInitScript(
      (n) => Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => n }),
      Number(env.THREADS),
    );
  await page.addInitScript(paceFrames);
  if (env.REAL !== '1') await page.addInitScript(standInTiles);
  const query = new URLSearchParams({ seed: env.SEED ?? '1983', dev: '', software: '' });
  askFor(query, env.WORLD);
  if (env.ALIGN !== '1') query.set('align', '0');
  for (const [k, v] of new URLSearchParams(env.QUERY ?? '')) query.set(k, v);
  begin('start');
  await page.goto(`${APP}?${query}`);
  const find = async () => {
    const list = await processes();
    pids = {
      gpu: list.find((p) => /gpu/i.test(p.type))?.id,
      page: list
        .filter((p) => p.type === 'renderer')
        .map((p) => p.id)
        .sort((a, b) => rss(b) - rss(a))[0],
    };
  };
  await find();
  sampling = setInterval(sample, 100);
  const look = setInterval(() => {
    page
      .evaluate(() => [window.__gpu.buffers + window.__gpu.textures, window.__gpu.lost])
      .then(([asked, lost]) =>
        timeline.push(
          [
            (Date.now() - t0) / 1000,
            asked / MIB,
            rss(pids.page) / MIB,
            rss(pids.gpu) / MIB,
            lost,
          ].map(Math.round),
        ),
      )
      .catch(() => {});
  }, 10_000);
  look.unref();
  // The build's step, as its screen names it.
  const watch = setInterval(() => {
    page
      .evaluate(() => {
        const r = document.querySelector('.build-phases li.running');
        const s = r
          ? `${r.querySelector('.build-phase-head span').textContent}: ${(r.querySelector('.build-detail')?.textContent ?? '').replace(/\d+ of/, '').slice(0, 60)}`
          : (document.querySelector('.build-screen')?.hidden ?? true)
            ? 'shown'
            : 'between the steps';
        window.__gpu.step = s;
        return s;
      })
      .then((s) => {
        if (stops.length === 0) begin(s);
      })
      .catch(() => {});
  }, 200);
  await page.waitForFunction(() => window.wanderglobe?.globe.terrainReady === true, null, {
    polling: 500,
  });
  await find();
  log('the world is ready');
  const frames = async (n) => {
    const f = await page.evaluate(() => window.__probe.frames);
    await page.waitForFunction((k) => window.__probe.frames >= k, f + n, { polling: 500 });
  };
  /** Draws until nothing loads, at most `most` frames. */
  const settle = async (most) => {
    for (let f = 0, still = 0; f < most && still < 3; f += 4) {
      await frames(4);
      const pending = await page.evaluate(() => {
        const w = window.wanderglobe;
        return w.mode() === 'map' ? w.map.relief.stats.pending : w.globe.terrain.stats.pending;
      });
      still = pending === 0 ? still + 1 : 0;
    }
  };
  const wanted = (env.STOPS ?? 'map,walk').split(',');
  if (wanted.includes('ready')) await stop('ready');
  if (wanted.includes('map')) {
    await settle(Number(env.FRAMES ?? 120));
    clearInterval(watch);
    await stop('map');
    await shot('map');
  }
  if (wanted.includes('walk')) {
    begin('walk');
    await page.evaluate(() => {
      window.__gpu.step = 'walk';
      const w = window.wanderglobe;
      const s = w.stations()[0];
      if (s) w.enterWalk(s.point, undefined, s.facing);
    });
    if ((await page.evaluate(() => window.wanderglobe.mode())) !== 'walk')
      await button(page, 'Walk here');
    await settle(Number(env.FRAMES ?? 120));
    await stop('walk');
    await shot('walk');
  }
  if (wanted.includes('back')) {
    begin('back');
    await page.evaluate(() => window.wanderglobe.setMode('map'));
    await settle(40);
    await stop('back');
  }
  clearInterval(watch);
} catch (e) {
  log('error:', e.message);
  process.exitCode = 1;
} finally {
  clearInterval(sampling);
  console.log('\nThe most each process held, by step (MiB):');
  for (const s of steps)
    console.log(
      `  ${s.at.toFixed(0).padStart(6)} s  page ${mib(s.page)}  GPU ${mib(s.gpu)}  ${s.label}`,
    );
  console.log('\nTime (s), GPU asked, page, GPU process (MiB), lost at (ms):');
  for (const r of timeline.filter((_, i) => i % 3 === 0)) console.log(`  ${r.join('  ')}`);
  writeFileSync(
    join(OUT, `memory-${tag}.json`),
    JSON.stringify({ device: name, query: env.QUERY ?? '', steps, stops, timeline }, null, 1),
  );
  await context.close();
}
