/**
 * Pole ladders to the roofs of a massive house that no stair leads up to, and from a lower terrace
 * to a higher one (P-069, WP-2.209). Bodies do not climb: under each ladder lies a flight of thin
 * floors, one a rung, on the line of the drawn rungs. A body walks up it and down it, and is never
 * stopped by it from the side (`floor` in `world/obstacles`).
 */
import type { Rng } from '../../../core/rng';
import type { V3 } from './composeTypes';
import { alongRun, facing, onRun, runOf, type Draft, type Run } from './composeDraft';
import { standing, type Walls } from './composeWalls';
import { LADDER } from './grammarCourts';
import { massesOf, rectOf, SIDES, type Mass, type Rect, type Side } from './grammarMasses';

/** A ladder against a side of a block: where along it (build-frame x or z). */
export interface Ladder {
  mass: number;
  side: Side;
  at: number;
}

const rungsOf = (rise: number): number => Math.ceil(rise / LADDER.rise - 1e-6);
/** How far a ladder stands out from its wall at its foot (m). */
export const ladderReach = (rise: number): number => LADDER.sill + rungsOf(rise) * LADDER.run;

/** Sets a ladder at `v` along a side of a block, from `y0` up to that block's terrace. */
export function setLadder(
  d: Draft,
  w: Walls,
  mass: number,
  side: Side,
  v: number,
  y0: number,
  r: Rng,
): void {
  const m = massesOf(d.shape)[mass]!;
  const run = runOf(rectOf(m), side);
  const s = alongRun(run, v);
  const y1 = m.eaves;
  const n = rungsOf(y1 - y0);
  const rise = (y1 - y0) / n;
  const out = ladderReach(y1 - y0);
  // The drawn ladder keeps the rungs' line, whatever its length.
  const { size } = d.part('ladder-poles').info;
  const k = (y1 - y0) / LADDER.made;
  d.put(
    'ladder-poles',
    onRun(run, s, y1, LADDER.sill),
    facing(run.out),
    [1, k, (n * LADDER.run) / (LADDER.made * LADDER.lean)],
    r,
  );
  d.put('ladder-sill', onRun(run, s, y1, 0), facing(run.out), [1, 1, 1], r);
  const half = size[0] / 2 + 0.04;
  d.solid('ladder', 'floor', run, s - half, s + half, -0.02, LADDER.sill, y1 - 0.08, y1);
  for (let i = 1; i < n; i++) {
    const top = y1 - i * rise;
    const at = LADDER.sill + (i - 1) * LADDER.run;
    d.solid('ladder', 'floor', run, s - half, s + half, at, at + LADDER.run, top - 0.05, top);
  }
  d.ladders.push({ mass, side, at: v });
  d.climbs.push({
    foot: onRun(run, s, y0, out + 0.55),
    landing: onRun(run, s, y1, LADDER.sill / 2),
    terrace: onRun(run, s, y1, -0.95),
  });
  // No opening behind it, on any story it passes.
  for (const p of w.pieces) {
    if (p.run.side !== side || Math.abs(faceOf(p.run) - faceOf(run)) > 0.02) continue;
    if (p.level.y0 + 0.1 > y1 || p.level.y0 + p.level.h < y0 + 0.1) continue;
    const q = alongRun(p.run, v);
    p.taken.push([q - 0.45, q + 0.45]);
  }
}

const faceOf = (run: Run): number => (run.out[0] !== 0 ? run.x * run.out[0] : run.z * run.out[2]);

/** Where one block's side rises over a lower block that leans on it. */
export function covered(o: Mass, m: Mass, side: Side): [number, number][] {
  const [r, q] = [rectOf(m), rectOf(o)];
  const gap =
    side === 'front'
      ? q.z0 - r.z1
      : side === 'back'
        ? r.z0 - q.z1
        : side === 'right'
          ? q.x0 - r.x1
          : r.x0 - q.x1;
  if (Math.abs(gap) > 0.02) return [];
  const [a, b, c, e] =
    side === 'front' || side === 'back' ? [r.x0, r.x1, q.x0, q.x1] : [r.z0, r.z1, q.z0, q.z1];
  const [lo, hi] = [Math.max(a, c), Math.min(b, e)];
  return hi - lo > 0.05 ? [[lo, hi]] : [];
}

