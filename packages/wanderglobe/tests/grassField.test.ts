/**
 * The grass carpet's field (`grassField.ts`): its nodes keep their slots while the patch shifts,
 * a shift empties its rim alone, the steepness's change is computed again exactly where what it
 * reads has changed, and only nodes whose values changed go to the GPU.
 */
import { describe, expect, it } from 'vitest';
import { cubeFaceUvToDirection } from '../src/core/coords';
import { Vec3d } from '../src/core/vec3d';
import {
  FIELD_STEP,
  fieldNodes,
  GrassField,
  NODE_DONE,
  NODE_MISSING,
} from '../src/render/world/ground/grassField';
import { ROOT_INPUTS } from '../src/render/world/ground/groundRoots';

const R = 50_000;
const REACH = 30;

/** A ground point `x`, `y` m from a place well inside a cube face. */
function at(x: number, y: number): Vec3d {
  const d = new Vec3d();
  const scale = (Math.PI / 2) * R;
  cubeFaceUvToDirection(2, 0.4 + x / scale, 0.45 + y / scale, d);
  return d.scale(R);
}

/** A node's values from its lattice point alone; `bump` changes the slope there. */
function compute(f: GrassField, k: number, bump = 0, state = NODE_DONE): void {
  const n = f.n;
  const i = f.i0 + (k % n);
  const j = f.j0 + Math.floor(k / n);
  const s = f.slotOf(k);
  const d = new Vec3d();
  cubeFaceUvToDirection(f.face, i / f.scale, j / f.scale, d);
  const h = 40 + 9 * Math.sin(i / 5) * Math.cos(j / 7);
  f.begin(s);
  const { pos, up, color, landform, slope, wrapped } = f.data;
  pos.set(
    [d.x * (R + h) - f.anchor.x, d.y * (R + h) - f.anchor.y, d.z * (R + h) - f.anchor.z, h],
    s * 4,
  );
  up.set([d.x, d.y, d.z, (i * 7 + j * 3) % 5 === 0 ? 0 : 1], s * 4);
  color.set([0.1, 0.2, 0.05, 0.3], s * 4);
  landform.set([0.2, 0, 1, 0.5], s * 4);
  slope.set(
    [Math.sin(i / 3) * 0.4 + bump, 0.1 * Math.cos(j / 4), Math.sin((i + j) / 6) * 0.3, 0],
    s * 4,
  );
  wrapped[s * 4] = i % 97;
  wrapped[s * 4 + 1] = j % 89;
  wrapped[s * 4 + 2] = 5;
  f.end(s, k, state);
}

/** Computes `most` queued nodes. */
function work(f: GrassField, most = Infinity): void {
  for (let q = 0; q < most && f.pending > 0; q++) compute(f, f.queue[f.next++]!);
}

/**
 * The steepness's change at every node as the field computed it before, at every upload
 * (`upload` of `grassLayer.ts` up to 2027-01-01), over patch nodes: the reference.
 */
function steepnessBefore(f: GrassField): Float32Array {
  const n = f.n;
  const { pos, slope } = f.data;
  const out = new Float32Array(n * n);
  const at = (a: number, b: number) => f.slotOf(b * n + a);
  const steep = (k: number) => Math.hypot(slope[k * 4]!, slope[k * 4 + 1]!, slope[k * 4 + 2]!);
  const dist = (p: number, q: number) =>
    Math.max(
      Math.hypot(
        pos[p * 4]! - pos[q * 4]!,
        pos[p * 4 + 1]! - pos[q * 4 + 1]!,
        pos[p * 4 + 2]! - pos[q * 4 + 2]!,
      ),
      1e-3,
    );
  for (let b = 0; b < n; b++)
    for (let a = 0; a < n; a++) {
      const a0 = Math.max(0, a - 2);
      const a1 = Math.min(n - 1, a + 2);
      const b0 = Math.max(0, b - 2);
      const b1 = Math.min(n - 1, b + 2);
      const p0 = at(a0, b);
      const p1 = at(a1, b);
      const q0 = at(a, b0);
      const q1 = at(a, b1);
      const cu = a1 > a0 ? Math.abs(steep(p1) - steep(p0)) / dist(p1, p0) : 0;
      const cv = b1 > b0 ? Math.abs(steep(q1) - steep(q0)) / dist(q1, q0) : 0;
      out[b * n + a] = Math.hypot(cu, cv);
    }
  return out;
}

