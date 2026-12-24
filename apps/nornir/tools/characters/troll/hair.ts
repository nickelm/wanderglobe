/** The troll's hair (P-051): a mane that has met many branches, brows, ear and tail tufts, a beard. */
import { rng } from '@nickelm/wanderglobe/core';
import type { MeshData } from '../skinMesh';
import type { V3 } from '../vec';
import { trollForms, trollMarks } from './body';
import { figure, gradient, near, settle, smooth } from './sdf';
import type { Form } from './sdf';
import type { Stand } from './stand';
import { Growth, unit } from './strand';
import type { Patch } from './strand';

/** The hair's box in the troll's image; a lock takes a slice of it. */
export const HAIR_PATCH: Patch = [4 / 1024, 888 / 1024, 500 / 1024, 1018 / 1024];

/** Sides and rings of a lock, how many of the locks there are, and how much wider they get. */
export interface LockLevel {
  sides: number;
  rings: number;
  keep: number;
  wide: number;
}
const LEVELS: readonly LockLevel[] = [
  { sides: 3, rings: 6, keep: 1, wide: 1 },
  { sides: 3, rings: 3, keep: 0.5, wide: 1.45 },
  { sides: 3, rings: 2, keep: 0.22, wide: 2.2 },
];

export interface Lock {
  root: V3;
  /** Which way it starts, and what it bends toward. */
  start: V3;
  fall: V3;
  length: number;
  wide: number;
  /** How far it keeps off the skin (m). */
  off: number;
  /** Whether a pot on the head has it under it. */
  under?: boolean;
}

/**
 * Grows locks over the skin; those of `some` alone lie as they do among them all. Each takes a
 * slice of `patch`, `0.14` of its width.
 */
export function grow(
  s: Pick<Stand, 'rig'>,
  forms: readonly Form[],
  locks: readonly Lock[],
  level: number,
  key: string,
  {
    some = () => true,
    patch = HAIR_PATCH,
    levels = LEVELS,
    soft = 0.45,
    // Wide soon after the root, then to a point.
    taper = (t) => 0.6 + 1.5 * t - 1.75 * t * t,
  }: {
    some?: (l: Lock) => boolean;
    patch?: Patch;
    levels?: readonly LockLevel[];
    /** How far the locks shade as one mass (`Growth.tube`). */
    soft?: number;
    /** A lock's width from root (0) to tip (1). */
    taper?: (t: number) => number;
  } = {},
): MeshData {
  const g = new Growth(s, forms);
  const { sides, rings, keep, wide } = levels[level];
  const r = rng(1983, `characters/${key}`);
  // The same locks at every level: each has a number, and the far ones keep the lowest.
  const rank = locks.map(() => r.nextFloat());
  const slice = locks.map(() => r.nextFloat());
  const most = [...rank].sort((a, b) => a - b)[Math.max(0, Math.ceil(keep * locks.length) - 1)];
  for (const [i, l] of locks.entries()) {
    if (rank[i] > most || !some(l)) continue;
    const path: { at: V3; wide: number; thick: number }[] = [];
    const { path: all, face } = fallOf(forms, l, slice[i]);
    for (let k = 0; k < rings; k++) {
      const t = k / (rings - 1);
      const w = l.wide * wide * (t === 1 ? 0 : taper(t));
      path.push({ at: all[Math.round(t * (all.length - 1))], wide: w, thick: 0.34 * w });
    }
    const x = patch[0] + (patch[2] - patch[0]) * 0.86 * slice[i];
    const box: Patch = [x, patch[1], x + 0.14 * (patch[2] - patch[0]), patch[3]];
    g.tube(path, face, sides, box, l.root, soft);
  }
  return g.mesh();
}

