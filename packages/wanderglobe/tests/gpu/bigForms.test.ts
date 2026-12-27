/**
 * The big forms on the GPU (WP-2.155): the data tiles raised to the coarse surface, their strata
 * moved with them; the detail kernel's walls against the CPU twin's within a centimeter; and a
 * world without forms, or a tile none reaches, with the same bytes and the same kernels as before.
 */
import { describe, expect, it } from 'vitest';
import { cubeFaceUvToDirection } from '../../src/core/coords';
import type { CubeFace } from '../../src/core/coords';
import { Noise3 } from '../../src/core/noise';
import { rng } from '../../src/core/rng';
import { TILE_BORDER, TILE_STRIDE, tileForDirection } from '../../src/core/tiles';
import type { TileKey } from '../../src/core/tiles';
import {
  CUT_VERTEX_WORDS,
  CUT_VERTICES,
  packCutVertices,
  SLOT_BYTES,
  unpackCutNormals,
  unpackCutVertex,
} from '../../src/render/common/terrain/cutGrid';
import { detailKernelWgsl, TileDetailKernel } from '../../src/render/common/terrain/detailKernel';
import type { DetailOptions } from '../../src/render/common/terrain/detailKernel';
import {
  buildTileMesh,
  dataTileFor,
  renderDetailOctaves,
} from '../../src/render/common/terrain/tileMesh';
import { finishWorld } from '../../src/world/finishWorld';
import { fineReliefOf } from '../../src/world/fineRelief';
import { globalMapSampler } from '../../src/world/edits';
import { bedSlopeTable } from '../../src/world/geology/layeredRock';
import { BigForms } from '../../src/world/forms/bigForms';
import type { BigForm } from '../../src/world/forms/bigForms';
import { rampFor, withCoarseForms } from '../../src/world/forms/formShape';
import { buildGlobalWorld } from '../../src/world/globalPipeline';
import { TilePagePool, TileSamplePool } from '../../src/world/gpu/tilePages';
import { decodeStrata, TileSynthesizer } from '../../src/world/gpu/tileSynth';
import { DEFAULT_PLANET_PARAMS } from '../../src/world/params';
import { generateWorld } from '../../src/world/pipeline';
import { RiverIndex } from '../../src/world/riverIndex';
import { testGpu } from './device';

const gpu = await testGpu();
const FACE = 256 * 64;

