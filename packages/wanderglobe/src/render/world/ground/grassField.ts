/**
 * The grass carpet's field (WP-2.49; `grassLayer.ts`): the patch of nodes round the eye on the
 * cube face's 1 m lattice, what is known of each, and what of it the GPU does not hold yet. No
 * renderer and no terrain in here, so its rules are unit-tested.
 *
 * - **Where a node lies.** A node keeps its place in the arrays for as long as it is in the patch:
 *   lattice point (i, j) lies at slot (i mod n) + n (j mod n). A shift of the patch therefore
 *   moves nothing: the nodes that stay are where they were, and the nodes of the new rim take
 *   the slots of those that left. The GPU reads the same layout through the patch's first node
 *   modulo n (`baseX`, `baseY`; `slotNode` in the layer).
 * - **What positions are relative to.** The anchor, which stays put over many shifts: the patch
 *   is rebased on a new one only when its center has moved `reanchor` m from it, so a shift
 *   rewrites no position either.
 * - **What goes to the GPU.** Only the nodes whose values changed since the last upload, as
 *   ranges of the arrays. A node computed again to the values it had is not a change. A shift by
 *   columns is the exception: its rim lies in every row of the arrays, and they go whole
 *   (RANGE_WHOLE).
 * - **What is owed.** A node queued for another look (`requeue`: a cause) stays owed it through
 *   the shifts that make the queue anew, until it is computed.
 * - **The steepness's change** (the rock's and the snow's ring of scree and thin snow) is kept
 *   per node and computed again only where one of the four nodes it reads, two nodes away each
 *   way, has changed, or where the patch's edge has moved over it.
 */
import { directionToCubeFace } from '../../../core/coords';
import type { CubeFace } from '../../../core/coords';
import { Vec3d } from '../../../core/vec3d';
import { ROOT_INPUTS } from './groundRoots';
import type { RootInput } from './groundRoots';

/** The field's lattice (m) and how far the eye moves before the patch shifts (m). */
export const FIELD_CELL = 1;
export const FIELD_STEP = 4;
/** The most nodes a field holds across: the widest treatment's reach (62 m) each way. */
export const FIELD_MAX = 2 * 62 + 1;
/**
 * How far the patch's center moves from the anchor its positions are relative to before they are
 * rebased (m): float32 keeps a position 94 m from the anchor to 8 µm.
 */
export const FIELD_REANCHOR = 32;

/** A node's state: not yet computed (no grass), computed, or waiting for its data tile. */
export const NODE_DONE = 1;
export const NODE_MISSING = 2;

/** What of a node the GPU does not hold: all its inputs, its position, its steepness's change. */
const CHANGED = 1;
const MOVED = 2;
const STEEP = 4;
/** The node's steepness's change is to be computed again. */
const STALE = 8;

/**
 * Nodes apart at most for two changes to go in one range, and the most ranges an input takes: a
 * write of a range costs a call, which is worth more than the few kilobytes of a gap. Where the
 * ranges so joined cover more than RANGE_WHOLE of the buffer, the input goes whole, in one call:
 * a strip of the patch's rows is one range, but a strip of its columns lies across every row of
 * the buffer, and a shift by columns therefore sends what a shift always sent. (A range a row
 * would be 125 calls an input for a few kilobytes; which is cheaper is to be measured in a
 * browser, and these three numbers are what to change.)
 */
const RANGE_GAP = 32;
const RANGE_MOST = 16;
const RANGE_WHOLE = 0.5;

/** What an upload wrote: nodes (an input each counted), floats' bytes and ranges. */
export interface FieldUpload {
  cells: number;
  bytes: number;
  ranges: number;
  /** The arrays went whole (a new field, or the GPU may not have the last whole one yet). */
  whole: boolean;
}

/** A patch's nodes nearest its center first, ties row by row; kept per patch size. */
const orders = new Map<number, Int32Array>();
function nearestFirst(n: number): Int32Array {
  let order = orders.get(n);
  if (!order) {
    const c = n >> 1;
    const d = (k: number) => ((k % n) - c) ** 2 + (Math.floor(k / n) - c) ** 2;
    // A stable sort, so equal distances stay row by row.
    order = Int32Array.from(Array.from({ length: n * n }, (_, k) => k).sort((p, q) => d(p) - d(q)));
    orders.set(n, order);
  }
  return order;
}

const mod = (v: number, n: number) => ((v % n) + n) % n;

