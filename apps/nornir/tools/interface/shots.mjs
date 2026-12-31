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
 * reloads and restores a layout, changes the skin, gives, swaps and reloads keys, and fills slots in the
 * main window, and fails if anything else changed with it.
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

/** The slot of a bar, both from 1, among all: the second bar stands first on the page. */
const at = (bar, slot) => [10, 0, 20][bar - 1] + slot - 1;
/** Slots and their new keys, as the design's page has them. */
const GIVEN = [
  [at(1, 7), 'Shift+KeyE'],
  [at(1, 3), 'KeyR'],
  [at(2, 3), 'Shift+KeyF'],
  [at(3, 1), 'KeyO'],
];
async function give(page, slot, keys) {
  await page.locator('.ni-slot').nth(slot).click();
  await page.keyboard.press(keys);
  await page.waitForTimeout(120);
}

/** The main window's tabs, their keys, and whose they are where a Healer has little to show. */
const TABS = [
  ['character', 'KeyP'],
  ['inventory', 'KeyI'],
  ['abilities', 'KeyK', '&class=tank'],
  ['styles', 'KeyL', '&class=tank'],
  ['magic', 'KeyB'],
  ['specialization', 'KeyN', '&class=tank'],
  ['group', 'KeyG'],
];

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
      await shot('quickbinds', '', async (p) => {
        await alt(p, 'KeyB');
        for (const [at, keys] of GIVEN) await give(p, at, keys);
        await p.locator('.ni-slot').nth(at(1, 9)).click();
        await p.waitForTimeout(200);
      });
      // The main window hides the world, so one ground will do.
      if (ground === list(env.GROUNDS, 'grass,snow,night')[0])
        for (const [name, key, of = ''] of TABS)
          await shot(`tab-${name}`, of, async (p) => {
            await p.waitForLoadState('networkidle');
            await p.keyboard.press(key);
            await p.waitForTimeout(300);
          });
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
    p.$$eval('.ni-slot:not(.pg-ghost *)', (all) =>
      all.map((s) => `${s.title}/${s.dataset.tile}`).join(),
    );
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

  // Keys: given, swapped, told, kept over a reload; and nothing else moves with them.
  const caps = (p = page) =>
    p.$$eval('.ni-slot', (all) => all.map((s) => s.querySelector('.ni-slot-key').textContent));
  const line = () => page.textContent('.ni-quick-line');
  const lastSaid = () =>
    page.$$eval('.ni-message', (all) => all.map((m) => m.textContent).join('|'));
  const first = await caps();
  await alt(page, 'KeyB');
  await give(page, at(1, 7), 'Shift+KeyE');
  check(
    'a slot has a key beside its number',
    /^Shift E: Great heal\.$/.test(await line()),
    await line(),
  );
  await give(page, at(1, 6), 'KeyE');
  check('a taken key is told', /Turn right has/.test(await line()), await line());
  await give(page, at(1, 7), 'KeyE');
  check('two slots swap, and it says so', / Heal has Shift E/.test(await line()), await line());
  await page.click('.ni-quickbinds :text-is("Shift")');
  check('the second bar goes with Shift', (await page.textContent('.ni-bars')).includes('Shift'));
  await alt(page, 'KeyB');
  await page.keyboard.press('Shift+Digit1');
  await page.waitForTimeout(150);
  check('Shift and 1 press its first slot', /Cure\./.test(await lastSaid()), await lastSaid());
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(150);
  check('and the swapped key its new one', /Great heal\./.test(await lastSaid()));
  check('the corners keep their numbers', (await caps()).join() === first.join());
  check('no window moved with the keys', same(await box('group'), group2));
  await page.close();
  page = await open('still&bare', 1, context);
  await page.keyboard.press('Shift+KeyE');
  await page.waitForTimeout(150);
  check('a reload keeps the keys', /\|Heal\./.test(await lastSaid()), await lastSaid());
  check('and the skin', (await skinOf()) === 'night');

  // The main window: a card into a slot by a drag, by two clicks and by a key; slots moved and cleared.
  const titles = () =>
    page.$$eval('.ni-main-bars .ni-slot', (all) => all.map((s) => s.title.split(/ \(|:/)[0]));
  const middle = async (of) => {
    const b = await of.boundingBox();
    return [b.x + b.width / 2, b.y + b.height / 2];
  };
  const card = (name) => page.locator('.ni-card', { has: page.locator(`:text-is("${name}")`) });
  const slot = (bar, n) =>
    page
      .locator('.ni-main-line')
      .nth(bar - 1)
      .locator('.ni-slot')
      .nth(n - 1);
  const carry = async (from, to) => {
    await from.scrollIntoViewIfNeeded();
    await page.mouse.move(...(await middle(from)));
    await page.mouse.down();
    await page.mouse.move(700, 500, { steps: 3 });
    await page.mouse.move(...(Array.isArray(to) ? to : await middle(to)), { steps: 3 });
    await page.mouse.up();
    await page.waitForTimeout(150);
  };
  const on = async (bar, n) => (await titles())[10 * (bar - 1) + n - 1];
  await page.keyboard.press('KeyB');
  await page.waitForTimeout(150);
  check('B opens the main window', await page.isVisible('.ni-main-window'));
  check('and nothing else is drawn', !(await page.isVisible('.ni-windows')));
  const seven = await on(1, 7);
  await carry(card('Lend dexterity'), slot(2, 8));
  check('a card is dragged into a slot', (await on(2, 8)) === 'Lend dexterity', await on(2, 8));
  await card('Lend constitution').click();
  await slot(2, 9).click();
  await page.waitForTimeout(150);
  check('or clicked, and then the slot', (await on(2, 9)) === 'Lend constitution', await on(2, 9));
  await card('Lend strength').click();
  await page.keyboard.press('Alt+Digit9');
  await page.waitForTimeout(150);
  check('or its key is pressed', (await on(3, 9)) === 'Lend strength', await on(3, 9));
  await carry(slot(2, 8), slot(1, 7));
  check(
    'two slots change places',
    (await on(1, 7)) === 'Lend dexterity' && (await on(2, 8)) === seven,
  );
  await carry(slot(2, 9), [600, 300]);
  check('beside the bars it is cleared', (await on(2, 9)) === '', await on(2, 9));
  await slot(3, 9).click();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(120);
  check('Escape lets go first', await page.isVisible('.ni-main-window'));
  check('and leaves the slot as it was', (await on(3, 9)) === 'Lend strength');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  check('and then shuts the window', !(await page.isVisible('.ni-main-window')));
  const filled = await slots();
  await drag(await middle(page.locator('.ni-slot').nth(at(1, 7))), [0, -200]);
  check('in the main view no slot is dragged', (await slots()) === filled);
  await page.close();
  page = await open('still&bare', 1, context);
  const kept = await slots();
  check(
    'a reload keeps what stands in them',
    kept === filled,
    filled
      .split(',')
      .filter((x, i) => x !== kept.split(',')[i])
      .join(),
  );
  check('and where the windows are', same(await box('group'), group2));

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
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(150);
  const foot = await page.locator('.ni-main-foot').boundingBox();
  check(
    'and the main window fits it',
    Math.abs(foot.y + foot.height - 560) < 2 && Math.abs(foot.width - 900) < 2,
  );
  await context.close();
}

await browser.close();
server.kill();
process.exit(failed ? 1 : 0);