/** The way a lock takes over the skin, in short steps, and the skin's normal at its root. */
export function fallOf(
  forms: readonly Form[],
  l: Lock,
  slice: number,
): { path: V3[]; face: [number, number, number] } {
  let at = [...l.root] as [number, number, number];
  let dir = unit(l.start);
  const fine = 15;
  const side = unit([l.start[2] + 1e-3, 0, -l.start[0]]);
  const path: V3[] = [at];
  for (let k = 1; k <= fine; k++) {
    const t = k / fine;
    // It falls, and wanders on the way.
    const sway = 0.15 * Math.sin(6.5 * t + 9 * slice);
    dir = unit([
      dir[0] + 0.34 * l.fall[0] * (0.4 + t) + sway * side[0],
      dir[1] + 0.34 * l.fall[1] * (0.4 + t),
      dir[2] + 0.34 * l.fall[2] * (0.4 + t) + sway * side[2],
    ]);
    at = [0, 1, 2].map((c) => at[c] + (dir[c] * l.length) / fine) as typeof at;
    const f = figure(near(forms, at, 0.12));
    const d = f(...at);
    if (d < l.off) {
      const n = gradient(f, at[0], at[1], at[2], 3e-3);
      at = [0, 1, 2].map((c) => at[c] + (l.off - d) * n[c]) as typeof at;
    }
    path.push(at);
  }
  return { path, face: gradient(figure(near(forms, l.root, 0.1)), ...l.root, 3e-3) };
}

/** The mane as far as a hat covers it. */
export const trollHair = (s: Stand, level: number): MeshData => hairOf(s, level, true);
/** What a hat leaves to be seen: the mane's lower edge, brows, ears and tail. */
export const trollTufts = (s: Stand, level: number): MeshData => hairOf(s, level, false);

function hairOf(s: Stand, level: number, under: boolean): MeshData {
  const m = trollMarks(s);
  const H = m.size;
  const all = trollForms(s);
  const forms = all.filter((f) =>
    ['head', 'cheek', 'brow', 'neck', 'trunk', 'shoulder', 'ear', 'tail'].includes(f.name),
  );
  const bare = figure(forms);
  const r = rng(1983, 'troll/hair');
  const locks: Lock[] = [];
  const [, hy, hz] = m.head;
  // ---- The mane: evenly over the skull, from the brow back and down to the neck ----
  const n = 270;
  for (let i = 0; i < n; i++) {
    const y = 1 - (1.55 * (i + 0.5)) / n;
    const a = i * 2.399963;
    const q = Math.sqrt(1 - y * y);
    const d: V3 = [q * Math.sin(a), y, q * Math.cos(a)];
    // The face stays free: the hairline runs high over the brow and down before the ears.
    const line = 0.62 - 0.75 * smooth(0.35, 0.95, Math.abs(d[0]));
    if (d[2] > -0.05 && d[1] < line) continue;
    if (d[2] <= -0.05 && d[1] < -0.35) continue;
    // Room for the ears, which stick out of it.
    const beside = smooth(0.45, 0.8, Math.abs(d[0]));
    if (beside > 0.5 && d[1] < 0.3 && d[2] > -0.45) continue;
    const root = settle(
      bare,
      [d[0] * 0.24 * H, hy + 0.05 * H + d[1] * 0.25 * H, hz - 0.02 * H + d[2] * 0.26 * H],
      6,
    );
    const wild = () => 0.55 * (r.nextFloat() - 0.5);
    // No parting: near the middle a lock may go either way.
    const part = Math.sign(d[0] + 0.5 * (r.nextFloat() - 0.5));
    const crown = smooth(0.5, 0.95, d[1]);
    locks.push({
      root: root.map((v, k) => v - 0.02 * d[k]) as unknown as V3,
      start: [
        d[0] * 0.9 + (0.3 * crown + 0.12) * part + wild(),
        0.5 * d[1] + 0.5 * wild(),
        d[2] * 0.7 - 0.55 - 0.45 * beside + wild(),
      ],
      fall: [0.22 * part + 0.3 * wild(), -0.95, -0.35 - 0.5 * beside + 0.3 * wild()],
      length: H * (0.24 + 0.2 * r.nextFloat() + 0.05 * (1 - crown)),
      wide: H * (0.03 + 0.032 * r.nextFloat()),
      off: 0.018 + 0.04 * r.nextFloat(),
      under: d[1] > -0.1,
    });
  }
  // ---- Over the middle, combed back by the last fir it walked through ----
  for (let i = 0; i < 16; i++) {
    const a = 0.24 + 0.075 * i;
    const d: V3 = [0.14 * Math.sin(i * 2.4), Math.sin(a + 0.45), Math.cos(a + 0.45)];
    const root = settle(
      bare,
      [d[0] * 0.24 * H, hy + 0.05 * H + d[1] * 0.25 * H, hz - 0.02 * H + d[2] * 0.26 * H],
      6,
    );
    locks.push({
      root: root.map((v, k) => v - 0.02 * d[k]) as unknown as V3,
      start: [2.2 * d[0], 0.75 * d[1], -0.7],
      fall: [d[0], -0.6, -0.8],
      length: H * (0.22 + 0.1 * r.nextFloat()),
      wide: H * 0.05,
      off: 0.02 + 0.03 * r.nextFloat(),
      under: true,
    });
  }
  // ---- Brows, that sweep up and out ----
  for (const x of [1, -1])
    for (let i = 0; i < 7; i++) {
      const t = i / 6;
      const p: V3 = [
        x * H * (0.04 + 0.14 * t),
        hy + H * (0.135 - 0.045 * t),
        hz + H * (0.235 - 0.075 * t),
      ];
      locks.push({
        root: settle(bare, p, 5),
        start: [x * (0.35 + 0.9 * t), 0.75 - 0.35 * t, 0.7 - 0.3 * t],
        fall: [0.5 * x, -0.45, -0.1],
        length: H * (0.075 + 0.055 * t + 0.02 * r.nextFloat()),
        wide: H * 0.019,
        off: 0.008,
      });
    }
  // ---- Out of the ears ----
  for (const x of [1, -1])
    for (let i = 0; i < 3; i++)
      locks.push({
        root: [x * H * (0.235 + 0.03 * i), hy + H * (0.02 - 0.03 * i), hz + H * -0.02],
        start: [x * (0.5 + 0.2 * i), 0.5 - 0.5 * i, 1],
        fall: [0.3 * x, -0.4, 0.1],
        length: H * 0.1,
        wide: H * 0.016,
        off: 0.005,
      });
  // ---- The tail's end ----
  const [, py, pz] = m.hip;
  const end: V3 = [0.23, py - 0.3, pz - 1.08];
  for (let i = 0; i < 12; i++) {
    const a = i * 2.4;
    const c = 0.05 + 0.045 * (i % 3);
    locks.push({
      root: [end[0] - 0.02, end[1] - 0.06 + 0.012 * (i % 4), end[2] + 0.04],
      start: [0.25 + c * 9 * Math.cos(a) * 0.4, 1, -0.6 + c * 9 * Math.sin(a) * 0.4],
      fall: [0.05, -0.12, -0.25],
      length: 0.24 + 0.1 * r.nextFloat(),
      wide: 0.036,
      off: 0,
    });
  }
  return grow(s, forms, locks, level, 'hair', {
    some: (l) => (l.under ?? false) === under,
  });
}

