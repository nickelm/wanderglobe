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
import type { PlaneGround } from './planeGround';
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
  guide: 16,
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
  /**
   * A way is read every so many meters, a finished line closer, and a way is closed about a place
   * that fails (m).
   */
  probe: 2,
  check: 1,
  /**
   * Where the ground is steeper than this share of the climb limit, or rises by more between two
   * places read, and by water, the heights between are read, `steps` to each stride
   * that a body looks ahead (m).
   */
  look: 0.2,
  stride: 0.6,
  steps: 2,
  stepsWet: 4,
  disc: 3,
  /** The most searches of one piece, and the most guides. */
  fixes: 24,
  tries: 6,
  /** How often a way is sought again about the places where its finished line fails. */
  again: 3,
  /** How much of a way found elsewhere is laid anew to either side of a place that fails (m). */
  mend: [120, 480],
  /**
   * The most places over the limits that a trail to a top may have, by the way's read every `probe`
   * m; its line lists them by the closer one.
   */
  rough: 16,
  /** What a guide's node costs more where a piece failed, and how far past the place (m). */
  dear: 40,
  ahead: 72,
  /** The end is the highest place to stand this near the peak, the start the nearest (m). */
  endWithin: 60,
  startWithin: 48,
  /**
   * A trail that ends at most this far under the highest ground near the peak is at its top; at a
   * shoulder where it ends at most so far under it and so near (m).
   */
  top: 5,
  shoulder: 100,
  shoulderWithin: 1000,
  /** How far a trail keeps from a tunnel's mouth (m). */
  mouthOff: 25,
} as const;

/** Soil steeper than this is crossed by a goat path. */
const SOFT = exact.tan(30 * DEG);

/** What a way may ask of the ground: rise over run at a place and along the way, and depth (m). */
export type PassLimits = Pick<WalkLimits, 'stand' | 'climb' | 'wade'>;
/** What the search holds itself to, and what a laid line is checked against. */
export const PASS: Readonly<PassLimits> = {
  stand: LAY.stand * PATH_LIMITS.stand,
  climb: LAY.climb * PATH_LIMITS.climb,
  wade: PATH_LIMITS.wade,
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
  /** The steepest rise over a stride on the way to it (rise over run), whatever it fails by. */
  climb: number;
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
  calm: Uint8Array;
}

export class LayGround {
  /** Places read, and what is closed about those that failed. */
  reads = 0;
  readonly discs = new DiscIndex(LAY.lattice);
  /** The places kept off, and the lines laid before. */
  readonly shut: DiscIndex;
  readonly rails: RailIndex;
  /** The ground by the plane's places, null to read it by directions. */
  readonly plane: PlaneGround | null;
  private readonly pages = new Map<number, NodePage>();
  private lastKey = -1;
  private lastPage: NodePage | null = null;
  private readonly d = new Vec3d();
  private readonly p: [number, number, number] = [0, 0, 0];
  private readonly s = newWalkSample();
  /** The place read last: a way begins where the one before it ended. */
  private atX = NaN;
  private atY = NaN;
  /** Whether it lies by a channel or a lake, whose banks may be narrower than a read's step. */
  private banks = false;
  /** Whether every way is read between its places. */
  private readonly close: boolean;

  /** `drawn` reads every place through the ground itself. */
  constructor(
    readonly ground: WalkGround,
    readonly frame: SettlementFrame,
    readonly noise: Noise3,
    o: { rails?: Float32Array; shut?: Float32Array | DiscIndex; drawn?: boolean } = {},
  ) {
    this.close = o.drawn ?? false;
    this.plane = o.drawn ? null : (ground.plane?.(frame) ?? null);
    this.rails = new RailIndex(o.rails ?? new Float32Array(0));
    const shut = o.shut ?? new Float32Array(0);
    this.shut = shut instanceof DiscIndex ? shut : new DiscIndex(4 * LAY.lattice);
    if (shut instanceof DiscIndex) return;
    for (let k = 0; k + 2 < shut.length; k += 3)
      this.shut.add(shut[k]!, shut[k + 1]!, shut[k + 2]!);
  }

  /** The same ground read by directions: what a finished line is checked against. */
  drawn(): LayGround {
    return new LayGround(this.ground, this.frame, this.noise, { shut: this.shut, drawn: true });
  }

  direction(x: number, y: number): Vec3d {
    this.frame.toSphere(x, y, this.p);
    return this.d.set(this.p[0], this.p[1], this.p[2]);
  }

  /** The drawn ground at a place, NaN where it is not known. */
  height(x: number, y: number): number {
    if (x === this.atX && y === this.atY) return this.s.height;
    const h = this.plane?.height(x, y) ?? NaN;
    return Number.isNaN(h) ? (this.ground.height(this.direction(x, y)) ?? NaN) : h;
  }

