/**
 * The fine relief's stamps (WP-2.15a, P-039): single forms with a place, a size and a direction,
 * cut into or laid on the drawn ground between the data's 48 m and the vertices' 3 m.
 *
 * - **Gullies** (`Gully`): a notch down the fall line of a slope of 10 to 70%, on soft rock and
 *   deep soil and more where the ground is wet; its head is a rounded scarp, its foot runs out
 *   onto the slope. Gullies run into one another as their slopes do;
 * - **talus fans** (`Fan`): a cone of rubble at its angle of rest against the foot of a rock face
 *   steeper than 35°, its top in the face and its toe on the gentler ground below; the fans of
 *   one wall grow together.
 *
 * **Where they stand** is WP-2.63's frame (`graph/landforms.ts`) at a finer size: a lattice of
 * candidate cells per cube face, each cell's draw an integer hash of its place and the seed
 * (`stampHash`), its gates the ground's own (slope, rock, wetness, calm sites), its density a
 * slow noise so they come in groups with bare slopes between. A candidate is traced down the
 * level-6 data's fall line, so a form follows the hill it lies on.
 *
 * **One decision.** All of that happens once, on the CPU, per block of a data tile (`FineStamps`);
 * the CPU's ground and the detail kernel read the same records, and only the height of a record at
 * a point is written twice (`stampsAt` and `fineStampsWgsl`). A form lies wholly inside its data
 * tile, which every tile drawn over it reads, so no tile's edge cuts one.
 *
 * **Smooth.** A profile is a quartic bowl, C1 at its rim; a gully's middle line is a cubic
 * B-spline over the chord from its head to its foot; overlapping forms join by a 4-norm. Each
 * height has its gradient in closed form, which the smooth normals take. Vertices too far apart
 * to carry a gully draw it wider and as much shallower (its cross-section kept), never as a row of
 * notches; a fan's foot rounds over more the farther apart they are.
 *
 * The stored world has none of this: the stamps are of the drawn ground's band, like the rest of
 * the fine relief, so roads, settlements and the contract's heights do not know them; the edits
 * act over them.
 */
import * as exact from '../core/exact';
import { CUBE_FACES, cubeFaceUvToDirection, directionToCubeFace } from '../core/coords';
import type { CubeFace } from '../core/coords';
import { rng } from '../core/rng';
import type { WorldSeed } from '../core/rng';
import { TILE_BORDER, TILE_STRIDE, TILE_TEXELS } from '../core/tiles';
import type { TileKey } from '../core/tiles';
import { Vec3d } from '../core/vec3d';
import { DEFORM } from './edits/deform';
import type { CalmSite, FineData, FineRelief } from './fineRelief';
import { NO_LAKE } from './gpu/tileSynth';
import { stampHash } from './graph/landforms';
import { dataGradient, dataHeight } from './tileSurface';

/** The stamps' tuning values: meters, slopes as tangents. */
export const FINE_STAMPS = {
  /** The coarsest level that draws them. */
  minLevel: 9,
  /** How much more a tile's missing depth counts for its level than its data's error. */
  seen: 5,
  /**
   * What the paint's slope reads of their own: at the whole, a soft slope's gully lies right at
   * the tangent where soil turns to rock, and dashes and streaks of rock break its walls.
   */
  painted: 0.7,
  /** Candidate cells per data tile's edge (128 m) and blocks (1.5 km) they are decided by. */
  cells: 96,
  blocks: 8,
  /** The groups: the density follows a noise of this period (m) between these values. */
  group: { period: 900, from: -0.22, to: 0.16 },
  gully: {
    /** The share of the cells with the best ground that hold a head. */
    density: 0.8,
    /** The slopes a head lies on: none under the first, all from the second to the third. */
    slope: [0.1, 0.18, 0.62, 0.8],
    /** What the hardest rock and the driest ground keep of the density. */
    hard: 0.3,
    dry: 0.55,
    length: { median: 350, spread: 0.55, min: 90, max: 820 },
    depth: { median: 6.5, spread: 0.42, min: 2.8, max: 15 },
    /** Half the width over the depth: a flank of 1.54 / this at its steepest. */
    width: [2.1, 3.2],
    half: [9, 38],
    /** The most a gully digs of the fall from its head to its foot. */
    fall: 0.2,
    /** How far the middle line strays from the fall line, over the control points' distance. */
    meander: 0.24,
    /** A larger gully this near (m) draws a smaller one to it, by this much of its way a step. */
    draw: { reach: 170, pull: 0.32 },
    /** The width at the head, of the whole; it is whole at half the length. */
    young: 0.4,
    /**
     * Its foot, of the length, over which the depth runs out, and the share of the width lost by
     * its end: a gully thins away on the slope. One that runs into a larger ends in its bed,
     * the sooner the deeper that still is there.
     */
    foot: 0.5,
    taper: 0.55,
    /** It comes in as its half-width grows over these vertex spacings. */
    resolved: [0.45, 1],
    /** The least half-width the vertices draw, in their spacings (joined as a root of squares). */
    carried: 1.6,
    /** How far (m) the hollow the snow fills reaches past the walls (joined as a root of squares). */
    lip: 16,
  },
  fan: {
    density: 0.75,
    /** The rock face's slope the top lies on: none under the first, all from the second. */
    slope: [0.66, 0.78],
    /** The rubble's angle of rest (tangent). */
    rest: [0.56, 0.67],
    /** The most rubble over the ground. */
    thick: { median: 15, spread: 0.6, min: 5, max: 38 },
    /** The cone across its fall line, `Fan.flat`: under 0 it is wider than it is long. */
    flat: [-0.55, 0.1],
    /** How far below the top the face may end, and the widest a fan reaches. */
    face: 380,
    reach: 400,
    /** It comes in as its half-width grows over these vertex spacings. */
    resolved: [1, 1.8],
    /** The thickness (m) over which its foot rounds into the ground: this and a share of the spacing. */
    blend: [4, 0.15],
  },
} as const;

/** A gully: the frame of its chord, its size and its middle line's control offsets. */
export interface Gully {
  /** The head: its unit direction, and the unit tangents down the chord and across it. */
  at: Vec3d;
  along: Vec3d;
  across: Vec3d;
  /** Meters: the chord's length, the depth, half the width, the head's scarp and the foot's run-out. */
  length: number;
  depth: number;
  half: number;
  head: number;
  foot: number;
  /** The share of its width it loses along its foot. */
  taper: number;
  /** The middle line's offsets across the chord (m), a cubic B-spline's evenly spaced controls. */
  line: Float32Array;
}

/** A talus fan: its top, its rest and its reach. */
export interface Fan {
  at: Vec3d;
  /** The unit tangent across its fall line, along which the cone is `flat` as wide. */
  across: Vec3d;
  /** The cone's height at its top (m, the data's zero) and its slope. */
  top: number;
  rest: number;
  /** The rounding of its top and the distance it ends by (m). */
  round: number;
  reach: number;
  /** The square of the across distances' stretch, less 1. */
  flat: number;
  /** Half its width where it is thickest (m), which the vertices must carry. */
  half: number;
  /**
   * Its wall's rock at its top: the code (tileSynth.ts, `encodeStrata`) and, 16 bits up, the
   * unit of the code's column (`FineRelief.rockOf`); 0 where there is none.
   */
  rock: number;
}

