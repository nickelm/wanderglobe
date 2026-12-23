/**
 * Contact sheets of the character gallery (P-051): opens the built page (`gallery.html`), has it
 * play every view of a group and lay the pictures out, and writes the sheets and an `index.html`
 * to leaf through to `apps/nornir/tools/out/gallery/`.
 *
 *   npm run build
 *   node apps/nornir/tools/characters/gallery.shots.mjs [group …]
 *
 * Without a group it makes them all: clips, fights, armor, items, peoples, body and actions (the
 * changes of state), and states and roles, which show the same clips once more and are made only
 * when named. A good sheet that is there already is left alone, so a run that was cut short goes on
 * where it stopped; FRESH=1 makes them again.
 *
 * It ends with 1 and says what is wrong: an error on the page or of the GPU, a role without a
 * clip, a clip the table names and the file lacks, a picture that was not taken, or one in which
 * somebody is not to be seen.
 *
 * Env: DIST (the built site, default `apps/nornir/dist`), PORT (5390), OUT, W (a sheet's width,
 * 1950), QUERY (more of the page's address for every view, as `people=troll&level=2`), VIEWS (a
 * list of view ids in place of a group), BENCH=31 (the crowd bench instead, its report as JSON;
 * TIME in seconds, SHADOWS=0, VW and VH for its picture's size), TIMEOUT (minutes a sheet, 12), HEADED=1.
 *
 * Without a GPU (a cloud session) it draws on Mesa's software driver, through the copy of Chromium
 * the engine's browser tools make for that; the message says how to make it. CHROMIUM names
 * another browser's executable.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const nornir = resolve(import.meta.dirname, '../..');
const env = process.env;
const dist = resolve(env.DIST ?? join(nornir, 'dist'));
const out = resolve(env.OUT ?? join(nornir, 'tools/out/gallery'));
const port = Number(env.PORT ?? 5390);
const minutes = Number(env.TIMEOUT ?? 12);
const width = Number(env.W ?? 1950);
const base = `http://localhost:${port}/wanderglobe/gallery.html`;

/** Pictures side by side on a sheet of each group, and a picture's height as a share of its width. */
const COLUMNS = { clips: 3, armor: 3, items: 3, states: 3, roles: 3 };
const TALL = { peoples: 0.42, default: 0.37 };
/** Rows of pictures on a sheet at the most. */
const ROWS = 12;
/** Made only when named. */
const EXTRA = ['states', 'roles'];

if (!existsSync(join(dist, 'gallery.html'))) {
  console.error(`${dist} has no gallery.html: run npm run build first, or set DIST.`);
  process.exit(1);
}
mkdirSync(out, { recursive: true });

const problems = [];
const server = spawn(
  process.execPath,
  [
    join(nornir, '../../node_modules/vite/bin/vite.js'),
    'preview',
    '--outDir',
    dist,
    '--port',
    String(port),
    '--strictPort',
  ],
  { cwd: nornir, stdio: ['ignore', 'ignore', 'inherit'] },
);
let context;
let failed = true;
try {
  await up();
  failed = !(await main());
} catch (e) {
  console.error(e);
} finally {
  await context?.close().catch(() => {});
  server.kill();
}
process.exit(failed ? 1 : 0);

async function up() {
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null)
      throw new Error(`The preview did not start; is port ${port} taken?`);
    try {
      if ((await fetch(base)).ok) return;
    } catch {
      // Not yet.
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('The preview did not answer.');
}

/**
 * Chromium with WebGPU: Playwright's own on a machine with a GPU, on a Linux without a display the
 * engine's copy that draws on lavapipe (`packages/wanderglobe/tools/browser/launch.mjs`).
 */