/** Nodes across a field that reaches `reach` m each way. */
export function fieldNodes(reach: number): number {
  return Math.min(FIELD_MAX, 2 * Math.ceil(reach / FIELD_CELL) + 1);
}

export class GrassField {
  readonly face: CubeFace;
  /** Nodes across, and nodes per unit of the face's uv. */
  readonly n: number;
  readonly scale: number;
  /** Lattice index of the patch's first node. */
  i0: number;
  j0: number;
  /** The ground point the positions are relative to. */
  anchor: Vec3d;
  /** The ground point the patch was last laid round. */
  center: Vec3d;
  /**
   * Per node, four floats each, by slot: position relative to the anchor and raw height; up and
   * the grass the ground's look does not decide (0..1); the biome's color (linear) and the
   * forest's density; aridity, glaciation, farmable and habitability; the slope (m per m) and 1
   * on a town's green, 2 on a park; the position modulo the wave period and the steepness's
   * change per meter there (for the covers' edges, as the terrain's derivatives give them).
   */
  readonly data: Record<RootInput, Float32Array>;
  /** Per node, by slot: 0 (not computed), NODE_DONE or NODE_MISSING. */
  readonly state: Uint8Array;
  /** Nodes to compute (patch indices b n + a), nearest the center first, and the next to take. */
  queue: Int32Array;
  next = 0;
  /** The next patch index to mow after a change (`mowNext`); n² when there is nothing to mow. */
  mown: number;
  /** Nodes emptied by shifts and steepness's changes computed, since the field was made. */
  readonly work = { emptied: 0, steep: 0 };
  /** Everything goes to the GPU at the next upload. */
  private whole = true;
  private readonly flags: Uint8Array;
  private readonly changed: Int32Array;
  private changes = 0;
  private readonly stale: Int32Array;
  private stales = 0;
  private readonly scratch: Int32Array;
  /**
   * Per slot: the node was queued to be looked at again (`requeue`) and has not been computed
   * since. A shift makes the queue anew, and these are still owed their look after it.
   */
  private readonly due: Uint8Array;
  /** A node's values before it is computed again, as bits. */
  private readonly before = new Float32Array(ROOT_INPUTS.length * 4);
  private readonly beforeBits = new Uint32Array(this.before.buffer);
  private readonly after = new Float32Array(ROOT_INPUTS.length * 4);
  private readonly afterBits = new Uint32Array(this.after.buffer);

  /** A field round `ground` reaching `reach` m, nothing computed, on a planet of radius `R`. */
  constructor(ground: Readonly<Vec3d>, reach: number, R: number) {
    const uv = directionToCubeFace(ground.clone().normalize());
    const n = fieldNodes(reach);
    this.face = uv.face;
    this.n = n;
    this.scale = ((Math.PI / 2) * R) / FIELD_CELL;
    this.i0 = Math.floor(uv.u * this.scale) - (n >> 1);
    this.j0 = Math.floor(uv.v * this.scale) - (n >> 1);
    this.anchor = ground.clone();
    this.center = ground.clone();
    this.data = Object.fromEntries(
      ROOT_INPUTS.map((k) => [k, new Float32Array(n * n * 4)]),
    ) as Record<RootInput, Float32Array>;
    this.state = new Uint8Array(n * n);
    this.flags = new Uint8Array(n * n);
    this.changed = new Int32Array(n * n);
    this.stale = new Int32Array(n * n);
    this.scratch = new Int32Array(n * n);
    this.due = new Uint8Array(n * n);
    this.queue = nearestFirst(n).slice();
    this.mown = n * n;
  }

  /** The patch's first node modulo n: the slot of patch node (a, b) is found from it. */
  get baseX(): number {
    return mod(this.i0, this.n);
  }
  get baseY(): number {
    return mod(this.j0, this.n);
  }

  /** The slot of patch node `k` (b n + a). */
  slotOf(k: number): number {
    const n = this.n;
    return mod(this.i0 + (k % n), n) + n * mod(this.j0 + Math.floor(k / n), n);
  }

  /**
   * Whether the next node in the queue was never computed: the carpet has a hole there until it
   * is, where a node queued for another look draws what it had.
   */
  get nextOwed(): boolean {
    return this.next < this.queue.length && this.state[this.slotOf(this.queue[this.next]!)] === 0;
  }

  /** Nodes waiting to be computed. */
  get pending(): number {
    return this.queue.length - this.next;
  }

