/**
 * The cut made cheap against the cut as it was (`lodCutReference.ts`): both are driven
 * through the same seeded frames on the same ground, and every frame's whole result must be the
 * same, leaf for leaf in the same order and morph for morph to the bit, with the callers asked
 * the same questions in the same order. The frames take the cut through everything it keeps from
 * frame to frame and everything that ends it: splits and merges (a split node's children, the
 * leaves' neighbors), a reset, tiles that arrive and leave, a height range that changes in place
 * and bounds that are replaced in the shared cache (nothing of them is kept), and the options.
 */
import { describe, expect, it } from 'vitest';
import { rng } from '../src/core/rng';
import type { Rng } from '../src/core/rng';
import { tileEquals, tileKey } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import type { CubeFace } from '../src/core/coords';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { LodCut, MORPH_RATE, nodeId } from '../src/render/common/terrain/lodCut';
import type { CutLeaf, CutResult } from '../src/render/common/terrain/lodCut';
import {
  DEFAULT_LOD,
  HORIZON_BEYOND,
  HORIZON_INSIDE,
  HORIZON_MARGIN,
  lodViewTests,
  selectTiles,
  tileAngularDistance,
  TILE_SEGMENTS,
  vertexSpacing,
} from '../src/render/common/terrain/quadtree';
import type { LodOptions, LodView } from '../src/render/common/terrain/quadtree';
import {
  referenceAngularDistance,
  ReferenceCut,
  referenceSelectTiles,
  referenceViewTests,
} from './lodCutReference';

const R = 500_000;
/** The ground's height (m): the eye walks 2 m over it. */
const BASE = 300;

interface Slot {
  lo: number;
  hi: number;
}

/** A number in 0..1 from a tile, the same each time. */
function hash01(t: TileKey): number {
  const h =
    (Math.imul(t.x, 73856093) ^
      Math.imul(t.y, 19349663) ^
      Math.imul(t.level * 6 + t.face, 83492791)) >>>
    0;
  return h / 2 ** 32;
}

/**
 * What a renderer holds for the cut: the tiles that are ready with their height ranges, and the
 * errors of the tiles whose data is known. Tiles arrive within a budget, first with a range a
 * little too wide that is set right some frames later in place, as the detail kernel's does.
 */
class Ground {
  readonly slots = new Map<number, Slot>();
  readonly errors = new Map<number, number>();
  private readonly settling: { slot: Slot; tile: TileKey; at: number }[] = [];
  /** What happened, so that a test can say its frames had it. */
  readonly counts = { built: 0, evicted: 0, evictedKept: 0, ranged: 0, rangedKept: 0, errors: 0 };

  constructor(private readonly r: Rng) {}

  rangeOf(t: TileKey): [number, number] {
    const side = vertexSpacing(t.level, R) * TILE_SEGMENTS;
    const relief = Math.min(3000, side * 0.08) * (0.5 + hash01(t));
    return [Math.max(0, BASE - relief), BASE + relief];
  }

  build(t: TileKey, frame: number): void {
    const [lo, hi] = this.rangeOf(t);
    const slot = { lo: Math.max(0, lo - 50), hi: hi + 50 };
    this.slots.set(nodeId(t), slot);
    if (this.r.chance(0.8)) this.settling.push({ slot, tile: t, at: frame + this.r.int(6) });
    else [slot.lo, slot.hi] = [lo, hi];
    // Most tiles' data is smooth; some is rough enough to count.
    if (this.r.chance(0.7))
      this.errors.set(nodeId(t), vertexSpacing(t.level, R) * this.r.range(0.01, 3));
    this.counts.built++;
  }

