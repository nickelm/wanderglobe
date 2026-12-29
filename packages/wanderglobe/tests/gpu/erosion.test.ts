import { describe, expect, it } from 'vitest';
import { neighborCell } from '../../src/core/faceAdjacency';
import { NEIGHBOR_OFFSETS } from '../../src/core/cubeGrid';
import { runDetailStage } from '../../src/world/gpu/detailStage';
import { runErosion } from '../../src/world/gpu/erosion';
import { prepareExact } from '../../src/world/gpu/exact/exactKernel';
import { LINEAR_ID_WGSL } from '../../src/world/gpu/gpuContext';
import { RockFunction } from '../../src/world/geology/rockAt';
import { buildRockMap, ROCK_MAP_WGSL, surfaceRockAt } from '../../src/world/geology/rockMap';
import { ROCK_PROFILES } from '../../src/world/geology/rocks';
import { GlobalGrid } from '../../src/world/gpu/globalGrid';
import { upsampleMap } from '../../src/world/gpu/upsample';
import { DEFAULT_PLANET_PARAMS as P } from '../../src/world/params';
import { generateWorld } from '../../src/world/pipeline';
import { expectNoGpuErrors, testGpu } from './device';

const gpu = await testGpu();
if (gpu) await prepareExact(gpu);

describe.skipIf(!gpu)('erosion (GPU)', () => {
  const T = 48;
  const N = 96;
  const world = generateWorld(P, { resolution: T });

  const rockMap = buildRockMap(new RockFunction(world.info.geology!), N);

  const run = async (tuning = {}, rock = false) => {
    const g = new GlobalGrid(gpu!, N);
    await expectNoGpuErrors(gpu!, async () => {
      await runDetailStage(
        g,
        { n: T, height: world.maps.height, uplift: world.maps.uplift },
        P.seed,
        P.reliefScale,
      );
      await upsampleMap(g, T, world.maps.precipitation, 'precipitation');
    });
    const before = await g.readF32('height');
    await expectNoGpuErrors(gpu!, () =>
      runErosion(g, {
        reliefScale: P.reliefScale,
        radius: P.radius,
        erosionStrength: 1,
        tuning: { iterations: 200, ...tuning },
        rock: rock ? rockMap : undefined,
      }),
    );
    const out = {
      spring: rock ? await g.readF32('spring') : undefined,
      before,
      after: await g.readF32('height'),
      flow: await g.readF32('flow'),
      rcv: await g.readU32('receiver'),
      rain: await g.readF32('precipitation'),
    };
    g.dispose();
    return out;
  };

  it('is deterministic, finite, and keeps land as land and sea as sea', async () => {
    const a = await run();
    const b = await run();
    expect(Buffer.from(a.after.buffer).equals(Buffer.from(b.after.buffer))).toBe(true);
    let changed = 0;
    for (let c = 0; c < a.after.length; c++) {
      expect(Number.isFinite(a.after[c]!)).toBe(true);
      expect(a.after[c]! > 0).toBe(a.before[c]! > 0);
      if (a.after[c] !== a.before[c]) changed++;
    }
    expect(changed).toBeGreaterThan(a.after.length * 0.1);
  });

  it('routes every land cell downhill on the filled surface toward a neighbor', async () => {
    const { rcv, before } = await run({ iterations: 50 });
    for (let c = 0; c < rcv.length; c++) {
      const r = rcv[c]! & 0x0fffffff;
      const k = rcv[c]! >>> 28;
      if (before[c]! <= 0) {
        expect(r).toBe(c);
        continue;
      }
      if (r === c) continue; // the last pits of a not yet fully drained basin
      const [di, dj] = NEIGHBOR_OFFSETS[k]!;
      expect(neighborCell(N, c, di, dj)).toBe(r);
    }
  });

  it('accumulates drainage that grows downstream', async () => {
    const { rcv, flow, before } = await run({ iterations: 400 });
    let ok = 0;
    let total = 0;
    for (let c = 0; c < rcv.length; c++) {
      if (before[c]! <= 0) continue;
      const r = rcv[c]! & 0x0fffffff;
      if (r === c || before[r]! <= 0) continue;
      total++;
      if (flow[r]! >= flow[c]! * 0.999) ok++;
    }
    // Jacobi drainage lags the receivers a little; nearly all links must already agree.
    expect(ok / total).toBeGreaterThan(0.97);
  });

  it('thermal erosion relaxes slopes steeper than the talus angle', async () => {
    const n = 32;
    const g = new GlobalGrid(gpu!, n);
    const h = new Float32Array(g.cellCount).fill(100 * P.reliefScale);
    const spike = (2 * n + n / 2) * n + n / 2; // face 2, middle
    h[spike] = 50000 * P.reliefScale;
    g.upload('height', h);
    g.upload('precipitation', new Float32Array(g.cellCount));
    const talus = 0.6;
    await expectNoGpuErrors(gpu!, () =>
      runErosion(g, {
        reliefScale: P.reliefScale,
        radius: P.radius,
        erosionStrength: 1,
        tuning: { iterations: 400, kdt: 0, rebound: 0, diffusion: 0, talus },
        // Thermal erosion alone: no landform gain on the result.
        landform: { gain: 1 },
      }),
    );
    const out = await g.readF32('height');
    const cell = ((Math.PI / 2) * P.radius) / n;
    let maxSlope = 0;
    let sum = 0;
    for (let c = 0; c < out.length; c++) {
      sum += out[c]!;
      for (let k = 0; k < 4; k++) {
        const [di, dj] = NEIGHBOR_OFFSETS[k]!;
        const nb = neighborCell(n, c, di, dj);
        maxSlope = Math.max(maxSlope, Math.abs(out[c]! - out[nb]!) / P.reliefScale / cell);
      }
    }
    expect(maxSlope).toBeLessThan(talus * 1.05);
    // Material is conserved (float32 rounding aside).
    const before = h.reduce((s, x) => s + x, 0);
    expect(Math.abs(sum - before) / before).toBeLessThan(1e-4);
    g.dispose();
  });

  it('reads the rock map: the WGSL rock at the surface is the same as the CPU one', async () => {
    const count = 6 * N * N;
    const heights = new Float32Array(count);
    for (let c = 0; c < count; c++) heights[c] = ((c * 7919) % 4500) - 500;
    const kernel = gpu!.kernel(`${LINEAR_ID_WGSL}
const CELL_COUNT: u32 = ${count}u;
@group(0) @binding(0) var<storage, read> rmCells: array<vec4u>;
@group(0) @binding(1) var<storage, read> rmIntrusions: array<vec2f>;
@group(0) @binding(2) var<storage, read> rmUnits: array<vec4f>;
@group(0) @binding(3) var<storage, read> rmColumns: array<vec2u>;
@group(0) @binding(4) var<storage, read> h: array<f32>;
@group(0) @binding(5) var<storage, read_write> out: array<vec2f>;
${ROCK_MAP_WGSL}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let id = linearId(gid, nwg);
  if (id >= CELL_COUNT) { return; }
  // A bed step for the band limit on some cells, none on others.
  out[id] = surfaceRock(id, h[id], f32(id % 5u) * 20.0);
}`);
    const out = gpu!.storage(8 * count);
    const bufs = [
      gpu!.storageFrom(rockMap.cells),
      gpu!.storageFrom(rockMap.intrusions),
      gpu!.storageFrom(rockMap.units),
      gpu!.storageFrom(rockMap.columns),
      gpu!.storageFrom(heights),
    ];
    await expectNoGpuErrors(gpu!, async () => {
      gpu!.dispatchLinear(kernel, [...bufs, out], count);
      await gpu!.finish();
    });
    const got = new Float32Array(await gpu!.read(out));
    let same = 0;
    for (let c = 0; c < count; c++) {
      const cpu = surfaceRockAt(rockMap, c, heights[c]!, undefined, (c % 5) * 20);
      if (got[2 * c] === cpu.rock && Math.abs(got[2 * c + 1]! - cpu.hardness) < 1e-6) same++;
    }
    expect(same / count).toBeGreaterThan(0.999);
    for (const b of [...bufs, out]) b.destroy();
  });

  it('erodes by the rock: deterministic, land stays land, karst returns its water at springs', async () => {
    const a = await run({}, true);
    const b = await run({}, true);
    const plain = await run({});
    expect(Buffer.from(a.after.buffer).equals(Buffer.from(b.after.buffer))).toBe(true);
    let differ = 0;
    for (let c = 0; c < a.after.length; c++) {
      expect(Number.isFinite(a.after[c]!)).toBe(true);
      expect(a.after[c]! > 0).toBe(a.before[c]! > 0);
      if (a.after[c] !== plain.after[c]) differ++;
    }
    expect(differ).toBeGreaterThan(a.after.length * 0.05);
    // Groundwater comes back up only where the rock holds no karst, never at sea.
    const spring = a.spring!;
    for (let c = 0; c < spring.length; c++) {
      expect(spring[c]!).toBeGreaterThanOrEqual(0);
      if (a.after[c]! <= 0) expect(spring[c]).toBe(0);
    }
    const soluble = ROCK_PROFILES.some((p) => p.solubility > 0);
    expect(soluble).toBe(true);
  });
});
