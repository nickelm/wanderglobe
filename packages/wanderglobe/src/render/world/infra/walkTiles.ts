/**
 * The tiles that lines added to a shown world reach (WP-2.124a): what the layers drop and place
 * again, with everything else left as it stands. Pure: no GPU.
 */
import { MAX_NUMBERED_LEVEL, tileNumber } from '../../../core/tileNumber';
import { parseTileKey } from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import type { RiverSegments } from '../../../world/riverIndex';
import { forTilesAround } from '../../common/water/riverTables';

/** How far beside a line its clearing changes what stands there: the thin band and a crown (m). */
const REACH = 12;

export class WalkTiles {
  private readonly levels = new Map<number, Set<number>>();

  /** The segments of `lines` from `first` on. */
  constructor(
    private readonly lines: RiverSegments,
    private readonly first: number,
    private readonly radius: number,
  ) {}

  /** Whether one of the lines comes within `reach` m of tile `t` (12 m; ask a level at one reach). */
  touches(t: TileKey, reach = REACH): boolean {
    if (t.level > MAX_NUMBERED_LEVEL) return true;
    let tiles = this.levels.get(t.level);
    if (!tiles) this.levels.set(t.level, (tiles = this.near(t.level, reach)));
    return tiles.has(tileNumber(t));
  }

  /** The same for a part of a tile, by its key: the tile's, then the part's (`4/9/x/y/…`). */
  touchesPart(key: string): boolean {
    return this.touches(parseTileKey(key.split('/', 4).join('/')));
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
