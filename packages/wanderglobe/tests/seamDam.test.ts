/**
 * The seams' excerpt with a built dam beside a tunnel's mouth (WP-2.167): the dams' walls and the
 * retaining walls count apart, so the excerpt must tell them apart, or a task traces its portal
 * over ground that is not the world's.
 */
import { describe, expect, it } from 'vitest';
import {
  tileForDirection,
  tileSampleDirection,
  tileSampleIndex,
  TILE_BORDER,
  TILE_STRIDE,
  TILE_TEXELS,
} from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { terrainEditsFor } from '../src/world/edits/assemble';
import { localFrame } from '../src/world/edits/frame';
import { RETAIN } from '../src/world/edits/retaining';
import type { RetainingWall } from '../src/world/edits/retaining';
import { alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import { drawnGroundSampler, renderDetailNoise } from '../src/world/networks/fineGround';
import { bakeSeams, editsExcerpt, traceSeamTask } from '../src/world/networks/seamBake';
import type { SeamTask } from '../src/world/networks/seamBake';
import { boreHolds, portalSeam, tunnelPoint, tunnelRecords } from '../src/world/networks/tunnels';
import { damWalls } from '../src/world/water/damWalls';
import type { WaterFeature } from '../src/world/water/features';
import { frame, R, sampleAlignments, STRAIGHT } from './helpers/tunnelSample';

const SEED = '167';
const al = sampleAlignments(STRAIGHT);
const records = tunnelRecords(al);
const mouths = mouthTerraform(al);
const bores = boreHolds(records);
const ground = (d: Readonly<Vec3d>) => STRAIGHT.ground(...frame.toPlane(d));

/** The hill's data tile, as the synthesizer would give it. */
const tile = (key: TileKey): Float32Array => {
  const h = new Float32Array(TILE_STRIDE * TILE_STRIDE);
  for (let y = -TILE_BORDER; y <= TILE_TEXELS + TILE_BORDER; y++)
    for (let x = -TILE_BORDER; x <= TILE_TEXELS + TILE_BORDER; x++)
      h[tileSampleIndex(x, y)] = ground(tileSampleDirection(key, x, y));
  return h;
};

/** The first portal's face, and a dam on a river that runs by it, over the hill's foot. */
const face = tunnelPoint(records[0]!, records[0]!.portals[0], R).normalize();
const { east, north } = localFrame(face);
const away = (e: number, n: number) =>
  face
    .clone()
    .addScaled(east, e / R)
    .addScaled(north, n / R)
    .normalize();
const dam = (at: Vec3d, flow: Vec3d, tag: string): WaterFeature => ({
  kind: 'dam',
  form: 'built',
  tag,
  ...{ x: at.x, y: at.y, z: at.z },
  height: 112,
  river: 0,
  size: 9,
  width: 60,
  sill: 6,
  flood: 20,
  flow: [flow.x, flow.y, flow.z],
});
/** The road's way into the hill, and across it. */
const into = tunnelPoint(records[0]!, records[0]!.portals[0] + 20, R)
  .normalize()
  .sub(face)
  .normalize();
const across = face.clone().cross(into).normalize();
// Its wall runs across the road some meters into the hill, over the bore.
const at = face
  .clone()
  .addScaled(across, 30 / R)
  .addScaled(into, 6 / R)
  .normalize();
/** A retaining wall 400 m off, on the same data tile or its neighbor. */
const wallAt = (e: number, n: number): RetainingWall => {
  const pts = [0, 5, 10].map((x) => away(e + x, n));
  const flat = (v: Vec3d[]) => Float64Array.from(v.flatMap((p) => [p.x, p.y, p.z]));
  return {
    points: flat(pts),
    out: flat(pts.map(() => north.clone())),
    top: Float64Array.from([108, 108, 108]),
    foot: Float64Array.from([100, 100, 100]),
    base: Float64Array.from([99, 99, 99]),
    side: 1,
    corridor: 0,
    bore: 0,
    face: 0,
  };
};
const walls = [wallAt(120, 300), wallAt(-140, 260)];
const operators = damWalls(
  [dam(away(4000, 9000), north, 'far'), dam(at, into, 'near'), dam(away(60, -500), east, 'by')],
  R,
);
const edits = terrainEditsFor({
  radius: R,
  corridors: alignmentCorridors(al, SEED, null),
  mouths,
  bores,
  walls,
  operators,
});

const bake = async (e: typeof edits) => {
  const tasks: SeamTask[] = [];
  const got = await bakeSeams({
    records,
    radius: R,
    seed: SEED,
    edits: e,
    mouths,
    bores,
    channels: null,
    synthesize: (keys) => Promise.resolve(keys.map(tile)),
    trace: (task) => {
      tasks.push(task);
      return Promise.resolve(traceSeamTask(structuredClone(task)));
    },
    workers: 1,
  });
  return { ...got, tasks };
};

describe('a built dam in a portal’s tile', () => {
  it('is told apart from the retaining walls in the excerpt', () => {
    const here = tileForDirection(face, 6);
    const got = editsExcerpt(edits, mouths, bores, [here]);
    expect(RETAIN.enabled).toBe(false);
    expect(got.walls).toEqual(walls.filter((_, i) => got.walls.includes(walls[i]!)));
    expect(got.walls.every((w) => w !== undefined)).toBe(true);
    // Both arms of the dams near by, and nothing of the one 10 km off.
    expect(got.dams).toEqual(operators.slice(2));
  });

  it('is in the ground the seams are traced on, as in the world', async () => {
    const { seams, stats, tasks } = await bake(edits);
    expect(stats.missing).toBe(0);
    expect(tasks.some((t) => t.dams.length > 0)).toBe(true);
    const tiles = new Map(tasks.flatMap((t) => t.tiles));
    const drawn = drawnGroundSampler(tiles, R, renderDetailNoise(SEED));
    const whole = (d: Readonly<Vec3d>) => edits.apply(d, drawn.height(d));
    let moved = 0;
    const plain = await bake(
      terrainEditsFor({
        radius: R,
        corridors: alignmentCorridors(al, SEED, null),
        mouths,
        bores,
        walls,
      }),
    );
    for (const end of [0, 1] as const) {
      const mine = seams.find((s) => s.id === end)!;
      const own = portalSeam(records[0]!, 0, end, R, whole)!.seam;
      expect(Array.from(mine.vertices)).toEqual(Array.from(own.vertices));
      const bare = plain.seams.find((s) => s.id === end)!;
      if (bare.vertices.join() !== mine.vertices.join()) moved++;
    }
    // The dam's wall does stand in the first portal's seam: without it the seam is another.
    expect(moved).toBeGreaterThan(0);
  });
});