/** The control offsets of a gully's middle line; the chord has three spans fewer. */
export const GULLY_CONTROLS = 13;
export const GULLY_SPANS = GULLY_CONTROLS - 3;
/** Words of a packed gully and fan (`packStamps`), and of an anchor's lists. */
export const GULLY_WORDS = 15 + GULLY_CONTROLS;
export const FAN_WORDS = 13;
export const STAMP_ANCHOR_WORDS = 4;
/**
 * Rubble this thick (m), or a gully this deep, hides the band's small shapes under it, down to the
 * share that is left: a gully's bed is smooth, so snow lies along it in one piece.
 */
export const STAMP_COVER = { depth: 2.5, left: 0.35 } as const;

/**
 * The rubble's paint: a fan covers the ground as its cone rises from the first height (m, under
 * the ground) to the second, over 10 m and more of ground, and wholly where it begins to lift it
 * (`fan.blend`), so the foot of its wall, which the cone rounds, shows no strip of soil between
 * rock and rubble. Where it covers more than `rock`, the ground takes the code of the wall's rock,
 * whose unit the rubble's tone is of (`Fan.rock`), and keeps its own place in the beds, or a line
 * would show where it changed. The share is the place's at every level.
 */
export const FAN_PAINT = { edge: [-11, -4], rock: 0.02 } as const;

/** The stamps a tile's points read, in an order every tile agrees on. */
export interface StampList {
  gullies: readonly Gully[];
  fans: readonly Fan[];
}
const NONE: StampList = { gullies: [], fans: [] };

/** The stamps' height at a point, its 3D gradient along the ground, and what of it is what. */
export interface StampSample {
  /** The ground's change (m): fans up, gullies down. */
  h: number;
  g: Vec3d;
  /** The gullies' depth and the fans' thickness there (m). */
  dug: number;
  laid: number;
  /**
   * The gullies' depth as the snow finds it (m; groundHollow.ts): the same at every level, whatever
   * its vertices carry, and running out `FINE_STAMPS.gully.lip` past the walls.
   */
  hollow: number;
  /** The fans' share of the ground, 0 to 1 (`FAN_PAINT`), and their wall's rock (`Fan.rock`). */
  fan: number;
  rock: number;
}
export const noStamp = (): StampSample => ({
  h: 0,
  g: new Vec3d(),
  dug: 0,
  laid: 0,
  hollow: 0,
  fan: 0,
  rock: 0,
});

interface Placed {
  /** The box it reaches, in data samples. */
  box: [number, number, number, number];
}
interface Block {
  gullies: (Gully & Placed)[];
  fans: (Fan & Placed)[];
}
/** A block's candidates on their way: its tracer, its fans and the gullies' heads. */
interface Draft {
  tracer: Tracer;
  fans: (Fan & Placed)[];
  heads: { x: number; y: number; h: number[]; rank: number }[];
}

const step3 = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** `step3` and its slope over x, into `out`. */
const step3d = (a: number, b: number, x: number, out: [number, number]) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  out[0] = t * t * (3 - 2 * t);
  out[1] = (6 * t * (1 - t)) / (b - a);
};

/** A normal deviate from two uniform draws, held within two deviations. */
const normal = (a: number, b: number) =>
  Math.min(
    2,
    Math.max(-2, Math.sqrt(-2 * exact.log(Math.max(1e-9, a))) * exact.cos(2 * Math.PI * b)),
  );
const sized = (
  s: { median: number; spread: number; min: number; max: number },
  z: number,
): number => Math.min(s.max, Math.max(s.min, s.median * exact.exp(s.spread * z)));

/** The place's local frame over one block: the face's tangents and the meters of a data sample. */
interface Frame {
  mu: number;
  mv: number;
  cuv: number;
}

/** The stamps of one world: decided per block of a data tile as they are asked for, and kept. */
export class FineStamps {
  private readonly salt: number[];
  private readonly kept = new WeakMap<Float32Array, Map<number, Block>>();
  private readonly drafts = new WeakMap<Float32Array, Map<number, Draft>>();

  constructor(
    private readonly world: FineRelief,
    seed: WorldSeed,
  ) {
    const s = rng(seed, 'fine-stamps');
    this.salt = Array.from({ length: 6 }, () => s.nextUint32());
  }

