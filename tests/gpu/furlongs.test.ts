/**
 * The furlongs' twins (WP-2.64a): the ridge-and-furrow lift the GPU reads from the furlong table
 * (`FurlongTable.node`, the vertex stage's lift and the fragment's normal) against the CPU's
 * `furlongLiftAt` over the same records (`FurlongTable.liftAt`, which the finest facets add, so
 * the walker stands on what is drawn), at points over a dozen field cells round an open-field
 * village with a path through them, run as a compute kernel on Dawn.
 */
import { describe, expect, it } from 'vitest';
import type { Node } from 'three/webgpu';
import { Fn, instanceIndex, instancedArray, uint, uniform } from 'three/tsl';
import { Vec3d } from '../../src/core/vec3d';
import { Biome } from '../../src/world/biomes';
import { FieldSystem } from '../../src/world/farmland';
import type { FarmlandContext, LineSource } from '../../src/world/farmland';
import { CityGround } from '../../src/render/world/city/cityGround';
import { FURLONG_TABLE_VEC4S, FurlongTable } from '../../src/render/world/terrain/furlongTable';
import { WAVE_PERIOD } from '../../src/render/world/water/waterShading';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

const R = 500_000;
const FIELD_SEED = 0x51f3a;
const wrap = (x: number) => ((x % WAVE_PERIOD) + WAVE_PERIOD) % WAVE_PERIOD;

function world(): { ctx: FarmlandContext; center: Vec3d } {
  const village = new Vec3d(0.3, 0.8, 0.52).normalize();
  // The fields some 1.5 km east of the village, a path running north–south through them.
  const east = new Vec3d(0, 1, 0).cross(village).normalize();
  const north = village.clone().cross(east).normalize();
  const center = village
    .clone()
    .addScaled(east, 1500 / R)
    .normalize();
  const pts: number[] = [];
  for (let t = -2000; t <= 2000; t += 40) {
    const d = center
      .clone()
      .addScaled(north, t / R)
      .addScaled(east, (60 * Math.sin(t / 300)) / R)
      .normalize();
    pts.push(d.x, d.y, d.z);
  }
  const line: LineSource = { points: new Float64Array(pts), halfWidth: 1, kind: 'path' };
  const ctx: FarmlandContext = {
    radius: R,
    fieldSeed: FIELD_SEED,
    settlements: {
      points: new Float64Array([village.x, village.y, village.z]),
      population: new Float32Array([400]),
      system: new Uint8Array([FieldSystem.OpenField]),
    },
    habitability: () => 0.9,
    biome: () => Biome.TemperateGrassland,
    ground: (d) => 120 + 0.004 * (d.x - center.x) * R,
    settlementsNear: () => [0],
    linesNear: () => [line],
  };
  return { ctx, center };
}

describe.skipIf(!gpu)('the furlongs on the GPU against the CPU twin (TSL on Dawn)', () => {
  it('lift the same ground within a centimeter', async () => {
    const { ctx, center } = world();
    const ground = new CityGround(1, R, FURLONG_TABLE_VEC4S);
    const table = new FurlongTable(ctx, ground.tail!);
    for (let k = 0; k < 50; k++) table.update(center.clone().scale(R + 2), k * 2000);
    expect(table.stats.records).toBeGreaterThan(8);

    const east = new Vec3d(0, 1, 0).cross(center).normalize();
    const north = center.clone().cross(east).normalize();
    const n = 8192;
    const dirs: Vec3d[] = [];
    const data = new Float32Array(n * 12);
    for (let k = 0; k < n; k++) {
      const a = k * 2.39996;
      const r = 1400 * Math.sqrt((k + 0.5) / n);
      const d = center
        .clone()
        .addScaled(east, (r * Math.cos(a)) / R)
        .addScaled(north, (r * Math.sin(a)) / R)
        .normalize();
      dirs.push(d);
      data.set([d.x * R, d.y * R, d.z * R, 0], k * 12);
      data.set([wrap(d.x * R), wrap(d.y * R), wrap(d.z * R), 0], k * 12 + 4);
      data.set([d.x, d.y, d.z, 0], k * 12 + 8);
    }
    const input = instancedArray(data, 'vec4');
    const out = instancedArray(n, 'float');
    const seed = uniform(FIELD_SEED, 'uint');
    const head = await headlessRenderer(gpu!.device, 64, 64);
    const kernel = Fn(() => {
      const at = (k: number) => input.element(instanceIndex.mul(3).add(k)) as unknown as V4;
      const f = table.node(
        at(0).xyz as V3,
        at(1).xyz as V3,
        at(2).xyz as V3,
        uint(seed) as unknown as Node<'uint'>,
        false,
      );
      out.element(instanceIndex).assign(f.height);
    })().compute(n);
    await head.renderer.computeAsync(kernel);
    const lifted = new Float32Array(await head.renderer.getArrayBufferAsync(out.value));
    head.dispose();
    expect(gpu!.errors).toEqual([]);

    let ridged = 0;
    let worst = 0;
    const misses: string[] = [];
    dirs.forEach((d, k) => {
      const cpu = table.liftAt(d);
      const g = lifted[k]!;
      if (Math.abs(cpu) > 0.05) ridged++;
      const miss = Math.abs(cpu - g);
      worst = Math.max(worst, miss);
      if (miss > 0.01) misses.push(`${k}: cpu ${cpu.toFixed(4)} gpu ${g.toFixed(4)}`);
    });
    console.log(`furlongs twin: ${ridged} of ${n} ridged, worst ${(worst * 1000).toFixed(2)} mm`);
    expect(ridged).toBeGreaterThan(n / 4);
    expect(misses.slice(0, 10)).toEqual([]);
    expect(worst).toBeLessThan(0.01);
  }, 600_000);
});
