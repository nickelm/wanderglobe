/**
 * Laying a trail up a mountain (WP-2.124): from a village to the highest place to stand at a peak,
 * on the drawn ground, by the search that suits a path. `findWalk` answers whether a walker gets
 * there and takes the quickest way; this lays a line that reads as a path, even in grade and with
 * wide hairpins, and costs less.
 *
 * 1. A guide over 16 m nodes on the bare ground (`layGuide.ts`).
 * 2. Pieces of about 1.2 km of it over the 8 m lattice (`layPiece.ts`), each read every 2 m.
 * 3. Where a piece cannot be done, the cells it did not get into become dear and the guide is
 *    sought anew; a piece whose corridor stays as it was is kept.
 * 4. Where no guide holds a trail, a way over the whole lattice (`layWide.ts`), its pieces laid
 *    anew: out of what shuts an end in by finer places, then with a few places over a walker's
 *    limits, then to a shoulder beside the top.
 * 5. The line straightened, rounded, joined to the roads and paths beside it and thinned
 *    (`layLine.ts`), and read every meter; about what fails there it is laid anew.
 *
 * A job is plain data and answers alone, the same on every thread. All its limits are counts.
 */
import type { Noise3 } from '../../core/noise';
import { SettlementFrame } from '../settlements/frame';
import type { WalkGround } from './fill';
import type { PlainGround } from './ground';
import { LAY, LayGround, nodeAt, nodeI, nodeId, nodeJ, PASS } from './layGround';
import type { BadPlace, TrailBlock } from './layGround';
import { Guide } from './layGuide';
import type { GuideGround } from './layGuide';
import { finishLine } from './layLine';
import type { LaidLine, PlanePoint } from './layLine';
import { offWay, planeDistance } from './layNear';
import { moveOf, PieceSearch } from './layPiece';
import type { Piece } from './layPiece';
import { endCost, WIDE, WideSearch } from './layWide';
import type { WayBlock } from './way';

export { LAY, PATH_LIMITS } from './layGround';
export type { TrailBlock } from './layGround';

export interface LayAsk {
  ground: PlainGround;
  /** The middle of the plane (`SettlementFrame`), a unit direction, and the box searched (m). */
  center: [number, number, number];
  box: [number, number, number, number];
  /** The village's point and the peak's, in the plane (m). */
  from: [number, number];
  to: [number, number];
  /** The roads and paths laid before, on the ground: x, y pairs, NaN between two lines. */
  rails: Float32Array;
  /** Places it keeps off, tunnel mouths: x, y and how far (m) each. */
  shut: Float32Array;
  /** A way found elsewhere (x, y pairs): only what of it does not pass is laid anew. */
  way?: Float64Array;
}

/** A place of a laid line that a walker does not pass. */
export interface TrailFail {
  /** Its unit direction. */
  at: [number, number, number];
  why: TrailBlock;
  /** The slope or grade (rise over run) or the depth (m) there. */
  value: number;
  /** The steepest rise over 0.6 m on the way to it (rise over run), whatever it fails by. */
  climb: number;
}

export interface Laid {
  found: boolean;
  /** The line: unit directions, the drawn ground there (m), and 1 for a footpath, 0 for a goat path
   * from each point to the next. Empty where none was found. */
  points: Float64Array;
  heights: Float32Array;
  soft: Uint8Array;
  /** Along it, the rises summed, and what of it is steeper than 45% (m). */
  length: number;
  climb: number;
  steep: number;
  /** Its turns of 90° and more at a radius under 1 m, where no wider one passed. */
  sharp: number;
  /** What of the line, read every meter, a walker does not pass. */
  fails: TrailFail[];
  /** The highest ground within 60 m of the peak (m), and the place to end at, null for none. */
  top: number;
  end: [number, number] | null;
  /** The line's end under `top`, and from it to the peak's point (m). */
  under: number;
  short: number;
  /** Whether it was found along a guide or by the search over the whole lattice, and what stopped
   * that where it does not end at the top: `effort` where that search stopped at its count. */
  by: 'guide' | 'wide';
  reason: WayBlock;
  /** Guides sought, pieces sought again, searches over the whole lattice, and places read. */
  tries: number;
  fixes: number;
  wides: number;
  reads: number;
}