  /** A frame's work after the cut: tiles built, ranges set right, tiles let go, data changed. */
  frame(frame: number, r: CutResult, budget: number, churn: boolean): void {
    const kept = new Set(r.keep.map(nodeId));
    for (const w of [...r.wanted].sort((a, b) => b.priority - a.priority)) {
      if (budget <= 0) break;
      if (this.slots.has(nodeId(w.tile))) continue;
      this.build(w.tile, frame);
      budget--;
    }
    // The ranges that are due, in place.
    for (let i = this.settling.length - 1; i >= 0; i--) {
      const s = this.settling[i]!;
      if (s.at > frame) continue;
      [s.slot.lo, s.slot.hi] = this.rangeOf(s.tile);
      if (this.slots.get(nodeId(s.tile)) === s.slot) {
        this.counts.ranged++;
        if (kept.has(nodeId(s.tile))) this.counts.rangedKept++;
      }
      this.settling.splice(i, 1);
    }
    if (!churn) return;
    const pick = () => this.r.pick(r.keep);
    // Tiles the cut does not hold leave, and now and then one it does.
    if (this.r.chance(0.08)) {
      const loose = [...this.slots.keys()].filter((id) => !kept.has(id));
      for (let n = this.r.int(6); n > 0 && loose.length > 0; n--) {
        this.slots.delete(loose.splice(this.r.int(loose.length), 1)[0]!);
        this.counts.evicted++;
      }
    }
    if (this.r.chance(0.03)) {
      const t = pick();
      if (t.level > 0 && this.slots.delete(nodeId(t))) this.counts.evictedKept++;
    }
    // A tile's data arrives, changes or leaves.
    if (this.r.chance(0.15)) {
      const t = pick();
      if (this.r.chance(0.3)) this.errors.delete(nodeId(t));
      else this.errors.set(nodeId(t), vertexSpacing(t.level, R) * this.r.range(0.01, 6));
      this.counts.errors++;
    }
    // A range changes in place once more (new ground under a tile), or one end of it alone (the
    // tide's low water under a tile's sea, a peak that a walk raised).
    if (this.r.chance(0.09)) {
      const slot = this.slots.get(nodeId(pick()));
      if (slot) {
        const end = this.r.int(3);
        if (end !== 1) slot.hi += this.r.range(-20, 80);
        if (end !== 2) slot.lo = Math.max(0, Math.min(slot.hi, slot.lo * this.r.range(0.2, 1.2)));
        this.counts.ranged++;
        this.counts.rangedKept++;
      }
    }
  }
}

/**
 * The ground's three answers to a cut, with a count and a hash of what was asked, in order. The
 * height range comes in one pair, written anew for each tile, as the renderer's does.
 */
function answers(g: Ground) {
  const asked = { count: 0, hash: 0 };
  const note = (kind: number, t: TileKey) => {
    asked.count++;
    asked.hash = (asked.hash * 31 + (nodeId(t) % 1000003) * 4 + kind) % 4294967291;
  };
  const pair: [number, number] = [0, 0];
  return {
    asked,
    ready: (t: TileKey) => (note(0, t), g.slots.has(nodeId(t))),
    heightRange: (t: TileKey): [number, number] | null => {
      note(1, t);
      const s = g.slots.get(nodeId(t));
      if (!s) return null;
      pair[0] = s.lo;
      pair[1] = s.hi;
      return pair;
    },
    nodeError: (t: TileKey) => (note(2, t), g.errors.get(nodeId(t)) ?? null),
  };
}

const sameTiles = (a: readonly TileKey[], b: readonly TileKey[]) =>
  a.length === b.length && a.every((t, i) => tileEquals(t, b[i]!));

function sameLeaves(a: readonly CutLeaf[], b: readonly CutLeaf[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    const y = b[i]!;
    if (!tileEquals(x.tile, y.tile) || !Object.is(x.morph, y.morph)) return false;
    for (let k = 0; k < 4; k++) {
      if (!Object.is(x.edges[k], y.edges[k]) || !Object.is(x.corners[k], y.corners[k]))
        return false;
      if (x.coarser[k] !== y.coarser[k]) return false;
    }
    if (x.edges.length !== 4 || x.corners.length !== 4 || x.coarser.length !== 4) return false;
  }
  return true;
}

