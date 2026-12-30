/**
 * The tiles that lines added to a shown world reach (WP-2.124a): what the layers drop and place
 * again, with everything else left as it stands. Pure: no GPU.
 */
import { cubeFaceUvToDirection, directionToCubeFace } from '../../../core/coords';
import { MAX_NUMBERED_LEVEL, tileNumber } from '../../../core/tileNumber';
import { parseTileKey } from '../../../core/tiles';
import type { CubeFace } from '../../../core/coords';
import type { TileKey } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import type { RiverSegments } from '../../../world/riverIndex';
import { forTilesAround } from '../../common/water/riverTables';

/** How far beside a line its clearing changes what stands there: the thin band and a crown (m). */
const REACH = 12;

/**
 * The lines are sorted by tiles of this level, some 3 km wide; only those near one that is asked
 * about are looked at finely. A line is kilometers long and a view asks about the little near it.
 */
const SORTED = 8;
/**
 * The tile a part named by its key is (the tile's key, then a digit each for its column and row):
 * `split` parts a side, a power of two.
 */
export function partTile(key: string, split: number): TileKey {
  const at = key.split('/');
  const [i, j] = at.splice(4).join('');
  const t = parseTileKey(at.join('/'));
  return {
    face: t.face,
    level: t.level + Math.log2(split),
    x: t.x * split + Number(i),
    y: t.y * split + Number(j),
  };
}

/**
 * The sorting's reach over the one asked for (m), against what its sampled points miss; one sorting
 * serves every reach up to `SORTED_LEAST`.
 */
const SORTED_MORE = 50;
const SORTED_LEAST = 100;

export class WalkTiles {
  /** By level and reach: the lines' tiles, and under which sorted tiles they have been looked for. */
  private readonly levels = new Map<string, { tiles: Set<number>; seen: Set<number> }>();
  /** By reach: the lines' segments at each tile of level `SORTED`. */
  private readonly sorted = new Map<number, Map<number, number[]>>();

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
    let known = this.levels.get(at);
    if (!known) this.levels.set(at, (known = { tiles: new Set(), seen: new Set() }));
    if (t.level <= SORTED) {
      if (known.seen.size === 0) this.near(t.level, reach, null, known.tiles);
      known.seen.add(0);
    } else {
      const up = 2 ** (t.level - SORTED);
      const [x, y] = [Math.floor(t.x / up), Math.floor(t.y / up)];
      const over = tileNumber({ face: t.face, level: SORTED, x, y });
      if (!known.seen.has(over)) {
        known.seen.add(over);
        const by = this.sortedBy(Math.max(reach, SORTED_LEAST)).get(over);
        if (by) this.near(t.level, reach, by, known.tiles);
      }
    }
    return known.tiles.has(tileNumber(t));
  }

  /** The segments within `reach` m of each tile of level `SORTED`, and some more. */
  private sortedBy(reach: number): Map<number, number[]> {
    let by = this.sorted.get(reach);
    if (by) return by;
    this.sorted.set(reach, (by = new Map()));
    const to = by;
    const a = new Vec3d();
    const b = new Vec3d();
    for (let s = this.first; s < this.lines.count; s++) {
      this.ends(s, a, b);
      forTilesAround(a, b, SORTED, reach + SORTED_MORE, this.radius, (tile) => {
        const list = to.get(tile);
        if (!list) to.set(tile, [s]);
        else if (list[list.length - 1] !== s) list.push(s);
      });
    }
    return by;
  }

  private ends(s: number, a: Vec3d, b: Vec3d): void {
    const { data, fields = 8 } = this.lines;
    const o = s * fields;
    a.set(data[o]!, data[o + 1]!, data[o + 2]!);
    b.set(data[o + 3]!, data[o + 4]!, data[o + 5]!);
  }

  /**
   * The same for part (`i`, `j`) of a tile of `split` parts to a side (a power of two): the part is
   * a tile itself, so many levels down.
   */
  touchesPart(t: TileKey, i: number, j: number, split: number, reach = REACH): boolean {
    const level = t.level + Math.log2(split);
    return this.touches({ face: t.face, level, x: t.x * split + i, y: t.y * split + j }, reach);
  }

  /** The same for a part named by its key: the tile's, then a digit each for its column and row. */
  touchesKey(key: string, split: number, reach = REACH): boolean {
    const at = key.split('/');
    const [i, j] = at.splice(4).join('');
    return this.touchesPart(parseTileKey(at.join('/')), Number(i), Number(j), split, reach);
  }

  /**
   * The nodes of a lattice on cube face `face`, `scale` to a unit of its uv, `n` to a side from
   * (`i0`, `j0`) on, that lie within `reach` nodes of one of the lines, row by row.
   */
  nodes(
    face: CubeFace,
    scale: number,
    i0: number,
    j0: number,
    n: number,
    reach: number,
  ): Set<number> {
    const out = new Set<number>();
    const p = new Vec3d();
    const [a, b] = [new Vec3d(), new Vec3d()];
    // A line's own half goes on top; the lattice's cells shrink by up to a third toward a face's corners.
    const most = Math.ceil(reach * 1.5);
    const step = ((Math.PI / 2) * 0.5) / scale;
    // A segment farther from the lattice's middle than its corners has no node: a node is at most
    // two steps from the next, and some more goes on top.
    const middle = cubeFaceUvToDirection(face, (i0 + n / 2) / scale, (j0 + n / 2) / scale);
    const far = 1.2 * Math.SQRT2 * (n / 2 + most + 1) * 2 * step;
    for (let s = this.first; s < this.lines.count; s++) {
      this.ends(s, a, b);
      const long = a.distanceTo(b);
      if (Math.min(a.distanceTo(middle), b.distanceTo(middle)) > far + long) continue;
      const steps = Math.max(1, Math.ceil(long / step));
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

  /** Adds the tiles of `level` within `reach` m of the segments `of`, or of all of them. */
  private near(level: number, reach: number, of: readonly number[] | null, to: Set<number>): void {
    const a = new Vec3d();
    const b = new Vec3d();
    const n = of ? of.length : this.lines.count - this.first;
    for (let k = 0; k < n; k++) {
      this.ends(of ? of[k]! : this.first + k, a, b);
      forTilesAround(a, b, level, reach, this.radius, (tile) => void to.add(tile));
    }
  }
}