export function trollBeard(s: Stand, level: number): MeshData {
  const m = trollMarks(s);
  const H = m.size;
  const [, hy, hz] = m.head;
  const forms = trollForms(s).filter(
    (f) => !['nose', 'nostril', 'mouth', 'lid', 'socket'].includes(f.name),
  );
  const bare = figure(forms.filter((f) => ['head', 'cheek', 'lip'].includes(f.name)));
  const r = rng(1983, 'troll/beard');
  const locks: Lock[] = [];
  for (let row = 0; row < 3; row++)
    for (let i = 0; i < 15; i++) {
      const t = (i + 0.5 * (row % 2)) / 14.5 - 0.5;
      const a = t * 2.9;
      const p: V3 = [
        Math.sin(a) * 0.2 * H,
        hy + H * (-0.275 + 0.17 * Math.abs(t) ** 1.5 * 2 - 0.028 * row),
        hz + H * (0.05 + 0.18 * Math.cos(a) - 0.035 * row),
      ];
      locks.push({
        root: settle(bare, p, 6),
        start: [0.6 * Math.sin(a), -0.5, 0.7 * Math.cos(a)],
        fall: [0.1 * (r.nextFloat() - 0.5), -0.9, -0.1],
        length: H * (0.2 + 0.12 * r.nextFloat() - 0.1 * Math.abs(t)),
        wide: H * (0.026 + 0.01 * r.nextFloat()),
        off: 0.012,
      });
    }
  return grow(s, forms, locks, level, 'beard');
}
