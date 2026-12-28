/** Links on made hills, for the tests of what lays and stores them. */
import { expect } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import {
  TILE_BORDER,
  TILE_STRIDE,
  tileKeyString,
  tileSampleDirection,
  tileSampleIndex,
} from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG, PLANET_RADIUS } from '../src/core/units';
import type { Vec3d } from '../src/core/vec3d';
import type { Alignments } from '../src/world/networks/alignments';
import { alignLink, NETWORK } from '../src/world/networks/link';
import type { AlignedLink, LinkTask } from '../src/world/networks/link';
import { gnomonic } from '../src/world/networks/pieces';
import { taskTiles, tileHeightSampler } from '../src/world/networks/tileHeights';
import type { TileGround } from '../src/world/networks/tileHeights';

export const R = PLANET_RADIUS;
export const frame = gnomonic(latLonToDirection(10 * DEG, 20 * DEG), R);
const hills = (d: Readonly<Vec3d>) => {
  const [x, y] = frame.toPlane(d);
  return 300 + 90 * Math.sin(x / 900) + 60 * Math.cos(y / 700);
};

/** Line `line` of a network, `apart` m from the one before it. */
export function linkTaskAt(
  id: number,
  network: LinkTask['network'],
  line: number,
  apart = 14_000,
): LinkTask {
  const anchors = new Float64Array(6);
  [0, 2500].forEach((x, i) => {
    const d = frame.toSphere(x + line * apart, 6000 * network + 9000 * line + 0.3 * x);
    anchors.set([d.x, d.y, d.z], i * 3);
  });
  return network === NETWORK.Road
    ? { id, network, line, anchors, cls: 'local', fallback: ['mountainRoad'] }
    : {
        id,
        network,
        line,
        anchors,
        cls: network === NETWORK.Track ? 'track' : 'footpath',
        fallback: [],
      };
}

/** The hills' tiles, made once: the stage asks for one again where its cache let it go. */
const made = new Map<string, TileGround>();
export const tileOf = (k: TileKey): TileGround => {
  const name = tileKeyString(k);
  let t = made.get(name);
  if (!t) {
    const height = new Float32Array(TILE_STRIDE * TILE_STRIDE);
    for (let y = -TILE_BORDER; y < TILE_STRIDE - TILE_BORDER; y++)
      for (let x = -TILE_BORDER; x < TILE_STRIDE - TILE_BORDER; x++)
        height[tileSampleIndex(x, y)] = hills(tileSampleDirection(k, x, y));
    made.set(name, (t = { height }));
  }
  return t;
};
export const alignOn = (t: LinkTask, tiles: [string, TileGround][]): AlignedLink => {
  const ground = tileHeightSampler(new Map(tiles));
  const l = alignLink(t, ground.height, R);
  expect(ground.missing()).toBe(0);
  return l;
};
/** A link laid by itself. */
export const linkAlone = (t: LinkTask): AlignedLink =>
  alignOn(
    t,
    taskTiles(t, R).map((k) => [tileKeyString(k), tileOf(k)]),
  );

/** The record without what only says how long the laying took and what it read. */
export const bytes = (al: Alignments) => ({ ...al, ms: 0, tiles: 0, groundTiles: 0 });