async function browser() {
  const soft = process.platform === 'linux' && !env.DISPLAY && !env.CHROMIUM;
  const args = ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'];
  if (process.platform === 'linux') args.push('--enable-features=Vulkan');
  let executablePath = env.CHROMIUM;
  if (soft) {
    const copies = join(tmpdir(), 'wanderglobe-browser');
    const copy =
      existsSync(copies) &&
      readdirSync(copies).find((d) => d.endsWith('-lavapipe') && !d.startsWith('profile'));
    if (!copy)
      throw new Error(
        `No Chromium for a machine without a GPU. Make it once with:
  node -e "import('./packages/wanderglobe/tools/browser/launch.mjs').then((m) => m.lavapipeChromium(m.loadPlaywright().chromium))"`,
      );
    executablePath = join(copies, copy, 'chrome');
    args.push('--no-sandbox', '--use-angle=swiftshader', '--use-vulkan=swiftshader');
    // A sheet's first frames take longer than the watchdog waits.
    args.push('--disable-gpu-watchdog');
  }
  return chromium.launch({
    headless: env.HEADED !== '1',
    args,
    ...(executablePath ? { executablePath } : { channel: 'chromium' }),
  });
}

/** A page with the gallery loaded, its errors gathered into `problems`. */
async function open(query) {
  context = await browser();
  const page = await context.newPage({
    viewport: { width: Number(env.VW ?? 1280), height: Number(env.VH ?? 720) },
  });
  page.on('pageerror', (e) => problems.push(`page: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console: ${m.text().slice(0, 400)}`);
    else if (env.LOG) console.log(`  ${m.type()}: ${m.text().slice(0, 300)}`);
  });
  await page.goto(`${base}?${query}`);
  await page.waitForFunction(
    () => window.gallery || !document.querySelector('#fatal')?.hidden,
    null,
    { timeout: 180_000 },
  );
  if (!(await page.evaluate(() => !!window.gallery)))
    throw new Error(await page.evaluate(() => document.querySelector('#fatal').innerText));
  return page;
}

