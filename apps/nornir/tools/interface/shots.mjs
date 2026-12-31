/**
 * Pictures of the game's interface (P-084), its cost, and a walk through its windows, from the workbench
 * page. After `npm run build`:
 *
 *   node apps/nornir/tools/interface/shots.mjs
 *   env: PORT (4397), W, H (1456 x 819), SCALE (2), SKINS (vellum,night), GROUNDS (grass,snow,night),
 *        BACKDROPS (a folder with grass.png, snow.png and night.png to stand behind it; else plain
 *        grounds), ONLY (shots, cost or play), OUT (apps/nornir/tools/out/interface)
 *
 * `cost` counts all the main thread does a frame (script, style, layout, paint) with eight in the group
 * and thirty moving names, against the same page with the interface hidden. `play` drags, locks,
 * reloads and restores a layout, and changes the skin, and fails if anything else moved with it.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const root = join(import.meta.dirname, '..', '..', '..', '..');
const env = process.env;
const port = env.PORT ?? '4397';
const size = { width: Number(env.W ?? 1456), height: Number(env.H ?? 819) };
const out = env.OUT ?? join(root, 'apps/nornir/tools/out/interface');
const list = (v, or) => (v ?? or).split(',');
const does = (what) => !env.ONLY || env.ONLY.split(',').includes(what);
mkdirSync(out, { recursive: true });

const server = spawn(
  process.execPath,
  [join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--port', port, '--strictPort'],
  { cwd: join(root, 'apps/nornir'), stdio: 'ignore' },
);
const browser = await chromium.launch();
let failed = 0;
const check = (what, ok, more = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok    ' : 'FAILED'} ${what}${more && ` (${more})`}`);
};

async function open(query, scale = 1, context = null) {
  const on = context ?? (await browser.newContext({ viewport: size, deviceScaleFactor: scale }));
  const page = await on.newPage();
  page.on('pageerror', (e) => check('no error on the page', false, e.message));
  for (let i = 0; ; i++)
    try {
      await page.goto(`http://localhost:${port}/wanderglobe/interface.html?${query}`);
      break;
    } catch (e) {
      if (i > 20) throw e;
      await new Promise((r) => setTimeout(r, 300));
    }
  await page.waitForSelector('.ni-cell');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(200);
  return page;
}

async function backdrop(page, ground) {
  const file = env.BACKDROPS && join(env.BACKDROPS, `${ground}.png`);
  if (!file || !existsSync(file)) return;
  await page.route('**/backdrop.png', (r) => r.fulfill({ path: file }));
  await page.addStyleTag({
    content: `.wb-ground { background-image: url(/wanderglobe/backdrop.png) !important }`,
  });
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(300);
}

const alt = async (page, key) => {
  await page.keyboard.press(`Alt+${key}`);
  await page.waitForTimeout(250);
};

if (does('shots'))
  for (const skin of list(env.SKINS, 'vellum,night'))
    for (const ground of list(env.GROUNDS, 'grass,snow,night')) {
      const shot = async (name, query, act = null) => {
        const page = await open(
          `still&bare&skin=${skin}&ground=${ground}${query}`,
          Number(env.SCALE ?? 2),
        );
        await backdrop(page, ground);
        await act?.(page);
        await page.screenshot({ path: join(out, `${name}-${skin}-${ground}.png`) });
        await page.context().close();
      };
      await shot('main', '');
      await shot('unlocked', '', (p) => alt(p, 'KeyK'));
      await shot('map', '', (p) => alt(p, 'KeyM'));
      await shot('clear', '&back=0');
      console.log(`shots  ${skin} over ${ground}`);
    }

