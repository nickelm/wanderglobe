/**
 * Runs the pipeline's CPU stages in every JavaScript engine it finds and compares them, stage by
 * stage and map by map (D-1010): the same seed must give the same bits in all of them.
 *
 *     node packages/wanderglobe/tools/engines/compare.mjs            seed 1983 at 128 and 512
 *     TRES=64 GRES=256 node packages/wanderglobe/tools/engines/compare.mjs    seconds an engine
 *
 * What a real GPU makes on the way (the eroded maps, the ground the tiles draw) is read from a
 * dump, `dump.json` and `dump.bin` in `tools/out/engines/<seed>-<tres>-<gres>/`; a missing one is
 * made first, which takes a software GPU some minutes at the full size (`dump.preview.ts`; to make
 * it anew, delete it or set `DUMP=new`). In the engines a stand-in for the device
 * (`playback.ts`) gives those maps back and notes what the CPU hands the kernels, their text
 * included. The stages are the engine's own code (`stages.ts`), bundled into one script. Each
 * engine prints one fingerprint per map; here they become a table with Node's in the first column,
 * `=` where another engine agrees, and below it the first stage where each one parts from Node.
 * The raw lines stay beside the dump, one file per engine. The exit code is 1 when any differs.
 *
 * Every stage takes what the same engine made before it, so a difference runs on through all that
 * follows. `ISOLATED=1` hands each stage what Node made instead: then a stage differs only by its
 * own doing. The GPU's maps are the same for all in either case.
 *
 * Engines: Node (this one), Chromium and, where they are installed, Firefox and WebKit through
 * Playwright, `bun`, `jsc` (JavaScriptCore) and SpiderMonkey's shell (`js`, `js115`, …) from PATH.
 * `ENGINES=node,chromium,bun` picks some; a name may bring its program, and one that starts with
 * node, bun, jsc or js is run as that kind: `ENGINES=node,node24=/opt/node24/bin/node`. Other env:
 * `SEED`, `TRES`, `GRES`, `OUT` the folder of the dump and the results, `ROWS=differing` for a
 * table of only the rows that differ, `TIMEOUT` seconds per engine (1200). One engine runs at a
 * time; the full size takes each about half a minute, the dump about 150 MB on disk.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rolldown } from 'rolldown';
import { loadPlaywright } from '../browser/launch.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const { SEED = '1983', TRES = '128', GRES = '512', ENGINES, ROWS, DUMP } = process.env;
const isolated = process.env.ISOLATED === '1';
const out = resolve(process.env.OUT ?? join(root, 'tools/out/engines', `${SEED}-${TRES}-${GRES}`));
const limit = 1000 * Number(process.env.TIMEOUT ?? 1200);
const BROWSERS = ['chromium', 'firefox', 'webkit'];

/** The program's path in PATH, or null. */
function onPath(test) {
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!dir || !existsSync(dir)) continue;
    const name = readdirSync(dir).find((f) => test.test(f));
    if (name) return join(dir, name);
  }
  return null;
}

/** The engines there are, by name: a program's path, or null for a browser. */
function found() {
  const engines = new Map([['node', process.execPath]]);
  const playwright = loadPlaywright();
  for (const name of BROWSERS)
    if (existsSync(playwright[name].executablePath())) engines.set(name, null);
  for (const [name, test] of [
    ['bun', /^bun(\.exe)?$/],
    ['jsc', /^jsc(\.exe)?$/],
    ['js', /^js(\d+)?(\.exe)?$/],
  ]) {
    const path = onPath(test);
    if (path) engines.set(name, path);
  }
  return engines;
}

function wanted() {
  if (!ENGINES) return found();
  const all = found();
  return new Map(
    ENGINES.split(',').map((entry) => {
      const [name, path] = entry.trim().split('=');
      if (path) return [name, path];
      if (!all.has(name) && !BROWSERS.includes(name))
        throw new Error(`No ${name} here: ${name}=/its/path, or one of ${[...all.keys()]}`);
      return [name, all.get(name) ?? null];
    }),
  );
}

