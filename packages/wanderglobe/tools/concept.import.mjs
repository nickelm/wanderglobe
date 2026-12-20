/**
 * Files concept paint-overs: converts each image in docs/art-references/concept/inbox/ to WebP of
 * about 0.5 MB, saves it as concept/<shot-id>--<variant>--<n>.webp with the next free n, adds an
 * entry with status "candidate" to concept/index.json, and moves the original to
 * concept/inbox/imported/. The inbox is ignored by git; only the WebP files and the index are
 * committed.
 *
 *   node tools/concept.import.mjs                       every PNG, JPEG or WebP in the inbox,
 *                                                       named <shot-id>--<variant>[--anything].<ext>
 *   node tools/concept.import.mjs --shot <id> --variant <v> [file …]
 *                                                       files with any name (in the inbox or a path)
 *   options: --kb 500 (target size), --max-width 2560, --notes "…", --dry-run
 *   env: CONCEPT_DIR (default docs/art-references/concept)
 *
 * The WebP encoder is Chromium's (canvas.toBlob), through Playwright, a dev dependency of this
 * repository; on a new machine run `npx playwright install chromium` once. The quality is the
 * highest that fits the target size, found by bisection; an image too large even at the lowest
 * quality is scaled down.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { artDir, loadShots, variantsFor } from './concept.variants.mjs';

const EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};
const SHOT_ASPECT = 2560 / 1080;

function parseArgs(argv) {
  const opts = { files: [], kb: 500, maxWidth: 2560, notes: '', dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      return argv[++i];
    };
    if (a === '--shot') opts.shot = next();
    else if (a === '--variant') opts.variant = next();
    else if (a === '--kb') opts.kb = Number(next());
    else if (a === '--max-width') opts.maxWidth = Number(next());
    else if (a === '--notes') opts.notes = next();
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
    else opts.files.push(a);
  }
  if (!(opts.kb > 0) || !(opts.maxWidth > 0))
    throw new Error('--kb and --max-width take positive numbers');
  return opts;
}

/** Shot and variant from a file name <shot-id>--<variant>[--anything].<ext>, or null. */
function fromName(file) {
  const parts = basename(file, extname(file)).split('--');
  return parts.length >= 2 ? { shot: parts[0], variant: parts[1] } : null;
}

function validate(shotId, variant, data) {
  const shot = data.shots.find((s) => s.id === shotId);
  if (!shot) throw new Error(`no shot "${shotId}" in biome-shots.json`);
  const allowed = variantsFor(shot, data.biomes);
  if (!allowed.includes(variant))
    throw new Error(
      `variant "${variant}" does not apply to ${shotId} (it takes ${allowed.join(', ')})`,
    );
}

/** The next free number for <shot>--<variant>--<n>.webp in the folder and the index. */
function nextNumber(dir, index, stem) {
  let n = 0;
  const re = new RegExp(`^${stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}--(\\d+)\\.webp$`);
  for (const f of readdirSync(dir)) {
    const m = f.match(re);
    if (m) n = Math.max(n, Number(m[1]));
  }
  for (const c of index.concepts) {
    const m = c.file.match(re);
    if (m) n = Math.max(n, Number(m[1]));
  }
  return n + 1;
}

/** Encodes one image to WebP in the page: the highest quality under the target size. */
async function encode(page, bytes, mime, targetBytes, maxWidth) {
  return page.evaluate(
    async ({ b64, mime, targetBytes, maxWidth }) => {
      const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([raw], { type: mime }));
      const blobAt = (canvas, q) => new Promise((ok) => canvas.toBlob(ok, 'image/webp', q));
      let scale = Math.min(1, maxWidth / bitmap.width);
      for (let attempt = 0; attempt < 6; attempt++) {
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(bitmap.width * scale);
        canvas.height = Math.round(bitmap.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        let lo = 0.5;
        let hi = 0.95;
        let best = null;
        const top = await blobAt(canvas, hi);
        if (top.type !== 'image/webp') throw new Error('this Chromium cannot encode WebP');
        if (top.size <= targetBytes) best = { blob: top, q: hi };
        else {
          for (let i = 0; i < 7; i++) {
            const q = (lo + hi) / 2;
            const blob = await blobAt(canvas, q);
            if (blob.size <= targetBytes) {
              best = { blob, q };
              lo = q;
            } else hi = q;
          }
          if (!best) {
            const low = await blobAt(canvas, 0.5);
            if (low.size <= targetBytes * 1.1) best = { blob: low, q: 0.5 };
          }
        }
        if (best) {
          const buf = new Uint8Array(await best.blob.arrayBuffer());
          let s = '';
          for (let i = 0; i < buf.length; i += 0x8000)
            s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
          return {
            b64: btoa(s),
            quality: Math.round(best.q * 100) / 100,
            width: canvas.width,
            height: canvas.height,
            sourceWidth: bitmap.width,
            sourceHeight: bitmap.height,
          };
        }
        scale *= 0.85;
      }
      throw new Error('could not reach the target size');
    },
    { b64: bytes.toString('base64'), mime, targetBytes, maxWidth },
  );
}