  /**
   * The stamps that reach tile `t` and that vertices `spacing` m apart draw, from its data tile;
   * `margin` more meters round it are asked too (a point the edits moved lies past its edge).
   */
  near(data: FineData, t: TileKey, spacing: number): StampList {
    if (t.level < FINE_STAMPS.minLevel || t.level < data.key.level) return NONE;
    const F = FINE_STAMPS;
    const { box, m, i0, i1, j0, j1 } = this.reached(data, t);
    const gullies: Gully[] = [];
    const fans: Fan[] = [];
    const hits = (b: Placed['box'], room = 0) =>
      b[0] - room < box[2] && b[2] + room > box[0] && b[1] - room < box[3] && b[3] + room > box[1];
    // The parent's vertices draw a gully wider still, and the snow's hollow has its lip.
    const carried = Math.max(
      F.gully.lip,
      F.gully.carried * spacing * (t.level > F.minLevel ? 2 : 1),
    );
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const b = this.block(data, i, j);
        for (const g of b.gullies)
          if (hits(g.box, (exact.hypot(g.half, carried) - g.half) / m)) gullies.push(g);
        // A fan too small for the vertices still paints them.
        for (const g of b.fans) if (hits(g.box)) fans.push(g);
      }
    return gullies.length + fans.length > 0 ? { gullies, fans } : NONE;
  }

  /** Decides the blocks that `near` asks for tile `t`, a step each: what is kept takes none. */
  *prepare(data: FineData, t: TileKey): Generator<void> {
    if (t.level < FINE_STAMPS.minLevel || t.level < data.key.level) return;
    const { blocks } = FINE_STAMPS;
    const { i0, i1, j0, j1 } = this.reached(data, t);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        if (this.kept.get(data.height)?.has(j * blocks + i)) continue;
        for (let q = Math.max(0, j - 1); q <= Math.min(blocks - 1, j + 1); q++)
          for (let p = Math.max(0, i - 1); p <= Math.min(blocks - 1, i + 1); p++) {
            if (this.drafts.get(data.height)?.has(q * blocks + p)) continue;
            this.draft(data, p, q);
            yield;
          }
        this.block(data, i, j);
        yield;
      }
  }

  /** Tile `t` in the data tile's samples, `m` meters each, and the blocks whose stamps can reach it. */
  private reached(data: FineData, t: TileKey) {
    const F = FINE_STAMPS;
    const size = TILE_TEXELS / exact.pow(2, t.level - data.key.level);
    const ox = t.x * size - data.key.x * TILE_TEXELS;
    const oy = t.y * size - data.key.y * TILE_TEXELS;
    const m = this.metric(data);
    const pad = DEFORM.maxMove / m;
    const box = [ox - pad, oy - pad, ox + size + pad, oy + size + pad] as const;
    const far = (F.gully.length.max + 2 * F.gully.half[1] + 70) / m;
    const side = TILE_TEXELS / F.blocks;
    const at = (x: number) => Math.min(F.blocks - 1, Math.max(0, Math.floor(x / side)));
    return {
      box,
      m,
      i0: at(box[0] - far),
      i1: at(box[2] + far),
      j0: at(box[1] - far),
      j1: at(box[3] + far),
    };
  }

  /**
   * What tile `t`'s vertices miss of its stamps, `spacing` m apart, as the selection reads a
   * tile's error (`NodeError`, which it counts by a twentieth): `FINE_STAMPS.seen` times the
   * most (m) a gully or a fan there stands off its full shape, so slopes too smooth to be drawn
   * finely are, where a gully cuts them. 0 above the levels that draw stamps.
   */
  error(
    data: FineData,
    t: TileKey,
    spacing: number,
    scale: { gully: number; fan: number },
  ): number {
    const S = FINE_STAMPS;
    const { gullies, fans } = this.near(data, t, 0);
    let most = 0;
    for (const g of gullies) {
      const drawn =
        resolved(S.gully.resolved, g.half, spacing) *
        (g.half / exact.hypot(g.half, S.gully.carried * spacing));
      most = Math.max(most, scale.gully * g.depth * (1 - drawn));
    }
    // A fan's thickness is about a quarter of its half-width.
    for (const f of fans)
      most = Math.max(
        most,
        scale.fan * 0.25 * f.half * (1 - resolved(S.fan.resolved, f.half, spacing)),
      );
    return S.seen * most;
  }

  /** Every stamp whose head lies in the data tile (tools and tests). */
  all(data: FineData): StampList {
    const gullies: Gully[] = [];
    const fans: Fan[] = [];
    for (let j = 0; j < FINE_STAMPS.blocks; j++)
      for (let i = 0; i < FINE_STAMPS.blocks; i++) {
        const b = this.block(data, i, j);
        gullies.push(...b.gullies);
        fans.push(...b.fans);
      }
    return { gullies, fans };
  }

  /** The meters of a data sample at the tile's middle. */
  private metric(data: FineData): number {
    const f = this.frame(data, 128, 128);
    return Math.min(f.mu, f.mv);
  }

  private block(data: FineData, i: number, j: number): Block {
    let kept = this.kept.get(data.height);
    if (!kept) this.kept.set(data.height, (kept = new Map()));
    const k = j * FINE_STAMPS.blocks + i;
    let b = kept.get(k);
    if (!b) kept.set(k, (b = this.decide(data, i, j)));
    return b;
  }

  private frame(data: FineData, fx: number, fy: number): Frame {
    const n = TILE_TEXELS << data.key.level;
    const face = CUBE_FACES[data.key.face]!;
    const u = (data.key.x * TILE_TEXELS + fx) / n;
    const v = (data.key.y * TILE_TEXELS + fy) / n;
    const wu = exact.tan((Math.PI / 4) * (2 * u - 1));
    const wv = exact.tan((Math.PI / 4) * (2 * v - 1));
    const len = Math.sqrt(1 + wu * wu + wv * wv);
    const d = cubeFaceUvToDirection(data.key.face, u, v);
    const tu = face.uAxis.clone().addScaled(d, -face.uAxis.dot(d));
    const tv = face.vAxis.clone().addScaled(d, -face.vAxis.dot(d));
    const lu = tu.length();
    const lv = tv.length();
    const R = this.world.radius;
    return {
      mu: ((lu / len) * (Math.PI / 2) * (1 + wu * wu) * R) / n,
      mv: ((lv / len) * (Math.PI / 2) * (1 + wv * wv) * R) / n,
      cuv: tu.dot(tv) / (lu * lv),
    };
  }

  /**
   * The stamps whose cells lie in block (bi, bj) of the data tile: its fans, and its gullies clear
   * of every fan they could reach, the blocks' round it included.
   */
  private decide(data: FineData, bi: number, bj: number): Block {
    const { tracer, fans, heads } = this.draft(data, bi, bj);
    const { blocks } = FINE_STAMPS;
    const near = [...fans];
    for (let j = Math.max(0, bj - 1); j <= Math.min(blocks - 1, bj + 1); j++)
      for (let i = Math.max(0, bi - 1); i <= Math.min(blocks - 1, bi + 1); i++)
        if (i !== bi || j !== bj) near.push(...this.draft(data, i, j).fans);
    const gullies: Block['gullies'] = [];
    for (const p of heads) tracer.gully(p.x, p.y, p.h, near, gullies);
    return { gullies, fans };
  }

  /** Block (bi, bj)'s fans and its gullies' heads, kept: its neighbors ask for the fans. */
  private draft(data: FineData, bi: number, bj: number): Draft {
    let kept = this.drafts.get(data.height);
    if (!kept) this.drafts.set(data.height, (kept = new Map()));
    const key = bj * FINE_STAMPS.blocks + bi;
    const known = kept.get(key);
    if (known) return known;
    const F = FINE_STAMPS;
    const cells = F.cells / F.blocks;
    const step = TILE_TEXELS / F.cells;
    const mid = this.frame(data, (bi + 0.5) * cells * step, (bj + 0.5) * cells * step);
    const t = new Tracer(
      this.world,
      data,
      mid,
      (bi + 0.5) * cells * step,
      (bj + 0.5) * cells * step,
    );
    const heads: Draft['heads'] = [];
    const tops: { x: number; y: number; h: number[] }[] = [];
    const [s0, s1, s2, s3, s4, s5] = this.salt as [number, number, number, number, number, number];
    for (let j = bj * cells; j < (bj + 1) * cells; j++)
      for (let i = bi * cells; i < (bi + 1) * cells; i++) {
        const gi = data.key.x * F.cells + i;
        const gj = data.key.y * F.cells + j;
        for (const kind of [0, 1] as const) {
          const a = stampHash(
            (gi + (kind ? s3 : s0)) >>> 0,
            (gj + (kind ? s4 : s1)) >>> 0,
            (Math.imul(data.key.face, 0x9e3779b9) + (kind ? s5 : s2)) >>> 0,
          );
          const b = stampHash(a[0], a[1], (a[2] ^ 0x68e31da4) >>> 0);
          const c = stampHash(b[0], b[1], (b[2] ^ 0x5bd1e995) >>> 0);
          const h = [...b, ...c].map((x) => x / 2 ** 32);
          const x = (i + (a[0] >>> 8) / 2 ** 24) * step;
          const y = (j + (a[1] >>> 8) / 2 ** 24) * step;
          const draw = (a[2] >>> 8) / 2 ** 24;
          if (draw < (kind ? t.fanGate(x, y) : t.gullyGate(x, y))) {
            if (kind) tops.push({ x, y, h });
            else heads.push({ x, y, h, rank: normal(h[1]!, h[2]!) });
          }
        }
      }
    // The largest first: a smaller gully that meets a larger ends in it.
    heads.sort((p, q) => q.rank - p.rank || p.x - q.x);
    const fans: Draft['fans'] = [];
    for (const p of tops) t.fan(p.x, p.y, p.h, fans);
    const draft: Draft = { tracer: t, fans, heads };
    kept.set(key, draft);
    return draft;
  }
}

/** A path down the fall line, a step every `STEP` m: data samples, meters from its start. */
interface Path {
  x: number[];
  y: number[];
  h: number[];
  slope: number[];
}
const STEP = 12;