if (does('cost')) {
  const page = await open('bare&plates=30');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const read = async () =>
    Object.fromEntries(
      (await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]),
    );
  /** Milliseconds a frame, over some four seconds. */
  const measure = async () => {
    await page.evaluate(() => {
      window.frames_ = 0;
      const count = () => (window.frames_++, requestAnimationFrame(count));
      if (!window.counting) window.counting = (requestAnimationFrame(count), true);
    });
    await page.waitForTimeout(500);
    const [a, n] = [await read(), await page.evaluate(() => window.frames_)];
    await page.waitForTimeout(4000);
    const [b, m] = [await read(), await page.evaluate(() => window.frames_)];
    const per = (k) => (1000 * (b[k] - a[k])) / (m - n);
    return {
      all: per('TaskDuration'),
      script: per('ScriptDuration'),
      style: per('RecalcStyleDuration'),
      layout: per('LayoutDuration'),
      layouts: (b.LayoutCount - a.LayoutCount) / (m - n),
    };
  };
  const on = await measure();
  await page.evaluate(() => (window.ui.el.hidden = true));
  const off = await measure();
  const f = (x) => x.toFixed(2);
  console.log(
    `cost   ${f(on.all - off.all)} ms a frame (${f(on.all)} shown, ${f(off.all)} hidden); script ${f(on.script)}, style ${f(on.style)}, layout ${f(on.layout)} in ${f(on.layouts)} passes`,
  );
  check('no more than one layout a frame', on.layouts <= 1.05);
  await page.context().close();
}

if (does('play')) {
  const context = await browser.newContext({ viewport: size });
  let page = await open('still&bare', 1, context);
  const box = (id, p = page) => p.locator(`.ni-window[data-window="${id}"]`).boundingBox();
  const same = (a, b) => Math.abs(a.x - b.x) < 1.5 && Math.abs(a.y - b.y) < 1.5;
  const slots = (p = page) =>
    p.$$eval('.ni-slot', (all) => all.map((s) => `${s.title}/${s.dataset.tile}`).join());
  const skinOf = (p = page) => p.$eval('.ni', (e) => e.dataset.skin);
  const drag = async (from, by) => {
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(from[0] + by[0] / 2, from[1] + by[1] / 2);
    await page.mouse.move(from[0] + by[0], from[1] + by[1]);
    await page.mouse.up();
    await page.waitForTimeout(150);
  };
  const atGroup = async () => {
    const b = await box('group');
    return [b.x + 60, b.y + 60];
  };
  const [group, bank, had] = [await box('group'), await box('bank'), await slots()];
  await drag(await atGroup(), [200, 150]);
  check('a locked window stays', same(await box('group'), group));

  await alt(page, 'KeyK');
  await page.fill('.ni-toolbar .ni-field', 'Healer');
  await page.click('.ni-toolbar :text-is("Save")');
  await drag(await atGroup(), [200, 150]);
  await drag([bank.x + bank.width / 2, bank.y - 14], [-120, -90]);
  await alt(page, 'KeyK');
  const [group2, bank2] = [await box('group'), await box('bank')];
  check('unlocked, the group window moves', Math.abs(group2.x - group.x - 200) < 3);
  check('and the tabs do', Math.abs(bank2.x - bank.x + 120) < 3, `${bank2.x - bank.x}`);

  await page.close();
  page = await open('still&bare', 1, context);
  check('a reload keeps them', same(await box('group'), group2) && same(await box('bank'), bank2));

  await page.evaluate(() => (window.ui.skin = 'night'));
  await page.waitForTimeout(150);
  check('another skin moves nothing', same(await box('group'), group2));
  check('and changes no slot', (await slots()) === had);
  check('the skin is on', (await skinOf()) === 'night');

  await alt(page, 'KeyL');
  check('the other layout is as it was', same(await box('group'), group));
  check('and has the same skin', (await skinOf()) === 'night');
  await alt(page, 'KeyL');
  check('and back', same(await box('group'), group2));

  await page.setViewportSize({ width: 900, height: 560 });
  await page.waitForTimeout(250);
  const boxes = await page.$$eval('.ni-window:not(.ni-off)', (all) =>
    all
      .map((w) => [w.dataset.window, w.getBoundingClientRect()])
      .map(([id, b]) => ({
        id,
        ok: b.left >= -1 && b.top >= -1 && b.right <= innerWidth + 1 && b.bottom <= innerHeight + 1,
      })),
  );
  const out = boxes.filter((b) => !b.ok).map((b) => b.id);
  check('all stays on a small screen', out.length === 0, out.join());
  await context.close();
}

await browser.close();
server.kill();
process.exit(failed ? 1 : 0);
