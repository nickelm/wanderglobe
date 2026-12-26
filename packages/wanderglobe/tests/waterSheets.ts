/**
 * A sample of the water for the tests of its surface: the channels of `helpers/channels.ts`, a
 * river that runs into a sea in the east, a lake, and the sheet of any tile over them.
 */
import { tileForDirection, tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import type { Vec3d } from '../src/core/vec3d';
import { buildSheet } from '../src/render/world/water/surface/sheetMesh';
import type { SheetMesh } from '../src/render/world/water/surface/sheetMesh';
import { shoreFields } from '../src/render/world/water/surface/shoreField';
import { TerrainEdits } from '../src/world/edits/terrainEdits';
import { ChannelType } from '../src/world/water/types';
import {
  cellDirection,
  cellIndex,
  NO_WATER,
  waterCells,
  waterMouths,
} from '../src/world/water/waterData';
import type { WaterCells, WaterDataInput } from '../src/world/water/waterData';
import { sampleChannels, samplePoint, SAMPLE_RADIUS, SAMPLE_RIVERS } from './helpers/channels';

const R = SAMPLE_RADIUS;
const LAT = (20 * Math.PI) / 180;
const LON = (30 * Math.PI) / 180;
/** The tide's range on the sample's coast (m). */
export const RANGE = 3;
/** Meters east and north of the sample's origin. */
const plan = (d: Readonly<Vec3d>): [number, number] => [
  (Math.atan2(d.x, d.z) - LON) * R * Math.cos(LAT),
  (Math.asin(d.y) - LAT) * R,
];
// The sample's rivers and one that runs into a sea in the east, from x = 2600 m on.
const { source } = sampleChannels([
  ...SAMPLE_RIVERS,
  {
    at: (s: number): [number, number] => [600 + s, -900],
    length: 2100,
    step: 70,
    width: 70,
    depth: 3,
    bank: 1.2,
    level: (s: number) => Math.max(0, (2000 - s) * 4e-4),
    type: ChannelType.Distributary,
    silt: 900,
    speed: 0.8,
  },
]);
const edits = new TerrainEdits({ radius: R, channels: source });
const LAKE: [number, number] = [-900, 700];
function base(d: Readonly<Vec3d>): number {
  const [x, y] = plan(d);
  if (y < -500 && x > 400) return Math.max(-30, 0.004 * (2600 - x) + 0.5);
  const lake = Math.hypot(x - LAKE[0], y - LAKE[1]);
  return 306 + 2 * Math.sin(x / 311) * Math.cos(y / 173) - 9 * Math.exp(-((lake / 160) ** 2));
}
const coast = { tidalRange: () => RANGE, heightAt: (d: Readonly<Vec3d>) => base(d) };
const ground = (d: Readonly<Vec3d>) => edits.apply(d, base(d));
const lakeAt = (d: Readonly<Vec3d>) => {
  const [x, y] = plan(d);
  return Math.hypot(x - LAKE[0], y - LAKE[1]) < 300 ? 301 : NO_WATER;
};
export const input: WaterDataInput = {
  radius: R,
  source,
  ground,
  lake: lakeAt,
  coast,
  mouths: waterMouths(source, source.segments.count, coast),
};

/** The tile over a point of the sample, meters east and north of its origin. */
export const at = (x: number, y: number, level = 10) => tileForDirection(samplePoint(x, y), level);
export interface Built {
  cells: WaterCells;
  shown: Float64Array;
  sheet: SheetMesh | null;
}
const made = new Map<string, Built>();
export function build(k: TileKey, n = 64): Built {
  const cells = waterCells(k, n, input);
  const shown = new Float64Array(cells.stride ** 2);
  for (let j = -cells.border; j < n + cells.border; j++)
    for (let i = -cells.border; i < n + cells.border; i++) {
      const d = cellDirection(k, n, i, j);
      shown[cellIndex(cells, i, j)] = Math.max(0, ground(d), lakeAt(d));
    }
  return { cells, shown, sheet: buildSheet(cells, R, shown) };
}
/** `build`, kept. */
export function builtAt(k: TileKey): Built {
  const id = tileKeyString(k);
  let b = made.get(id);
  if (!b) made.set(id, (b = build(k)));
  return b;
}

/**
 * The tile with waves running in, on an open coast of `strength` m; its shore is the sample's, on
 * the fields' own lattice.
 */
export function buildOnCoast(k: TileKey, strength: number, n = 64): SheetMesh | null {
  const { cells, shown } = build(k, n);
  const range = [RANGE, RANGE, RANGE, RANGE];
  const fields = shoreFields(k, n, cells.border, R, { height: ground }, range);
  const waves = fields && {
    distance: fields.distance,
    strength: Array(4).fill(strength) as number[],
  };
  return buildSheet(cells, R, shown, undefined, undefined, undefined, waves);
}