/** Decides one block's stamps on a data tile. */
class Tracer {
  private readonly rise = { x: 0, y: 0 };
  private readonly g = { x: 0, y: 0, slope: 0 };
  private readonly sites: CalmSite[];
  /** The axes of the block's plane in data samples per meter: a point (p, q) m is x + p/mu …. */
  private readonly inv: number;
  private readonly paths: { x: number[]; y: number[]; h: number[]; gully: Gully }[] = [];
  private readonly feet: [number, number][] = [];

  constructor(
    private readonly world: FineRelief,
    private readonly data: FineData,
    private readonly f: Frame,
    cx: number,
    cy: number,
  ) {
    this.inv = 1 / (1 - f.cuv * f.cuv);
    this.sites = world.sitesNear(this.dir(cx, cy), 2500);
  }

  private dir(x: number, y: number): Vec3d {
    const n = TILE_TEXELS << this.data.key.level;
    return cubeFaceUvToDirection(
      this.data.key.face as CubeFace,
      (this.data.key.x * TILE_TEXELS + x) / n,
      (this.data.key.y * TILE_TEXELS + y) / n,
    );
  }

  /** The unit way up the ground in data samples per meter, and the slope, at a data place. */
  private up(x: number, y: number): { x: number; y: number; slope: number } {
    const { mu, mv, cuv } = this.f;
    dataGradient(this.data, x, y, this.rise);
    const gu = this.rise.x / mu;
    const gv = this.rise.y / mv;
    const a = (gu - cuv * gv) * this.inv;
    const b = (gv - cuv * gu) * this.inv;
    const slope = Math.sqrt(Math.max(0, a * a + b * b + 2 * a * b * cuv));
    const s = 1 / Math.max(1e-6, slope);
    this.g.x = (a * s) / mu;
    this.g.y = (b * s) / mv;
    this.g.slope = slope;
    return this.g;
  }

  /** The meters between two data places of the block. */
  private apart(ax: number, ay: number, bx: number, by: number): number {
    const p = (bx - ax) * this.f.mu;
    const q = (by - ay) * this.f.mv;
    return Math.sqrt(p * p + q * q + 2 * p * q * this.f.cuv);
  }

  private sample(x: number, y: number): number {
    const c = (v: number) => Math.min(TILE_TEXELS, Math.max(0, Math.round(v)));
    return (c(y) + TILE_BORDER) * TILE_STRIDE + c(x) + TILE_BORDER;
  }

  /** Whether the ground is dry land off the rivers' floors, the lakes and the shore. */
  private dry(x: number, y: number): boolean {
    const k = this.sample(x, y);
    const d = this.data;
    if (d.height[k]! < 6 || ((d.material[k]! >>> 8) & 255) > 20) return false;
    return !(d.lake[k]! > NO_LAKE / 2 && d.lake[k]! > d.height[k]! - 4);
  }

  /** Whether the place lies clear of the settlements, their fields and the tunnels' mouths. */
  private clear(x: number, y: number, room: number): boolean {
    if (this.sites.length === 0) return true;
    const p = this.dir(x, y);
    for (const s of this.sites)
      if (s.dir.distanceTo(p) * this.world.radius < Math.max(s.outer, s.fieldOuter) + room)
        return false;
    return true;
  }

  private group(x: number, y: number, shift: number): number {
    const G = FINE_STAMPS.group;
    const p = this.dir(x, y).scale(this.world.radius / G.period);
    return step3(G.from, G.to, this.world.noise.noise(p.x + shift, p.y - 3 * shift, p.z + 31.7));
  }

  gullyGate(x: number, y: number): number {
    const T = FINE_STAMPS.gully;
    const s = this.up(x, y).slope;
    const [a, b, c, d] = T.slope;
    let p = T.density * step3(a, b, s) * (1 - step3(c, d, s));
    if (p <= 0 || !this.dry(x, y)) return 0;
    const g = this.world.groundOf(this.data, this.sample(x, y));
    p *= (1 - g.sand) * g.open * (1 - (1 - T.hard) * g.hard) * (1 - (1 - T.dry) * g.arid);
    return p <= 0 ? 0 : p * this.group(x, y, 11.3);
  }

  fanGate(x: number, y: number): number {
    const T = FINE_STAMPS.fan;
    const p = T.density * step3(T.slope[0], T.slope[1], this.up(x, y).slope);
    if (p <= 0 || !this.dry(x, y)) return 0;
    const g = this.world.groundOf(this.data, this.sample(x, y));
    return p * step3(0.15, 0.5, g.hard) * g.open * (0.35 + 0.65 * this.group(x, y, 47.9));
  }

  /** The path down from (x, y): as far as `most` m, `until` says stop, or the ground is not fit. */
  private down(
    x: number,
    y: number,
    most: number,
    until: (p: Path) => boolean,
    toward?: (x: number, y: number) => { x: number; y: number } | null,
  ): Path {
    const p: Path = { x: [x], y: [y], h: [dataHeight(this.data, x, y)], slope: [] };
    let g = this.up(x, y);
    p.slope.push(g.slope);
    let [ex, ey] = [-g.x, -g.y];
    const edge = 1 + (DEFORM.maxMove + 60) / Math.min(this.f.mu, this.f.mv);
    for (let s = STEP; s <= most; s += STEP) {
      x += ex * STEP;
      y += ey * STEP;
      if (x < edge || y < edge || x > TILE_TEXELS - edge || y > TILE_TEXELS - edge) break;
      if (!this.dry(x, y)) break;
      const h = dataHeight(this.data, x, y);
      g = this.up(x, y);
      p.x.push(x);
      p.y.push(y);
      p.h.push(h);
      p.slope.push(g.slope);
      if (until(p)) break;
      // The way turns after the ground over a few steps, so a kink of the data is no kink here.
      ex = 0.6 * ex - 0.4 * g.x;
      ey = 0.6 * ey - 0.4 * g.y;
      const pull = toward?.(x, y);
      if (pull) {
        ex += pull.x;
        ey += pull.y;
      }
      const l = this.apart(0, 0, ex, ey);
      if (l < 0.2) break;
      ex /= l;
      ey /= l;
    }
    return p;
  }

  /** Whether a data place lies on one of `fans`, or within about `room` m of its edge. */
  private onFan(x: number, y: number, room: number, fans: readonly (Fan & Placed)[]): boolean {
    const pad = room / Math.min(this.f.mu, this.f.mv);
    let p: Vec3d | null = null;
    for (const c of fans) {
      const b = c.box;
      if (x < b[0] - pad || y < b[1] - pad || x > b[2] + pad || y > b[3] + pad) continue;
      p ??= this.dir(x, y);
      const R = this.world.radius;
      const [px, py, pz] = [(p.x - c.at.x) * R, (p.y - c.at.y) * R, (p.z - c.at.z) * R];
      const a = px * c.across.x + py * c.across.y + pz * c.across.z;
      const r = Math.sqrt(px * px + py * py + pz * pz + c.flat * a * a + c.round * c.round);
      if (r >= c.reach + room) continue;
      const e = c.top - c.rest * (r - c.round) - dataHeight(this.data, x, y);
      if (e > FAN_PAINT.edge[0] - c.rest * room) return true;
    }
    return false;
  }