  /** Whether an upload would write anything (after `settle`). */
  get unsent(): boolean {
    return this.whole || this.changes > 0;
  }

  /**
   * Lays the patch round `ground`: the nodes that stay keep their slots and values, those of the
   * new rim (and those that were not computed) are emptied and queued, nearest the center first.
   * False, with nothing done, where the patch cannot be kept (another cube face, another size):
   * the caller makes a new field.
   */
  shift(ground: Readonly<Vec3d>, reach: number, R: number, reanchor = FIELD_REANCHOR): boolean {
    const n = this.n;
    const uv = directionToCubeFace(ground.clone().normalize());
    if (uv.face !== this.face || fieldNodes(reach) !== n) return false;
    if (((Math.PI / 2) * R) / FIELD_CELL !== this.scale) return false;
    const i0 = Math.floor(uv.u * this.scale) - (n >> 1);
    const j0 = Math.floor(uv.v * this.scale) - (n >> 1);
    const di = i0 - this.i0;
    const dj = j0 - this.j0;
    this.i0 = i0;
    this.j0 = j0;
    const { state } = this;
    const bx = this.baseX;
    const by = this.baseY;
    for (let b = 0; b < n; b++) {
      const row = n * ((by + b) % n);
      const wasRow = b + dj >= 0 && b + dj < n;
      for (let a = 0; a < n; a++) {
        const s = row + ((bx + a) % n);
        const was = wasRow && a + di >= 0 && a + di < n;
        if (was && state[s] === NODE_DONE) continue;
        // A node that was in the patch and never computed is empty already, here and on the GPU.
        if (!was || state[s] !== 0) this.empty(s, a, b);
      }
    }
    // The patch's edge has moved: the steepness's change reads other nodes within two of it.
    const edge = (x: number, y: number) => {
      if (x >= 0 && y >= 0 && x < n && y < n) this.markStale(row(by, y, n) + ((bx + x) % n));
    };
    for (let a = 0; a < n; a++)
      for (let q = 0; q < 4; q++) {
        const e = q < 2 ? q : n - 4 + q;
        edge(a, e);
        edge(e, a);
        edge(a, e - dj);
        edge(e - di, a);
      }
    this.center = ground.clone();
    if (this.anchor.distanceTo(ground) >= reanchor) this.rebase(ground);
    // The queue anew: what is not computed, nearest the new center first, and after it the
    // computed nodes that were queued for another look and not reached before the shift.
    const order = nearestFirst(n);
    const todo = this.scratch;
    let count = 0;
    let owed = 0;
    for (let q = 0; q < order.length; q++) {
      const k = order[q]!;
      const s = this.slotOf(k);
      if (state[s] !== NODE_DONE) todo[count++] = k;
      else if (this.due[s]) owed++;
    }
    for (let q = 0; owed > 0 && q < order.length; q++) {
      const k = order[q]!;
      const s = this.slotOf(k);
      if (state[s] === NODE_DONE && this.due[s]) {
        todo[count++] = k;
        owed--;
      }
    }
    this.queue = todo.slice(0, count);
    this.next = 0;
    // A shift while mowing: the rows not reached yet are somewhere else in the new patch.
    this.mown = this.mown < n * n ? 0 : n * n;
    return true;
  }

  /** The positions relative to `ground` from here on. */
  private rebase(ground: Readonly<Vec3d>): void {
    const { pos } = this.data;
    const dx = this.anchor.x - ground.x;
    const dy = this.anchor.y - ground.y;
    const dz = this.anchor.z - ground.z;
    for (let s = 0; s < this.state.length; s++) {
      if (this.state[s] !== NODE_DONE) continue;
      pos[s * 4] = pos[s * 4]! + dx;
      pos[s * 4 + 1] = pos[s * 4 + 1]! + dy;
      pos[s * 4 + 2] = pos[s * 4 + 2]! + dz;
      this.mark(s, MOVED);
      // The distances between nodes may round another way.
      this.markStale(s);
    }
    this.anchor = ground.clone();
  }

  /** Empties slot `s`, patch node (a, b): no values, not computed. */
  private empty(s: number, a: number, b: number): void {
    for (const name of ROOT_INPUTS) this.data[name].fill(0, s * 4, s * 4 + 4);
    this.state[s] = 0;
    this.due[s] = 0;
    this.work.emptied++;
    this.mark(s, CHANGED);
    this.touch(a, b);
  }