/** What differs between two results, or null: every list in its order, every number to the bit. */
function differs(a: CutResult, b: CutResult): string | null {
  for (const k of ['visited', 'settling', 'splits', 'merges'] as const)
    if (a[k] !== b[k]) return `${k} ${a[k]} against ${b[k]}`;
  if (!sameTiles(a.keep, b.keep)) return 'keep';
  if (!sameTiles(a.held, b.held)) return 'held';
  if (!sameTiles(a.waiting, b.waiting)) return 'waiting';
  if (
    a.wanted.length !== b.wanted.length ||
    a.wanted.some(
      (w, i) =>
        !tileEquals(w.tile, b.wanted[i]!.tile) || !Object.is(w.priority, b.wanted[i]!.priority),
    )
  )
    return 'wanted';
  if (!sameLeaves(a.draw, b.draw)) return 'draw';
  if (!sameLeaves(a.drawPrevious, b.drawPrevious)) return 'drawPrevious';
  return null;
}

/** A result's own copy, for what a later step must leave alone. */
function copyOf(r: CutResult): CutResult {
  const leaf = (l: CutLeaf): CutLeaf => ({
    tile: l.tile,
    morph: l.morph,
    edges: [...l.edges],
    corners: [...l.corners],
    coarser: [...l.coarser],
  });
  return {
    ...r,
    draw: r.draw.map(leaf),
    drawPrevious: r.drawPrevious.map(leaf),
    wanted: r.wanted.map((w) => ({ ...w })),
    held: [...r.held],
    waiting: [...r.waiting],
    keep: [...r.keep],
  };
}

/** The view from `height` m over the sphere at `nadir`, looking along a heading. */
function viewOf(
  nadir: Readonly<Vec3d>,
  height: number,
  heading: number,
  pitch = -4 * DEG,
  over: Partial<LodView> = {},
): LodView {
  const up = nadir.clone().normalize();
  const radius = over.radius ?? R;
  const east = new Vec3d(0, 1, 0).cross(up).normalize();
  const north = up.clone().cross(east).normalize();
  const level = north.scale(Math.cos(heading)).addScaled(east, Math.sin(heading));
  return {
    eye: up.clone().scale(radius + height),
    forward: level.scale(Math.cos(pitch)).addScaled(up, Math.sin(pitch)).normalize(),
    up,
    fovY: 45 * DEG,
    aspect: 2878 / 1546,
    viewportHeight: 1546,
    radius,
    exaggeration: 1,
    maxHeight: 6000,
    ...over,
  };
}

/** A walker's place on the sphere: steps along its heading. */
class Walker {
  heading: number;
  constructor(
    readonly at: Vec3d,
    heading: number,
  ) {
    this.heading = heading;
  }
  step(meters: number): void {
    const up = this.at;
    const east = new Vec3d(0, 1, 0).cross(up).normalize();
    const north = up.clone().cross(east).normalize();
    const along = north.scale(Math.cos(this.heading)).addScaled(east, Math.sin(this.heading));
    const a = meters / R;
    this.at.scale(Math.cos(a)).addScaled(along, Math.sin(a)).normalize();
  }
}

/** Somewhere off the poles. */
function somewhere(r: Rng): Vec3d {
  const lat = r.range(-60, 60) * DEG;
  const lon = r.range(-180, 180) * DEG;
  return new Vec3d(Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon));
}

/** The two cuts on one ground, stepped together and compared. */
class Pair {
  readonly ground: Ground;
  readonly was = new ReferenceCut();
  readonly now = new LodCut();
  private readonly a;
  private readonly b;
  frames = 0;
  readonly totals = { splits: 0, merges: 0, visited: 0, drawn: 0, most: 0, shared: 0, moving: 0 };
  private last: CutResult | null = null;
  private lastCopy: CutResult | null = null;

  constructor(readonly r: Rng) {
    this.ground = new Ground(r.fork('ground'));
    this.a = answers(this.ground);
    this.b = answers(this.ground);
  }