  /** A gully from its head at (x, y), into `out`, or none; it stops short of the fans. */
  gully(
    x: number,
    y: number,
    r: readonly number[],
    fans: readonly (Fan & Placed)[],
    out: (Gully & Placed)[],
  ): void {
    const T = FINE_STAMPS.gully;
    const z = normal(r[1]!, r[2]!);
    let depth = sized(T.depth, 0.75 * z + 0.65 * normal(r[3]!, r[4]!));
    const wide = T.width[0] + (T.width[1] - T.width[0]) * r[5]!;
    const halfOf = (d: number) => Math.min(T.half[1], Math.max(T.half[0], wide * d));
    const most = sized(T.length, z);
    // Where a larger gully already runs, this one ends in it.
    const meets = (px: number, py: number, room: number) =>
      this.paths.find((o) =>
        o.x.some((_, k) => this.apart(px, py, o.x[k]!, o.y[k]!) < o.gully.half * room + 6),
      );
    const room = halfOf(depth) + 8;
    if (meets(x, y, 2.2) || this.onFan(x, y, room, fans)) return;
    let joined: Gully | null = null;
    const p = this.down(
      x,
      y,
      most,
      (q) => {
        const k = q.x.length - 1;
        if (q.slope[k]! < 0.07) return true;
        if (this.onFan(q.x[k]!, q.y[k]!, room, fans)) return true;
        const m = meets(q.x[k]!, q.y[k]!, 0.35);
        joined = m?.gully ?? null;
        return m !== undefined;
      },
      (px, py) => this.drawn(px, py),
    );
    // The chord's frame, and the path as offsets across it while it runs on along it.
    let n = p.x.length;
    if (n < 4) return;
    const at = this.dir(x, y);
    const R = this.world.radius;
    let along = new Vec3d();
    let across = new Vec3d();
    let s: number[] = [];
    let c: number[] = [];
    for (let round = 0; round < 4; round++) {
      const end = this.dir(p.x[n - 1]!, p.y[n - 1]!).sub(at);
      along = end.addScaled(at, -end.dot(at)).normalize();
      across = at.clone().cross(along);
      s = [];
      c = [];
      const v = new Vec3d();
      let ok = n;
      for (let k = 0; k < n; k++) {
        v.copy(this.dir(p.x[k]!, p.y[k]!)).sub(at).scale(R);
        s.push(v.dot(along));
        c.push(v.dot(across));
        if (k > 0 && s[k]! - s[k - 1]! < 0.5 * STEP) {
          ok = k;
          break;
        }
      }
      if (ok === n) break;
      n = ok;
      joined = null;
      if (n < 4 || round === 3) return;
    }
    let length = s[n - 1]!;
    if (length < T.length.min) return;
    const fall = p.h[0]! - p.h[n - 1]!;
    depth = Math.min(depth, T.fall * fall);
    let foot = T.foot * length;
    let taper: number = T.taper;
    const into = joined as Gully | null;
    if (into) {
      depth = Math.min(depth, 0.85 * into.depth);
      length += 0.6 * into.half;
      // Where the larger one itself runs out, this one thins away with it.
      const v = this.dir(p.x[n - 1]!, p.y[n - 1]!)
        .sub(into.at)
        .scale(R);
      const run = (v.dot(into.along) - into.length + into.foot) / into.foot;
      const left = exact.pow(1 - step3(0, 1, run), 2) * into.depth;
      const free = exact.pow(1 - Math.min(1, left / depth), 2);
      foot = Math.min(length, 1.3 * into.half + free * T.foot * length);
      taper = T.taper * free;
    }
    if (depth < 0.8 * T.depth.min) return;
    const half = halfOf(depth);
    if (!this.clear(x, y, half) || !this.clear(p.x[n - 1]!, p.y[n - 1]!, half)) return;
    const mid = n >> 1;
    if (!this.clear(p.x[mid]!, p.y[mid]!, half)) return;
    // The controls: the path at even distances, each strayed a little.
    const span = length / GULLY_SPANS;
    const line = new Float32Array(GULLY_CONTROLS);
    const strays = stampHash((r[1]! * 2 ** 32) >>> 0, (r[2]! * 2 ** 32) >>> 0, 0x2f1b3c4d);
    for (let k = 0; k < GULLY_CONTROLS; k++) {
      const q = Math.min(s[n - 1]!, Math.max(0, (k - 1) * span));
      let i = 0;
      while (i < n - 2 && s[i + 1]! < q) i++;
      const u = (q - s[i]!) / (s[i + 1]! - s[i]!);
      const e = ((strays[k % 3]! >>> (6 * Math.floor(k / 3))) & 63) / 31.5 - 1;
      line[k] =
        c[i]! +
        (c[i + 1]! - c[i]!) * u +
        e * T.meander * span * (into && k > GULLY_CONTROLS - 4 ? 0 : 1);
    }
    const g: Gully & Placed = {
      at,
      along,
      across,
      length,
      depth,
      half,
      head: Math.max(12, 2.6 * depth),
      foot,
      taper,
      line,
      box: this.boxOf(p.x, p.y, n, half + T.meander * span + 0.6 * (into?.half ?? 0) + 8),
    };
    out.push(g);
    this.paths.push({ x: p.x.slice(0, n), y: p.y.slice(0, n), h: p.h.slice(0, n), gully: g });
  }

  /** The pull of the larger gully nearby on a path at (x, y), toward its bed a way downhill. */
  private drawn(x: number, y: number): { x: number; y: number } | null {
    const D = FINE_STAMPS.gully.draw;
    let best = D.reach as number;
    let to: { x: number; y: number } | null = null;
    const h = dataHeight(this.data, x, y);
    for (const o of this.paths)
      for (let k = 0; k < o.x.length; k += 2) {
        const d = this.apart(x, y, o.x[k]!, o.y[k]!);
        // A point of its bed well below this one, so the two meet at a slant.
        if (d < best && o.h[k]! < h - 0.18 * d) {
          best = d;
          to = { x: o.x[k]!, y: o.y[k]! };
        }
      }
    if (!to || best < 1) return null;
    const pull = (D.pull * (1 - 0.6 * (best / D.reach))) / best;
    return { x: (to.x - x) * pull, y: (to.y - y) * pull };
  }

  private boxOf(x: number[], y: number[], n: number, room: number): Placed['box'] {
    const k = Math.min(this.f.mu, this.f.mv) * Math.sqrt(1 - this.f.cuv * this.f.cuv);
    const xs = x.slice(0, n);
    const ys = y.slice(0, n);
    const r = room / k;
    return [Math.min(...xs) - r, Math.min(...ys) - r, Math.max(...xs) + r, Math.max(...ys) + r];
  }

  /** Whether a fan drawn `want` m thick lies on its ground all round, and has run out by its reach. */
  private lies(g: Fan, along: Readonly<Vec3d>, want: number): boolean {
    const n = TILE_TEXELS << this.data.key.level;
    const p = new Vec3d();
    for (let q = 0; q < 16; q++) {
      const [c, s] = [exact.cos((q * Math.PI) / 8), exact.sin((q * Math.PI) / 8)];
      const wide = Math.sqrt(1 + g.flat * s * s);
      for (let m = 20; m * wide < g.reach; m += 20) {
        p.copy(g.at)
          .addScaled(along as Vec3d, (m * c) / this.world.radius)
          .addScaled(g.across, (m * s) / this.world.radius);
        const uv = directionToCubeFace(p.normalize());
        const h = dataHeight(
          this.data,
          uv.u * n - this.data.key.x * TILE_TEXELS,
          uv.v * n - this.data.key.y * TILE_TEXELS,
        );
        const e = g.top - g.rest * m * wide - h;
        if (e > (m * wide > 0.75 * g.reach ? 0.6 : 1.7) * want) return false;
      }
    }
    return true;
  }

