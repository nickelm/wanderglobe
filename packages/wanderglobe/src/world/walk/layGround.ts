/**
 * The ground as a trail's search reads it (WP-2.124): the nodes of an 8 m lattice in the plane of
 * the pair, each read once, and the straight way between two places, read every 2 m. The search's
 * moves are up to 29 m long and jump what stands between two nodes, so only the read of the way
 * says that a trail can go there; every line that leaves the search has passed it.
 */
import * as exact from '../../core/exact';
import type { Noise3 } from '../../core/noise';
import { DEG } from '../../core/units';
import { Vec3d } from '../../core/vec3d';
import type { SettlementFrame } from '../settlements/frame';
import type { WalkLimits } from './field';
import { newWalkSample, sampleWalk } from './fill';
import type { WalkGround } from './fill';
import { DiscIndex, planeDistance, RailIndex } from './layNear';

/**
 * The limits a trail to a peak is laid under: a walker's of the engine's own size, on foot. A game
 * whose walkers climb less may not get up every trail.
 */
export const PATH_LIMITS: Readonly<WalkLimits> = {
  climb: exact.tan(40 * DEG),
  stand: exact.tan(46 * DEG),
  wade: 1.1,
  footprint: 0.5,
};

export const LAY = {
  /** Spacing of the guide's nodes, half the width of the corridor round it and of the lattice (m). */
  guide: 32,
  corridor: 112,
  lattice: 8,
  /** A piece's length, and how far past its end the guide still leads it (m). */
  piece: 1200,
  overlap: 200,
  /** A goat path's grade; steeper moves are dear, and over `scramble` there are none. */
  grade: 0.45,
  scramble: 0.7,
  /** The shares of the stand and climb limits that a node, and a way read, may take. */
  nodeStand: 0.96,
  stand: 0.99,
  climb: 0.98,
  /** A way is read every so many meters, and closed about a place that fails (m). */
  probe: 2,
  /**
   * Where the ground is steeper than this share of the climb limit, or rises by more between two
   * places read, the heights between are read, `steps` to each stride that a body looks ahead (m).
   */
  look: 0.2,
  stride: 0.6,
  steps: 2,
  disc: 3,
  /** The most searches of one piece, and the most guides. */
  fixes: 24,
  tries: 6,
  /** How much of a way found elsewhere is laid anew to either side of a place that fails (m). */
  mend: [120, 480],
  /** What a guide's node costs more where a piece failed, and how far past the place (m). */
  dear: 40,
  ahead: 72,
  /** The end is the highest place to stand this near the peak, the start the nearest (m). */
  endWithin: 60,
  startWithin: 48,
  /** How far a trail keeps from a tunnel's mouth (m). */
  mouthOff: 25,
} as const;

/** Soil steeper than this is crossed by a goat path. */
const SOFT = exact.tan(30 * DEG);

/** What a way may ask of the ground: rise over run at a place and along the way. */
export interface PassLimits {
  stand: number;
  climb: number;
}
/** What the search holds itself to, and what a laid line is checked against. */
export const PASS: Readonly<PassLimits> = {
  stand: LAY.stand * PATH_LIMITS.stand,
  climb: LAY.climb * PATH_LIMITS.climb,
};

/** Why a place fails: too steep to stand on, a rise too steep, deep water, a mouth, no ground. */
export type TrailBlock = 'stand' | 'climb' | 'water' | 'mouth' | 'unknown';

/** A place in the plane where a way fails. */
export interface BadPlace {
  x: number;
  y: number;
  why: TrailBlock;
  /** The slope, the grade or the depth there. */
  value: number;
}

/** A lattice node as one number; the lattice reaches 32 km from the middle. */
const WIDE = 8192;
const MID = WIDE / 2;
export const nodeId = (i: number, j: number): number => (j + MID) * WIDE + i + MID;
export const nodeI = (id: number): number => (id % WIDE) - MID;
export const nodeJ = (id: number): number => Math.floor(id / WIDE) - MID;
/** The lattice node nearest a place (m). */
export const nodeAt = (x: number, y: number): number =>
  nodeId(Math.round(x / LAY.lattice), Math.round(y / LAY.lattice));

