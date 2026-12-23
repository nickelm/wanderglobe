import { describe, expect, it } from 'vitest';
import type { ValleyAxis } from '../src/world/water/axis';
import { migrateRiver, riverRooms } from '../src/world/water/meanders';
import type { MeanderContext, MeanderResult } from '../src/world/water/meanders';
import type { PlanPoint } from '../src/world/water/planform';

const R = 500_000;
const STEP = 230;

/** A straight axis of `length` m along a great circle through 20° north, `side` m to its left. */
function straightAxis(length: number, width: number, side = 0): PlanPoint[] {
  const n = Math.round(length / STEP) + 1;
  const up = [Math.cos(0.35), Math.sin(0.35), 0];
  const east = [0, 0, -1];
  const north = [-Math.sin(0.35), Math.cos(0.35), 0];
  const along = east.map((v, i) => 0.8 * v + 0.6 * north[i]!);
  const left = east.map((v, i) => -0.6 * v + 0.8 * north[i]!);
  return Array.from({ length: n }, (_, i) => {
    const s = ((i / (n - 1) - 0.5) * length) / R;
    const p = up.map((v, k) => v * Math.cos(s) + along[k]! * Math.sin(s) + (left[k]! * side) / R);
    const l = Math.hypot(...p);
    return [p[0]! / l, p[1]! / l, p[2]! / l, width, (i / (n - 1)) * 30, i];
  });
}

interface Case {
  length?: number;
  width?: number;
  id?: number;
  share?: number | ((u: number) => number);
  slope?: number;
  left?: number;
  right?: number;
  wet?: (u: number) => boolean;
}

function run(o: Case = {}): { axis: PlanPoint[]; m: MeanderResult; width: number } {
  const width = o.width ?? 80;
  const axis = straightAxis(o.length ?? 40_000, width);
  const room = (v: number) => new Float32Array(axis.length).fill(v);
  const share = o.share ?? 1;
  const left = room(o.left ?? 1500);
  const right = room(o.right ?? 1500);
  const c: MeanderContext = {
    radius: R,
    salt: 4711,
    meander: typeof share === 'number' ? () => share : share,
    slope: () => o.slope ?? 0.0003,
    wet: o.wet ?? (() => false),
    left,
    right,
    floorLeft: left,
    floorRight: right,
  };
  return { axis, m: migrateRiver(axis, o.id ?? 3, c), width };
}

/** The line in the plane of its axis: meters along it, and to its left. */
function flat(axis: readonly PlanPoint[], line: readonly PlanPoint[]): [number, number][] {
  const a = axis[0]!;
  const b = axis[axis.length - 1]!;
  const n = [
    a[1]! * b[2]! - a[2]! * b[1]!,
    a[2]! * b[0]! - a[0]! * b[2]!,
    a[0]! * b[1]! - a[1]! * b[0]!,
  ];
  const l = Math.hypot(...n);
  const t = [
    (n[1]! * a[2]! - n[2]! * a[1]!) / l,
    (n[2]! * a[0]! - n[0]! * a[2]!) / l,
    (n[0]! * a[1]! - n[1]! * a[0]!) / l,
  ];
  const dot = (p: readonly number[], q: readonly number[]) =>
    p[0]! * q[0]! + p[1]! * q[1]! + p[2]! * q[2]!;
  return line.map((p) => [Math.atan2(dot(p, t), dot(p, a)) * R, Math.asin(dot(p, n) / l) * R]);
}

function lengthOf(p: readonly [number, number][]): number {
  let s = 0;
  for (let i = 1; i < p.length; i++)
    s += Math.hypot(p[i]![0] - p[i - 1]![0], p[i]![1] - p[i - 1]![1]);
  return s;
}

function sinuosity(axis: readonly PlanPoint[], line: readonly PlanPoint[]): number {
  return lengthOf(flat(axis, line)) / lengthOf(flat(axis, axis));
}

function selfCrossings(p: readonly [number, number][]): number {
  const turn = (a: number[], b: number[], c: number[]) =>
    (b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!);
  let count = 0;
  for (let i = 0; i + 1 < p.length; i++)
    for (let j = i + 2; j + 1 < p.length; j++) {
      const [a, b, c, d] = [p[i]!, p[i + 1]!, p[j]!, p[j + 1]!];
      if (turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0) count++;
    }
  return count;
}

