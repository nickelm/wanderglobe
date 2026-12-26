/**
 * Where a settlement's ground lies under water, as the terrain draws it. The global grid's shore is
 * a smooth line; the tile kernel makes it ragged, with skerries and marshes, and draws a lake
 * smaller than its cells. So the planner asks the kernel: `TileSynthesizer.freeboard` gives how
 * high the ground of the level-6 tiles, those all finer ground is made from, stands over high
 * water, over a lake or over a marsh's pool. Its kernel is an exact one, so a plan is the same on
 * every machine. Only a settlement near the sea or a lake asks; inland the global grid is dry.
 */
import { directionToCubeFace } from '../../core/coords';
import type { CubeFaceUv } from '../../core/coords';
import { tileForDirection, tileKeyString, tileSampleIndex, TILE_TEXELS } from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { settlementReach } from './fromGraph';
import type { SettlementWorld, WorldGround } from './fromGraph';
import { SettlementFrame } from './frame';

export const SHORE = {
  /** The tiles' level: the data tiles', the finest the kernel makes. */
  level: 6,
  /** How far (m) past a settlement's reach the sea or a lake of the global grid counts as near. */
  near: 11_000,
  /** The step (m) that search goes by, under a global cell. */
  step: 1000,
};

/** A tile's heights over the water (m), `TILE_STRIDE`² of them. */
export interface ShoreTile {
  key: TileKey;
  height: Float32Array;
}

/** The tiles `keys` of `TileSynthesizer.freeboard` at settlement `i`'s high water. */
export type Freeboard = (i: number, keys: readonly TileKey[]) => Promise<ShoreTile[]>;

function centerOf(w: SettlementWorld, i: number): [number, number, number] {
  const p = w.graph.settlements.points;
  return [p[3 * i]!, p[3 * i + 1]!, p[3 * i + 2]!];
}

/** Whether the sea or a lake, by `ground`, comes near settlement `i`. */
export function nearWater(w: SettlementWorld, i: number, ground: WorldGround = w.ground): boolean {
  const reach = settlementReach(w, i) + SHORE.near;
  const frame = new SettlementFrame(centerOf(w, i), w.radius);
  const n = Math.ceil(reach / SHORE.step);
  const d = new Vec3d();
  const t: [number, number, number] = [0, 0, 0];
  for (let y = -n; y <= n; y++)
    for (let x = -n; x <= n; x++) {
      if (x * x + y * y > n * n) continue;
      frame.toSphere(x * SHORE.step, y * SHORE.step, t);
      d.set(t[0], t[1], t[2]);
      if (ground.water ? ground.water(d) : ground.height(d) <= 0) return true;
    }
  return false;
}

/** The tiles that cover settlement `i`'s reach. */
export function shoreKeys(w: SettlementWorld, i: number): TileKey[] {
  const reach = settlementReach(w, i) + 100;
  const frame = new SettlementFrame(centerOf(w, i), w.radius);
  const n = Math.ceil(reach / SHORE.step);
  const d = new Vec3d();
  const t: [number, number, number] = [0, 0, 0];
  const keys = new Map<string, TileKey>();
  for (let y = -n; y <= n; y++)
    for (let x = -n; x <= n; x++) {
      frame.toSphere((x / n) * reach, (y / n) * reach, t);
      const k = tileForDirection(d.set(t[0], t[1], t[2]), SHORE.level);
      keys.set(tileKeyString(k), k);
    }
  return [...keys.values()];
}

/** The tiles settlement `i`'s plan needs, or null where no water is near. */
export async function shoreTiles(
  w: SettlementWorld,
  i: number,
  freeboard: Freeboard,
): Promise<ShoreTile[] | null> {
  return nearWater(w, i) ? freeboard(i, shoreKeys(w, i)) : null;
}

/** Whether a direction lies under water, by the tiles round a settlement; dry beyond them. */
export function shoreWater(tiles: readonly ShoreTile[]): (d: Readonly<Vec3d>) => boolean {
  const per = 1 << SHORE.level;
  const at = new Map(tiles.map((t) => [(t.key.face * per + t.key.y) * per + t.key.x, t.height]));
  const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  return (d) => {
    directionToCubeFace(d, uv);
    const x = Math.min(per - 1, Math.floor(uv.u * per));
    const y = Math.min(per - 1, Math.floor(uv.v * per));
    const h = at.get((uv.face * per + y) * per + x);
    if (!h) return false;
    const fx = (uv.u * per - x) * TILE_TEXELS;
    const fy = (uv.v * per - y) * TILE_TEXELS;
    const i = Math.min(TILE_TEXELS - 1, Math.floor(fx));
    const j = Math.min(TILE_TEXELS - 1, Math.floor(fy));
    const a = fx - i;
    const b = fy - j;
    const low = h[tileSampleIndex(i, j)]! * (1 - a) + h[tileSampleIndex(i + 1, j)]! * a;
    const top = h[tileSampleIndex(i, j + 1)]! * (1 - a) + h[tileSampleIndex(i + 1, j + 1)]! * a;
    return low * (1 - b) + top * b <= 0;
  };
}
