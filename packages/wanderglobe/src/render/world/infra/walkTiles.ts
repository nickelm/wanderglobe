/**
 * The tiles that lines added to a shown world reach (WP-2.124a): what the layers drop and place
 * again, with everything else left as it stands. Pure: no GPU.
 */
import { directionToCubeFace } from '../../../core/coords';
import { MAX_NUMBERED_LEVEL, tileNumber } from '../../../core/tileNumber';
import { parseTileKey } from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import type { RiverSegments } from '../../../world/riverIndex';
import { forTilesAround } from '../../common/water/riverTables';

/** How far beside a line its clearing changes what stands there: the thin band and a crown (m). */
const REACH = 12;

export class WalkTiles {
  /** By level and reach. */
  private readonly levels = new Map<string, Set<number>>();

  /** The segments of `lines` from `first` on. */
  constructor(
    private readonly lines: RiverSegments,
    private readonly first: number,
    private readonly radius: number,
  ) {}

  /** Whether one of the lines comes within `reach` m of tile `t`. */
  touches(t: TileKey, reach = REACH): boolean {
    if (t.level > MAX_NUMBERED_LEVEL) return true;
    const at = `${t.level}/${reach}`;
    let tiles = this.levels.get(at);
    if (!tiles) this.levels.set(at, (tiles = this.near(t.level, reach)));
    return tiles.has(tileNumber(t));
  }

  /**
   * The same for part (`i`, `j`) of a tile of `split` parts to a side (a power of two): the part is
   * a tile itself, so many levels down.
   */
  touchesPart(t: TileKey, i: number, j: number, split: number): boolean {
    const level = t.level + Math.log2(split);
    return this.touches({ face: t.face, level, x: t.x * split + i, y: t.y * split + j });
  }

  /** The same for a part named by its key: the tile's, then a digit each for its column and row. */
  touchesKey(key: string, split: number): boolean {
    const at = key.split('/');
    const [i, j] = at.splice(4).join('');
    return this.touchesPart(parseTileKey(at.join('/')), Number(i), Number(j), split);
  }

  /**
   * The nodes of a lattice on cube face `face`, `scale` to a unit of its uv, `n` to a side from
   * (`i0`, `j0`) on, that lie within `reach` nodes of one of the lines, row by row.
   */
  nodes(
    face: number,
    scale: number,
    i0: number,
    j0: number,
    n: number,
    reach: number,
  ): Set<number> {
    const out = new Set<number>();
    const p = new Vec3d();
    const [a, b] = [new Vec3d(), new Vec3d()];
    const { data, count, fields = 8 } = this.lines;
    // A line's own half goes on top; the lattice's cells shrink by up to a third toward a face's corners.
    const most = Math.ceil(reach * 1.5);
    const step = ((Math.PI / 2) * 0.5) / scale;
    for (let s = this.first; s < count; s++) {
      const o = s * fields;
      a.set(data[o]!, data[o + 1]!, data[o + 2]!);
      b.set(data[o + 3]!, data[o + 4]!, data[o + 5]!);
      const steps = Math.max(1, Math.ceil(a.distanceTo(b) / step));
      for (let k = 0; k <= steps; k++) {
        p.copy(a)
          .addScaled(b.clone().sub(a), k / steps)
          .normalize();
        const uv = directionToCubeFace(p);
        if (uv.face !== face) continue;
        const [x, y] = [Math.round(uv.u * scale) - i0, Math.round(uv.v * scale) - j0];
        if (x < -most || y < -most || x >= n + most || y >= n + most) continue;
        for (let v = Math.max(0, y - most); v <= Math.min(n - 1, y + most); v++)
          for (let u = Math.max(0, x - most); u <= Math.min(n - 1, x + most); u++)
            out.add(v * n + u);
      }
    }
    return out;
  }

  private near(level: number, reach: number): Set<number> {
    const tiles = new Set<number>();
    const a = new Vec3d();
    const b = new Vec3d();
    const { data, count, fields = 8 } = this.lines;
    for (let s = this.first; s < count; s++) {
      const o = s * fields;
      a.set(data[o]!, data[o + 1]!, data[o + 2]!);
      b.set(data[o + 3]!, data[o + 4]!, data[o + 5]!);
      forTilesAround(a, b, level, reach, this.radius, (tile) => void tiles.add(tile));
    }
    return tiles;
  }
}
