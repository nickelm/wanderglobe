/**
 * Practice yards (P-065, WP-2.207): a few steps of free ground with posts to strike, a straw butt
 * and a rack, by a smithy and inside a town's gate, laid before fences and gardens take the ground.
 */
import * as exact from '../../../core/exact';
import type { Rng } from '../../../core/rng';
import { pointInPoly } from '../geom';
import { footprint, footprintCorners } from './lines';
import type { Footprint } from './lines';
import type { HeightAt } from './levels';
import { Taken } from './room';
import type { Room } from './room';
import type { GrownPlan, Prop } from './types';

export interface Yard {
  /** Where who teaches stands, looking `facing` (rad), and who learns. */
  master: [number, number];
  pupil: [number, number];
  facing: number;
  /** The smithy it belongs to, or null by a gate. */
  house: number | null;
  /** Where else who learns may stand, where that spot is taken or cut off. */
  others?: [number, number][];
  /** The height who teaches stands at, where that is a floor's and not the ground's (m). */
  floor?: number;
}

export interface YardGround {
  plan: GrownPlan;
  room: Room;
  ground: HeightAt;
  put(
    part: string,
    x: number,
    y: number,
    angle: number,
    r: Rng,
    o?: { gap?: number; tilt?: number },
  ): Prop | null;
}

/** Half its length and depth, how far off it may lie, and the most its ground may tilt (m). */
const YARD = { hu: 3.3, hv: 2.7, reach: 26, step: 1.5, tilt: 0.7 };
/** What stands in it: along it, toward its back, and turned from its front (rad). */
const SETTING: readonly [string, number, number, number][] = [
  ['straw-butt', -2.2, 1.9, 0.12],
  ['weapon-rack', 0.1, 2.2, 0],
  ['practice-post', 2.4, 1.3, -0.25],
  ['practice-post', 2.5, -0.9, -0.5],
];

/** The yards of a plan: one by each smithy as far as two, one inside each gate as far as two. */
export function practiceYards(o: YardGround, r: Rng): Yard[] {
  const g = o.plan.grown;
  const { x: fx, y: fy } = g.founded;
  const out: Yard[] = [];
  const smithies = g.houses.flatMap((h, k) =>
    h.type === 'smithy' && h.state !== 'burnt' && h.state !== 'ruined' ? [k] : [],
  );
  let laid = 0;
  for (const k of smithies) {
    if (laid === 2) break;
    const h = g.houses[k]!;
    const yard = lay(o, h.x, h.y, h.angle, k, h.plot, r.fork(`smithy${k}`));
    if (yard) laid++;
    if (yard) out.push(yard);
  }
  (o.plan.wall?.gates ?? []).slice(0, 2).forEach((q, k) => {
    const d = exact.hypot(q.x - fx, q.y - fy) || 1;
    const [ix, iy] = [(fx - q.x) / d, (fy - q.y) / d];
    const far = q.halfDepth + 14;
    const [x, y] = [q.x + ix * far, q.y + iy * far];
    const yard = lay(o, x, y, exact.atan2(iy, ix), null, -1, r.fork(`gate${k}`));
    if (yard) out.push(yard);
  });
  return out;
}

/** The nearest free ground to a point, on the plot it belongs to or on nobody's. */
function lay(
  o: YardGround,
  x: number,
  y: number,
  angle: number,
  house: number | null,
  own: number,
  r: Rng,
): Yard | null {
  const g = o.plan.grown;
  const near = g.plots.filter(
    (p, k) =>
      k !== own &&
      p.polygon.some(
        (_, i, q) => i % 2 === 0 && exact.hypot(q[i]! - x, q[i + 1]! - y) < YARD.reach + 30,
      ),
  );
  const n = Math.floor(YARD.reach / YARD.step);
  const spots: [number, number, number][] = [];
  for (let j = -n; j <= n; j++)
    for (let i = -n; i <= n; i++) {
      const d = YARD.step * exact.hypot(i, j);
      if (d <= YARD.reach) spots.push([d, i * YARD.step, j * YARD.step]);
    }
  spots.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  const [c, s] = [exact.cos(angle), exact.sin(angle)];
  const others = (f: Footprint): boolean => {
    const q = footprintCorners(f);
    q.push(f.x, f.y);
    for (let i = 0; i < q.length; i += 2)
      if (near.some((p) => pointInPoly(q[i]!, q[i + 1]!, p.polygon))) return true;
    return false;
  };
  for (const [, u, v] of spots) {
    const px = x + c * u - s * v;
    const py = y + s * u + c * v;
    for (const turn of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const a = angle + turn;
      const f = footprint(px, py, a, YARD.hu, YARD.hv);
      if (!o.room.free(f, 0.2) || others(f)) continue;
      const q = footprintCorners(f);
      const z = [0, 2, 4, 6].map((i) => o.ground(q[i]!, q[i + 1]!));
      if (Math.max(...z) - Math.min(...z) > YARD.tilt) continue;
      const at = (along: number, back: number): [number, number] => [
        px + f.ux * along - f.uy * back,
        py + f.uy * along + f.ux * back,
      ];
      const set = SETTING.map(([part, along, back, more]) =>
        // A part's front looks along its −y, which is the yard's front.
        o.put(part, ...at(along, back), a + more, r, { gap: 0.05, tilt: 0.6 }),
      );
      // Kept free of fences and gardens, and walked over.
      o.room.take(Taken.Soft, f);
      if (!set.some((p) => p)) return null;
      return {
        master: at(-0.2, 0.7),
        pupil: at(-0.2, -1.2),
        facing: exact.atan2(-f.ux, f.uy),
        house,
      };
    }
  }
  return null;
}