async function main() {
  const t0 = Date.now();
  if (env.BENCH) return bench();
  const page = await open('dev=still');
  const info = await page.evaluate(() => {
    const { adapter, groups, report } = window.gallery;
    return { adapter, groups, report };
  });
  console.log(`On ${info.adapter}`);
  for (const [frame, r] of Object.entries(info.report)) {
    for (const role of r.missing) problems.push(`${frame}: no clip for the role ${role}`);
    for (const u of r.unknown)
      problems.push(`${frame}: the clip table names ${u}, which is not there`);
  }
  const named = process.argv.slice(2);
  const known = info.groups.map((g) => g.id);
  for (const n of named)
    if (!known.includes(n)) throw new Error(`No group ${n}; there are ${known}`);
  const groups = env.VIEWS
    ? [
        {
          id: 'views',
          title: 'Views',
          views: env.VIEWS.split(',').map(
            (id) =>
              info.groups.flatMap((g) => g.views).find((v) => v.id === id) ?? { id, pictures: 4 },
          ),
        },
      ]
    : info.groups.filter((g) => (named.length ? named.includes(g.id) : !EXTRA.includes(g.id)));
  for (const g of groups) {
    const columns = COLUMNS[g.id] ?? 4;
    const sheets = split(g.views, columns);
    for (let i = 0; i < sheets.length; i++) {
      const name = `${g.id}-${String(i + 1).padStart(2, '0')}`;
      const file = join(out, `${name}.webp`);
      const beside = join(out, `${name}.json`);
      const views = sheets[i].map((v) => v.id);
      if (existsSync(file) && existsSync(beside) && !env.FRESH && !env.VIEWS) {
        const old = JSON.parse(readFileSync(beside, 'utf8'));
        if (old.views.join() === views.join() && !old.problems.length) {
          console.log(`${name}: there already`);
          continue;
        }
      }
      const t = Date.now();
      const heading = `${g.title}, sheet ${i + 1} of ${sheets.length}`;
      const w = Math.floor(width / columns) - 6;
      const h = Math.round(w * (TALL[g.id] ?? TALL.default));
      const query = env.QUERY ?? '';
      const r = await within(
        page.evaluate(
          ([a, b, c]) => window.gallery.sheet(a, b, c),
          [heading, views, { w, h, columns, query }],
        ),
        minutes,
        name,
      );
      writeFileSync(file, Buffer.from(r.data.slice(r.data.indexOf(',') + 1), 'base64'));
      writeFileSync(
        beside,
        JSON.stringify({ title: heading, group: g.title, views, problems: r.problems }, null, 1),
      );
      problems.push(...r.problems);
      const s = ((Date.now() - t) / 1000).toFixed(0);
      console.log(`${name}: ${views.length} views, ${r.width} × ${r.height}, ${s} s`);
      index();
      if (problems.some((p) => /device.*lost/i.test(p))) throw new Error('The GPU device is lost.');
    }
  }
  index();
  console.log(`${out}/index.html, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  return verdict();
}

/** The crowd bench: its report on the console and in a file. */
async function bench() {
  const n = Number(env.BENCH) || 31;
  const more = [
    env.TIME ? `seconds=${env.TIME}` : '',
    env.SHADOWS === '0' ? 'shadows=0' : '',
    env.QUERY ?? '',
  ].filter(Boolean);
  const page = await open(['dev', `bench=${n}`, ...more].join('&'));
  await page.waitForFunction(() => window.gallery.bench, null, { timeout: minutes * 60_000 });
  const report = await page.evaluate(() => window.gallery.bench);
  const text = await page.evaluate(() => document.querySelector('.cg-bench').innerText);
  const file = join(out, `bench-${n}${env.TAG ? `-${env.TAG}` : ''}.json`);
  writeFileSync(file, JSON.stringify(report, null, 2));
  console.log(`${text}\n${file}`);
  return verdict();
}

function verdict() {
  if (problems.length === 0) return true;
  console.error(
    `\n${problems.length} problems:\n  ${[...new Set(problems)].slice(0, 60).join('\n  ')}`,
  );
  return false;
}

/** A group's views in sheets of at most `ROWS` rows of pictures. */
function split(views, columns) {
  const sheets = [[]];
  let rows = 0;
  for (const v of views) {
    const own = Math.max(1, Math.ceil(v.pictures / columns));
    if (rows + own > ROWS && rows > 0) {
      sheets.push([]);
      rows = 0;
    }
    sheets.at(-1).push(v);
    rows += own;
  }
  return sheets;
}

function within(work, limit, what) {
  let timer;
  const late = new Promise((_, no) => {
    timer = setTimeout(() => no(new Error(`${what} took over ${limit} minutes`)), limit * 60_000);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** A page to leaf through the sheets there are. */
function index() {
  const all = readdirSync(out)
    .filter((f) => f.endsWith('.webp') && existsSync(join(out, f.replace(/webp$/, 'json'))))
    .sort()
    .map((f) => ({
      f,
      ...JSON.parse(readFileSync(join(out, f.replace(/webp$/, 'json')), 'utf8')),
    }));
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const groups = [...new Set(all.map((s) => s.group))];
  const list = groups.map(
    (g) =>
      `<h2 id="${esc(g)}">${esc(g)}</h2>${all
        .filter((s) => s.group === g)
        .map(
          (s) =>
            `<figure><figcaption>${esc(s.title)}${
              s.problems.length
                ? `<ul>${s.problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>`
                : ''
            }</figcaption><a href="${s.f}"><img loading="lazy" src="${s.f}" alt="${esc(s.title)}"></a></figure>`,
        )
        .join('')}`,
  );
  writeFileSync(
    join(out, 'index.html'),
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Nornir character gallery</title><style>
body{margin:0;padding:8px 12px;background:#101214;color:#f2f2f2;font:13px/1.5 ui-monospace,monospace}
nav{position:sticky;top:0;background:#101214;padding:6px 0}a{color:#ffb347}nav a{margin-right:14px}
h2{scroll-margin-top:40px}figure{margin:0 0 24px}img{width:100%;height:auto;display:block}li{color:#e8998c}
</style><nav>${groups.map((g) => `<a href="#${esc(g)}">${esc(g)}</a>`).join('')}</nav>${list.join('')}</html>\n`,
  );
}