  private sample(x: number, y: number) {
    if (x !== this.atX || y !== this.atY) {
      this.reads++;
      const { frame, ground, plane, s } = this;
      const { footprint } = PATH_LIMITS;
      s.height = plane?.height(x, y) ?? NaN;
      s.slope = Number.isNaN(s.height) ? NaN : plane!.slope(x, y, footprint);
      s.depth = 0;
      this.banks = this.close || (plane !== null && Number.isNaN(s.height));
      if (Number.isNaN(s.slope))
        sampleWalk(ground, this.direction(x, y), frame.radius, footprint, s);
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
          calm: new Uint8Array(PAGE * PAGE),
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

  /** Whether every facet of the lattice square from a node on is climbed any way: no read needed. */
  calm(id: number): boolean {
    if (!this.plane) return false;
    const { calm } = this.page(id);
    const at = slotOf(id);
    if (calm[at] === 0) {
      const s = LAY.lattice;
      const most = this.plane.steepest(nodeI(id) * s, nodeJ(id) * s, s);
      calm[at] = most <= PASS.climb ? 1 : 2;
    }
    return calm[at] === 1;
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
    if (Number.isNaN(s.slope)) return { x, y, why: 'unknown', value: NaN, climb: NaN };
    if (s.slope > limits.stand) return { x, y, why: 'stand', value: s.slope, climb: 0 };
    if (s.depth > limits.wade) return { x, y, why: 'water', value: s.depth, climb: 0 };
    if (this.shut.hits(x, y, x, y)) return { x, y, why: 'mouth', value: 0, climb: 0 };
    return null;
  }

  /**
   * Reads the straight way from a to b every `LAY.probe` m, b with it, a not judged, and on steep
   * ground and by water the heights between; the drawn ground every `LAY.check` m, the heights
   * between always. Whether all of it passes; the places that fail are added to `bad`, where given,
   * and without it the read ends at the first.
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
    const n = Math.max(1, Math.ceil(length / (this.close ? LAY.check : LAY.probe) - 0.01));
    const run = length / n;
    // The place it begins at is read too, but only for what lies past it: the answer for a way
    // must not hang on what was read before.
    let { height: z, slope: before } = this.sample(ax, ay);
    let { banks } = this;
    let good = true;
    /** The ground a few steps before the last place, where strides over it begin, by the step. */
    let tail: Tail = { steps: 0, heights: [] };
    for (let k = 1; k <= n; k++) {
      const x = k === n ? bx : ax + ((bx - ax) * k) / n;
      const y = k === n ? by : ay + ((by - ay) * k) / n;
      let fails = this.place(x, y, limits);
      const { height: h, slope } = this.s;
      const [px, py] = [x - (bx - ax) / n, y - (by - ay) / n];
      let grade = Math.abs(h - z) / run;
      const wet = banks || this.banks;
      ({ banks } = this);
      let next: Tail = { steps: 0, heights: [] };
      if ((!fails || bad) && (wet || Math.max(grade, slope, before) > LAY.look * limits.climb)) {
        const got = this.steepest(px, py, z, x, y, h, run, wet ? LAY.stepsWet : LAY.steps, tail);
        grade = Math.max(grade, got.grade);
        next = got.tail;
      }
      tail = next;
      // Between the two places.
      if (!fails && grade > limits.climb)
        fails = { x: (x + px) / 2, y: (y + py) / 2, why: 'climb', value: grade, climb: grade };
      else if (fails) fails.climb = grade;
      before = slope;
      z = h;
      if (!fails) continue;
      good = false;
      if (!bad) return false;
      bad.push(fails);
    }
    return good;
  }

  /**
   * The steepest grade over a stride, read by so many `steps`, that ends between two places near
   * each other, whose heights are known; `tail` leads up to the first, and the answer's to the next.
   */
  private steepest(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    run: number,
    steps: number,
    tail: Tail,
  ): { grade: number; tail: Tail } {
    const n = Math.max(steps, Math.round((run / LAY.stride) * steps));
    const heights = tail.steps === steps ? [...tail.heights, az] : [az];
    const first = heights.length - 1;
    let most = 0;
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      const h = k === n ? bz : this.height(ax + (bx - ax) * t, ay + (by - ay) * t);
      heights.push(h);
      if (first + k < steps) continue;
      const rise = Math.abs(h - heights[first + k - steps]!);
      // Ground that is not known is a wall.
      most = Number.isNaN(rise) ? Infinity : Math.max(most, rise);
    }
    return {
      grade: (most * n) / (run * steps),
      tail: { steps, heights: heights.slice(-steps, -1) },
    };
  }
}

/** The heights before a place on a way, all but the last of a stride of so many steps. */
interface Tail {
  steps: number;
  heights: number[];
}

/** A node's place in its page. */
export const slotOf = (id: number): number =>
  (Math.floor(id / WIDE) & (PAGE - 1)) * PAGE + ((id % WIDE) & (PAGE - 1));