/** What a trail is laid on: the drawn ground, the bare one for the guide, and the trails' noise. */
export interface LayWorld {
  ground: WalkGround;
  bare: GuideGround;
  radius: number;
  noise: Noise3;
}

export function layTrail(world: LayWorld, ask: Omit<LayAsk, 'ground'>): Laid {
  const frame = new SettlementFrame(ask.center, world.radius);
  const ground = new LayGround(world.ground, frame, world.noise, ask);
  const { top, end } = endOf(ground, ask.to);
  const out: Laid = {
    found: false,
    points: new Float64Array(0),
    heights: new Float32Array(0),
    soft: new Uint8Array(0),
    length: 0,
    climb: 0,
    steep: 0,
    sharp: 0,
    fails: [],
    top,
    end: end === null ? null : [nodeI(end) * LAY.lattice, nodeJ(end) * LAY.lattice],
    under: NaN,
    short: NaN,
    by: 'guide',
    reason: 'slope',
    tries: 0,
    fixes: 0,
    wides: 0,
    reads: 0,
  };
  const search = new TrailSearch(ground, world.bare, ask.box);
  let line: LaidLine | null = null;
  if (ask.way) line = alongWay(ground, search, ask.way);
  else {
    const start = startOf(ground, ask.from);
    if (start !== null && end !== null) {
      let way = search.climb(start, end, top);
      const finish = () => finishLine(fromVillage(ground, ask.from, way), ground);
      line = finish();
      // The finished line is read closer than the search read its way: about what fails there the
      // way is laid anew.
      for (let k = 0; line.bad.length > 0 && k < LAY.again; k++) {
        for (const p of line.bad) search.close(p);
        way = mend(way, ground, search, LAY.mend[0], line.bad);
        const next = finish();
        if (next.bad.length < line.bad.length) line = next;
      }
    }
  }
  if (line) {
    const n = line.heights.length;
    const at = line.points.subarray(n * 3 - 3);
    const [x, y] = frame.toPlane(at[0]!, at[1]!, at[2]!);
    const { points, heights, soft, length, climb, steep, sharp } = line;
    Object.assign(out, { points, heights, soft, length, climb, steep, sharp });
    out.found = true;
    out.fails = line.bad.map(({ x, y, why, value, climb }) => ({
      at: frame.toSphere(x, y),
      why,
      value,
      climb,
    }));
    out.under = Math.max(0, top - heights[n - 1]!);
    out.short = planeDistance(x, y, ...ask.to);
  }
  out.tries = search.tries;
  out.fixes = search.fixes;
  out.wides = search.wides;
  out.by = search.wides > 0 ? 'wide' : 'guide';
  out.reason = search.reason;
  out.reads = ground.reads;
  return out;
}

const placeOf = (node: number): PlanePoint => [
  nodeI(node) * LAY.lattice,
  nodeJ(node) * LAY.lattice,
];

/** The highest place to stand near the peak, and the highest ground there. */
function endOf(
  ground: LayGround,
  to: readonly [number, number],
): { top: number; end: number | null } {
  let top = -Infinity;
  let end: number | null = null;
  let high = -Infinity;
  for (const node of nodesNear(to, LAY.endWithin)) {
    const z = ground.nodeHeight(node);
    if (z > top) top = z;
    if (z <= high || !ground.open(node)) continue;
    high = z;
    end = node;
  }
  return { top, end };
}

/** The place to stand nearest the village's point. */
function startOf(ground: LayGround, from: readonly [number, number]): number | null {
  let start: number | null = null;
  let least = Infinity;
  for (const node of nodesNear(from, LAY.startWithin)) {
    const off = planeDistance(...placeOf(node), ...from);
    if (off >= least || !ground.open(node)) continue;
    least = off;
    start = node;
  }
  return start;
}

