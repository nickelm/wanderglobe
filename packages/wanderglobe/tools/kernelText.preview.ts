/**
 * Writes the WGSL of the fine tiles' kernel as the app asks for it (`TerrainRenderer.warm`), in
 * its flat and current walks and with parts left out, of the data tiles' kernel and of the bare
 * ground's as written and as the exact rewrite gives them, and
 * measures what a compiler is given: `npx vitest run --config vitest.tools.config.ts tools/kernelText.preview.ts`
 * → tools/out/kernels/*.wgsl and a table of their sizes.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { FINE_SCALE_ONE, fineHeights } from '../src/world/fineRelief';
import type { FineScales } from '../src/world/fineRelief';
import { detailKernelsAhead } from '../src/render/common/terrain/detailKernel';
import type { GpuContext } from '../src/world/gpu/gpuContext';
import { exactSource } from '../src/world/gpu/exact/exactKernel';
import { TILE_SYNTH_TUNING, sampleSpacing, tileKernelText } from '../src/world/gpu/tileSynth';
import type { TileKernelShape } from '../src/world/gpu/tileSynth';

/**
 * What a compiler that inlines every call is given (Direct3D's does): the statements of `main`
 * with each function's body counted once per call site, all the way down. On the G14 the fine
 * tiles' kernel took 544.5 s at 38,057 and 27.2 s at 5,407 (2026-12-30).
 */
function inlined(wgsl: string): { own: number; inlined: number; top: string[] } {
  const src = wgsl.replace(/\/\/.*/g, '');
  const bodies = new Map<string, string>();
  for (const m of src.matchAll(/\bfn\s+(\w+)\s*\(/g)) {
    const open = src.indexOf('{', m.index + m[0].length);
    let depth = 0;
    let end = open;
    for (; end < src.length; end++) {
      if (src[end] === '{') depth++;
      else if (src[end] === '}' && --depth === 0) break;
    }
    bodies.set(m[1]!, src.slice(open, end + 1));
  }
  const own = new Map<string, number>();
  const calls = new Map<string, Map<string, number>>();
  for (const [name, body] of bodies) {
    own.set(name, body.split(';').length - 1);
    const c = new Map<string, number>();
    for (const m of body.matchAll(/\b(\w+)\s*\(/g))
      if (bodies.has(m[1]!) && m[1] !== name) c.set(m[1]!, (c.get(m[1]!) ?? 0) + 1);
    calls.set(name, c);
  }
  const copies = new Map<string, number>();
  const walk = (name: string, k: number): number => {
    copies.set(name, (copies.get(name) ?? 0) + k);
    let n = own.get(name)!;
    for (const [callee, times] of calls.get(name)!) n += times * walk(callee, k * times);
    return n;
  };
  const total = walk('main', 1);
  const top = [...copies]
    .map(([name, k]) => ({ name, k, all: k * own.get(name)! }))
    .sort((a, b) => b.all - a.all)
    .slice(0, 6)
    .map((f) => `${f.name} ${f.k} × ${own.get(f.name)}`);
  return { own: [...own.values()].reduce((a, b) => a + b, 0), inlined: total, top };
}

function report(name: string, wgsl: string): void {
  const r = inlined(wgsl);
  console.log(
    `${name}: ${wgsl.length} characters, ${r.own} statements, ${r.inlined} inlined ` +
      `(the most: ${r.top.join(', ')})`,
  );
}

it('writes the fine tiles’ kernel texts', async () => {
  const out = 'tools/out/kernels';
  mkdirSync(out, { recursive: true });
  const { radius, reliefScale } = DEFAULT_PLANET_PARAMS;
  const fine = fineHeights({ ...FINE_SCALE_ONE } as FineScales);
  const variants = {
    flat: { wgsl: 'flat', probes: [], fine, forms: false },
    current: { wgsl: 'current', probes: [], fine, forms: false },
    nocover: { wgsl: 'flat', probes: ['nocover'], fine, forms: false },
    nofine: { wgsl: 'flat', probes: [], fine: null, forms: false },
    forms: { wgsl: 'flat', probes: [], fine, forms: true },
  } as const;
  for (const [name, v] of Object.entries(variants)) {
    const texts: string[] = [];
    const gpu = {
      kernelSoon: (code: string) => (texts.push(code), Promise.resolve()),
    } as unknown as GpuContext;
    const make = detailKernelsAhead(
      gpu,
      { radius, reliefScale, wgsl: v.wgsl, probes: [...v.probes] },
      { zones: DEFAULT_GLOBAL_RESOLUTION, bed: true, fine: v.fine, forms: v.forms },
    );
    await make[0]!();
    writeFileSync(`${out}/detail-${name}.wgsl`, texts[0]!);
    report(name, texts[0]!);
  }
  // The data tiles' kernel, and the bare ground's as written and as the exact rewrite gives them.
  const n = DEFAULT_GLOBAL_RESOLUTION;
  const shape: TileKernelShape = {
    ...{ n, radius, reliefScale, geologyN: n, tuning: { ...TILE_SYNTH_TUNING } },
    ...{ wideBeds: () => false, planned: true, pools: true, basins: true },
  };
  const data = tileKernelText(shape, null);
  writeFileSync(`${out}/data-tiles.wgsl`, data);
  report('data tiles', data);
  for (const level of [6, 3]) {
    const bare = tileKernelText(shape, { spacing: sampleSpacing(level, radius) });
    writeFileSync(`${out}/bare-${level}.wgsl`, bare);
    report(`bare ground at level ${level}`, bare);
    const exact = exactSource(bare, 'guarded').code;
    writeFileSync(`${out}/bare-${level}-exact.wgsl`, exact);
    report(`bare ground at level ${level}, exact`, exact);
  }
});
