/**
 * A small planet for the water stage's tests, made in a few milliseconds: one continent across the
 * edge of two cube faces, with a wet west, a dry east, a cold north that ice has shaped, a range of
 * mountains down its middle and plains toward its coasts, which a chain of low islands shelters in
 * the west. The drainage and the rivers are the
 * repository's own (`computeDrainage`, `extractRivers`).
 */
import { latLonToDirection } from '../../src/core/coords';
import { CubeGrid } from '../../src/core/cubeGrid';
import { Noise3 } from '../../src/core/noise';
import { rng } from '../../src/core/rng';
import { DEG, KM } from '../../src/core/units';
import { Vec3d } from '../../src/core/vec3d';
import { Biome } from '../../src/world/biomes';
import { computeDrainage } from '../../src/world/drainage';
import { Rock } from '../../src/world/lithology';
import { Province } from '../../src/world/provinces';
import { extractRivers } from '../../src/world/rivers';
import type { WaterPlanInput } from '../../src/world/water/plan';

export const WATER_TEST = { n: 96, radius: 180 * KM, seed: 8 };

/** The continent's middle: on the edge between the faces +Z and +X. */
const MIDDLE = latLonToDirection(8 * DEG, 45 * DEG);
/** Its radius (rad). */
const EXTENT = 46 * DEG;

export function waterInput(seed = WATER_TEST.seed): WaterPlanInput {
  const { n, radius } = WATER_TEST;
  const grid = new CubeGrid(n);
  const count = grid.cellCount;
  const noise = new Noise3(rng(seed, 'test-land'));
  const height = new Float32Array(count);
  const runoff = new Float32Array(count);
  const biome = new Uint8Array(count).fill(Biome.Ocean);
  const lithology = new Uint8Array(count).fill(Rock.Granite);
  const province = new Uint8Array(count).fill(Province.None);
  const uplift = new Float32Array(count);
  const d = new Vec3d();
  for (let c = 0; c < count; c++) {
    d.set(grid.centers[c * 3]!, grid.centers[c * 3 + 1]!, grid.centers[c * 3 + 2]!);
    const lat = Math.asin(d.y) / DEG;
    const lon = Math.atan2(d.x, d.z) / DEG;
    const ragged = 0.1 * noise.noise(5 * d.x, 5 * d.y, 5 * d.z);
    // From the coast inland, 0 to 1.
    const inland = 1 - Math.acos(Math.min(1, d.dot(MIDDLE))) / (EXTENT * (1 + ragged));
    if (inland < -0.07 && inland > -0.2 && lon < 25 && lat < 40) {
      height[c] = 12;
      biome[c] = Biome.TemperateForest;
      continue;
    }
    if (inland <= 0) {
      height[c] = Math.max(-900, 2200 * inland - 4);
      continue;
    }
    const range = Math.exp(-(((lon - 50 - 5 * ragged) / 9) ** 2)) * Math.min(1, 2.5 * inland);
    const hills = 1 + noise.noise(17 * d.x, 17 * d.y, 17 * d.z);
    height[c] = 3 + 190 * inland + 24 * hills * Math.min(1, 6 * inland) + 1500 * range * hills;
    uplift[c] = 1500 * range;
    const dry = lon > 62;
    const cold = lat > 24;
    runoff[c] = dry ? 25 : 900;
    biome[c] = cold
      ? range > 0.3
        ? Biome.Alpine
        : Biome.Tundra
      : dry
        ? Biome.HotDesert
        : lon < 14
          ? Biome.Wetland
          : Biome.TemperateForest;
    lithology[c] = range > 0.3 ? Rock.Granite : dry ? Rock.Sandstone : Rock.Shale;
    if (cold && range < 0.3) province[c] = Province.GlaciatedLowland;
  }
  const drainage = computeDrainage(n, height, runoff, radius);
  return {
    seed,
    n,
    radius,
    height,
    drainage,
    rivers: extractRivers(n, height, drainage.receiver, drainage.discharge),
    biome,
    treeline: new Float32Array(count).fill(1100),
    lithology,
    province,
    uplift,
  };
}
