/**
 * Which tiles carry a sheet of water round an eye: the terrain's own, so that a sheet lies on the
 * ground it was read from and ends where the terrain's painted water does, and nothing beyond
 * `range`. Where the terrain does not say, a tile's cells stay a fixed share of their distance.
 */
import { CUBE_FACES } from '../../../../core/coords';
import {
  childTiles,
  TILE_TEXELS,
  tileKeyString,
  tileSampleDirection,
} from '../../../../core/tiles';
import type { TileKey } from '../../../../core/tiles';
import { Vec3d } from '../../../../core/vec3d';

export const SHEET_LOD = {
  /** Cells per tile edge. */
  size: 128,
  /** The coarsest and the finest tiles' levels: 6 km and 190 m at the default radius. */
  coarsest: 7,
  finest: 12,
  /** Without the terrain's word a tile splits nearer than this many of its edges. */
  split: 0.7,
  /** No sheet beyond this distance (m). */
  range: 7000,
};

export interface SheetTile {
  key: TileKey;
  id: string;
  /** From the eye to the tile's nearest point, about (m). */
  distance: number;
}

const roots: TileKey[] = CUBE_FACES.map((_, face) => ({
  face: face as TileKey['face'],
  level: 0,
  x: 0,
  y: 0,
}));

/**
 * The tiles round `eye` (m, planet-centered), whose ground lies at about `ground` m. `drawn` says
 * whether the terrain draws a tile's children in its place.
 */
export function sheetTiles(
  eye: Readonly<Vec3d>,
  radius: number,
  ground: number,
  drawn: ((k: TileKey) => boolean | undefined) | null = null,
  lod: typeof SHEET_LOD = SHEET_LOD,
): SheetTile[] {
  const out: SheetTile[] = [];
  const c = new Vec3d();
  const visit = (key: TileKey) => {
    const edge = ((Math.PI / 2) * radius) / 2 ** key.level;
    tileSampleDirection(key, TILE_TEXELS / 2, TILE_TEXELS / 2, c).scale(radius + ground);
    const distance = Math.max(0, c.distanceTo(eye) - 0.72 * edge);
    if (distance > lod.range) return;
    const splits = () => (drawn ? drawn(key) === true : distance < lod.split * edge);
    if (key.level < lod.coarsest || (key.level < lod.finest && splits()))
      childTiles(key).forEach(visit);
    else out.push({ key, id: tileKeyString(key), distance });
  };
  roots.forEach(visit);
  return out.sort((a, b) => a.distance - b.distance);
}
