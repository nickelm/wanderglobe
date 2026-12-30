/**
 * Where the closed forest's trunks may stand (WP-2.231a): the sites of the crown lattice and of the
 * open lattice, drawn again from the trees' own stream (`treePlanter`, trees.ts) and nothing else.
 * Every tree of the two lattices stands on one of them, though not every site has its tree, so
 * what keeps off the sites keeps off the trunks without waiting for the trees to be placed.
 */
import type { CubeFace } from '../../core/coords';
import { rng } from '../../core/rng';
import type { WorldSeed } from '../../core/rng';
import { TILE_TEXELS, tileKeyString } from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { CROWN_SPACING, OPEN_SPACING, TREE_SPLIT, TREE_TILE_LEVEL } from './trees';

/** A lattice's sites in one part: its first cell on the face, its cells, and each site's jitter. */
interface Lattice {
  baseU: number;
  baseV: number;
  cells: number;
  cellsV: number;
  /** Two draws (0..1) per cell, row by row. */
  jitter: Float32Array;
}

/** Draws the trees take per cell: the crown lattice's and the open one's (trees.ts). */
const CROWN_DRAWS = 8;
const OPEN_DRAWS = 9;
/** Parts kept: a walker's surroundings touch a handful. */
const KEPT = 24;

export class TrunkSites {
  private readonly size = TILE_TEXELS * (1 << TREE_TILE_LEVEL);
  private readonly span = TILE_TEXELS / TREE_SPLIT;
  private readonly sampleM: number;
  private readonly parts = new Map<string, readonly [Lattice, Lattice]>();

  constructor(
    private readonly seed: WorldSeed,
    radius: number,
  ) {
    this.sampleM = ((Math.PI / 2) * radius) / this.size;
  }

  /**
   * Draws the parts that hold sites within `reach` samples of face sample (U, V), one a call;
   * false when they are all in. For a caller that spreads its work over frames.
   */
  prepare(face: number, U: number, V: number, reach: number): boolean {
    const far = reach + (2 * OPEN_SPACING) / this.sampleM;
    const last = this.size / this.span - 1;
    const at = (x: number) => Math.min(last, Math.max(0, Math.floor(x / this.span)));
    for (let pv = at(V - far); pv <= at(V + far); pv++)
      for (let pu = at(U - far); pu <= at(U + far); pu++)
        if (!this.parts.has(`${face}/${pu}/${pv}`)) {
          this.part(face, pu, pv);
          return true;
        }
    return false;
  }

  /**
   * Calls `fn` with the face samples of each site within `reach` samples (along either axis) of
   * (U, V) on a cube face, `crown` whether it is the crown lattice's.
   */
  forEachNear(
    face: number,
    U: number,
    V: number,
    reach: number,
    fn: (u: number, v: number, crown: boolean) => void,
  ): void {
    for (const which of [0, 1] as const) {
      const step = (which === 0 ? CROWN_SPACING : OPEN_SPACING) / this.sampleM;
      const from = which === 0 ? 0.25 : 0.1;
      const wide = which === 0 ? 0.5 : 0.8;
      for (let cv = Math.floor((V - reach) / step); cv <= (V + reach) / step; cv++)
        for (let cu = Math.floor((U - reach) / step); cu <= (U + reach) / step; cu++) {
          const pu = this.owner(cu, step);
          const pv = this.owner(cv, step);
          if (pu < 0 || pv < 0) continue;
          const l = this.part(face, pu, pv)[which];
          const a = cu - l.baseU;
          const b = cv - l.baseV;
          if (a < 0 || b < 0 || a >= l.cells || b >= l.cellsV) continue;
          const k = (b * l.cells + a) * 2;
          const u = (cu + from + wide * l.jitter[k]!) * step;
          const v = (cv + from + wide * l.jitter[k + 1]!) * step;
          if (Math.abs(u - U) <= reach && Math.abs(v - V) <= reach) fn(u, v, which === 0);
        }
    }
  }

  /** The part along one axis whose lattice holds cell `c`: its cells round into its span. */
  private owner(c: number, step: number): number {
    const parts = this.size / this.span;
    let p = Math.floor((c * step) / this.span);
    while (p >= 0 && Math.round((p * this.span) / step) > c) p--;
    while (p + 1 < parts && Math.round(((p + 1) * this.span) / step) <= c) p++;
    return p < parts ? p : -1;
  }

  private part(face: number, pu: number, pv: number): readonly [Lattice, Lattice] {
    const key = `${face}/${pu}/${pv}`;
    let p = this.parts.get(key);
    if (p) return p;
    if (this.parts.size >= KEPT) this.parts.delete(this.parts.keys().next().value!);
    const t: TileKey = {
      face: face as CubeFace,
      level: TREE_TILE_LEVEL,
      x: Math.floor(pu / TREE_SPLIT),
      y: Math.floor(pv / TREE_SPLIT),
    };
    const r = rng(this.seed, 'trees').fork(
      `${tileKeyString(t)}/${pu % TREE_SPLIT}${pv % TREE_SPLIT}`,
    );
    const lattice = (spacing: number, margin: number, draws: number): Lattice => {
      const step = spacing / this.sampleM;
      const last = Math.floor(this.size / step - margin);
      const base = (q: number) => Math.round((q * this.span) / step);
      const count = (q: number) => Math.min(base(q + 1), last + 1) - base(q);
      const cells = count(pu);
      const cellsV = count(pv);
      const jitter = new Float32Array(Math.max(0, cells * cellsV) * 2);
      for (let i = 0; i < jitter.length; i += 2) {
        jitter[i] = r.nextFloat();
        jitter[i + 1] = r.nextFloat();
        for (let k = 2; k < draws; k++) r.nextFloat();
      }
      return { baseU: base(pu), baseV: base(pv), cells, cellsV, jitter };
    };
    p = [lattice(CROWN_SPACING, 0.75, CROWN_DRAWS), lattice(OPEN_SPACING, 0.9, OPEN_DRAWS)];
    this.parts.set(key, p);
    return p;
  }
}
