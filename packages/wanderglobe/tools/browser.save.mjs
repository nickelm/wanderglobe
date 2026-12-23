/**
 * What saving a world costs in the browser (WP-2.153): puts a stored world into IndexedDB again,
 * RUNS times, and prints each save's time and the browser's own memory before, at most and after.
 *
 *   xvfb-run -a node packages/wanderglobe/tools/browser.save.mjs
 *
 * Env: APP, WORLD (prefix of a world from tools/browser.world.preview.ts), RUNS (5), PROFILE.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { launch } from './browser/launch.mjs';
import { importWorld } from './browser/page.mjs';

const env = process.env;
const APP = env.APP ?? 'http://localhost:4173/wanderglobe/';
const profile = env.PROFILE ?? new URL('./out/wp2153/profile-save', import.meta.url).pathname;
const { context, page } = await launch({ headed: true, width: 640, height: 400, profile });
page.setDefaultTimeout(600_000);
console.log(await importWorld(page, APP, env.WORLD ?? 'tools/out/browser/world-1983'));

/** The anonymous and shared memory of every process of this browser (bytes). */
const memory = () => {
  let sum = 0;
  for (const pid of readdirSync('/proc')) {
    if (!/^\d+$/.test(pid)) continue;
    try {
      if (!readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes(profile)) continue;
      const s = readFileSync(`/proc/${pid}/status`, 'utf8');
      const kb = (k) => Number(new RegExp(`${k}:\\s+(\\d+)`).exec(s)?.[1] ?? 0);
      sum += (kb('RssAnon') + kb('RssShmem')) * 1024;
    } catch {
      // The process ended between the two reads.
    }
  }
  return sum;
};
const mib = (b) => (b / 2 ** 20).toFixed(0);

await page.goto(new URL('__world/page.html', APP).href).catch(() => {});
await page.evaluate(async () => {
  const request = (r) =>
    new Promise((resolve, reject) => {
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  const db = await request(indexedDB.open('wanderglobe-worlds'));
  const [record] = await request(db.transaction('worlds').objectStore('worlds').getAll());
  window.__save = async () => {
    const t0 = performance.now();
    const tx = db.transaction('worlds', 'readwrite');
    tx.objectStore('worlds').put(record);
    const handed = performance.now() - t0;
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    return { handed, done: performance.now() - t0 };
  };
});
for (let i = 0; i < Number(env.RUNS ?? 5); i++) {
  await page.waitForTimeout(1500);
  const before = memory();
  let most = before;
  const timer = setInterval(() => (most = Math.max(most, memory())), 10);
  const r = await page.evaluate(() => window.__save());
  await page.waitForTimeout(300);
  clearInterval(timer);
  console.log(
    `save ${i + 1}: the page's thread ${r.handed.toFixed(0)} ms, written after ${r.done.toFixed(0)} ms; ` +
      `memory ${mib(before)} MiB before, ${mib(most)} at most, ${mib(memory())} after`,
  );
}
await context.close();