export const NODE = { unread: 0, open: 1, shut: 2 } as const;
const PAGE = 64;
/** Nodes are kept in pages made as they are touched. */
export interface NodePage {
  state: Uint8Array;
  height: Float64Array;
  slope: Float32Array;
  /** What a meter costs here. */
  cost: Float32Array;
}

export class LayGround {
  /** Places read, and what is closed about those that failed. */
  reads = 0;
  readonly discs = new DiscIndex(LAY.lattice);
  /** The places kept off, and the lines laid before. */
  readonly shut: DiscIndex;
  readonly rails: RailIndex;
  private readonly pages = new Map<number, NodePage>();
  private lastKey = -1;
  private lastPage: NodePage | null = null;
  private readonly d = new Vec3d();
  private readonly p: [number, number, number] = [0, 0, 0];
  private readonly s = newWalkSample();
  /** The place read last: a way begins where the one before it ended. */
  private atX = NaN;
  private atY = NaN;

  constructor(
    readonly ground: WalkGround,
    readonly frame: SettlementFrame,
    readonly noise: Noise3,
    o: { rails?: Float32Array; shut?: Float32Array } = {},
  ) {
    this.rails = new RailIndex(o.rails ?? new Float32Array(0));
    this.shut = new DiscIndex(4 * LAY.lattice);
    const shut = o.shut ?? new Float32Array(0);
    for (let k = 0; k + 2 < shut.length; k += 3)
      this.shut.add(shut[k]!, shut[k + 1]!, shut[k + 2]!);
  }

  direction(x: number, y: number): Vec3d {
    this.frame.toSphere(x, y, this.p);
    return this.d.set(this.p[0], this.p[1], this.p[2]);
  }

  /** The drawn ground at a place, NaN where it is not known. */
  height(x: number, y: number): number {
    if (x === this.atX && y === this.atY) return this.s.height;
    return this.ground.height(this.direction(x, y)) ?? NaN;
  }

  private sample(x: number, y: number) {
    if (x !== this.atX || y !== this.atY) {
      this.reads++;
      const { frame, ground } = this;
      sampleWalk(ground, this.direction(x, y), frame.radius, PATH_LIMITS.footprint, this.s);
      this.atX = x;
      this.atY = y;
    }
    return this.s;
  }

  /** The page of a node; `slotOf` its place there. The node is read. */
  page(id: number): NodePage {
    const i = id % WIDE;
    const j = (id - i) / WIDE;
    const key = (j >> 6) * WIDE + (i >> 6);
    let page = this.lastPage;
    if (key !== this.lastKey || !page) {
      page = this.pages.get(key) ?? null;
      if (!page) {
        page = {
          state: new Uint8Array(PAGE * PAGE),
          height: new Float64Array(PAGE * PAGE),
          slope: new Float32Array(PAGE * PAGE),
          cost: new Float32Array(PAGE * PAGE),
        };
        this.pages.set(key, page);
      }
      this.lastKey = key;
      this.lastPage = page;
    }
    const at = slotOf(id);
    if (page.state[at] === NODE.unread) this.readNode(page, at, i - MID, j - MID);
    return page;
  }

  private readNode(page: NodePage, at: number, i: number, j: number): void {
    const x = i * LAY.lattice;
    const y = j * LAY.lattice;
    const s = this.sample(x, y);
    page.height[at] = s.height;
    page.slope[at] = s.slope;
    const open =
      s.slope <= LAY.nodeStand * PATH_LIMITS.stand &&
      s.depth <= PATH_LIMITS.wade &&
      !this.shut.hits(x, y, x, y);
    page.state[at] = open ? NODE.open : NODE.shut;
    if (Number.isNaN(s.slope)) page.slope[at] = Infinity;
    const wander = 0.35 * (this.noise.noise(x / 140, y / 140, 5) + 1);
    const share = this.ground.blocked?.(this.direction(x, y)) ?? 0;
    const cost = 1 + 3 * Math.max(0, Math.min(2, page.slope[at]!) - 0.55) + wander;
    page.cost[at] = cost * (1 + 3 * share) * (this.rails.near(x, y) ? 0.7 : 1);
  }