  /** A fan under the face at (x, y), into `out`, or none. */
  fan(x: number, y: number, r: readonly number[], out: (Fan & Placed)[]): void {
    const T = FINE_STAMPS.fan;
    const rest = T.rest[0] + (T.rest[1] - T.rest[0]) * r[0]!;
    // The foot of the face: where the ground lies flatter than the rubble rests, and the toe's
    // ground beyond it.
    let foot = -1;
    const p = this.down(x, y, T.face + T.reach, (q) => {
      const k = q.x.length - 1;
      if (foot < 0) {
        if (q.slope[k]! < rest - 0.05) foot = k;
        return foot < 0 && k * STEP > T.face;
      }
      return (k - foot) * STEP > 180;
    });
    if (foot < 2 || p.x.length - foot < 5) return;
    if (
      this.feet.some(
        (f) => this.apart(f[0], f[1], p.x[foot]!, p.y[foot]!) < 28 + 130 * r[5]! * r[5]!,
      )
    )
      return;
    // The top climbs the face until the rubble lies as thick as drawn.
    let want = sized(T.thick, normal(r[1]!, r[2]!));
    const reach = (i: number, j: number) => this.apart(p.x[i]!, p.y[i]!, p.x[j]!, p.y[j]!);
    for (let tries = 0; tries < 3; tries++, want *= 0.62) {
      if (want < T.thick.min) return;
      for (let i = foot - 1; i >= 0; i--) {
        let thick = 0;
        let at = i;
        for (let j = i + 1; j < p.x.length; j++) {
          const e = p.h[i]! - rest * reach(i, j) - p.h[j]!;
          if (e > thick) {
            thick = e;
            at = j;
          }
        }
        if (thick < want) continue;
        const top = p.h[i]! - (thick - want);
        let toe = at;
        while (toe < p.x.length && top - rest * reach(i, toe) > p.h[toe]!) toe++;
        if (toe >= p.x.length) break;
        const far = 1.3 * reach(i, toe) + 10;
        if (far > T.reach) break;
        if (!this.clear(p.x[i]!, p.y[i]!, far) || !this.clear(p.x[toe]!, p.y[toe]!, 20)) return;
        const at0 = this.dir(p.x[i]!, p.y[i]!);
        const end = this.dir(p.x[toe]!, p.y[toe]!).sub(at0);
        const along = end.addScaled(at0, -end.dot(at0)).normalize();
        const flat = T.flat[0] + (T.flat[1] - T.flat[0]) * r[4]!;
        const room =
          far /
          (Math.sqrt(1 + Math.min(0, flat)) *
            Math.min(this.f.mu, this.f.mv) *
            Math.sqrt(1 - this.f.cuv * this.f.cuv));
        const [bx, by] = [p.x[i]!, p.y[i]!];
        const edge = 1 + DEFORM.maxMove / Math.min(this.f.mu, this.f.mv);
        if (
          bx - room < edge ||
          by - room < edge ||
          bx + room > TILE_TEXELS - edge ||
          by + room > TILE_TEXELS - edge
        )
          return;
        const g: Fan & Placed = {
          at: at0,
          across: at0.clone().cross(along),
          top,
          rest,
          round: 5 + 7 * r[3]!,
          reach: far,
          flat,
          half: Math.min(0.4 * far, Math.sqrt((2 * reach(i, at) * want) / rest)),
          rock: this.world.rockOf(this.data.strata?.[this.sample(bx, by)] ?? 0),
          box: [bx - room, by - room, bx + room, by + room],
        };
        // Beside a spur or over a drop the cone would stand far off the ground: a smaller one.
        if (!this.lies(g, along, want)) break;
        this.feet.push([p.x[foot]!, p.y[foot]!]);
        out.push(g);
        return;
      }
    }
  }
}

const D3: [number, number] = [0, 0];
const YOUNG = FINE_STAMPS.gully.young;

/** The share of a form of half-width `half` that vertices `spacing` m apart draw. */
const resolved = (at: readonly [number, number], half: number, spacing: number) =>
  step3(at[0], at[1], half / spacing);

/**
 * The stamps' height at unit direction `dir` for vertices `spacing` m apart, over the data's
 * height `h0` with the 3D gradient `G` there (m per m); the scales multiply the gullies' depth
 * and the fans' thickness. The CPU twin of `fineStamps` in WGSL.
 */