describe.skipIf(!gpu)('the big forms on the GPU and the CPU (GPU)', async () => {
  const params = { ...DEFAULT_PLANET_PARAMS, erosionStrength: 0.3 };
  const R = params.radius;
  const detail = new Noise3(rng(params.seed, 'render-detail'));
  const w = gpu ? await setup() : null;

  async function setup() {
    const world = generateWorld(params, { resolution: 64 });
    const g = await buildGlobalWorld(gpu!, params, world, {
      n: 256,
      finish: async (input) => finishWorld(input),
    });
    const synth = new TileSynthesizer(g.grid, {
      seed: params.seed,
      reliefScale: params.reliefScale,
      radius: R,
      biome: g.finish.biome,
      lakeDepth: g.finish.drainage.lakeDepth,
      height: g.height,
      forest: g.finish.forest,
      treeline: g.finish.treeline,
      lithology: g.finish.lithology,
      geology: g.geology!,
      province: g.finish.province,
      basinCell: g.finish.drainage.basinCell,
      basinLevel: g.finish.drainage.basinLevel,
      index: new RiverIndex(g.finish.rivers, {
        height: g.height,
        radius: R,
        lakeDepth: g.finish.drainage.lakeDepth,
      }),
    });
    // Two forms by hand on the flattest dry land: a butte with a sand ramp across a data tile's edge and a spire.
    const n = g.n;
    let best = Infinity;
    let cell = 0;
    for (let c = 0; c < g.height.length; c++) {
      const [i, j] = [c % n, Math.floor(c / n) % n];
      if (g.height[c]! < 60 || g.finish.drainage.lakeDepth[c]! > 0) continue;
      if (i < 9 || j < 9 || i > n - 10 || j > n - 10) continue;
      const s = Math.abs(g.height[c + 2]! - g.height[c - 2]!);
      const t = Math.abs(g.height[c + 2 * n]! - g.height[c - 2 * n]!);
      if (s + t < best) [best, cell] = [s + t, c];
    }
    const face = Math.floor(cell / (n * n)) as CubeFace;
    const tx = Math.round((((cell % n) + 0.5) / n) * 64);
    const v = (((Math.floor(cell / n) % n) + 0.5) / n) * FACE;
    const form = (u: number, at: number, size: number, run: number): BigForm => {
      const dir = cubeFaceUvToDirection(face, u / FACE, at / FACE);
      const e = 1 / FACE;
      const d = cubeFaceUvToDirection(face, u / FACE + e, at / FACE);
      const d2 = cubeFaceUvToDirection(face, u / FACE, at / FACE + e);
      const outline = new Float32Array(40);
      for (let k = 0; k < 20; k++) {
        const a = (k / 20) * 2 * Math.PI;
        const l = size * (1 + 0.2 * Math.sin(3 * a) + 0.05 * Math.sin(11 * a));
        outline[2 * k] = l * Math.cos(a);
        outline[2 * k + 1] = 0.7 * l * Math.sin(a);
      }
      const h = g.height[cell]!;
      return {
        kind: 'butte',
        country: 0,
        at: dir,
        face,
        contact: h + 90,
        top: h + 270,
        ground: h,
        radius: size,
        extent: 1.3 * size,
        cap: 7,
        shape: {
          u,
          v: at,
          jxx: dir.distanceTo(d) * R,
          jxy: 0,
          jyx: 0,
          jyy: dir.distanceTo(d2) * R,
          reach: size + 900,
          seed: 7_654_321,
          contact: h + 90,
          gx: 0.002,
          gy: -0.003,
          rim: 180,
          bench: 90,
          benchWidth: 9,
          run,
          flute: 1,
          tier: 20,
          setback: 40,
          round: 9,
          crest: 6,
          slope: 80,
          tail: 80,
          // A sand ramp up the wide one.
          rampX: -110,
          rampY: 100,
          ramp: size > 100 ? rampFor(270).ramp : 0,
          bed: -200,
          outline,
        },
      };
    };
    const forms = new BigForms(
      [],
      [form(tx * 256 + 1.7, v, 260, 0.85), form(tx * 256 + 12.3, v + 9, 30, 0.6)],
    );
    return {
      world,
      g,
      synth,
      forms,
      pages: new TilePagePool(gpu!, 1, R),
      pool: new TileSamplePool(gpu!, 1),
    };
  }

  /** The forms' own data tiles, each side of the edge they stand on. */
  const keys = (): TileKey[] => {
    const { u, v } = w!.forms.forms[0]!.shape;
    const y = Math.floor(v / 256);
    return [-1, 0].map((k) => ({
      face: w!.forms.forms[0]!.face,
      level: 6,
      x: Math.floor(u / 256) + k,
      y,
    }));
  };

  it('raises the data tiles they reach and moves the strata along; no other byte', async () => {
    const { synth, forms } = w!;
    const [a, b] = keys() as [TileKey, TileKey];
    const far = { ...a, x: (a.x + 31) % 64 };
    await synth.setForms(null);
    const off = await synth.generate([a, b, far]);
    await synth.setForms(forms);
    const on = await synth.generate([a, b, far]);
    await synth.setForms(null);
    const again = await synth.generate([a, b, far]);
    for (const k of [0, 1, 2]) {
      expect(off[k]!.forms).toBeUndefined();
      expect(again[k]!.height).toEqual(off[k]!.height);
      expect(again[k]!.strata).toEqual(off[k]!.strata);
      expect(again[k]!.material).toEqual(off[k]!.material);
    }
    expect(on[2]!.forms).toBeUndefined();
    expect(on[2]!.height).toEqual(off[2]!.height);
    expect(on[2]!.material).toEqual(off[2]!.material);
    expect(on[2]!.strata).toEqual(off[2]!.strata);
    let most = 0;
    let apart = 0;
    for (const k of [0, 1])
      for (let i = 0; i < TILE_STRIDE * TILE_STRIDE; i++) {
        const h = off[k]!.height[i]!;
        const x = (i % TILE_STRIDE) - TILE_BORDER;
        const y = Math.floor(i / TILE_STRIDE) - TILE_BORDER;
        const z = on[k]!.height[i]!;
        apart = Math.max(apart, Math.abs(z - withCoarseForms(on[k]!.forms!, h, x, y)));
        most = Math.max(most, z - h);
        if (z === h) expect(on[k]!.material[i]).toBe(off[k]!.material[i]);
        if (off[k]!.strata![i] === 0) continue;
        // On a form its own beds; past its reach the kernel's.
        const [s0, s1] = [off, on].map((t) => decodeStrata(t[k]!.strata![i]!).s) as [
          number,
          number,
        ];
        const { shape } = forms.forms[0]!;
        const px = ((k === 0 ? a : b).x * 256 + x - shape.u) * shape.jxx;
        const py = (a.y * 256 + y - shape.v) * shape.jyy;
        const l = Math.hypot(px, py);
        if (l < 0.6 * shape.reach) {
          const bed = shape.bed + z - (shape.contact + shape.gx * px + shape.gy * py);
          expect(Math.abs(s1 - bed)).toBeLessThan(1.1);
        }
        if (l > shape.reach + 700) expect(s1).toBe(s0);
      }
    console.log(`raised up to ${most.toFixed(1)} m, the twins ${apart.toFixed(4)} m apart`);
    expect(most).toBeGreaterThan(150);
    expect(apart).toBeLessThan(0.01);
  }, 300_000);

  it('draws the walls alike on both, within a centimeter, at levels 6 to 12', async () => {
    const { world, g, synth, forms, pages, pool } = w!;
    await synth.setForms(forms);
    const fine = fineReliefOf({
      seed: params.seed,
      radius: R,
      geology: g.geology,
      maps: world.maps,
      mapsN: world.info.resolution,
      settlements: { points: new Float64Array(0), population: new Float32Array(0) },
    });
    const o: DetailOptions = {
      radius: R,
      reliefScale: params.reliefScale,
      detail,
      forms,
      fineRelief: fine,
      anchorGround: globalMapSampler(g.height, g.n),
      octaves: (level) => renderDetailOctaves(level, R).length,
      geology: g.geology,
    };
    const kernel = new TileDetailKernel(gpu!, pool, pages, o);
    const { shape } = forms.forms[0]!;
    let raised = 0;
    for (const level of [7, 8, 9, 10, 11, 12])
      for (const [dx, dy] of [
        [260, 40],
        [-150, 170],
        [420, 0],
        // The open ground beyond the forms, in their data tile: its own small relief whole.
        [1700, 0],
      ] as const) {
        const dir = cubeFaceUvToDirection(
          forms.forms[0]!.face,
          (shape.u + dx / shape.jxx) / FACE,
          (shape.v + dy / shape.jyy) / FACE,
        );
        const t = tileForDirection(dir, level);
        const key = dataTileFor(t);
        const [r] = await synth.synthesize(
          [{ key, page: null, cpu: true, samples: 0 }],
          null,
          pool,
        );
        const data = r!.data!;
        const mesh = buildTileMesh(
          t,
          { data, parentData: null },
          {
            radius: R,
            reliefScale: params.reliefScale,
            mode: 'biome',
            detail,
            lakeShore: true,
            edits: null,
            fineRelief: fine,
            bedSlopes: { table: bedSlopeTable(g.geology!), radius: R },
          },
        );
        const cpu = packCutVertices(mesh);
        const out = gpu!.storage(SLOT_BYTES, 'test.forms');
        await kernel.build(t, { dataKey: key, dataSlot: 0, parentPage: null, data }, out, 0);
        const words = new Uint32Array(await gpu!.read(out));
        out.destroy();
        let height = 0;
        let parent = 0;
        let angle = 0;
        let turned = 0;
        let look = 0;
        let rock = 0;
        for (let k = 0; k < CUT_VERTICES; k++) {
          const at = k * CUT_VERTEX_WORDS;
          const [a, b] = [unpackCutVertex(cpu, at), unpackCutVertex(words, at)];
          height = Math.max(height, Math.abs(a[0]! - b[0]!));
          parent = Math.max(parent, Math.abs(a[6]! - b[6]!));
          const [[n0], [n1]] = [unpackCutNormals(cpu, at), unpackCutNormals(words, at)];
          const turn = Math.acos(Math.min(1, n0.x * n1.x + n0.y * n1.y + n0.z * n1.z));
          angle = Math.max(angle, turn);
          if (turn > (2 * Math.PI) / 180) turned++;
          look = Math.max(look, Math.abs(a[3]! - b[3]!));
          rock = Math.min(rock, b[3]!);
          raised = Math.max(raised, a[0]! - forms.forms[0]!.ground);
        }
        const name = `level ${level} at ${dx},${dy}`;
        console.log(
          `${name}: ${height.toFixed(4)} m, parent ${parent.toFixed(4)} m, normals ${((angle * 180) / Math.PI).toFixed(2)}°, ${turned} of them over 2°, look ${look.toFixed(4)} of ${(-rock).toFixed(2)}`,
        );
        expect.soft(height, name).toBeLessThan(0.01);
        expect.soft(parent, `${name}, the parent's`).toBeLessThan(0.01);
        // The kernel moves the outline it found at a vertex to the points beside it, which the CPU
        // finds afresh: they part where another edge of the outline is the nearest there.
        expect.soft(turned, `${name}, the normals`).toBeLessThan(0.015 * CUT_VERTICES);
        expect.soft(look, `${name}, the look`).toBeLessThan(0.005);
      }
    expect(raised).toBeGreaterThan(200);
    kernel.dispose();
    await synth.setForms(null);
  }, 900_000);

  it('leaves the kernel as it was in a world without them', () => {
    const o: DetailOptions = {
      radius: R,
      reliefScale: params.reliefScale,
      detail,
      octaves: (level) => renderDetailOctaves(level, R).length,
      geology: w!.g.geology,
    };
    const plain = detailKernelWgsl(o).main;
    expect(plain).not.toContain('withForms');
    expect(detailKernelWgsl({ ...o, forms: null }).main).toBe(plain);
    expect(detailKernelWgsl({ ...o, forms: w!.forms }).main).toContain('withForms');
  });
});