/** The stages and all they import as one classic script. */
async function bundle() {
  const build = await rolldown({
    input: join(here, 'entry.ts'),
    cwd: root,
    platform: 'neutral',
    resolve: { extensions: ['.ts', '.js', '.json'] },
    transform: { target: 'es2022' },
    // The package says that its modules only define things; this one does something.
    treeshake: {
      moduleSideEffects: [{ test: /engines[\\/]shims\.ts$/, sideEffects: true }],
    },
  });
  const { output } = await build.generate({ format: 'iife', codeSplitting: false });
  await build.close();
  return output[0].code;
}

function run(program, args) {
  return new Promise((done) => {
    // A shell that sees an open input waits in its prompt.
    const child = spawn(program, args, { stdio: ['ignore', 'pipe', 'pipe'], timeout: limit });
    const chunks = [];
    child.stdout.on('data', (d) => chunks.push(d));
    child.stderr.on('data', (d) => chunks.push(d));
    child.on('error', (err) => chunks.push(Buffer.from(`\n# ${String(err)}\n`)));
    child.on('close', (code, signal) => {
      if (code !== 0) chunks.push(Buffer.from(`\n# ended with ${signal ?? code}\n`));
      done(Buffer.concat(chunks).toString());
    });
  });
}

async function inShell(name, program, code) {
  const file = join(out, `run-${name}.cjs`);
  const script = /^(node|bun)/.test(name);
  const read = script ? 'read:(p)=>require("node:fs").readFileSync(p),' : '';
  const files = [join(out, 'dump.json'), join(out, 'dump.bin')].map((f) => JSON.stringify(f));
  writeFileSync(
    file,
    `globalThis.ENGINE_RUN={text:${files[0]},bytes:${files[1]},isolated:${isolated},${read}};\n${code}`,
  );
  return run(program, [file]);
}

async function inBrowser(name, code) {
  const files = {
    '/': [
      'text/html; charset=utf-8',
      '<!doctype html><title>engines</title><script src="/run.js"></script>',
    ],
    // The names the world is given and the kernels' remarks are not all ASCII.
    '/run.js': ['text/javascript; charset=utf-8', code],
    '/dump.json': ['text/plain', readFileSync(join(out, 'dump.json'))],
    '/dump.bin': ['application/octet-stream', readFileSync(join(out, 'dump.bin'))],
  };
  const server = createServer((req, res) => {
    const file = files[req.url];
    res.writeHead(file ? 200 : 404, { 'content-type': file?.[0] ?? 'text/plain' });
    res.end(file?.[1] ?? '');
  });
  await new Promise((up) => server.listen(0, '127.0.0.1', up));
  const browser = await loadPlaywright()[name].launch();
  let timer;
  try {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const late = new Promise((_, fail) => {
      timer = setTimeout(() => fail(new Error('out of time')), limit);
    });
    const lines = page.evaluate(async (alone) => {
      const said = [];
      const fetched = async (url) => new Uint8Array(await (await fetch(url)).arrayBuffer());
      const files = { text: '/dump.json', bytes: '/dump.bin', isolated: alone };
      await globalThis.engineMain(files, fetched, (line) => said.push(line));
      return said.join('\n');
    }, isolated);
    return `# ${name} ${browser.version()}\n${await Promise.race([lines, late])}`;
  } catch (err) {
    return `# failed: ${String(err)}`;
  } finally {
    clearTimeout(timer);
    await browser.close();
    server.close();
  }
}

/** What an engine printed: its rows by stage and name, its stages' times, and its complaints. */
function parse(text) {
  const rows = new Map();
  const times = new Map();
  const lines = text.split('\n');
  for (const line of lines) {
    const [stage, name, value, ms] = line.split('\t');
    if (value === undefined) continue;
    rows.set(`${stage}\t${name}`, value);
    if (ms) times.set(stage, (times.get(stage) ?? 0) + Number(ms));
  }
  const remarks = lines.filter((l) => l !== 'done' && l.trim() !== '' && !l.includes('\t'));
  return { rows, times, remarks, done: lines.includes('done') };
}