  private mark(s: number, what: number): void {
    const f = this.flags[s]!;
    if ((f & (CHANGED | MOVED | STEEP)) === 0) this.changed[this.changes++] = s;
    this.flags[s] = f | what;
  }

  private markStale(s: number): void {
    if (this.flags[s]! & STALE) return;
    this.flags[s]! |= STALE;
    this.stale[this.stales++] = s;
  }

  /** Patch node (a, b) has a new slope or position: the nodes that read it are stale. */
  private touch(a: number, b: number): void {
    const n = this.n;
    const bx = this.baseX;
    const by = this.baseY;
    for (let d = -2; d <= 2; d++) {
      if (a + d >= 0 && a + d < n) this.markStale(row(by, b, n) + ((bx + a + d) % n));
      if (d !== 0 && b + d >= 0 && b + d < n) this.markStale(row(by, b + d, n) + ((bx + a) % n));
    }
  }

  /**
   * Queues the patch nodes `which` picks again, nearest the center first, after those waiting
   * (their values stay).
   */
  requeue(which: (k: number) => boolean): void {
    const n = this.n;
    const rest = this.queue.subarray(this.next);
    const waiting = new Uint8Array(n * n);
    for (let q = 0; q < rest.length; q++) waiting[rest[q]!] = 1;
    const order = nearestFirst(n);
    const queue = this.scratch;
    queue.set(rest);
    let count = rest.length;
    for (let q = 0; q < order.length; q++) {
      const k = order[q]!;
      if (waiting[k] === 0 && which(k)) {
        queue[count++] = k;
        this.due[this.slotOf(k)] = 1;
      }
    }
    this.queue = queue.slice(0, count);
    this.next = 0;
  }

  /** Before slot `s` is computed again: remembers its values. */
  begin(s: number): void {
    this.read(s, this.before);
  }

  /**
   * After slot `s`, patch node `k`, was computed to `state`: a node whose values are the ones it
   * had is no change (its steepness's change apart, which is kept here and not the caller's).
   */
  end(s: number, k: number, state: number): void {
    this.state[s] = state;
    this.due[s] = 0;
    this.read(s, this.after);
    const { beforeBits: was, afterBits: now } = this;
    let same = true;
    for (let q = 0; q < was.length && same; q++) same = was[q] === now[q];
    if (same) return;
    this.mark(s, CHANGED);
    this.touch(k % this.n, Math.floor(k / this.n));
  }

  private read(s: number, into: Float32Array): void {
    let q = 0;
    for (const name of ROOT_INPUTS) {
      const a = this.data[name];
      for (let c = 0; c < 4; c++) into[q++] = a[s * 4 + c]!;
    }
    // The steepness's change, the last of them.
    into[q - 1] = 0;
  }

  /** Takes the grass off slot `s` (a town's paving): no change where it had none. */
  cut(s: number): void {
    const { up } = this.data;
    if (up[s * 4 + 3] === 0) return;
    up[s * 4 + 3] = 0;
    this.mark(s, CHANGED);
  }

  /**
   * The steepness's change per meter at the stale nodes, over two nodes each way, as the
   * terrain's fragments take it from their derivatives. Call before asking `unsent`.
   */
  settle(): void {
    const n = this.n;
    const { pos, slope, wrapped } = this.data;
    const bx = this.baseX;
    const by = this.baseY;
    const steep = (s: number) => {
      const x = slope[s * 4]!;
      const y = slope[s * 4 + 1]!;
      const z = slope[s * 4 + 2]!;
      return Math.hypot(x, y, z);
    };
    const dist = (p: number, q: number) => {
      const x = pos[p * 4]! - pos[q * 4]!;
      const y = pos[p * 4 + 1]! - pos[q * 4 + 1]!;
      const z = pos[p * 4 + 2]! - pos[q * 4 + 2]!;
      return Math.max(Math.hypot(x, y, z), 1e-3);
    };
    this.work.steep += this.stales;
    for (let q = 0; q < this.stales; q++) {
      const s = this.stale[q]!;
      this.flags[s]! &= ~STALE;
      const a = mod((s % n) - bx, n);
      const b = mod(Math.floor(s / n) - by, n);
      const a0 = Math.max(0, a - 2);
      const a1 = Math.min(n - 1, a + 2);
      const b0 = Math.max(0, b - 2);
      const b1 = Math.min(n - 1, b + 2);
      const r = row(by, b, n);
      const p0 = r + ((bx + a0) % n);
      const p1 = r + ((bx + a1) % n);
      const q0 = row(by, b0, n) + ((bx + a) % n);
      const q1 = row(by, b1, n) + ((bx + a) % n);
      const cu = a1 > a0 ? Math.abs(steep(p1) - steep(p0)) / dist(p1, p0) : 0;
      const cv = b1 > b0 ? Math.abs(steep(q1) - steep(q0)) / dist(q1, q0) : 0;
      const change = Math.fround(Math.hypot(cu, cv));
      if (change === wrapped[s * 4 + 3]) continue;
      wrapped[s * 4 + 3] = change;
      this.mark(s, STEEP);
    }
    this.stales = 0;
  }