export function stampsAt(
  list: StampList,
  dir: Readonly<Vec3d>,
  R: number,
  h0: number,
  G: Readonly<Vec3d>,
  spacing: number,
  scale: { gully: number; fan: number },
  out: StampSample,
): StampSample {
  out.h = 0;
  out.g.set(0, 0, 0);
  out.dug = out.laid = out.hollow = out.fan = out.rock = 0;
  const wide2 = exact.pow(FINE_STAMPS.gully.carried * spacing, 2);
  const blend = FINE_STAMPS.fan.blend[0] + FINE_STAMPS.fan.blend[1] * spacing;
  const lip2 = FINE_STAMPS.gully.lip * FINE_STAMPS.gully.lip;
  let s4 = 0;
  let n4 = 0;
  let gx = 0;
  let gy = 0;
  let gz = 0;
  for (const c of list.gullies) {
    const px = (dir.x - c.at.x) * R;
    const py = (dir.y - c.at.y) * R;
    const pz = (dir.z - c.at.z) * R;
    const s = px * c.along.x + py * c.along.y + pz * c.along.z;
    if (s <= 0 || s >= c.length) continue;
    const y = px * c.across.x + py * c.across.y + pz * c.across.z;
    // The middle line.
    const q = (s / c.length) * GULLY_SPANS;
    const i = Math.min(GULLY_SPANS - 1, Math.floor(q));
    const t = q - i;
    const u = 1 - t;
    const [a0, a1, a2, a3] = [c.line[i]!, c.line[i + 1]!, c.line[i + 2]!, c.line[i + 3]!];
    const m =
      (u * u * u * a0 +
        (3 * t * t * t - 6 * t * t + 4) * a1 +
        (3 * u * u * u - 6 * u * u + 4) * a2 +
        t * t * t * a3) /
      6;
    const dm =
      ((-u * u * a0 + (3 * t * t - 4 * t) * a1 + (4 * u - 3 * u * u) * a2 + t * t * a3) / 2) *
      (GULLY_SPANS / c.length);
    const k = 1 / Math.sqrt(1 + dm * dm);
    // Its width: it opens from the head and thins along the foot; the depth runs out there.
    step3d(c.length - c.foot, c.length, s, D3);
    const e1 = (1 - D3[0]) * (1 - D3[0]);
    const d1 = -2 * (1 - D3[0]) * D3[1];
    const thin = 1 - c.taper * D3[0];
    const dthin = -c.taper * D3[1];
    step3d(0, 0.5 * c.length, s, D3);
    const open = YOUNG + (1 - YOUNG) * D3[0];
    const grow = open * thin;
    const dgrow = (1 - YOUNG) * D3[1] * thin + open * dthin;
    const w0 = c.half * grow;
    const w = Math.sqrt(w0 * w0 + wide2);
    const x = ((y - m) * k) / w;
    const f = 1 - x * x;
    const fh = 1 - exact.pow((y - m) * k, 2) / (w0 * w0 + lip2);
    if (f <= 0 && fh <= 0) continue;
    step3d(0, c.head, s, D3);
    const [e0, d0] = D3;
    if (fh > 0) n4 += exact.pow(scale.gully * c.depth * e0 * e1 * grow * fh * fh, 4);
    if (f <= 0) continue;
    const amp = resolved(FINE_STAMPS.gully.resolved, c.half, spacing) * scale.gully * c.depth;
    const less = w0 / w;
    const deep = amp * e0 * e1 * grow * less;
    const d = deep * f * f;
    if (d <= 0) continue;
    const dw0 = c.half * dgrow;
    const ddeep =
      amp *
      ((d0 * e1 * grow + e0 * d1 * grow + e0 * e1 * dgrow) * less +
        (e0 * e1 * grow * dw0 * wide2) / (w * w * w));
    const side = (-4 * deep * f * x * k) / w;
    const run = ddeep * f * f - side * dm + (4 * deep * f * x * x * dw0 * less) / w;
    const d3 = d * d * d;
    s4 += d3 * d;
    gx += d3 * (run * c.along.x + side * c.across.x);
    gy += d3 * (run * c.along.y + side * c.across.y);
    gz += d3 * (run * c.along.z + side * c.across.z);
  }
  if (s4 > 1e-20) {
    const d = Math.sqrt(Math.sqrt(s4));
    const k = 1 / (d * d * d);
    out.dug = d;
    out.h -= d;
    out.g.set(-gx * k, -gy * k, -gz * k);
  }
  out.hollow = Math.sqrt(Math.sqrt(n4));
  s4 = gx = gy = gz = 0;
  let clear = 1;
  let most = 0;
  for (const c of list.fans) {
    const px = (dir.x - c.at.x) * R;
    const py = (dir.y - c.at.y) * R;
    const pz = (dir.z - c.at.z) * R;
    const y = px * c.across.x + py * c.across.y + pz * c.across.z;
    const r = Math.sqrt(px * px + py * py + pz * pz + c.flat * y * y + c.round * c.round);
    if (r >= c.reach) continue;
    const e = c.top - c.rest * (r - c.round) - h0;
    if (e <= -blend && e <= FAN_PAINT.edge[0]) continue;
    step3d(0.75 * c.reach, c.reach, r, D3);
    const share = step3(FAN_PAINT.edge[0], FAN_PAINT.edge[1], e) * (1 - exact.pow(D3[0], 4));
    clear *= 1 - share;
    if (share > most) {
      most = share;
      out.rock = c.rock;
    }
    if (e <= -blend) continue;
    const near = e < blend;
    const lay = near ? ((e + blend) * (e + blend)) / (4 * blend) : e;
    const dlay = near ? (e + blend) / (2 * blend) : 1;
    const amp = resolved(FINE_STAMPS.fan.resolved, c.half, spacing) * scale.fan;
    const win = amp * (1 - D3[0]);
    const d = lay * win;
    if (d <= 0) continue;
    const dr = (-c.rest * dlay * win - lay * amp * D3[1]) / r;
    const d3 = d * d * d;
    const fy = c.flat * y;
    s4 += d3 * d;
    gx += d3 * (dr * (px + fy * c.across.x) - dlay * win * G.x);
    gy += d3 * (dr * (py + fy * c.across.y) - dlay * win * G.y);
    gz += d3 * (dr * (pz + fy * c.across.z) - dlay * win * G.z);
  }
  out.fan = (1 - clear) * Math.min(1, scale.fan);
  if (s4 > 1e-20) {
    const d = Math.sqrt(Math.sqrt(s4));
    const k = 1 / (d * d * d);
    out.laid = d;
    out.h += d;
    out.g.x += gx * k;
    out.g.y += gy * k;
    out.g.z += gz * k;
  }
  return out;
}

/** What rubble or a gully `moved` m thick or deep leaves of the band's own shapes. */
export const bandUnder = (moved: number) =>
  1 - (1 - STAMP_COVER.left) * step3(0, STAMP_COVER.depth, moved);

/**
 * The stamps' block of a detail job (`H_STAMPS`): per anchor the first word and the count of its
 * gullies and of its fans, then the records with their places relative to it, as `fineStamps`
 * reads them; `base` is the block's first word in the job. Null where there is none.
 */
export function packStamps(
  list: StampList,
  anchors: readonly { dir: Vec3d }[],
  R: number,
  base: number,
): Uint32Array | null {
  const { gullies, fans } = list;
  if (gullies.length + fans.length === 0) return null;
  const each = gullies.length * GULLY_WORDS + fans.length * FAN_WORDS;
  const words = new Uint32Array(anchors.length * (STAMP_ANCHOR_WORDS + each));
  const fl = new Float32Array(words.buffer);
  let at = anchors.length * STAMP_ANCHOR_WORDS;
  const v = new Vec3d();
  anchors.forEach((a, k) => {
    words.set(
      [base + at, gullies.length, base + at + gullies.length * GULLY_WORDS, fans.length],
      k * STAMP_ANCHOR_WORDS,
    );
    for (const g of gullies) {
      v.copy(g.at).sub(a.dir).scale(R);
      fl.set([v.x, v.y, v.z, g.along.x, g.along.y, g.along.z], at);
      fl.set(
        [g.across.x, g.across.y, g.across.z, g.length, g.depth, g.half, g.head, g.foot, g.taper],
        at + 6,
      );
      fl.set(g.line, at + 15);
      at += GULLY_WORDS;
    }
    for (const g of fans) {
      v.copy(g.at).sub(a.dir).scale(R);
      fl.set([v.x, v.y, v.z, g.across.x, g.across.y, g.across.z], at);
      fl.set([g.top, g.rest, g.round, g.reach, g.flat, g.half], at + 6);
      words[at + 12] = g.rock;
      at += FAN_WORDS;
    }
  });
  return words;
}

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));

