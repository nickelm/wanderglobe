/**
 * Massive walls (P-069, WP-2.209): a thick wall of mud or mud brick is laid bay by bay between
 * the openings it already has, and its windows are whole bays with a small, deep hole. So the
 * depth of the wall shows wherever one looks into it, and nothing is stuck on to it.
 */
import { baysOf, type Bay, type Draft } from './composeDraft';
import { massesOf } from './grammarMasses';
import { broken, free, remains, standing, WALL_PART, type WallPiece } from './composeWalls';

/** The narrowest bay that takes a window (m), and how far a window keeps from what stands there. */
const WINDOW_BAY = 1.7;
const BESIDE = 0.5;

/** Lays every wall. Doors, shop fronts and stairs have taken their places before. */
export function layMassive(d: Draft, pieces: WallPiece[]): void {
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
      const clear =
        standing(d) && !p.blank && b.width >= WINDOW_BAY && free(p, b.at - BESIDE, b.at + BESIDE);
      let part = wallOf(d, p, b, draws[1]);
      if (clear && p.inner && p.story === 0 && draws[1] < arcade && b.width > 2.1)
        part = 'arcade-mud-bay';
      else if (clear && draws[0] < k)
        part = (p.story ? d.rule.upperWindow : undefined) ?? d.rule.window;
      lay(d, p, b, part, r);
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

/** A blind bay: whole, half, or one whose plaster has come off. */
function wallOf(d: Draft, p: WallPiece, b: Bay, draw: number): string {
  // A narrow strip beside an opening is plastered with it.
  if (p.level.kind === 'brick' && b.width > 1.6) return WALL_PART.brick;
  if (p.story) return 'wall-mud-upper-bay';
  if (b.half) return 'wall-mud-half';
  const worn = d.house.state === 'abandoned' ? 0.5 : 0.13 * (1 - d.house.wealth);
  return draw > 1 - worn ? 'wall-mud-worn-bay' : WALL_PART.mud;
}

function lay(d: Draft, p: WallPiece, b: Bay, part: string, r: Draft['rng']): void {
  const share = remains(d, p.story, r);
  if (share <= 0) return;
  const clip = share < 1 ? broken(d, p, b, share, r) : [];
  d.onWall(part, p.run, b.at, p.level.y0, { width: b.width, height: p.level.h }, r, { clip });
}
