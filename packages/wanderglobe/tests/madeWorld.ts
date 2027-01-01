/**
 * A made ground round one place of the globe, for the trails up the peaks: a height over the plane
 * (x east, y north, m), the data tiles of it, and a graph and roads that hold only what a test lays.
 */
import { cubeFaceUvToDirection } from '../src/core/coords';
import { TILE_BORDER, TILE_STRIDE, tileSampleUv } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { PathClass } from '../src/world/graph/graph';
import type { WorldGraph } from '../src/world/graph/graph';
import { NETWORK } from '../src/world/networks/link';
import type { AlignedLink } from '../src/world/networks/link';
import { SettlementFrame } from '../src/world/settlements/frame';
import type { WalkHost } from '../src/world/walk';

export const R = 500_000;
export const CENTER = new Vec3d(0.3, 0.4, 0.87).normalize();
export const frame = new SettlementFrame([CENTER.x, CENTER.y, CENTER.z], R);
export const at = (x: number, y: number) => new Vec3d(...frame.toSphere(x, y));
export type Fn<T> = (x: number, y: number) => T;

/** An aligned link through some places, on the ground but where `structure` says otherwise. */
export const linkOf = (
  dirs: Vec3d[],
  structure = new Uint8Array(dirs.length),
  of: Partial<AlignedLink> = {},
): AlignedLink => {
  const n = dirs.length;
  return {
    id: 0,
    network: NETWORK.Road,
    line: 0,
    points: Float64Array.from(dirs.flatMap((d) => [d.x, d.y, d.z])),
    design: new Float32Array(n),
    ground: new Float32Array(n),
    structure,
    cls: new Uint8Array(n),
    fellBack: 0,
    forced: 0,
    unrouted: 0,
    violations: 0,
    expansions: 0,
    length: 0,
    crossings: new Float64Array(0),
    ...of,
  };
};

type Way = [[number, number], [number, number]];
/**
 * A graph with nothing but footpaths and the pairs after them, each from a place of the plane (a
 * village) to another (a peak). A pair's village and peak have its own number.
 */
export const graphOf = (pairs: Way[], footpaths: Way[] = []): WorldGraph => {
  const lines = [...footpaths, ...pairs];
  const ends = lines.flatMap((p) => p.map((q) => at(...q)));
  const ids = Int32Array.from(pairs, (_, k) => k);
  return {
    roads: { count: 0, offsets: new Uint32Array(1), points: new Float64Array(0) },
    // No town on the ground: every road keeps its own ends (WP-2.255).
    settlements: { cells: new Int32Array(0), points: new Float64Array(0) },
    paths: {
      count: lines.length,
      points: Float64Array.from(ends.flatMap((d) => [d.x, d.y, d.z])),
      offsets: Uint32Array.from({ length: lines.length + 1 }, (_, k) => k * 2),
      pathClass: new Uint8Array(lines.length).fill(PathClass.Footpath),
    },
    peakTrails: {
      count: pairs.length,
      path: ids.map((k) => footpaths.length + k),
      peak: ids,
      settlement: ids,
    },
  } as unknown as WorldGraph;
};
/** The level-6 tiles of a height over the plane, as the synthesizer would give them. */
export const hostOf = (h: Fn<number>): WalkHost => ({
  radius: R,
  edits: null,
  rivers: null,
  alignments: null,
  data: {
    seed: 'walk',
    radius: R,
    relief: null,
    settlements: { points: new Float64Array(0), population: new Float32Array(0) },
  },
  synthesize: (keys) => Promise.resolve(keys.map((key) => tileOf(key, h))),
});
const tileOf = (key: TileKey, h: Fn<number>) => {
  const n = TILE_STRIDE * TILE_STRIDE;
  const height = Float32Array.from({ length: n }, (_, i) => {
    const sx = (i % TILE_STRIDE) - TILE_BORDER;
    const sy = Math.floor(i / TILE_STRIDE) - TILE_BORDER;
    const d = cubeFaceUvToDirection(key.face, ...tileSampleUv(key, sx, sy));
    return d.dot(CENTER) > 0.9 ? h(...frame.toPlane(d.x, d.y, d.z)) : 100;
  });
  return {
    key,
    height,
    material: new Uint32Array(n).fill(4),
    lake: new Float32Array(n).fill(-1e30),
    minHeight: 0,
    maxHeight: 0,
  };
};
