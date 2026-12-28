/** A body with the game's limits walked along a line over the drawn ground, for the walk tools. */
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { KinematicBody } from '../src/world/body';
import type { SettlementFrame } from '../src/world/settlements/frame';
import { PATH_LIMITS } from '../src/world/walk';
import type { WalkGround } from '../src/world/walk';

/** The body goes on by so much a tick, its aim so far ahead (m). */
const [AHEAD, STRIDE] = [0.5, 0.15];
/** How far aside of the line a held body tries to pass (m), and over how long a stretch. */
const ASIDE = [0.5, 1, 2, 4, 8];
const STRETCH = [4, 10, 24];

export interface Held {
  lat: number;
  lon: number;
  at: number;
  why: string;
  /** The rise over the next 0.6 m of its way (rise over run). */
  grade: number;
  /** How far aside of the line the body passed (m); null where it did not. */
  aside: number | null;
  /** The slope of the hill there over 100 m (rise over run). */
  hill?: number;
  /** Within 30 m of a crossing's middle, its stream's width (m). */
  stream?: number;
}

export const latLon = (d: Readonly<Vec3d>) => ({
  lat: Number((Math.asin(d.y) / DEG).toFixed(6)),
  lon: Number((Math.atan2(d.x, d.z) / DEG).toFixed(6)),
});

/** Walks a body along `line` (m in the frame's plane) and tells where it is held (`peakTrails.preview.ts`). */
export function walked(
  frame: SettlementFrame,
  ground: WalkGround,
  line: readonly [number, number][],
  R: number,
  back: boolean,
): Held[] {
  // The game's body (Nornir's `movement.ts`, D-700).
  const { climb, stand, footprint } = PATH_LIMITS;
  const body = new KinematicBody(
    R,
    { height: (d) => ground.height(d) ?? null, waterLevel: () => null },
    {
      ...{ height: 1.8, radius: 0.35, footprint, step: 0.35, stepDown: 0.3 },
      ...{ climb: climb + 1e-5, probe: 0.6, stand: stand + 1e-5, gravity: 9.81 },
    },
  );
  const P = back ? [...line].reverse() : line;
  const s = [0];
  for (let i = 1; i < P.length; i++)
    s.push(s[i - 1]! + Math.hypot(P[i]![0] - P[i - 1]![0], P[i]![1] - P[i - 1]![1]));
  const total = s.at(-1)!;
  let k = 1;
  const at = (m: number, off = 0): Vec3d => {
    while (k < P.length - 1 && s[k]! < m) k++;
    while (k > 1 && s[k - 1]! > m) k--;
    const long = Math.max(1e-9, s[k]! - s[k - 1]!);
    const t = Math.max(0, Math.min(1, (m - s[k - 1]!) / long));
    const [a, b] = [P[k - 1]!, P[k]!];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    return new Vec3d(
      ...frame.toSphere(a[0] + dx * t - (dy / long) * off, a[1] + dy * t + (dx / long) * off),
    );
  };
  /** Whether a body gets from `from` to `to` (m along the line) by a way `off` m aside of it. */
  const passes = (from: number, to: number, off: number): boolean => {
    const ease = Math.max(2, Math.abs(off));
    const aside = (m: number) => {
      const t = Math.max(0, Math.min(1, (m - from) / ease, (to - m) / ease));
      return off * t * t * (3 - 2 * t);
    };
    body.place(at(from));
    let aim = from + AHEAD;
    for (let ticks = 0; aim < to && ticks < 40 * (to - from + 2 * Math.abs(off)); ticks++) {
      const goal = at(aim, aside(aim));
      move.copy(goal).addScaled(body.spot, -goal.dot(body.spot)).scale(R);
      const left = move.length();
      if (left < AHEAD - 0.1) {
        aim += 0.1;
        continue;
      }
      const step = body.step(move.clone().scale(STRIDE / left), 1 / 60);
      if (step.moved < 0.01) return false;
    }
    return aim >= to;
  };
  const round = (m: number): { to: number; aside: number } | null => {
    for (const aside of ASIDE)
      for (const long of STRETCH) {
        const from = Math.max(0, m - Math.max(3, aside + 1));
        const to = Math.min(total, m + long + aside);
        if (passes(from, to, aside) || passes(from, to, -aside)) return { to, aside };
      }
    return null;
  };
  const held: Held[] = [];
  const move = new Vec3d();
  body.place(at(0));
  let aim = AHEAD;
  for (let ticks = 0; aim < total && ticks < 20 * total + 1000; ticks++) {
    const to = at(aim);
    move.copy(to).addScaled(body.spot, -to.dot(body.spot)).scale(R);
    const left = move.length();
    if (left < AHEAD - 0.1) {
      aim += 0.1;
      continue;
    }
    const was = body.height;
    const spot = body.spot.clone();
    const step = body.step(move.clone().scale(STRIDE / left), 1 / 60);
    if (step.moved >= 0.01 || step.blocked === null) continue;
    const on = spot.addScaled(move, 0.6 / left / R).normalize();
    const grade = ((ground.height(on) ?? NaN) - was) / 0.6;
    const where = latLon(body.spot);
    const why = String(step.blocked);
    const way = round(aim);
    held.push({
      ...where,
      at: Math.round(back ? total - aim : aim),
      why,
      grade: Number(grade.toFixed(3)),
      aside: way?.aside ?? null,
    });
    aim = way ? way.to + AHEAD : aim + 2;
    body.place(at(Math.min(total, aim - AHEAD)));
  }
  if (aim < total) throw new Error('a body did not come to the end of its line');
  return held;
}