  /** One frame of both, then the ground's work: `budget` tiles built, and its churn. */
  step(view: LodView, opts: LodOptions, dt: number, budget = 4, churn = true): CutResult {
    const { a, b } = this;
    const want = this.was.update(view, opts, a.ready, dt, a.heightRange, a.nodeError);
    const got = this.now.update(view, opts, b.ready, dt, b.heightRange, b.nodeError);
    const d = differs(want, got);
    if (d) expect.fail(`frame ${this.frames}: ${d}`);
    if (a.asked.count !== b.asked.count || a.asked.hash !== b.asked.hash)
      expect.fail(
        `frame ${this.frames}: the callers were asked ${b.asked.count} questions, not the same ${a.asked.count}`,
      );
    // What an earlier frame handed out stays as it was: its leaves are never written again.
    if (this.last && differs(this.lastCopy!, this.last))
      expect.fail(`frame ${this.frames}: the result before changed under its holder`);
    this.last = got;
    this.lastCopy = this.frames % 3 === 0 ? copyOf(got) : null;
    if (!this.lastCopy) this.last = null;
    // Every leaf, in view or not, and the nodes above them.
    if (this.frames % 16 === 0) {
      if (!sameLeaves(this.was.leaves(), this.now.leaves()))
        expect.fail(`frame ${this.frames}: leaves`);
      if (!sameLeaves(this.was.leaves(true), this.now.leaves(true)))
        expect.fail(`frame ${this.frames}: leaves as they were`);
      for (const t of want.keep)
        expect(this.now.node(t), `frame ${this.frames}`).toEqual(this.was.node(t));
    }
    const t = this.totals;
    t.splits += got.splits;
    t.merges += got.merges;
    t.visited += got.visited;
    t.drawn += got.draw.length;
    t.most = Math.max(t.most, got.visited);
    if (got.draw.some((l, i) => l === got.drawPrevious[i])) t.shared++;
    if (got.draw.some((l, i) => l.morph !== got.drawPrevious[i]!.morph)) t.moving++;
    this.frames++;
    this.ground.frame(this.frames, want, budget, churn);
    return want;
  }

  /** A still view until nothing is wanted: every tile it asks for is built at once. */
  settle(view: LodView, opts: LodOptions): CutResult {
    let r = this.step(view, opts, 0, Infinity, false);
    for (let i = 0; i < 60 && r.wanted.length > 0; i++)
      r = this.step(view, opts, 0, Infinity, false);
    return r;
  }

  reset(): void {
    this.was.reset();
    this.now.reset();
  }
}

const DT = 1 / 30;

