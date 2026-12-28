/**
 * Massive walls (P-069, WP-2.209): a thick wall of mud or mud brick is laid bay by bay between
 * the openings it already has, and its windows are whole bays with a small, deep hole. So the
 * depth of the wall shows wherever one looks into it, and nothing is stuck on to it.
 */
import { baysOf, type Bay, type Draft } from './composeDraft';
import { massesOf } from './grammarMasses';
import { free, standing, WALL_PART, type WallPiece } from './composeWalls';

/** The narrowest bay that takes a window (m), and how far a window keeps from what stands there. */
const WINDOW_BAY = 1.7;
const BESIDE = 0.5;

/** Lays every wall. Doors, shop fronts and stairs have taken their places before. */
export function layMassive(d: Draft, pieces: WallPiece[]): void {
  // What stands of a fallen house is laid by `composeRuin.ts`.
  if (!standing(d)) return;
  const r = d.rng.fork('massive walls');
  const open = d.rng.fork('massive windows');
  const share = d.rule.windows ?? 0.6;
  const { arcade = 0 } = (d.shape.court && d.rule.court) || {};
  for (const p of pieces) {
    const holes = [...p.holes].sort((a, b) => a.s - b.s);
    const bays: Bay[] = [];
    let from = 0;
    for (const h of [...holes, { s: p.run.length, width: 0 }]) {
      const to = h.s - h.width / 2;
      for (const b of baysOf(to - from, d.bay, from > 0)) bays.push({ ...b, at: b.at + from });
      from = h.s + h.width / 2;
    }
    // Few openings to the lane and behind; a house looks into its court.
    const { side } = p.run;
    const k = p.inner
      ? share * 1.3
      : side === 'front'
        ? share
        : side === 'back'
          ? share * 0.45
          : share * 0.35;
    for (const b of bays) {
      const draws = [open.nextFloat(), open.nextFloat()] as const;
      const clear = !p.blank && b.width >= WINDOW_BAY && free(p, b.at - BESIDE, b.at + BESIDE);
      let part = wallOf(p, b);
      if (clear && p.inner && p.story === 0 && draws[1] < arcade && b.width > 2.1)
        part = 'arcade-mud-bay';
      else if (clear && draws[0] < k)
        part = (p.story ? d.rule.upperWindow : undefined) ?? d.rule.window;
      else if (clear && !p.inner && side !== 'front' && !p.story && draws[1] < 0.3)
        // A blind side has at least a hole for the air.
        part = 'wall-mud-vent-bay';
      const size = { width: b.width, height: p.level.h };
      const index = d.onWall(part, p.run, b.at, p.level.y0, size, r);
      (p.laid ??= []).push({ ...b, index });
      if (part === 'arcade-mud-bay') niche(d, p, b, part);
    }
  }
}

/** An open room behind an arch: a body can go in. */
function niche(d: Draft, p: WallPiece, b: Bay, part: string): void {
  const { info } = d.part(part);
  const [w, h] = info.opening!;
  const half = (w * b.width) / info.size[0] / 2;
  const { run } = p;
  const at = run.ax[0] !== 0 ? run.x + run.ax[0] * b.at : run.z + run.ax[2] * b.at;
  d.niches.push({
    mass: massesOf(d.shape).indexOf(p.mass),
    side: run.side,
    from: at - half,
    to: at + half,
    // The room's back wall; `max` where a kit is missing.
    deep: Math.max(1, -info.min[2] - 0.02),
    head: p.level.y0 + (h * p.level.h) / info.size[1] - 0.05,
  });
  if (info.min[2] > -1) return;
  // The bench along its back.
  d.solid('bench', 'block', run, b.at - half, b.at + half, -1.5, -0.9, 0, 0.42);
}

/** A blind bay, whole or half. Where its plaster has come off is the material's (`weathering.ts`). */
function wallOf(p: WallPiece, b: Bay): string {
  if (p.story) return 'wall-mud-upper-bay';
  return b.half ? 'wall-mud-half' : WALL_PART.mud;
}