/** Whether a point of a roof is clear of what stands there by `by` m. */
export const clearOnRoof = (d: Draft, mass: number, x: number, z: number, by: number): boolean =>
  d.onRoof.every(
    (q) => q.mass !== mass || Math.abs(q.x - x) > by + q.r || Math.abs(q.z - z) > by + q.r,
  );

/** The ladder on the strip that the grammar left behind the house for it. */
export function yardLadder(d: Draft, w: Walls, used: Rect[]): void {
  const l = d.shape.ladder;
  if (!l || !standing(d)) return;
  const m = massesOf(d.shape)[l.mass]!;
  const r = rectOf(m);
  setLadder(d, w, l.mass, l.side, l.at, -d.shape.drop, d.rng.fork('ladder'));
  used.push({ x0: l.at - 0.5, x1: l.at + 0.5, z0: r.z0 - 2.2, z1: r.z0 });
}

/** Ladders from the terraces a body can reach on to the roofs one story higher. */
export function upperLadders(d: Draft, w: Walls): void {
  const r = d.rng.fork('upper ladders');
  const all = massesOf(d.shape);
  const reached = new Set<number>(d.ladders.map((l) => l.mass));
  if (d.shape.stair) reached.add(d.shape.stair.mass);
  // Terraces of one height go on into each other.
  for (const i of [...reached])
    all.forEach((o, j) => {
      if (
        Math.abs(o.eaves - all[i]!.eaves) < 0.1 &&
        SIDES.some((s) => covered(o, all[i]!, s).length > 0)
      )
        reached.add(j);
    });
  all.forEach((m, i) => {
    const [u, place] = [r.nextFloat(), r.nextFloat()];
    if (reached.has(i) || u >= (d.rule.ladder ?? 0)) return;
    const spots: { side: Side; at: number; y0: number }[] = [];
    for (const j of reached) {
      const o = all[j]!;
      const rise = m.eaves - o.eaves;
      if (rise < 1 || rise > LADDER.most) continue;
      const q = rectOf(o);
      const need = ladderReach(rise) + 1.1;
      for (const side of SIDES) {
        const alongX = side === 'front' || side === 'back';
        if ((alongX ? q.z1 - q.z0 : q.x1 - q.x0) < need) continue;
        for (const [a, b] of covered(o, m, side))
          for (let v = a + 0.95; v <= b - 0.95; v += 0.25) {
            const face = side === 'front' || side === 'right' ? 1 : -1;
            const edge = rectOf(m);
            const c =
              (side === 'front'
                ? edge.z1
                : side === 'back'
                  ? edge.z0
                  : side === 'right'
                    ? edge.x1
                    : edge.x0) +
              (face * need) / 2;
            if (clearOnRoof(d, j, alongX ? v : c, alongX ? c : v, 0.9))
              spots.push({ side, at: v, y0: o.eaves });
          }
      }
    }
    if (!spots.length) return;
    const s = spots[Math.floor(place * spots.length)]!;
    setLadder(d, w, i, s.side, s.at, s.y0, r);
  });
  for (const c of d.climbs) mark(d, all, c.terrace, 0.6);
  for (const c of d.climbs) mark(d, all, c.foot, 0.7);
}

/** Keeps the roof about a point free of what is set down later. */
export function mark(d: Draft, all: Mass[], p: Readonly<V3>, r: number): void {
  all.forEach((m, mass) => {
    const q = rectOf(m);
    if (Math.abs(m.eaves - p[1]) < 0.1 && p[0] > q.x0 && p[0] < q.x1 && p[2] > q.z0 && p[2] < q.z1)
      d.onRoof.push({ mass, x: p[0], z: p[2], r });
  });
}

/** Cuts the gaps of a block's ladders out of its parapet's stretches along a side. */
export function ladderGaps(
  d: Draft,
  mass: number,
  side: Side,
  parts: [number, number][],
): [number, number][] {
  let out = parts;
  for (const l of d.ladders)
    if (l.mass === mass && l.side === side)
      out = out.flatMap(([a, b]): [number, number][] =>
        l.at + LADDER.gap <= a || l.at - LADDER.gap >= b
          ? [[a, b]]
          : [
              [a, l.at - LADDER.gap],
              [l.at + LADDER.gap, b],
            ],
      );
  return out;
}