/** Nodes whose kept steepness's change is not the reference's. */
function steepnessOff(f: GrassField): number {
  f.settle();
  const want = steepnessBefore(f);
  let off = 0;
  for (let k = 0; k < f.n * f.n; k++) if (f.data.wrapped[f.slotOf(k) * 4 + 3] !== want[k]) off++;
  return off;
}

/** A GPU's buffers, and what a flush wrote to them. */
function gpu(f: GrassField) {
  const out = Object.fromEntries(
    ROOT_INPUTS.map((k) => [k, new Float32Array(f.n * f.n * 4)]),
  ) as Record<(typeof ROOT_INPUTS)[number], Float32Array>;
  return {
    out,
    flush: (whole = false) => {
      const ranges: [string, number, number][] = [];
      const sent = f.flush(out, (name, start, count) => ranges.push([name, start, count]), whole);
      return { sent, ranges };
    },
    /** Floats the buffers hold that the field does not. */
    behind: () => {
      let off = 0;
      for (const name of ROOT_INPUTS)
        for (let q = 0; q < out[name].length; q++)
          if (!Object.is(out[name][q], f.data[name][q])) off++;
      return off;
    },
  };
}

describe('the grass carpet’s field', () => {
  it('queues a new patch whole, nearest its center first', () => {
    const f = new GrassField(at(0, 0), REACH, R);
    const n = fieldNodes(REACH);
    expect(f.n).toBe(n);
    expect(f.pending).toBe(n * n);
    const c = n >> 1;
    expect(f.queue[0]).toBe(c * n + c);
    const far = (k: number) => ((k % n) - c) ** 2 + (Math.floor(k / n) - c) ** 2;
    for (let q = 1; q < f.queue.length; q++)
      expect(far(f.queue[q]!)).toBeGreaterThanOrEqual(far(f.queue[q - 1]!));
    expect(new Set(f.queue).size).toBe(n * n);
  });

  it('keeps every node in its slot while the patch shifts, and empties the rim alone', () => {
    const f = new GrassField(at(0, 0), REACH, R);
    const n = f.n;
    work(f);
    const slotOfLattice = new Map<string, number>();
    for (let k = 0; k < n * n; k++)
      slotOfLattice.set(`${f.i0 + (k % n)},${f.j0 + Math.floor(k / n)}`, f.slotOf(k));
    const before = Object.fromEntries(ROOT_INPUTS.map((k) => [k, f.data[k].slice()]));
    const [i0, j0] = [f.i0, f.j0];
    // No rebase: the anchor stays.
    expect(f.shift(at(5.2, -3.1), REACH, R, 1e9)).toBe(true);
    const [di, dj] = [Math.abs(f.i0 - i0), Math.abs(f.j0 - j0)];
    expect(di).toBeGreaterThan(3);
    expect(dj).toBeGreaterThan(1);
    const rim = n * n - (n - di) * (n - dj);
    expect(f.work.emptied).toBe(rim);
    expect(f.pending).toBe(rim);
    let kept = 0;
    for (let k = 0; k < n * n; k++) {
      const s = f.slotOf(k);
      const was = slotOfLattice.get(`${f.i0 + (k % n)},${f.j0 + Math.floor(k / n)}`);
      if (was === undefined) {
        // A node of the rim: empty, not computed, queued.
        expect(f.state[s]).toBe(0);
        for (const name of ROOT_INPUTS)
          expect([...f.data[name].subarray(s * 4, s * 4 + 4)]).toEqual([0, 0, 0, 0]);
        expect(f.queue.includes(k)).toBe(true);
        continue;
      }
      kept++;
      expect(s).toBe(was);
      expect(f.state[s]).toBe(NODE_DONE);
      for (const name of ROOT_INPUTS)
        for (let c = 0; c < (name === 'wrapped' ? 3 : 4); c++)
          expect(f.data[name][s * 4 + c]).toBe(before[name]![s * 4 + c]);
    }
    expect(kept).toBe(n * n - rim);
    // Nearest the new center first.
    const c = n >> 1;
    const far = (k: number) => ((k % n) - c) ** 2 + (Math.floor(k / n) - c) ** 2;
    for (let q = 1; q < f.queue.length; q++)
      expect(far(f.queue[q]!)).toBeGreaterThanOrEqual(far(f.queue[q - 1]!));
  });

  it('empties the nodes that were waiting for their data tile at a shift, as a new patch', () => {
    const f = new GrassField(at(0, 0), REACH, R);
    const n = f.n;
    work(f);
    const late = [n * 20 + 20, n * 21 + 40];
    for (const k of late) compute(f, k, 0, NODE_MISSING);
    const i0 = f.i0;
    f.shift(at(FIELD_STEP + 0.2, 0), REACH, R, 1e9);
    for (const k of late) {
      // The same lattice point, by its new patch index.
      const now = k - (f.i0 - i0);
      const s = f.slotOf(now);
      expect(f.state[s]).toBe(0);
      expect(f.data.pos[s * 4 + 3]).toBe(0);
      expect(f.queue.includes(now)).toBe(true);
    }
  });

  it('makes a new field of a patch on another face or of another size', () => {
    const f = new GrassField(at(0, 0), REACH, R);
    expect(f.shift(at(3, 3), REACH + 20, R)).toBe(false);
    expect(f.shift(new Vec3d(R, 0, 0), REACH, R)).toBe(false);
    expect(f.shift(at(3, 3), REACH, R * 2)).toBe(false);
    expect(f.i0).toBe(new GrassField(at(0, 0), REACH, R).i0);
  });

  it('rebases its positions only when the center has gone far from the anchor', () => {
    const f = new GrassField(at(0, 0), REACH, R);
    work(f);
    const anchor = f.anchor;
    const s = f.slotOf(f.n * 30 + 30);
    const lattice = [f.i0 + 30, f.j0 + 30];
    const x = f.data.pos[s * 4]!;
    f.shift(at(5, 0), REACH, R, 12);
    expect(f.anchor).toBe(anchor);
    expect(f.data.pos[s * 4]).toBe(x);
    f.shift(at(10, 0), REACH, R, 12);
    expect(f.anchor).toBe(anchor);
    const to = at(15, 0);
    f.shift(to, REACH, R, 12);
    expect(f.anchor.distanceTo(to)).toBe(0);
    expect(f.center.distanceTo(to)).toBe(0);
    // The same place, relative to the new anchor.
    const k = (lattice[1]! - f.j0) * f.n + lattice[0]! - f.i0;
    expect(f.slotOf(k)).toBe(s);
    expect(f.data.pos[s * 4]).toBe(Math.fround(x + (anchor.x - to.x)));
    // The rebased positions go to the GPU: at a shift along the buffer's rows, whose rim is a
    // range of a few rows, the positions of every node that stayed are sent besides.
    const g = gpu(f);
    work(f);
    g.flush();
    const before = f.anchor;
    f.shift(at(15, 13), REACH, R, 12);
    expect(f.anchor).not.toBe(before);
    const rebased = g.flush();
    expect(rebased.sent.whole).toBe(false);
    expect(g.behind()).toBe(0);
    const sent = (name: string) =>
      rebased.ranges.filter((r) => r[0] === name).reduce((sum, r) => sum + r[2] / 4, 0);
    expect(sent('pos')).toBe(f.n * f.n);
    expect(sent('up')).toBeLessThan(f.n * 14);
  });

  it('holds the steepness’s change as the old whole pass gave it, through computing and shifts', () => {
    const f = new GrassField(at(0, 0), REACH, R);
    const n = f.n;
    // Part of the patch computed: the reference reads empty nodes as the field does.
    work(f, 900);
    expect(steepnessOff(f)).toBe(0);
    work(f);
    expect(steepnessOff(f)).toBe(0);
    const all = f.work.steep;
    // One node's slope changes: the nodes two away each way, and between, and no more.
    compute(f, n * 30 + 30, 0.5);
    expect(steepnessOff(f)).toBe(0);
    expect(f.work.steep - all).toBe(9);
    // At the patch's edge, which clamps what is read.
    for (const k of [0, 1, n - 1, n * (n - 1), n * n - 1, n * 2 + 1]) compute(f, k, 0.3);
    expect(steepnessOff(f)).toBe(0);
    // Shifts along the rows, the columns and both, with the rim half computed, then whole.
    let x = 0;
    let y = 0;
    for (const [dx, dy] of [
      [4.3, 0],
      [0, 5.1],
      [-3.2, 2.4],
      [1.1, -6.3],
      [7.9, 8.2],
    ] as const) {
      const before = f.work.steep;
      f.shift(at((x += dx), (y += dy)), REACH, R, 1e9);
      expect(steepnessOff(f)).toBe(0);
      // The rim, the nodes beside it and the old and the new edge: a part of the patch.
      expect(f.work.steep - before).toBeLessThan(n * n * 0.5);
      work(f, 150);
      expect(steepnessOff(f)).toBe(0);
      work(f);
      expect(steepnessOff(f)).toBe(0);
    }
    // And with a rebase, which moves every position.
    f.shift(at(x + 5, y), REACH, R, 0);
    expect(steepnessOff(f)).toBe(0);
  });

  it('sends a new field whole, then only the nodes whose values changed', () => {
    const f = new GrassField(at(0, 0), REACH, R);
    const n = f.n;
    const g = gpu(f);
    work(f);
    expect(f.unsent).toBe(true);
    const first = g.flush();
    expect(first.sent.whole).toBe(true);
    expect(first.sent.cells).toBe(6 * n * n);
    expect(first.ranges).toEqual([]);
    expect(g.behind()).toBe(0);
    // Every node computed again to what it was: nothing to send.
    f.requeue(() => true);
    expect(f.pending).toBe(n * n);
    work(f);
    f.settle();
    expect(f.unsent).toBe(false);
    const none = g.flush();
    expect(none.sent.cells).toBe(0);
    expect(none.ranges).toEqual([]);
    // One node changes: its six inputs, and the steepness's change of the eight round it.
    compute(f, n * 30 + 30, 0.5);
    f.settle();
    expect(f.unsent).toBe(true);
    const one = g.flush();
    expect(g.behind()).toBe(0);
    const s = f.slotOf(n * 30 + 30);
    for (const name of ROOT_INPUTS.filter((k) => k !== 'wrapped'))
      expect(one.ranges.filter((r) => r[0] === name)).toEqual([[name, s * 4, 4]]);
    const steep = one.ranges.filter((r) => r[0] === 'wrapped');
    expect(steep.reduce((sum, r) => sum + r[2] / 4, 0)).toBeLessThan(6 * n);
    expect(f.unsent).toBe(false);
    // Grass cut where it stood goes; where none stood, nothing does.
    const grown = [...Array(n * n).keys()].find((k) => f.data.up[f.slotOf(k) * 4 + 3]! > 0)!;
    f.cut(f.slotOf(grown));
    expect(f.unsent).toBe(true);
    expect(g.flush().ranges).toEqual(ROOT_INPUTS.map((k) => [k, f.slotOf(grown) * 4, 4]));
    f.cut(f.slotOf(grown));
    expect(f.unsent).toBe(false);
    // Asked to send whole (the GPU may not have the last whole one): everything again.
    expect(g.flush(true).sent.cells).toBe(6 * n * n);
  });

  it('sends a shift’s rim: a strip of rows as one range, a strip of columns as the whole input', () => {
    const f = new GrassField(at(0, 0), REACH, R);
    const n = f.n;
    const g = gpu(f);
    work(f);
    g.flush();
    // Along the rows' axis of the buffer: four rows, and the two each side whose steepness's
    // change read across the old and the new edge.
    const j0 = f.j0;
    f.shift(at(0, 4.2), REACH, R, 1e9);
    const moved = f.j0 - j0;
    expect(f.work.emptied).toBe(moved * n);
    const rows = g.flush();
    expect(g.behind()).toBe(0);
    expect(rows.sent.whole).toBe(false);
    for (const name of ROOT_INPUTS.filter((k) => k !== 'wrapped'))
      expect(rows.ranges.filter((r) => r[0] === name).map((r) => r[2] / 4)).toEqual([moved * n]);
    expect(rows.sent.cells).toBeLessThanOrEqual(5 * moved * n + (moved + 8) * n);
    work(f);
    const filled = g.flush();
    expect(g.behind()).toBe(0);
    expect(filled.sent.cells).toBeLessThanOrEqual(6 * 8 * n);
    // Across them: the columns lie in every row of the buffer. Joined to sixteen ranges they
    // would cover nearly all of it, so each input goes whole in one call, as a shift always
    // sent it: 6 n² nodes, 16 B each.
    const emptied = f.work.emptied;
    const i0 = f.i0;
    f.shift(at(4.2, 4.2), REACH, R, 1e9);
    expect(f.j0 - j0).toBe(moved);
    expect(f.work.emptied - emptied).toBe((f.i0 - i0) * n);
    const columns = g.flush();
    expect(g.behind()).toBe(0);
    expect(columns.sent.whole).toBe(false);
    expect(columns.ranges.map((r) => [r[1], r[2] / 4])).toEqual(ROOT_INPUTS.map(() => [0, n * n]));
    expect(columns.sent.bytes).toBe(6 * n * n * 16);
    // The rim computed, a frame's worth at a time: a few narrow ranges, never the input.
    work(f, 40);
    const batch = g.flush();
    expect(g.behind()).toBe(0);
    expect(batch.sent.ranges).toBeLessThanOrEqual(6 * 16);
    expect(batch.sent.cells).toBeLessThan(6 * n * n * 0.25);
  });

  it('still owes a node its second look after a shift, until it is computed', () => {
    const f = new GrassField(at(0, 0), REACH, R);
    const n = f.n;
    work(f);
    // The lattice points owed a look, by the test's own count.
    const id = (k: number) => `${f.i0 + (k % n)},${f.j0 + Math.floor(k / n)}`;
    const owed = new Set<string>();
    const look = (most: number) => {
      for (let q = 0; q < most && f.pending > 0; q++) {
        const k = f.queue[f.next++]!;
        owed.delete(id(k));
        compute(f, k);
      }
    };
    /** After a shift: the new rim first, then what is owed and still in the patch, nearest first. */
    const shifted = (rim: number) => {
      const queue = [...f.queue.subarray(f.next)];
      expect(new Set(queue).size).toBe(queue.length);
      expect(queue.slice(0, rim).every((k) => f.state[f.slotOf(k)] === 0)).toBe(true);
      const rest = queue.slice(rim);
      expect(rest.every((k) => f.state[f.slotOf(k)] === NODE_DONE && owed.has(id(k)))).toBe(true);
      const inPatch = [...Array(n * n).keys()].filter(
        (k) => f.state[f.slotOf(k)] === NODE_DONE && owed.has(id(k)),
      );
      expect(rest.length).toBe(inPatch.length);
      const c = n >> 1;
      const far = (k: number) => ((k % n) - c) ** 2 + (Math.floor(k / n) - c) ** 2;
      for (let q = 1; q < rest.length; q++)
        expect(far(rest[q]!)).toBeGreaterThanOrEqual(far(rest[q - 1]!));
      return rest.length;
    };
    // A cause: the whole patch again. A hundred nodes are reached before the eye moves on.
    f.requeue(() => true);
    for (let k = 0; k < n * n; k++) owed.add(id(k));
    look(100);
    let i0 = f.i0;
    f.shift(at(4.2, 0), REACH, R);
    let rim = (f.i0 - i0) * n;
    expect(rim).toBeGreaterThan(0);
    // Every node that stayed and was not reached is still in the queue.
    expect(shifted(rim)).toBe(n * n - rim - 100);
    expect(f.nextOwed).toBe(true);
    look(rim);
    expect(f.nextOwed).toBe(false);
    // A second shift, the look part done: none lost, none twice.
    look(500);
    i0 = f.i0;
    const j0 = f.j0;
    f.shift(at(8.4, 4.2), REACH, R);
    rim = n * n - (n - (f.i0 - i0)) * (n - (f.j0 - j0));
    expect(shifted(rim)).toBeGreaterThan(0);
    look(Infinity);
    expect(owed.size).toBeGreaterThan(0);
    // All that are in the patch are looked at: a shift now queues its rim alone.
    i0 = f.i0;
    f.shift(at(12.6, 4.2), REACH, R);
    expect(f.pending).toBe((f.i0 - i0) * n);
  });

  it('queues again after those waiting, nearest first, none twice', () => {
    const f = new GrassField(at(0, 0), REACH, R);
    const n = f.n;
    work(f, n * n - 50);
    const waiting = [...f.queue.subarray(f.next)];
    f.requeue((k) => k % 3 === 0);
    expect([...f.queue.subarray(0, 50)]).toEqual(waiting);
    const more = [...f.queue.subarray(50)];
    expect(new Set(f.queue).size).toBe(f.queue.length);
    expect(more.every((k) => k % 3 === 0 && !waiting.includes(k))).toBe(true);
    expect(more.length).toBe(
      [...Array(n * n).keys()].filter((k) => k % 3 === 0 && !waiting.includes(k)).length,
    );
    const c = n >> 1;
    const far = (k: number) => ((k % n) - c) ** 2 + (Math.floor(k / n) - c) ** 2;
    for (let q = 1; q < more.length; q++)
      expect(far(more[q]!)).toBeGreaterThanOrEqual(far(more[q - 1]!));
  });

  it('costs an upload the nodes that changed (counts, and times with TIMES)', () => {
    // The widest patch, 125 nodes across, as the mix draws it.
    const f = new GrassField(at(0, 0), 62, R);
    const n = f.n;
    expect(n).toBe(125);
    const g = gpu(f);
    work(f);
    g.flush();
    // A rim on its way: a frame's nodes (some 40 on the user's machine) between two uploads.
    f.shift(at(0, 4.2), 62, R, 1e9);
    g.flush();
    const before = f.work.steep;
    work(f, 40);
    const sent = g.flush().sent;
    const steep = f.work.steep - before;
    // The old upload: the steepness's change of all n² nodes (7 hypot each), a loop over all for
    // the nodes not computed, six arrays copied whole and the shells' positions.
    expect(steep).toBeLessThanOrEqual(40 * 9);
    expect(sent.cells).toBeLessThan(6 * n * n * 0.05);
    expect(g.behind()).toBe(0);
    if (!process.env.TIMES) return;
    work(f);
    g.flush();
    // 40 nodes change, then an upload, many times over: the new one, and the old one's loops.
    const shells = new Float32Array(n * n * 3);
    const uploadBefore = () => {
      const want = steepnessBefore(f);
      const { pos, up, wrapped } = f.data;
      for (let k = 0; k < n * n; k++) wrapped[k * 4 + 3] = want[k]!;
      for (let k = 0; k < n * n; k++) if (f.state[k] !== NODE_DONE) up[k * 4 + 3] = 0;
      for (const name of ROOT_INPUTS) g.out[name].set(f.data[name]);
      for (let k = 0; k < n * n; k++) {
        shells[k * 3] = pos[k * 4]!;
        shells[k * 3 + 1] = pos[k * 4 + 1]!;
        shells[k * 3 + 2] = pos[k * 4 + 2]!;
      }
    };
    const time = (upload: () => void) => {
      let ms = 0;
      for (let round = 0; round < 260; round++) {
        for (let q = 0; q < 40; q++) compute(f, (round * 331 + q * 97) % (n * n), round * 0.01);
        const t0 = performance.now();
        upload();
        if (round >= 60) ms += performance.now() - t0;
      }
      return ms / 200;
    };
    const now = time(() => g.flush());
    const was = time(uploadBefore);
    console.log(
      `an upload after 40 nodes: steepness at ${steep} nodes (was ${n * n}), ` +
        `${sent.cells} node inputs in ${sent.ranges} ranges, ${sent.bytes} B ` +
        `(was ${6 * n * n}, ${6 * n * n * 16 + n * n * 12} B); ` +
        `${now.toFixed(3)} ms against ${was.toFixed(3)} ms in Node`,
    );
  });
});