  /** Whether a node can be stood on. */
  open(id: number): boolean {
    return this.page(id).state[slotOf(id)] === NODE.open;
  }
  nodeHeight(id: number): number {
    return this.page(id).height[slotOf(id)]!;
  }
  nodeSlope(id: number): number {
    return this.page(id).slope[slotOf(id)]!;
  }

  /** Whether a footpath wears in here: soil that is not steep. */
  soft(x: number, y: number): boolean {
    if (!(this.sample(x, y).slope <= SOFT)) return false;
    return this.ground.soil?.(this.direction(x, y)) ?? true;
  }

  /** The place itself: what is wrong with standing there, null for nothing. */
  place(x: number, y: number, limits: PassLimits): BadPlace | null {
    const s = this.sample(x, y);
    if (Number.isNaN(s.slope)) return { x, y, why: 'unknown', value: NaN };
    if (s.slope > limits.stand) return { x, y, why: 'stand', value: s.slope };
    if (s.depth > PATH_LIMITS.wade) return { x, y, why: 'water', value: s.depth };
    if (this.shut.hits(x, y, x, y)) return { x, y, why: 'mouth', value: 0 };
    return null;
  }

  /**
   * Reads the straight way from a to b every `LAY.probe` m, b with it, a not judged, and on
   * steep ground the heights between. Whether all of it passes; the places that fail are added to
   * `bad`, where given, and without it the read ends at the first.
   */
  passes(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    limits: PassLimits,
    bad?: BadPlace[],
  ): boolean {
    const length = planeDistance(ax, ay, bx, by);
    if (length === 0) return true;
    // The lattice's lengths are multiples of the spacing, and the stored form is off by millimeters:
    // both are read at the same places.
    const n = Math.max(1, Math.ceil(length / LAY.probe - 0.01));
    const run = length / n;
    // The place it begins at is read too, but only for what lies past it: the answer for a way
    // must not hang on what was read before.
    let { height: z, slope: before } = this.sample(ax, ay);
    let good = true;
    for (let k = 1; k <= n; k++) {
      const x = k === n ? bx : ax + ((bx - ax) * k) / n;
      const y = k === n ? by : ay + ((by - ay) * k) / n;
      let fails = this.place(x, y, limits);
      const { height: h, slope } = this.s;
      const [px, py] = [x - (bx - ax) / n, y - (by - ay) / n];
      let grade = Math.abs(h - z) / run;
      if (!fails && Math.max(grade, slope, before) > LAY.look * limits.climb)
        grade = Math.max(grade, this.steepest(px, py, z, x, y, h, run));
      // Between the two places.
      if (!fails && grade > limits.climb)
        fails = { x: (x + px) / 2, y: (y + py) / 2, why: 'climb', value: grade };
      before = slope;
      z = h;
      if (!fails) continue;
      good = false;
      if (!bad) return false;
      bad.push(fails);
    }
    return good;
  }

  /** The steepest grade over a stride between two places near each other, whose heights are known. */
  private steepest(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    run: number,
  ): number {
    const n = Math.max(LAY.steps, Math.round((run / LAY.stride) * LAY.steps));
    const heights = [az];
    let most = 0;
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      const h =
        k === n
          ? bz
          : (this.ground.height(this.direction(ax + (bx - ax) * t, ay + (by - ay) * t)) ??
            Infinity);
      heights.push(h);
      if (k >= LAY.steps) most = Math.max(most, Math.abs(h - heights[k - LAY.steps]!));
    }
    return (most * n) / (run * LAY.steps);
  }
}

/** A node's place in its page. */
export const slotOf = (id: number): number =>
  (Math.floor(id / WIDE) & (PAGE - 1)) * PAGE + ((id % WIDE) & (PAGE - 1));