/** The lattice nodes within `reach` m of a place, row by row. */
function nodesNear(p: readonly [number, number], reach: number): number[] {
  const out: number[] = [];
  const m = nodeAt(...p);
  const r = Math.ceil(reach / LAY.lattice) + 1;
  for (let j = -r; j <= r; j++)
    for (let i = -r; i <= r; i++) {
      const node = nodeId(nodeI(m) + i, nodeJ(m) + j);
      if (planeDistance(...placeOf(node), ...p) <= reach) out.push(node);
    }
  return out;
}

/**
 * A line, begun at the village's own point where the way from it passes: to its second point where
 * that passes, for the first, the node nearest the village, may lie behind it.
 */
function fromVillage(ground: LayGround, from: PlanePoint, line: PlanePoint[]): PlanePoint[] {
  if (planeDistance(...from, ...line[0]!) === 0 || ground.place(...from, PASS)) return line;
  const next = [1, 0].find((k) => line[k] && ground.passes(...from, ...line[k], PASS));
  return next === undefined ? line : [from, ...line.slice(next)];
}

/**
 * The line of a way found elsewhere, whose own search reads it at other places and lets it fall
 * steeper than it may rise: each stretch of it that does not pass is laid anew where there is
 * another way, from some way before it to some way after: beside it, else by guides of its own.
 */
function alongWay(ground: LayGround, search: TrailSearch, way: Float64Array): LaidLine {
  const own: PlanePoint[] = [];
  for (let k = 0; k + 1 < way.length; k += 2) own.push([way[k]!, way[k + 1]!]);
  let best = finishLine(own, ground);
  for (const room of LAY.mend) {
    if (best.bad.length === 0) break;
    const line = finishLine(mend(own, ground, search, room), ground);
    if (line.bad.length < best.bad.length) best = line;
  }
  return best;
}

/**
 * `line` with the stretches that do not pass, and `room` m to either side of each, laid anew: beside
 * it, else by guides of their own. Given `places` that fail, also the stretches by them, and only
 * beside it.
 */
function mend(
  line: readonly PlanePoint[],
  ground: LayGround,
  search: TrailSearch,
  room: number,
  places?: readonly BadPlace[],
): PlanePoint[] {
  const out: PlanePoint[] = [];
  let from = 0;
  for (const [a, b] of failing(line, ground, room, places)) {
    out.push(...line.slice(from, a + 1));
    from = b;
    const n0 = besides(ground, line[a]!);
    const n1 = besides(ground, line[b]!);
    const nodes =
      n0 === null || n1 === null
        ? null
        : (search.along(n0, n1, line.slice(a, b + 1).flat()) ??
          (places ? null : search.seek(n0, n1)));
    out.push(...(nodes ? nodes.map(placeOf) : line.slice(a + 1, b)));
  }
  out.push(...line.slice(from));
  return out.filter((p, k) => k === 0 || planeDistance(...p, ...out[k - 1]!) > 0);
}

/**
 * The stretches of a line that do not pass, and those by any `places`, from and to points about
 * `room` m to either side.
 */
