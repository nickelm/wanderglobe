/**
 * Pictures of the history viewer from a running server (`npm run dev`, or `npm run preview` after
 * a build).
 *
 *   node apps/nornir/tools/history/viewer.shots.mjs
 *
 * Env: APP (default http://localhost:5173/history.html), SEED (the history's), YEARS (a comma
 * list, 3000), LAYER, SELECT (`realm/3`), MARKS (`names,places,…`), AT (`lat,lon,zoom`), W (1440),
 * H (900), SCALE (pixels per CSS pixel, 1), DARK=1, TAG (before the file's name), OUT (default
 * `apps/nornir/tools/out/history`). It ends with 1 if the page reports an error.
 */
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const env = process.env;
const app = env.APP ?? 'http://localhost:5173/history.html';
const out = resolve(env.OUT ?? join(import.meta.dirname, '../out/history'));
const years = (env.YEARS ?? '3000').split(',').map(Number);
const width = Number(env.W ?? 1440);
const height = Number(env.H ?? 900);
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const problems = [];
const page = await browser.newPage({
  viewport: { width, height },
  deviceScaleFactor: Number(env.SCALE ?? 1),
  colorScheme: env.DARK ? 'dark' : 'light',
  hasTouch: width < 760,
});
page.on('pageerror', (e) => problems.push(String(e)));
page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));

const query = new URLSearchParams({ year: String(years[0]) });
for (const [key, value] of Object.entries({
  seed: env.SEED,
  layer: env.LAYER,
  select: env.SELECT,
  marks: env.MARKS,
  at: env.AT,
}))
  if (value) query.set(key, value);
await page.goto(`${app}?${query}`);
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, {
  timeout: 120_000,
});
for (const year of years) {
  await page.evaluate((y) => window.historyViewer.setYear(y), year);
  await page.waitForTimeout(400);
  const name = [
    env.TAG,
    env.SEED,
    `year${String(year).padStart(4, '0')}`,
    env.LAYER,
    env.SELECT?.replace('/', ''),
    env.DARK && 'dark',
    `${width}x${height}`,
  ]
    .filter(Boolean)
    .join('-');
  const path = join(out, `${name}.png`);
  await page.screenshot({ path });
  console.log(path);
}
await browser.close();
if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
