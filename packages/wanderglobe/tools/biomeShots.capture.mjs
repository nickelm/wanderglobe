/**
 * Renders the biome reference shots of docs/art-references/biome-shots.json headless (three's
 * WebGPURenderer on Dawn; on a machine without a GPU, lavapipe: `apt-get install -y
 * mesa-vulkan-drivers`) at 2560 × 1080, with the world's seed, each shot's day, local time and
 * weather fixed by the JSON and no UI, into docs/art-references/renders/<biome>-<shot>.png.
 *
 *   node tools/biomeShots.capture.mjs [id-or-word …]
 *   env: W, H (2560 × 1080), MSAA (4, as the app; 0 for none), BATCH (shots per renderer run,
 *        2: a failure loses at most one biome), OUT (docs/art-references/renders), DEPTHPASS
 *        (1 by default: <id>-depth.png, <id>-sky.png and <id>-frame.json beside each still,
 *        the art loop's measurement, WP-2.110a; 0 for stills alone), any other switch of
 *        tools/render.preview.ts (QUALITY, POST=0, …) passes through.
 *
 * Each batch runs `tools/render.preview.ts` with VIEWS=biomeshots and BIOME_SHOTS_ONLY; the
 * world comes from the tools' disk cache after the first run. A shot does not depend on the
 * shots before it in its batch: the render preview clears the trees at each new place, since the
 * forest keeps the parts the eye has been near (2027-01-01). Prints a line per shot (ok, or
 * failed with the log's tail) and updates renders/capture-log.json, shot by shot.
 */
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const jsonFile =
  process.env.BIOME_SHOTS ?? join(root, 'docs', 'art-references', 'biome-shots.json');
const list = JSON.parse(readFileSync(jsonFile, 'utf8'));
const outDir = process.env.OUT ?? join(root, 'docs', 'art-references', 'renders');
mkdirSync(outDir, { recursive: true });
const words = process.argv.slice(2);
const shots = list.shots.filter((s) => words.length === 0 || words.some((w) => s.id.includes(w)));
const batch = Number(process.env.BATCH ?? 2);
const scratch = mkdtempSync(join(tmpdir(), 'biome-shots-'));
const results = [];

for (let i = 0; i < shots.length; i += batch) {
  const ids = shots.slice(i, i + batch).map((s) => s.id);
  const t0 = Date.now();
  // Node itself runs vitest's CLI entry: spawning `npx` needs a shell on Windows (it is a
  // .cmd shim), which current Node refuses without one, and the refusal was silent.
  const run = spawnSync(
    process.execPath,
    [
      join(root, '..', '..', 'node_modules', 'vitest', 'vitest.mjs'),
      'run',
      'tools/render.preview.ts',
      '--config',
      'vitest.tools.config.ts',
    ],
    {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      env: {
        ...process.env,
        SEED: list.seed,
        VIEWS: 'biomeshots',
        BIOME_SHOTS: jsonFile,
        BIOME_SHOTS_ONLY: ids.join(','),
        W: process.env.W ?? String(list.width),
        H: process.env.H ?? String(list.height),
        MSAA: process.env.MSAA ?? '4',
        OUT: scratch,
        DEPTHPASS: process.env.DEPTHPASS ?? '1',
      },
    },
  );
  const log = `${run.stdout ?? ''}\n${run.stderr ?? ''}${run.error ? `\n${run.error}` : ''}`;
  for (const id of ids) {
    const made = join(scratch, `render-${list.seed}-${id}.png`);
    const ok = existsSync(made);
    if (ok) renameSync(made, join(outDir, `${id}.png`));
    // WP-2.110a: the still's depth and sky mask land beside it, and the frame's parameters
    // from the shot's own record (P-046, Section 1), so image and metrics come from one run.
    let depth = false;
    const dep = join(scratch, `render-${list.seed}-${id}-depth.png`);
    if (existsSync(dep)) {
      renameSync(dep, join(outDir, `${id}-depth.png`));
      depth = true;
    }
    const sky = join(scratch, `render-${list.seed}-${id}-sky.png`);
    if (existsSync(sky)) renameSync(sky, join(outDir, `${id}-sky.png`));
    if (ok && depth) {
      const shot = shots.find((s) => s.id === id);
      writeFileSync(
        join(outDir, `${id}-frame.json`),
        `${JSON.stringify(
          {
            ...shot,
            capture: {
              width: process.env.W ? Number(process.env.W) : list.width,
              height: process.env.H ? Number(process.env.H) : list.height,
              msaa: Number(process.env.MSAA ?? 4),
              quality: process.env.QUALITY ?? null,
              date: new Date().toISOString().slice(0, 10),
            },
          },
          null,
          2,
        )}\n`,
      );
    }
    const tail = ok
      ? ''
      : log
          .split('\n')
          .filter((l) => /error|fail|skipped/i.test(l))
          .slice(-6)
          .join('\n');
    results.push({
      id,
      ok,
      ...(depth ? { depth: true } : {}),
      seconds: Math.round((Date.now() - t0) / 1000),
      ...(ok ? {} : { log: tail }),
    });
    console.log(
      `${ok ? (depth ? 'ok+depth' : 'ok    ') : 'FAILED'} ${id}${ok ? '' : `\n${tail}`}`,
    );
  }
}
// The log keeps every shot's latest result: a run of a few shots updates theirs alone.
const logFile = join(outDir, 'capture-log.json');
const merged = new Map(
  (existsSync(logFile) ? JSON.parse(readFileSync(logFile, 'utf8')) : []).map((r) => [r.id, r]),
);
for (const r of results) merged.set(r.id, r);
writeFileSync(logFile, `${JSON.stringify([...merged.values()], null, 2)}\n`);
const failed = results.filter((r) => !r.ok);
console.log(`${results.length - failed.length} of ${results.length} shots rendered into ${outDir}`);
process.exitCode = failed.length ? 1 : 0;