/** The stamps in WGSL, the twin of `stampsAt` for a vertex and its parent at once. */
export function fineStampsWgsl(scale: { gully: number; fan: number }): string {
  const S = FINE_STAMPS;
  return /* wgsl */ `
fn sStep(a: f32, b: f32, x: f32) -> vec2f {
  let t = clamp((x - a) / (b - a), 0.0, 1.0);
  return vec2f(t * t * (3.0 - 2.0 * t), 6.0 * t * (1.0 - t) / (b - a));
}
fn sDrawn(half: f32, spacing: vec2f, a: f32, b: f32) -> vec2f {
  let t = clamp((half / spacing - a) / (b - a), vec2f(0.0), vec2f(1.0));
  return t * t * (3.0 - 2.0 * t);
}
fn sVec(o: u32) -> vec3f { return vec3f(jf(o), jf(o + 1u), jf(o + 2u)); }
// The 4-norm's height and gradient of a sum (d³·∇d, d⁴).
fn sNorm(s: vec4f) -> vec4f {
  if (s.w <= 1e-20) { return vec4f(0.0); }
  let d = sqrt(sqrt(s.w));
  return vec4f(s.xyz / (d * d * d), d);
}
fn sAdd(s: ptr<function, vec4f>, d: f32, g: vec3f) {
  let d3 = d * d * d;
  *s += vec4f(d3 * g, d3 * d);
}
/** The stamps' heights and gradients for the vertex and its parent: the gullies' and the fans'. */
struct Stamps { dug: vec4f, laid: vec4f, dugPar: vec4f, laidPar: vec4f, hollow: f32, fan: f32, rock: u32 }
fn fineStamps(p: vec3f, h0: f32, G: vec3f, spacing: vec2f, parent: f32, sa: u32) -> Stamps {
  // How far the vertices' spacing widens a gully (squared), and rounds a fan's foot.
  let wide = ${f(S.gully.carried)} * spacing;
  let wide2 = wide * wide;
  let blend = ${f(S.fan.blend[0])} + ${f(S.fan.blend[1])} * spacing;
  var hollow = 0.0;
  var dug = vec4f(0.0);
  var dugPar = vec4f(0.0);
  for (var k = 0u; k < job[sa + 1u]; k++) {
    let o = job[sa] + k * ${GULLY_WORDS}u;
    let v = p - sVec(o);
    let along = sVec(o + 3u);
    let s = dot(v, along);
    let len = jf(o + 9u);
    if (s <= 0.0 || s >= len) { continue; }
    let across = sVec(o + 6u);
    let q = s / len * ${f(GULLY_SPANS)};
    let i = min(${GULLY_SPANS - 1}u, u32(q));
    let t = q - f32(i);
    let u = 1.0 - t;
    let c = vec4f(jf(o + 15u + i), jf(o + 16u + i), jf(o + 17u + i), jf(o + 18u + i));
    let m = dot(c, vec4f(u * u * u, 3.0 * t * t * t - 6.0 * t * t + 4.0, 3.0 * u * u * u - 6.0 * u * u + 4.0, t * t * t)) / 6.0;
    let dm = dot(c, vec4f(-u * u, 3.0 * t * t - 4.0 * t, 4.0 * u - 3.0 * u * u, t * t)) * 0.5 * (${f(GULLY_SPANS)} / len);
    let kk = 1.0 / sqrt(1.0 + dm * dm);
    let gr = sStep(0.0, 0.5 * len, s);
    let open = ${f(YOUNG)} + ${f(1 - YOUNG)} * gr.x;
    let ft = sStep(len - jf(o + 13u), len, s);
    let e1 = (1.0 - ft.x) * (1.0 - ft.x);
    let d1 = -2.0 * (1.0 - ft.x) * ft.y;
    let taper = jf(o + 14u);
    let thin = 1.0 - taper * ft.x;
    let grow = open * thin;
    let dgrow = ${f(1 - YOUNG)} * gr.y * thin - open * taper * ft.y;
    let half = jf(o + 11u);
    let w0 = half * grow;
    let w = sqrt(w0 * w0 + wide2);
    let off = (dot(v, across) - m) * kk;
    let x = off / w;
    let ff = max(vec2f(0.0), 1.0 - x * x);
    let fh = max(0.0, 1.0 - off * off / (w0 * w0 + ${f(S.gully.lip * S.gully.lip)}));
    if (ff.x <= 0.0 && ff.y <= 0.0 && fh <= 0.0) { continue; }
    let e0 = sStep(0.0, jf(o + 12u), s);
    let dh = ${f(scale.gully)} * jf(o + 10u) * e0.x * e1 * grow * fh * fh;
    hollow += dh * dh * dh * dh;
    let amp = sDrawn(half, spacing, ${f(S.gully.resolved[0])}, ${f(S.gully.resolved[1])}) * vec2f(1.0, parent) * (${f(scale.gully)} * jf(o + 10u));
    let less = w0 / w;
    let deep = amp * (e0.x * e1 * grow) * less;
    let d = deep * ff * ff;
    if (d.x <= 0.0 && d.y <= 0.0) { continue; }
    let dw0 = half * dgrow;
    let ddeep = amp * ((e0.y * e1 * grow + e0.x * d1 * grow + e0.x * e1 * dgrow) * less + e0.x * e1 * grow * dw0 * wide2 / (w * w * w));
    let side = -4.0 * deep * ff * x * kk / w;
    let run = ddeep * ff * ff - side * dm + 4.0 * deep * ff * x * x * dw0 * less / w;
    if (d.x > 0.0) { sAdd(&dug, d.x, run.x * along + side.x * across); }
    if (d.y > 0.0) { sAdd(&dugPar, d.y, run.y * along + side.y * across); }
  }
  var laid = vec4f(0.0);
  var laidPar = vec4f(0.0);
  var clear = 1.0;
  var most = 0.0;
  var rock = 0u;
  for (var k = 0u; k < job[sa + 3u]; k++) {
    let o = job[sa + 2u] + k * ${FAN_WORDS}u;
    let v = p - sVec(o);
    let across = sVec(o + 3u);
    let y = dot(v, across);
    let round = jf(o + 8u);
    let flat = jf(o + 10u);
    let r = sqrt(dot(v, v) + flat * y * y + round * round);
    let reach = jf(o + 9u);
    if (r >= reach) { continue; }
    let rest = jf(o + 7u);
    let e = jf(o + 6u) - rest * (r - round) - h0;
    if (e <= -blend.x && e <= -blend.y && e <= ${f(FAN_PAINT.edge[0])}) { continue; }
    let foot = max(vec2f(0.0), e + blend);
    let near = vec2f(e) < blend;
    let lay = select(vec2f(e), foot * foot / (4.0 * blend), near);
    let dlay = select(vec2f(1.0), foot / (2.0 * blend), near);
    let st = sStep(0.75 * reach, reach, r);
    let share = sStep(${f(FAN_PAINT.edge[0])}, ${f(FAN_PAINT.edge[1])}, e).x * (1.0 - st.x * st.x * st.x * st.x);
    clear *= 1.0 - share;
    if (share > most) { most = share; rock = job[o + 12u]; }
    let on = sDrawn(jf(o + 11u), spacing, ${f(S.fan.resolved[0])}, ${f(S.fan.resolved[1])}) * vec2f(1.0, parent) * ${f(scale.fan)};
    let win = on * (1.0 - st.x);
    let d = lay * win;
    let dr = (-rest * dlay * win - lay * on * st.y) / r;
    let lean = v + flat * y * across;
    if (d.x > 0.0) { sAdd(&laid, d.x, dr.x * lean - dlay.x * win.x * G); }
    if (d.y > 0.0) { sAdd(&laidPar, d.y, dr.y * lean - dlay.y * win.y * G); }
  }
  return Stamps(sNorm(dug), sNorm(laid), sNorm(dugPar), sNorm(laidPar), sqrt(sqrt(hollow)), (1.0 - clear) * ${f(Math.min(1, scale.fan))}, rock);
}
fn bandUnder(moved: f32) -> f32 { return 1.0 - ${f(1 - STAMP_COVER.left)} * sStep(0.0, ${f(STAMP_COVER.depth)}, moved).x; }
`;
}
