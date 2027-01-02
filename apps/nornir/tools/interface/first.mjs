/**
 * Pictures of the first screen (P-094) and a walk through it, from its workbench. After `npm run build`:
 *
 *   node apps/nornir/tools/interface/first.mjs
 *   env: PORT (4396), SKINS (vellum,night), OUT (apps/nornir/tools/out/interface)
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const root = join(import.meta.dirname, '..', '..', '..', '..');
const port = process.env.PORT ?? '4396';
const out = process.env.OUT ?? join(root, 'apps/nornir/tools/out/interface');
mkdirSync(out, { recursive: true });
const server = spawn(
  process.execPath,
  [join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--port', port, '--strictPort'],
  { cwd: join(root, 'apps/nornir'), stdio: 'ignore' },
);
const browser = await chromium.launch();
let failed = 0;
const check = (what, ok) => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok    ' : 'FAILED'} ${what}`);
};
async function open(query, size = { width: 1456, height: 819 }) {
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 2 });
  page.on('pageerror', (e) => check(`no error on the page (${e.message})`, false));
  for (let i = 0; ; i++)
    try {
      await page.goto(`http://localhost:${port}/wanderglobe/first.html?${query}`);
      break;
    } catch (e) {
      if (i > 20) throw e;
      await new Promise((r) => setTimeout(r, 300));
    }
  await page.waitForSelector('.first-title', { state: 'attached' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  return page;
}
const asked = (page) => page.evaluate(() => window.asked.join(', '));
const shot = (page, name) => page.screenshot({ path: join(out, `first-${name}.png`) });

try {
  for (const skin of (process.env.SKINS ?? 'vellum,night').split(',')) {
    const page = await open(`skin=${skin}`);
    await shot(page, `heroes-${skin}`);
    await page.click('button:text-is("New hero")');
    await page.waitForSelector('.first-realm');
    await shot(page, `realms-${skin}`);
    await page.close();
    const empty = await open(`empty&skin=${skin}`);
    await shot(empty, `empty-${skin}`);
    await empty.close();
    const arrival = await open(`arrival&skin=${skin}`);
    await arrival.waitForTimeout(3000);
    await shot(arrival, `arrival-${skin}`);
    const covers = () =>
      arrival.evaluate(() => getComputedStyle(document.querySelector('.first-arrival')).display);
    check('the cover stays while the ground is waited for', (await covers()) === 'grid');
    await arrival.evaluate(() => window.asked.push('the ground is there'));
    await arrival.waitForTimeout(1500);
    check('and goes once it is there', (await covers()) === 'none');
    await arrival.close();
  }
  const small = await open('', { width: 1024, height: 640 });
  await shot(small, 'small');
  check(
    'nothing is wider than a small window',
    await small.evaluate(() => document.querySelector('.first').scrollWidth <= innerWidth),
  );
  await small.close();

  const page = await open('');
  await page.click('.first-play');
  check('Play plays the hero played last', (await asked(page)) === 'play Ingrid');
  await page.click('.first-hero:has-text("Brokk")');
  await page.click('.first-play');
  check('and then the one that was chosen', (await asked(page)).endsWith('play Brokk'));
  await page.click('.first-world[title="Seed Aarhus"]');
  check(
    'a world shows its own heroes',
    (await page.textContent('.first-heroes')).replace(/\s+/g, ' ').startsWith('Tove'),
  );
  await page.click('button:text-is("New hero")');
  await page.click('.first-realm:has-text("Westmere")');
  check('a new hero begins in a realm', (await asked(page)).endsWith('open Aarhus, new 2'));
  await page.click('button:text-is("Back")');
  await page.click('button:text-is("Delete world")');
  check('a world with heroes does not go at once', await page.isDisabled('.first-going .ni-main'));
  await page.fill('.first-going input', await page.textContent('.first-main h2'));
  await page.click('.first-going .ni-main');
  await page.waitForTimeout(100);
  check(
    'but with its name',
    (await asked(page)).endsWith('remove Tove, remove Gorm, forget Aarhus'),
  );
  check('and another is turned to', (await page.textContent('.first-seed-of')) === 'Seed 1983');
  await page.keyboard.press('Tab');
  await page.click('button:text-is("New world")');
  await page.keyboard.type('Ribe');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.first-realm');
  check('Enter makes a world, and asks for a realm', (await asked(page)).endsWith('open Ribe'));
  await page.keyboard.press('Escape');
  await page.click('.first-realm', { timeout: 300 }).then(
    () => check('Escape goes back', false),
    () => check('Escape goes back', true),
  );
} finally {
  await browser.close();
  server.kill();
}
if (failed) process.exit(1);
