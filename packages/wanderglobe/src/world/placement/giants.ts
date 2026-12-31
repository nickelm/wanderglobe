/**
 * The fallen giants of the closed wood (D-1425, WP-2.248c): where one lies among the trees and not only
 * in a glade, the trees that would stand in it are left out.
 *
 * Whether one lies at a place of the set pieces' lattice, how it is turned and how large it is come
 * from the place alone, before the ground is known: the trees (`TreeContext.giants`) and the forest's
 * floor (`CoverContext.giants`) are placed at other times and in other parts, and both read this. Where
 * the ground then refuses it (steep, wet, by a road), the wood keeps a gap of a tree or two.
 */
import { cubeFaceUvToDirection, directionToCubeFace } from '../../core/coords';
import type { CubeFace, CubeFaceUv } from '../../core/coords';
import * as exact from '../../core/exact';
import type { WorldSeed } from '../../core/rng';
import { TILE_TEXELS } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { cellHash } from '../canopy';
import { floorPattern, floorSeed, pieceTaste } from '../forestFloor';
import { COVER_SPLIT, COVER_TILE_LEVEL } from './cover';
import { draws, feetOf, PIECE, pieceMetric, pieceSpot } from './floor';
import type { PieceSpot } from './floor';

export const GIANTS = {
  /** The share of the set pieces' places in a wood that hold one, times the place's taste for them. */
  share: 0.11,
  /** Its least and greatest size. */
  size: [1.15, 1.5],
} as const;

/** A giant among the trees: its middle, its turn (rad) and size, and the axes it is laid out along. */
export interface FallenGiant {
  at: Vec3d;
  angle: number;
  scale: number;
  ax: Vec3d;
  az: Vec3d;
}

const SEED_GIANT = 0x2b7e1516;
/** Cells along a cube face's side. */
const CELLS = (1 << COVER_TILE_LEVEL) * COVER_SPLIT * PIECE.cells;
/** Cells kept: a forest's part has about 250. */
const KEPT = 20_000;
const AXIS = new Vec3d(0.0001, 1, 0.0002);

/** What either of the two giants takes of the ground at size 1, with the room a trunk keeps from it. */
let ground: readonly { x: number; z: number; r: number }[] | null = null;
let reach = 0;
function takes(): typeof ground & object {
  if (!ground) {
    ground = [...feetOf('floor-giant-fir'), ...feetOf('floor-giant-broad')];
    for (const f of ground)
      reach = Math.max(reach, exact.hypot(f.x, f.z) * GIANTS.size[1] + f.r * GIANTS.size[1]);
    reach += PIECE.trunk + PIECE.lane;
  }
  return ground;
}

export class FallenGiants {
  private readonly seed: number;
  private readonly cells = new Map<number, FallenGiant | null>();
  private readonly uv: CubeFaceUv = { face: 0, u: 0, v: 0 };

  constructor(
    seed: WorldSeed,
    private readonly radius: number,
  ) {
    this.seed = floorSeed(seed);
  }

  /** The giant of cell (cu, cv) of the set pieces' lattice on a cube face, or null. */
  of(face: CubeFace, cu: number, cv: number): FallenGiant | null {
    if (cu < 0 || cv < 0 || cu >= CELLS || cv >= CELLS) return null;
    const key = (cv * CELLS + cu) * 6 + face;
    let g = this.cells.get(key);
    if (g === undefined) {
      if (this.cells.size >= KEPT) this.cells.clear();
      this.cells.set(key, (g = this.make(face, cu, cv)));
    }
    return g;
  }

  /** Whether a trunk at `d` (unit) would stand in a giant, or leave no way past it. */
  over(d: Readonly<Vec3d>): boolean {
    const feet = takes();
    const { face, u, v } = directionToCubeFace(d, this.uv);
    const cu = Math.floor(u * CELLS);
    const cv = Math.floor(v * CELLS);
    const R = this.radius;
    for (let b = cv - 1; b <= cv + 1; b++)
      for (let a = cu - 1; a <= cu + 1; a++) {
        const g = this.of(face, a, b);
        if (!g || d.distanceTo(g.at) * R > reach) continue;
        const x = (d.dot(g.ax) - g.at.dot(g.ax)) * R;
        const z = (d.dot(g.az) - g.at.dot(g.az)) * R;
        for (const f of feet)
          if (
            exact.hypot(f.x * g.scale - x, f.z * g.scale - z) <
            f.r * g.scale + PIECE.trunk + PIECE.lane
          )
            return true;
      }
    return false;
  }

  private make(face: CubeFace, cu: number, cv: number): FallenGiant | null {
    const { seed, radius: R } = this;
    const hash = cellHash(cu, cv, face, (seed ^ SEED_GIANT) | 0);
    const r = draws(hash);
    const luck = r();
    // Most places hold none whatever their taste.
    if (luck >= 4 * GIANTS.share) return null;
    const spot = pieceSpot(face, cu, cv, seed);
    if (!spot || !this.kept(face, cu, cv, spot)) return null;
    const size = TILE_TEXELS * (1 << COVER_TILE_LEVEL);
    const at = cubeFaceUvToDirection(face, spot.U / size, spot.V / size);
    const [x, y, z] = [at.x * R, at.y * R, at.z * R];
    const old = Math.min(1, Math.max(0, (floorPattern(x, y, z, seed).old + 0.4) / 0.9));
    const taste = Math.min(3, pieceTaste(x, y, z, seed).giant);
    if (luck >= GIANTS.share * taste * (0.6 + 0.6 * old)) return null;
    const angle = 2 * Math.PI * r();
    const scale = GIANTS.size[0] + (GIANTS.size[1] - GIANTS.size[0]) * r();
    // The floor's own axes at a piece (`floorPlanter`).
    const t0 = at.clone().cross(AXIS).normalize();
    const t1 = at.clone().cross(t0);
    const ca = exact.cos(angle);
    const sa = exact.sin(angle);
    return {
      at,
      angle,
      scale,
      ax: new Vec3d(0, 0, 0).addScaled(t0, ca).addScaled(t1, sa),
      az: new Vec3d(0, 0, 0).addScaled(t0, sa).addScaled(t1, -ca),
    };
  }

  /** Whether the lattice's place is kept, as the floor's chunk that holds it decides. */
  private kept(face: CubeFace, cu: number, cv: number, s: PieceSpot): boolean {
    const metric = pieceMetric(
      face,
      Math.floor(cu / PIECE.cells),
      Math.floor(cv / PIECE.cells),
      this.radius,
    );
    for (let b = -2; b <= 2; b++)
      for (let a = -2; a <= 2; a++) {
        const o = a || b ? pieceSpot(face, cu + a, cv + b, this.seed) : null;
        if (o && o.rank > s.rank && exact.hypot(o.U - s.U, o.V - s.V) * metric < PIECE.apart)
          return false;
      }
    return true;
  }
}