  /**
   * Writes what the GPU does not hold into `out` (the inputs' arrays there, at least n² nodes
   * long) and names the ranges written through `range` (input, first float, floats); with `whole`,
   * or for a field not yet sent, every node and no range (the whole array is to go).
   */
  flush(
    out: Readonly<Record<RootInput, Float32Array>>,
    range: (name: RootInput, start: number, count: number) => void,
    whole = false,
  ): FieldUpload {
    this.settle();
    const n = this.n;
    const all = whole || this.whole;
    const sent: FieldUpload = { cells: 0, bytes: 0, ranges: 0, whole: all };
    const slots = this.changed.subarray(0, this.changes).sort();
    if (all) {
      for (const name of ROOT_INPUTS) out[name].set(this.data[name]);
      sent.cells = ROOT_INPUTS.length * n * n;
      sent.bytes = sent.cells * 16;
      sent.ranges = ROOT_INPUTS.length;
    } else if (slots.length > 0) {
      for (const name of ROOT_INPUTS) {
        const mask = CHANGED | (name === 'pos' ? MOVED : name === 'wrapped' ? STEEP : 0);
        const from = this.data[name];
        const to = out[name];
        // The changed nodes of this input, as ranges: a gap of few nodes goes with them.
        const runs = this.runs(slots, mask);
        for (let r = 0; r < runs.length; r += 2) {
          const start = runs[r]! * 4;
          const count = (runs[r + 1]! - runs[r]! + 1) * 4;
          to.set(from.subarray(start, start + count), start);
          range(name, start, count);
          sent.cells += count / 4;
          sent.bytes += count * 4;
          sent.ranges++;
        }
      }
    }
    for (let q = 0; q < slots.length; q++) this.flags[slots[q]!]! &= STALE;
    this.changes = 0;
    this.whole = false;
    return sent;
  }

  /**
   * The sorted `slots` flagged with `mask` as runs (first, last), joined over gaps of RANGE_GAP
   * nodes and then over the smallest gaps left until there are RANGE_MOST at most; one run of
   * every node where those cover more than RANGE_WHOLE of them.
   */
  private runs(slots: Int32Array, mask: number): number[] {
    let runs: number[] = [];
    for (let q = 0; q < slots.length; q++) {
      const s = slots[q]!;
      if ((this.flags[s]! & mask) === 0) continue;
      if (runs.length > 0 && s - runs[runs.length - 1]! <= RANGE_GAP) runs[runs.length - 1] = s;
      else runs.push(s, s);
    }
    const count = runs.length / 2;
    if (count <= RANGE_MOST) return runs;
    // The gaps that stay: the widest.
    const gaps: number[] = [];
    for (let r = 2; r < runs.length; r += 2) gaps.push(runs[r]! - runs[r - 1]!);
    const least = gaps.slice().sort((a, b) => b - a)[RANGE_MOST - 2]!;
    const joined = [runs[0]!, runs[1]!];
    let kept = 0;
    for (let r = 2; r < runs.length; r += 2) {
      const gap = runs[r]! - runs[r - 1]!;
      if (gap >= least && kept < RANGE_MOST - 1) {
        kept++;
        joined.push(runs[r]!, runs[r + 1]!);
      } else joined[joined.length - 1] = runs[r + 1]!;
    }
    runs = joined;
    let covered = 0;
    for (let r = 0; r < runs.length; r += 2) covered += runs[r + 1]! - runs[r]! + 1;
    return covered > RANGE_WHOLE * this.n * this.n ? [0, this.n * this.n - 1] : runs;
  }
}

/** The first slot of patch row `b`, the patch's first row at `by`. */
function row(by: number, b: number, n: number): number {
  return n * ((by + b) % n);
}