function table(head, body) {
  const width = head.map((_, i) => Math.max(...[head, ...body].map((r) => String(r[i]).length)));
  const line = (r) =>
    r
      .map((c, i) => String(c).padEnd(width[i]))
      .join('  ')
      .trimEnd();
  return [line(head), width.map((w) => '-'.repeat(w)).join('  '), ...body.map(line)].join('\n');
}

const engines = wanted();
mkdirSync(out, { recursive: true });
if (DUMP === 'new' || !['dump.json', 'dump.bin'].every((f) => existsSync(join(out, f)))) {
  console.log(`making the dump in ${out}`);
  const vitest = ['vitest', 'run', '--config', 'vitest.tools.config.ts'];
  const { status } = spawnSync('npx', [...vitest, 'tools/engines/dump.preview.ts'], {
    cwd: root,
    env: { ...process.env, SEED, TRES, GRES, OUT: out },
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (status !== 0) process.exit(status ?? 1);
}

const code = await bundle();
const results = new Map();
for (const [name, program] of engines) {
  const t0 = performance.now();
  const text = program ? await inShell(name, program, code) : await inBrowser(name, code);
  writeFileSync(join(out, `result-${isolated ? 'isolated-' : ''}${name}.txt`), text);
  const result = parse(text);
  results.set(name, result);
  const seconds = ((performance.now() - t0) / 1000).toFixed(0);
  console.log(
    `${name}: ${result.rows.size} rows in ${seconds} s${result.done ? '' : ', NOT done'}`,
  );
  for (const r of result.remarks) console.log(`  ${r}`);
}

const names = [...results.keys()];
const [first] = names;
const base = results.get(first);
const keys = [...new Set(names.flatMap((n) => [...results.get(n).rows.keys()]))];
const stages = [...new Set(keys.map((k) => k.split('\t')[0]))];
const of = (n, k) => results.get(n).rows.get(k) ?? 'missing';
const differs = (n, k) => of(n, k) !== of(first, k);
const others = names.slice(1);

const shown = ROWS === 'differing' ? keys.filter((k) => others.some((n) => differs(n, k))) : keys;
console.log(
  `\nseed ${SEED}, ${TRES} and ${GRES} cells a face${isolated ? ', each stage alone' : ''}\n`,
);
console.log(
  table(
    ['stage', 'map', ...names],
    shown.map((k) => [
      ...k.split('\t'),
      of(first, k),
      ...others.map((n) => (differs(n, k) ? of(n, k) : '=')),
    ]),
  ),
);

const inStage = (s) => keys.filter((k) => k.startsWith(`${s}\t`));
console.log('\nmaps that differ, of each stage, and its seconds\n');
console.log(
  table(
    ['stage', 'maps', ...names],
    stages.map((s) => [
      s,
      inStage(s).length,
      ...names.map((n) => {
        const ms = results.get(n).times.get(s);
        const parted = inStage(s).filter((k) => differs(n, k)).length;
        const count = n === first ? '' : parted ? `${parted} differ` : '=';
        return [count, ms ? `${(ms / 1000).toFixed(1)} s` : ''].filter(Boolean).join(', ');
      }),
    ]),
  ),
);
console.log('');
let equal = base.done;
for (const n of others) {
  const at = keys.find((k) => differs(n, k));
  const { done } = results.get(n);
  equal &&= done && at === undefined;
  if (at === undefined) console.log(`${n}: ${done ? `the same as ${first} in all` : 'broke off'}`);
  else console.log(`${n}: parts from ${first} first in ${at.replace('\t', ', ')}`);
}
process.exitCode = equal ? 0 : 1;
