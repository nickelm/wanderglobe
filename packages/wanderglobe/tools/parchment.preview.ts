/**
 * Draws the parchment map (WP-2.295) from what `parchmentKeep.preview.ts` kept, without a GPU: the
 * sheet is gathered here, and the real pens draw it in headless Chromium, whose canvas they need.
 *
 *   KEPT=<folder> ALIGNMENTS=<record> VIEWS="denog,denog:600,hills" \
 *     npx vitest run --config vitest.tools.config.ts tools/parchment.preview.ts --reporter=default --disable-console-intercept
 *
 * `VIEWS`: `<place>[:<side in m>[:<settlement to stand over>]]`; `SIZE` the picture's side (1024);
 * `OUT` the folder (`tools/out/parchment`); `LAND=1` also the first step alone; `NOPLANS=1` as
 * before any settlement is planned; `PAPER` and `BEHIND` (`#rrggbb`) the paper's
 * color and one round the sheet, `WORDS=all|places|none`, `INK` the pens' size, `BARE=1` the ground alone as for a round map,
 * `MARKS=sign:x:y[:reach[:text]],…` a caller's marks (m from the middle), `PLAIN=1` paper to the edge, `TITLE` a name over the frame. `WORKER=1` runs
 * `parchmentMap` itself there, with its worker, and reports how long it held the page.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { rolldown } from 'rolldown';
import { it } from 'vitest';
import { directionToCubeFace } from '../src/core/coords';
import { tileKeyString } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { ClimateTexture } from '../src/render/common/climateTexture';
import { gatherSheet } from '../src/render/map/parchment/gather';
import type { ParchmentSources } from '../src/render/map/parchment/gather';
import type { ParchmentLack, PlaceSign } from '../src/render/map/parchment/sheet';
import { InfraScene } from '../src/render/world/infra/infraScene';
import { farmlandOf } from '../src/render/world/terrain/furlongTable';
import { MAX_BAKED_LEVEL } from '../src/world/gpu/tileSynth';
import type { Alignments } from '../src/world/networks/alignments';
import { dataHeight } from '../src/world/tileSurface';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import type { World } from '../src/world/pipeline';
import { createRequire } from 'node:module';
import type { KeptPlace, KeptWorld } from './parchmentKept';

const env = process.env;
const KEPT = env.KEPT ?? join(import.meta.dirname, 'out', 'parchment', 'kept');
const OUT = env.OUT ?? join(import.meta.dirname, 'out', 'parchment');

const packed = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) =>
    ArrayBuffer.isView(x)
      ? {
          $: x.constructor.name,
          b: Buffer.from(x.buffer, x.byteOffset, x.byteLength).toString('base64'),
        }
      : x,
  );

it('draws the sheets', { timeout: 1_200_000 }, async () => {
  mkdirSync(OUT, { recursive: true });
  const world = deserialize(readFileSync(join(KEPT, 'world.v8'))) as KeptWorld;
  const al = env.ALIGNMENTS ? (deserialize(readFileSync(env.ALIGNMENTS)) as Alignments) : null;
  const { radius: R, graph } = world;
  const reliefScale = DEFAULT_PLANET_PARAMS.reliefScale;
  const climate = new ClimateTexture();
  climate.setWorld({
    maps: world.maps,
    info: { resolution: world.resolution, reliefScale },
  } as unknown as World);
  const infra = new InfraScene(graph, R, al);

  const bundle = await rolldown({
    input: join(import.meta.dirname, 'browser', 'parchmentPage.ts'),
    logLevel: 'silent',
  });
  const { output } = await bundle.generate({ format: 'iife', name: 'parchment' });
  const browser = await (
    createRequire(import.meta.url)('playwright') as typeof import('playwright')
  ).chromium.launch();
  const page = await browser.newPage();
  page.on('pageerror', (e: Error) => console.log('page:', e.message));
  await page.addScriptTag({ content: output[0].code });
  const font = readFileSync(
    join(import.meta.dirname, '../assets/fonts/eb-garamond-latin-500-italic.woff'),
  ).toString('base64');

  for (const view of (env.VIEWS ?? 'denog').split(',')) {
    const [name, sideText, over] = view.split(':') as [string, string?, string?];
    const side = Number(sideText ?? 5000);
    const kept = deserialize(readFileSync(join(KEPT, `${name}.v8`))) as KeptPlace;
    const tiles = new Map(kept.tiles.map((t) => [tileKeyString(t.key), t]));
    const farmland = farmlandOf(graph, world.maps, world.resolution, R, world.seed, infra, {
      count: kept.rivers.length / 12,
      data: kept.rivers,
      fields: 12,
    });
    const size = 256 << MAX_BAKED_LEVEL;
    farmland.ground = (d) => {
      const { face, u, v } = directionToCubeFace(d);
      const key = { face, level: MAX_BAKED_LEVEL, x: (u * size) >> 8, y: (v * size) >> 8 };
      const t = tiles.get(tileKeyString(key));
      return t ? dataHeight(t, u * size - key.x * 256, v * size - key.y * 256) : null;
    };
    const plans = new Map(kept.plans.map((p) => [p.settlement, p.plan]));
    const src: ParchmentSources = {
      radius: R,
      seed: world.seed,
      reliefScale,
      graph,
      tile: (k) => tiles.get(tileKeyString(k)),
      coarse: () => 0,
      riversOf: () => Array.from({ length: kept.rivers.length / 12 }, (_, i) => i),
      segments: () => ({ data: kept.rivers, extra: kept.extra }),
      climate: (d, out) => climate.sampleAt(d, out),
      ways: al ? [al] : [],
      unlaid: () => 0,
      farmland,
      plan: (i) => (env.NOPLANS ? null : (plans.get(i) ?? null)),
      stones: () => [],
    };
    const center = new Vec3d(...kept.center);
    if (over) {
      const k = graph.settlements.names.indexOf(over);
      const p = graph.settlements.points;
      center.set(p[k * 3]!, p[k * 3 + 1]!, p[k * 3 + 2]!);
    }
    const lacks = new Set<ParchmentLack>();
    const run = gatherSheet(src, { center, side }, lacks);
    let longest = 0;
    let steps = 0;
    const t0 = performance.now();
    let sheet;
    for (;;) {
      const t = performance.now();
      const r = run.next();
      longest = Math.max(longest, performance.now() - t);
      steps++;
      if (r.done) {
        sheet = r.value;
        break;
      }
    }
    const gathered = performance.now() - t0;
    sheet.marks = (env.MARKS ?? '')
      .split(',')
      .filter(Boolean)
      .map((m) => {
        const [sign, x, y, reach, text] = m.split(':');
        return { sign: sign as PlaceSign, x: +x!, y: +y!, reach: +(reach ?? 0), text: text ?? '' };
      });
    const json = packed(sheet);
    const got = (await page.evaluate(
      ([s, f, o]: [string, string, string]) =>
        (
          globalThis as unknown as { parchment: { draw: (...a: string[]) => unknown } }
        ).parchment.draw(s, f, o),
      [
        json,
        font,
        JSON.stringify({
          size: Number(env.SIZE ?? 1024),
          look: { paper: env.PAPER, behind: env.BEHIND, plain: env.PLAIN === '1' },
          title: env.TITLE,
          words: env.WORDS,
          cut: { bare: env.BARE === '1', ink: Number(env.INK ?? 1) },
        }),
      ] as [string, string, string],
    )) as { land: string; full: string; ms: [number, number] };
    const file = join(OUT, `${name}-${side}`);
    if (env.LAND) writeFileSync(`${file}-land.png`, Buffer.from(got.land, 'base64'));
    writeFileSync(`${file}${env.NOPLANS ? '-noplans' : ''}.png`, Buffer.from(got.full, 'base64'));
    console.log(
      `${view}: gathered in ${gathered.toFixed(0)} ms (${steps} steps, longest ${longest.toFixed(1)} ms), ` +
        `land ${got.ms[0].toFixed(0)} ms, made ${got.ms[1].toFixed(0)} ms; ${sheet.ways.offsets.length - 1} ways, ` +
        `${sheet.riverDry.length} waters, ${sheet.furrows.length} fields, ${sheet.places.map((p) => p.name).join(', ')}; ` +
        `names ${sheet.names.map((n) => `${n.text} (${n.sign})`).join(', ')}; lacks ${[...lacks].join(', ') || 'nothing'}`,
    );
  }
  if (env.WORKER) await throughWorker(browser, world, al);
  await browser.close();
});

/** `parchmentMap` on a page that is served the kept world, the worker and the font. */
async function throughWorker(
  browser: import('playwright').Browser,
  world: KeptWorld,
  al: Alignments | null,
): Promise<void> {
  const built = async (input: string, name?: string) => {
    const b = await rolldown({ input: join(import.meta.dirname, input), logLevel: 'silent' });
    const { output } = await b.generate(name ? { format: 'iife', name } : { format: 'es' });
    return output[0].code;
  };
  const code = await built('browser/parchmentReal.ts', 'parchment');
  const worker = await built('../src/render/map/parchment/parchment.worker.ts');
  const [name, side] = (env.VIEWS ?? 'denog').split(',')[0]!.split(':') as [string, string?];
  const files: Record<string, [string, string | Buffer]> = {
    '/': ['text/html', '<!doctype html><title>parchment</title>'],
    '/world.json': ['application/json', packed(world)],
    '/place.json': [
      'application/json',
      packed(deserialize(readFileSync(join(KEPT, `${name}.v8`)))),
    ],
    '/ways.json': ['application/json', packed(al)],
    '/pkg/dist/render/map/parchment/parchment.worker.js': ['text/javascript', worker],
    '/pkg/assets/fonts/eb-garamond-latin-500-italic.woff': [
      'font/woff',
      readFileSync(join(import.meta.dirname, '../assets/fonts/eb-garamond-latin-500-italic.woff')),
    ],
  };
  const page = await browser.newPage();
  page.on('pageerror', (e: Error) => console.log('page:', e.message));
  page.on('console', (m) => console.log('page:', m.text()));
  await page.route('http://localhost:7/**', (route) => {
    const f = files[new URL(route.request().url()).pathname];
    return f
      ? route.fulfill({ contentType: f[0], body: f[1] })
      : route.fulfill({ status: 404, body: '' });
  });
  await page.goto('http://localhost:7/');
  await page.addScriptTag({ content: code });
  const got = await page.evaluate(
    ([s, n, r]: [number, number, number]) =>
      (
        globalThis as unknown as {
          parchment: {
            real: (...a: number[]) => Promise<{ runs: object[]; png: string }>;
          };
        }
      ).parchment.real(s, n, r),
    [Number(side ?? 5000), Number(env.SIZE ?? 1024), DEFAULT_PLANET_PARAMS.reliefScale] as [
      number,
      number,
      number,
    ],
  );
  writeFileSync(join(OUT, `${name}-worker.png`), Buffer.from(got.png, 'base64'));
  for (const r of got.runs) console.log(`${name} by its worker: ${JSON.stringify(r)}`);
}