async function launch() {
  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch (e) {
    throw new Error('Playwright is missing: run `npm install` in the repository', { cause: e });
  }
  try {
    return await chromium.launch();
  } catch (e) {
    throw new Error(
      `Chromium did not start (${e.message.split('\n')[0]}); run \`npx playwright install chromium\` once`,
      { cause: e },
    );
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0]);
    return;
  }
  const dir = resolve(process.env.CONCEPT_DIR ?? join(artDir, 'concept'));
  const inbox = join(dir, 'inbox');
  const done = join(inbox, 'imported');
  const indexFile = join(dir, 'index.json');
  mkdirSync(inbox, { recursive: true });
  const index = existsSync(indexFile)
    ? JSON.parse(readFileSync(indexFile, 'utf8'))
    : { statuses: ['candidate', 'accepted', 'rejected'], concepts: [] };
  const data = loadShots();

  let files = opts.files.length
    ? opts.files.map((f) => (existsSync(f) ? resolve(f) : join(inbox, f)))
    : readdirSync(inbox)
        .filter((f) => EXTS.has(extname(f).toLowerCase()))
        .map((f) => join(inbox, f));
  files = files.filter((f) => statSync(f, { throwIfNoEntry: false })?.isFile());
  if (files.length === 0) {
    console.log(`nothing to import in ${inbox}`);
    return;
  }
  if ((opts.shot || opts.variant) && !(opts.shot && opts.variant))
    throw new Error('give --shot and --variant together');

  // A file that cannot be filed stays in the inbox with a message; the others go ahead.
  let skipped = 0;
  const jobs = files.flatMap((file) => {
    try {
      const named = opts.shot ? { shot: opts.shot, variant: opts.variant } : fromName(file);
      if (!named)
        throw new Error('name it <shot-id>--<variant>.<ext> or pass --shot and --variant');
      validate(named.shot, named.variant, data);
      const ext = extname(file).toLowerCase();
      if (!EXTS.has(ext)) throw new Error('not a PNG, JPEG or WebP');
      return [{ file, ext, ...named }];
    } catch (e) {
      console.error(`${basename(file)}: skipped, ${e.message}`);
      skipped++;
      return [];
    }
  });
  if (jobs.length === 0) process.exit(1);

  const browser = await launch();
  try {
    const page = await browser.newPage();
    for (const job of jobs) {
      const stem = `${job.shot}--${job.variant}`;
      const n = nextNumber(dir, index, stem);
      const name = `${stem}--${n}.webp`;
      const r = await encode(
        page,
        readFileSync(job.file),
        MIME[job.ext],
        opts.kb * 1024,
        opts.maxWidth,
      );
      const out = Buffer.from(r.b64, 'base64');
      const aspect = r.sourceWidth / r.sourceHeight;
      const warn =
        Math.abs(aspect / SHOT_ASPECT - 1) > 0.02
          ? `  warning: ${r.sourceWidth} × ${r.sourceHeight} is not the shot's 2560:1080 frame (aspect ${aspect.toFixed(3)}, not ${SHOT_ASPECT.toFixed(3)})`
          : '';
      console.log(
        `${basename(job.file)} → ${name}: ${r.width} × ${r.height}, quality ${r.quality}, ${(out.length / 1024).toFixed(0)} KB${opts.dryRun ? ' (dry run)' : ''}`,
      );
      if (warn) console.log(warn);
      if (opts.dryRun) continue;
      writeFileSync(join(dir, name), out);
      index.concepts.push({
        shot: job.shot,
        variant: job.variant,
        file: name,
        date: new Date().toISOString().slice(0, 10),
        status: 'candidate',
        notes: opts.notes,
        source: basename(job.file),
        width: r.width,
        height: r.height,
      });
      writeFileSync(indexFile, `${JSON.stringify(index, null, 2)}\n`);
      if (job.file.startsWith(inbox)) {
        mkdirSync(done, { recursive: true });
        renameSync(job.file, join(done, basename(job.file)));
      }
    }
  } finally {
    await browser.close();
  }
  if (skipped > 0) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