/** Distances (m, straight) between the points where the line turns from one side to the other. */
function halfWaves(p: readonly [number, number][]): number[] {
  const out: number[] = [];
  let side = 0;
  let from = -1;
  for (let i = 2; i + 2 < p.length; i++) {
    let turn = 0;
    for (let k = i - 1; k <= i + 1; k++) {
      const [a, b, c] = [p[k - 1]!, p[k]!, p[k + 1]!];
      turn += (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    }
    if (side * turn < 0) {
      if (from >= 0) out.push(Math.hypot(p[i]![0] - p[from]![0], p[i]![1] - p[from]![1]));
      from = i;
    }
    if (turn !== 0) side = turn;
  }
  return out;
}

const mean = (v: readonly number[]) => v.reduce((a, x) => a + x, 0) / v.length;

describe('the meanders of a river (migrateRiver)', () => {
  it('keeps both ends in place and reads its attributes in order', () => {
    const { axis, m } = run({ length: 90_000 });
    const first = m.line[0]!;
    const last = m.line[m.line.length - 1]!;
    expect(first.slice(0, 6)).toEqual(axis[0]);
    expect(last.slice(0, 6)).toEqual(axis[axis.length - 1]);
    for (let i = 1; i < m.line.length; i++) {
      expect(m.line[i]![4]!).toBeGreaterThanOrEqual(m.line[i - 1]![4]!);
      expect(m.line[i]![5]!).toBeGreaterThanOrEqual(m.line[i - 1]![5]!);
    }
    for (const p of m.line) {
      expect(Math.hypot(p[0]!, p[1]!, p[2]!)).toBeCloseTo(1, 12);
      expect(p[3]).toBeCloseTo(80, 6);
    }
  });

  it('gives the same river again, and another one to every id', () => {
    const a = run({ id: 5 }).m;
    expect(run({ id: 5 }).m).toEqual(a);
    expect(run({ id: 6 }).m.line.length).not.toBe(a.line.length);
  });

  it('winds more the gentler the river is, and not at all where it does not meander', () => {
    const s = (o: Case) =>
      mean([1, 2, 3].map((id) => (({ axis, m }) => sinuosity(axis, m.line))(run({ ...o, id }))));
    const gentle = s({});
    const steep = s({ slope: 0.006, share: 0.6 });
    expect(gentle).toBeGreaterThan(1.4);
    expect(gentle).toBeLessThan(3);
    expect(steep).toBeLessThan(gentle - 0.2);
    const { axis, m } = run({ share: 0 });
    expect(m.line).toBe(axis);
    expect(m.oxbows).toEqual([]);
  });

  it('fades from a straight reach into a winding one, and runs straight through a lake', () => {
    const { axis, m, width } = run({
      length: 60_000,
      share: (u) => Math.min(1, Math.max(0, (u - 8) / 4)),
      wet: (u) => u > 22,
    });
    const p = flat(axis, m.line);
    const swing = (from: number, to: number) =>
      Math.max(
        ...p
          .filter((_, i) => m.line[i]![4]! > from && m.line[i]![4]! < to)
          .map((q) => Math.abs(q[1])),
      );
    expect(swing(0, 7)).toBeLessThan(0.1 * width);
    expect(swing(12, 21)).toBeGreaterThan(2 * width);
    expect(swing(23, 30)).toBeLessThan(0.5 * width);
  });

  it('never crosses itself', () => {
    for (let id = 0; id < 6; id++) {
      const { axis, m } = run({ id, length: 30_000, width: 40 + 25 * id });
      expect(selfCrossings(flat(axis, m.line))).toBe(0);
    }
  });

  it('keeps to its room on each side', () => {
    const { axis, m, width } = run({ left: 160, right: 1200 });
    const off = flat(axis, m.line).map((q) => q[1]);
    expect(Math.max(...off)).toBeLessThan(160 + 0.6 * width);
    expect(-Math.min(...off)).toBeGreaterThan(300);
    expect(-Math.min(...off)).toBeLessThan(1200);
  });

  it('bends at a wavelength of its width, no two bends alike', () => {
    const waves = (width: number) => {
      const { axis, m } = run({ width, length: 700 * width, left: 20 * width, right: 20 * width });
      return halfWaves(flat(axis, m.line)).map((v) => v / width);
    };
    for (const width of [40, 160]) {
      const v = waves(width);
      const mid = [...v].sort((a, b) => a - b)[v.length >> 1]!;
      expect(mid).toBeGreaterThan(3.5);
      expect(mid).toBeLessThan(9);
      const spread = Math.sqrt(mean(v.map((x) => (x - mean(v)) ** 2))) / mean(v);
      expect(spread).toBeGreaterThan(0.35);
    }
  });

  it('leaves oxbows beside the river, clear of it', () => {
    let count = 0;
    for (let id = 0; id < 4; id++) {
      const { m, width } = run({ id, length: 50_000 });
      count += m.oxbows.length;
      let nearest = Infinity;
      for (const o of m.oxbows)
        for (const p of o)
          for (const q of m.line)
            nearest = Math.min(
              nearest,
              (p[0]! - q[0]!) ** 2 + (p[1]! - q[1]!) ** 2 + (p[2]! - q[2]!) ** 2,
            );
      expect(Math.sqrt(nearest) * R).toBeGreaterThan(0.9 * width);
    }
    expect(count).toBeGreaterThan(4);
  });
});

describe('the rooms of rivers side by side (riverRooms)', () => {
  const axisAt = (side: number, width: number): ValleyAxis => {
    const points = straightAxis(20_000, width, side);
    const flatRoom = () => new Float32Array(points.length).fill(900);
    return {
      points,
      s: new Float64Array(points.length),
      ground: new Float32Array(points.length),
      left: flatRoom(),
      right: flatRoom(),
    };
  };

  it('parts the ground between two rivers by their widths', () => {
    const [a, b] = riverRooms([axisAt(0, 90), axisAt(1000, 30)], R, () => 1);
    for (let i = 5; i < 80; i++) {
      expect(a!.left[i]! + b!.right[i]!).toBeLessThan(1000);
      expect(a!.left[i]!).toBeGreaterThan(b!.right[i]!);
      expect(a!.right[i]).toBe(900);
      expect(b!.left[i]).toBe(900);
    }
  });

  it('gives a meandering river room of its own in a narrow valley', () => {
    const axis = axisAt(0, 100);
    axis.left.fill(20);
    const [free] = riverRooms([axis], R, () => 1);
    const [stiff] = riverRooms([axis], R, () => 0);
    expect(free!.left[10]!).toBeGreaterThan(400);
    expect(stiff!.left[10]!).toBeLessThan(200);
  });
});