function failing(
  line: readonly PlanePoint[],
  ground: LayGround,
  room: number,
  places: readonly BadPlace[] = [],
): [number, number][] {
  const s = [0];
  for (let k = 1; k < line.length; k++)
    s.push(s[k - 1]! + planeDistance(...line[k - 1]!, ...line[k]!));
  const out: [number, number][] = [];
  for (let k = 1; k < line.length; k++) {
    const [p, q] = [line[k - 1]!, line[k]!];
    const by = places.some(({ x, y }) => offWay([x, y], p, q) < LAY.lattice);
    if (!by && ground.passes(...p, ...q, PASS)) continue;
    let [a, b] = [k - 1, k];
    while (a > 0 && s[k - 1]! - s[a]! < room) a--;
    while (b < line.length - 1 && s[b]! - s[k]! < room) b++;
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** The nearest place to stand to which the way from `p` passes. */
function besides(ground: LayGround, p: PlanePoint): number | null {
  const near = nodesNear(p, 3 * LAY.lattice).map((node) => ({
    node,
    off: planeDistance(...placeOf(node), ...p),
  }));
  near.sort((a, b) => a.off - b.off || a.node - b.node);
  const got = near.find(
    ({ node }) => ground.open(node) && ground.passes(...p, ...placeOf(node), PASS),
  );
  return got?.node ?? null;
}

/** The search of one trail: guides and pieces, and what they keep from one try to the next. */
class TrailSearch {
  tries = 0;
  fixes = 0;
  wides = 0;
  /** What stopped a way to the top. */
  reason: WayBlock = 'slope';
  private readonly guide: Guide;
  private readonly pieces: PieceSearch;
  private readonly wide: WideSearch;
  private readonly kept = new Map<string, Piece>();

  constructor(
    private readonly ground: LayGround,
    bare: GuideGround,
    box: LayAsk['box'],
  ) {
    this.guide = new Guide(ground, bare, box);
    this.pieces = new PieceSearch(ground, this.guide);
    this.wide = new WideSearch(ground, this.guide);
  }

  /** The nodes from `a` to `b`, by up to `LAY.tries` guides; null where none does. */
  seek(a: number, b: number): number[] | null {
    const cellOf = (node: number) => this.guide.cellAt(...placeOf(node));
    for (let k = 0; k < LAY.tries; k++) {
      this.tries++;
      const cells = this.guide.find(cellOf(a), cellOf(b));
      if (!cells) return null;
      const nodes = this.lay(cells, a, b);
      if (nodes) return nodes;
    }
    return null;
  }

  /** Keeps the pieces laid from now on off a place that fails. */
  close(p: BadPlace): void {
    this.pieces.close(p);
  }

  /**
   * The way in the plane from `a` to `b`, the place to stand under the ground's `top`; where none
   * is found, to a shoulder beside it or the best end that is reached (`endCost`).
   */
  climb(a: number, b: number, top: number): PlanePoint[] {
    const { ground, wide } = this;
    const head: PlanePoint[] = [];
    const tail: PlanePoint[] = [];
    let [from, to] = [a, b];
    /** What the top is shut in with, as far as it was looked for. */
    let shut: ReadonlyMap<number, number> | null = null;
    /** What shuts an end in, where every place about it was looked at. */
    let closed: WayBlock | null = null;
    /** Whether a search for the way out of a place stopped at its count. */
    let spent = false;
    /** Moves an end out of the place it is shut in at. */
    const leave = (end: 'from' | 'to', most: number): 'open' | 'moved' | 'shut' => {
      const pocket = wide.pocket(end === 'from' ? from : to, most);
      if (!pocket) return 'open';
      const way = wide.escape(pocket, most);
      if (typeof way === 'string') {
        if (end === 'to') shut = pocket;
        if (way === 'none') closed ??= wide.closing(pocket);
        else spent = true;
        return 'shut';
      }
      const places = way.places.slice(0, -1);
      if (end === 'from') head.push(...places);
      else tail.unshift(...places.reverse());
      if (end === 'from') from = way.to;
      else to = way.to;
      return 'moved';
    };
    const lineOf = (nodes: readonly number[], before = head) => [
      ...before,
      ...this.better(nodes).map(placeOf),
    ];
    // The lattice may leave out the highest places to stand.
    if (ground.nodeHeight(b) < top - LAY.top)
      tail.push(...(wide.up(placeOf(b), top - LAY.top, LAY.endWithin) ?? []).slice(1));
    const start = leave('from', WIDE.pocket);
    const summit = leave('to', WIDE.pocket);
    const nodes = start === 'shut' || summit === 'shut' ? null : this.seek(from, to);
    if (nodes) return [...head, ...nodes.map(placeOf), ...tail];
    this.wides++;
    let got = wide.find(from, to);
    const first = { nodes: got.nodes, before: [...head] };
    // Either end may stand on a terrace that only finer places lead off.
    for (const end of ['to', 'from'] as const)
      if (!got.found && leave(end, WIDE.terrace) === 'moved') got = wide.find(from, to);
    if (got.found) return [...lineOf(got.nodes), ...tail];
    if (!got.spent && !spent) closed ??= got.reason;
    // No way for a walker was found: one with a few places over the limits.
    got = wide.find(from, to, true);
    // What stops a walker is known only where there was nothing left to look at.
    this.reason = closed ?? 'effort';
    const rough = got.found ? this.closer([...lineOf(got.nodes), ...tail]) : [];
    const cut = this.within(rough);
    if (got.found && cut.length === rough.length) return rough;
    const costOf = (x: number, y: number) =>
      endCost(top - ground.height(x, y), planeDistance(x, y, ...placeOf(b)));
    let best = lineOf(first.nodes, first.before);
    let cost = costOf(...best[best.length - 1]!);
    for (const node of this.beside(b, shut, (x, y) => costOf(x, y) < Math.min(0, cost))) {
      got = wide.find(from, node);
      if (!got.found) continue;
      best = lineOf(got.nodes);
      cost = costOf(...placeOf(node));
      break;
    }
    return cut.length > 0 && costOf(...cut[cut.length - 1]!) < cost ? cut : best;
  }

  /** The best shoulders beside a top `b`, some way apart, that are not shut in, with it or alone. */
  private beside(
    b: number,
    pocket: ReadonlyMap<number, number> | null,
    good: (x: number, y: number) => boolean,
  ): number[] {
    const { ground, wide } = this;
    const step = 4;
    const reach = Math.floor(LAY.shoulderWithin / LAY.lattice / step);
    const top = ground.nodeHeight(b);
    const places: { node: number; cost: number }[] = [];
    for (let j = -reach; j <= reach; j++)
      for (let i = -reach; i <= reach; i++) {
        const node = nodeId(nodeI(b) + i * step, nodeJ(b) + j * step);
        const p = placeOf(node);
        if (!ground.open(node) || !good(...p)) continue;
        const cost = endCost(top - ground.nodeHeight(node), planeDistance(...p, ...placeOf(b)));
        places.push({ node, cost });
      }
    places.sort((p, q) => p.cost - q.cost || p.node - q.node);
    const shut = new Set(pocket?.keys());
    const out: number[] = [];
    for (const { node } of places) {
      if (out.length >= WIDE.shoulders) break;
      const p = placeOf(node);
      if (shut.has(node) || out.some((q) => planeDistance(...p, ...placeOf(q)) < WIDE.apart))
        continue;
      const alone = wide.pocket(node, WIDE.pocket);
      if (!alone) out.push(node);
      else for (const n of alone.keys()) shut.add(n);
    }
    return out;
  }

  /** A line as far as a trail may go over the limits, `LAY.rough` places of it, less where none. */
  private within(line: PlanePoint[]): PlanePoint[] {
    const bad: BadPlace[] = [];
    let end = line.length;
    for (let k = 1; k < line.length && bad.length <= LAY.rough; k++)
      if (!this.ground.passes(...line[k - 1]!, ...line[k]!, PASS, bad))
        if (bad.length > LAY.rough) end = k;
    return line.slice(0, end);
  }

  /** A line with what of it does not pass laid over finer places, where that leaves fewer such. */
  private closer(line: PlanePoint[]): PlanePoint[] {
    const out: PlanePoint[] = [];
    let from = 0;
    for (const [a, b] of failing(line, this.ground, 2 * LAY.lattice)) {
      const way = this.wide.beside([...line[a]!], [...line[b]!]);
      if (!way) continue;
      out.push(...line.slice(from, a), ...way.slice(0, -1));
      from = b;
    }
    return [...out, ...line.slice(from)];
  }

  /** The nodes of a way that is not the best one, laid anew in a corridor round it where one goes. */
  private better(nodes: readonly number[]): number[] {
    const out = [nodes[0]!];
    let into = -1;
    for (let i = 0; i < nodes.length - 1;) {
      let [length, j, flat] = [0, i, Infinity];
      for (let k = i + 1; k < nodes.length && length < 1.25 * LAY.piece; k++) {
        length += planeDistance(...placeOf(nodes[k - 1]!), ...placeOf(nodes[k]!));
        // The flattest node of the last part, or the way's end.
        const slope = k === nodes.length - 1 ? -1 : this.ground.nodeSlope(nodes[k]!);
        if (length > 0.75 * LAY.piece || slope < 0) if (slope < flat) [flat, j] = [slope, k];
      }
      const part = nodes.slice(i, j + 1);
      const cells = this.guide.along(part.flatMap(placeOf));
      const got = this.pieces.find(cells, part[0]!, part[part.length - 1]!, into);
      this.fixes += got.fixes;
      const laid = got.nodes ?? part;
      for (let k = 1; k < laid.length; k++) out.push(laid[k]!);
      into = moveOf(out[out.length - 2]!, out[out.length - 1]!);
      i = j;
    }
    return out;
  }

  /** The nodes from `a` to `b` in the corridor round a way (x, y pairs). */
  along(a: number, b: number, way: ArrayLike<number>): number[] | null {
    this.tries++;
    return this.lay(this.guide.along(way), a, b);
  }

  /** All pieces along the guide; null at the first that cannot be done, its cells made dear. */
  private lay(cells: readonly number[], a: number, b: number): number[] | null {
    const cuts = this.cut(cells);
    const nodes = [a];
    let into = -1;
    const over = Math.round(LAY.overlap / LAY.guide);
    for (let k = 1; k < cuts.length; k++) {
      const last = k === cuts.length - 1;
      const start = nodes[nodes.length - 1]!;
      const end = last ? b : cuts[k]!.node;
      if (end === start) continue;
      const part = cells.slice(cuts[k - 1]!.at, cuts[k]!.at + 1 + (last ? 0 : over));
      const key = `${start},${into},${end};${part.join()}`;
      let got = this.kept.get(key);
      if (!got) {
        got = this.pieces.find(part, start, end, into);
        this.fixes += got.fixes;
        // One that cannot be done is sought again: what its search closed stays closed.
        if (got.nodes) this.kept.set(key, got);
      }
      if (!got.nodes) {
        this.guide.makeDear(got.stuck);
        return null;
      }
      for (let i = 1; i < got.nodes.length; i++) nodes.push(got.nodes[i]!);
      into = got.last;
    }
    return nodes;
  }

  /** Where the guide is cut into pieces: at the flattest node near each mark. */
  private cut(cells: readonly number[]): { at: number; node: number }[] {
    const per = Math.round(LAY.piece / LAY.guide);
    const cuts = [{ at: 0, node: -1 }];
    const slack = Math.round(per / 4);
    for (let i = 0; ;) {
      const mark = i + per;
      if (mark >= cells.length - per / 2) break;
      let best = { at: mark, node: -1 };
      let least = Infinity;
      for (let k = mark - slack; k <= Math.min(mark + slack, cells.length - 1); k++) {
        const node = nodeAt(this.guide.x(cells[k]!), this.guide.y(cells[k]!));
        const slope = this.ground.nodeSlope(node) + (this.ground.open(node) ? 0 : 10);
        if (slope >= least) continue;
        least = slope;
        best = { at: k, node };
      }
      // On rough ground none of them may be stood on, but a node beside them.
      if (least >= 10)
        for (let k = mark - slack; k <= Math.min(mark + slack, cells.length - 1); k++)
          for (const node of nodesNear([this.guide.x(cells[k]!), this.guide.y(cells[k]!)], 40)) {
            if (!this.ground.open(node) || this.ground.nodeSlope(node) >= least) continue;
            least = this.ground.nodeSlope(node);
            best = { at: k, node };
          }
      cuts.push(best);
      i = best.at;
    }
    cuts.push({ at: cells.length - 1, node: -1 });
    return cuts;
  }
}