describe('the cut made cheap', () => {
  it('gives the cut as it was while walking, standing and turning on ground that comes and goes', () => {
    for (const seed of [1983, 7]) {
      const r = rng(seed, 'lodCutSame/walk');
      const p = new Pair(r);
      const w = new Walker(somewhere(r), r.range(0, 360) * DEG);
      const eye = () => viewOf(w.at, BASE + 2, w.heading);
      const settled = p.settle(eye(), DEFAULT_LOD);
      // A cut like the one the village path walks through: hundreds of nodes, levels 0 to 12.
      expect(settled.visited).toBeGreaterThan(300);
      expect(settled.draw.length).toBeGreaterThan(40);
      expect(Math.max(...settled.draw.map((l) => l.tile.level))).toBe(12);
      expect(Math.min(...settled.keep.map((t) => t.level))).toBe(0);
      // Walking, with frames of uneven length.
      for (let f = 0; f < 500; f++) {
        w.step(5.5 * DT);
        p.step(eye(), DEFAULT_LOD, r.chance(0.1) ? r.range(0.004, 0.12) : DT, r.int(7));
      }
      // Standing: the same view, frame after frame, while tiles still arrive and leave.
      const still = eye();
      for (let f = 0; f < 150; f++) p.step(still, DEFAULT_LOD, DT, r.int(3));
      // And with nothing changing at all: the leaves that hold still are handed out again.
      const before = p.totals.shared;
      for (let f = 0; f < 40; f++) p.step(still, DEFAULT_LOD, DT, 0, false);
      expect(p.totals.shared - before).toBeGreaterThan(30);
      // Turning in place, a full turn.
      for (let f = 0; f < 240; f++) {
        w.heading += 1.5 * DEG;
        p.step(eye(), DEFAULT_LOD, DT, r.int(5));
      }
      // Riding on, fast: the cut splits ahead and merges behind.
      for (let f = 0; f < 400; f++) {
        w.step(90 * DT);
        if (f % 50 === 0) w.heading += r.range(-40, 40) * DEG;
        p.step(eye(), DEFAULT_LOD, DT, 2 + r.int(8));
      }
      const c = p.ground.counts;
      expect(p.totals.splits).toBeGreaterThan(100);
      expect(p.totals.merges).toBeGreaterThan(20);
      expect(p.totals.moving).toBeGreaterThan(100);
      expect(c.evicted).toBeGreaterThan(20);
      expect(c.evictedKept).toBeGreaterThan(5);
      expect(c.rangedKept).toBeGreaterThan(100);
      expect(c.errors).toBeGreaterThan(50);
    }
  });

  it('gives the cut as it was through jumps and from the ground to orbit and back', () => {
    const r = rng(11, 'lodCutSame/heights');
    const p = new Pair(r);
    const w = new Walker(somewhere(r), r.range(0, 360) * DEG);
    p.settle(viewOf(w.at, BASE + 2, w.heading), DEFAULT_LOD);
    // Up to four radii and down again, looking down more the higher it is.
    const climb = (f: number) => (BASE + 2) * ((4 * R) / (BASE + 2)) ** (f / 300);
    for (let f = 0; f <= 600; f++) {
      const h = climb(f <= 300 ? f : 600 - f);
      w.step(Math.min(40_000, h) * DT);
      const pitch = -Math.min(89, 4 + 12 * Math.log10(h / BASE)) * DEG;
      p.step(viewOf(w.at, h, w.heading, pitch), DEFAULT_LOD, DT, 12 + r.int(20));
    }
    expect(p.totals.merges).toBeGreaterThan(100);
    // Jumps: a still view somewhere else, then frames there.
    for (let j = 0; j < 24; j++) {
      w.at.copy(somewhere(r));
      w.heading = r.range(0, 360) * DEG;
      const h = BASE + 2 * (R / 2) ** r.nextFloat();
      const pitch = -r.range(0, 60) * DEG;
      p.step(viewOf(w.at, h, w.heading, pitch), DEFAULT_LOD, j % 3 === 0 ? -1 : 0, Infinity);
      for (let f = 0; f < 12; f++) {
        w.step(Math.min(2000, h) * DT);
        p.step(viewOf(w.at, h, w.heading, pitch), DEFAULT_LOD, DT, r.int(30));
      }
    }
    // At low tide the eye may stand under the mean sea, over the sunken one or under it too.
    for (const [h, sunk] of [
      [-1, 3],
      [-1, 0],
      [-4, 3],
      [0, 0],
      [1, undefined],
    ] as const) {
      const v = viewOf(w.at, h, w.heading, 0, sunk === undefined ? {} : { sunk });
      p.step(v, DEFAULT_LOD, 0, Infinity);
      for (let f = 0; f < 8; f++) p.step(v, DEFAULT_LOD, DT, 20);
    }
    expect(p.totals.splits).toBeGreaterThan(500);
    expect(p.totals.most).toBeGreaterThan(300);
  });

  it('gives the cut as it was when the options, the view, the bounds and the cut itself change', () => {
    const r = rng(23, 'lodCutSame/options');
    const p = new Pair(r);
    const w = new Walker(somewhere(r), r.range(0, 360) * DEG);
    let opts: LodOptions = { ...DEFAULT_LOD };
    let over: Partial<LodView> = {};
    const eye = () => viewOf(w.at, BASE + 2, w.heading, -4 * DEG, over);
    // From nothing: no tile is ready, not a root, and every bound is the planet's.
    for (let f = 0; f < 30; f++) p.step(eye(), opts, DT, 3, false);
    p.settle(eye(), opts);
    const walk = (frames: number, speed = 20) => {
      for (let f = 0; f < frames; f++) {
        w.step(speed * DT);
        p.step(eye(), opts, DT, 6 + r.int(10));
      }
    };
    const changes: (() => void)[] = [
      () => (opts = { ...opts, maxLevel: 9 }),
      () => (opts = { ...opts, maxLevel: 12 }),
      () => (opts = { ...opts, sseThreshold: 3 }),
      () => (opts = { ...opts, sseThreshold: 1.3 }),
      () => (opts = { ...opts, cull: false }),
      () => (opts = { ...opts, cull: true, sseThreshold: DEFAULT_LOD.sseThreshold }),
      () => (opts = { ...opts, morphRange: 1 }),
      () => (opts = { ...opts, morphRange: 3.5 }),
      () => (opts = { ...opts, dataErrorScale: 0, morphRange: 2 }),
      () => (opts = { ...opts, dataErrorScale: 1 }),
      () => (opts = { ...opts, dataErrorScale: 0.05, reliefPerSpacing: 0.2 }),
      () => (opts = { ...DEFAULT_LOD }),
      // Past the deepest level the tiles have: a leaf there splits into nothing, as it did.
      () => (opts = { ...opts, maxLevel: 14 }),
      () => (opts = { ...opts, maxLevel: 5 }),
      () => (opts = { ...DEFAULT_LOD }),
      // Without the geomorph every morph is at its end at once.
      () => (p.was.rate = p.now.rate = Infinity),
      () => (p.was.rate = p.now.rate = MORPH_RATE),
      () => p.reset(),
      () => (over = { fovY: 70 * DEG, aspect: 4 / 3 }),
      () => (over = { viewportHeight: 704 }),
      () => (over = { exaggeration: 2.5 }),
      // The planet's tallest: the bounds of the tiles that are not ready, and every tile's peak.
      () => (over = { maxHeight: 400 }),
      () => (over = { maxHeight: 9000, sunk: 2 }),
      // Another planet: the shared cache drops every tile's bounds and makes them anew.
      () => (over = { radius: 0.8 * R }),
      () => (over = {}),
      // No relief at all: the sphere's own bulge is every node's error, on one planet after
      // another.
      () => (opts = { ...opts, reliefPerSpacing: 0, dataErrorScale: 0 }),
      () => (over = { radius: 0.8 * R }),
      () => (over = { radius: 0.1 * R }),
      () => (over = {}),
      () => (opts = { ...DEFAULT_LOD }),
      () => p.reset(),
    ];
    for (const change of changes) {
      change();
      walk(45);
      // Other users of the shared bounds, as the look-ahead is: they replace the cached bounds of
      // tiles the cut holds, under other height ranges.
      const v = eye();
      const kept = p.step(v, opts, DT).keep;
      const planet = lodViewTests({ ...v, maxHeight: 7000 }, opts).bounds;
      for (const t of kept) if (r.chance(0.3)) planet(t);
      selectTiles(
        v,
        () => true,
        opts,
        (t) => (t.level > 8 ? [0, 50] : null),
      );
      walk(15, 60);
    }
    expect(p.totals.splits).toBeGreaterThan(500);
    expect(p.totals.merges).toBeGreaterThan(500);
  });

  it('asks the horizon once where it was asked twice, with the same answers', () => {
    const r = rng(5, 'lodCutSame/horizon');
    const p = new Pair(r);
    const w = new Walker(somewhere(r), 0);
    const { ground } = p;
    const range = (t: TileKey): [number, number] | null => {
      const s = ground.slots.get(nodeId(t));
      return s ? [s.lo, s.hi] : null;
    };
    const error = (t: TileKey) => ground.errors.get(nodeId(t)) ?? null;
    let tested = 0;
    const stands = [0, 0, 0];
    for (let k = 0; k < 60; k++) {
      // A cut at some height, then views from near its eye against every tile it holds.
      w.at.copy(somewhere(r));
      const h = BASE + 2 * (2 * R) ** (r.nextFloat() ** 2);
      const tiles = p.settle(viewOf(w.at, h, 0, -10 * DEG), DEFAULT_LOD).keep;
      for (let j = 0; j < 6; j++) {
        w.heading = r.range(0, 360) * DEG;
        w.step(r.range(0, 3) * Math.max(h, 300));
        const opts = { ...DEFAULT_LOD, cull: j !== 5 };
        const over = j === 3 ? { sunk: 2, maxHeight: 2000 } : {};
        const v = viewOf(
          w.at,
          j === 4 ? -1 : h * r.range(0.5, 2),
          w.heading,
          -r.range(0, 30) * DEG,
          over,
        );
        const now = lodViewTests(v, opts, range);
        const was = referenceViewTests(v, opts, range);
        expect(now.marginAngle).toBe(was.marginAngle);
        const nadir = v.eye.clone().normalize();
        for (const t of tiles) {
          const b = now.bounds(t);
          if (
            !Object.is(tileAngularDistance(b.quad, nadir), referenceAngularDistance(b.quad, nadir))
          )
            expect.fail(`the angle to ${t.face}/${t.level}/${t.x}/${t.y}`);
          const past = was.beyondHorizon(b, was.marginAngle);
          const beyond = past || was.beyondHorizon(b, 0);
          const stand = now.horizon(b);
          if (stand !== (past ? HORIZON_BEYOND : beyond ? HORIZON_MARGIN : HORIZON_INSIDE))
            expect.fail(`the horizon of ${t.face}/${t.level}/${t.x}/${t.y} from ${h} m`);
          stands[stand]++;
          for (const extra of [0, was.marginAngle, 3 * was.marginAngle, -0.5 * was.marginAngle])
            if (now.beyondHorizon(b, extra) !== was.beyondHorizon(b, extra))
              expect.fail(`beyond the horizon and ${extra} at ${t.face}/${t.level}/${t.x}/${t.y}`);
          if (now.visible(b) !== was.visible(b)) expect.fail('visible');
          if ((stand === HORIZON_INSIDE && now.inFrustum(b)) !== was.visible(b))
            expect.fail('in view');
          if (!Object.is(now.sse(t, b, 1), was.sse(t, b, 1))) expect.fail('the error on screen');
          tested++;
        }
        // The selection on the same tests: the look-ahead's, and the meshes' without the cut.
        const ready = (t: TileKey) => ground.slots.has(nodeId(t)) || hash01(t) < 0.5;
        expect(selectTiles(v, ready, opts, range, error)).toEqual(
          referenceSelectTiles(v, ready, opts, range, error),
        );
      }
    }
    expect(tested).toBeGreaterThan(20_000);
    // All three standings came up, each often.
    for (const n of stands) expect(n).toBeGreaterThan(1000);
  });

  it('gives the error on screen as it was for several planets at once', () => {
    const r = rng(11, 'lodCutSame/planets');
    const opts = DEFAULT_LOD;
    const at = somewhere(r);
    // The tests of three planets are made first and asked afterwards, in turn: nothing one call
    // makes may be rewritten by the next.
    const radii = [R, 0.8 * R, 0.1 * R, R];
    const views = radii.map((radius) => viewOf(at, 300, 0, -10 * DEG, { radius }));
    const now = views.map((v) => lodViewTests(v, opts));
    const was = views.map((v) => referenceViewTests(v, opts));
    let sagittas = 0;
    for (let n = 0; n < 2000; n++) {
      const level = r.int(13);
      const t = tileKey(r.int(6) as CubeFace, level, r.int(1 << level), r.int(1 << level));
      for (let i = 0; i < views.length; i++) {
        const b = now[i]!.bounds(t);
        for (const relief of [0, 1e-3, 1]) {
          const e = now[i]!.sse(t, b, relief);
          if (!Object.is(e, was[i]!.sse(t, b, relief)))
            expect.fail(`the error of ${t.face}/${t.level}/${t.x}/${t.y} on planet ${i}`);
          if (relief === 0 && e > 0) sagittas++;
        }
      }
    }
    expect(sagittas).toBeGreaterThan(7000);
  });
});
