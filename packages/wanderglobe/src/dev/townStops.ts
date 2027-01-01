/**
 * Where a review place stands in a grown settlement (P-065). A plan follows its ground, its rivers
 * and its aligned roads, so a new world version moves its doors by tens of meters: the place's own
 * coordinates only bring the camera near, and once the settlement is planned the view is taken from
 * the plan itself. Pure: no three.js.
 */
import { DEG } from '../core/units';
import { Vec3d } from '../core/vec3d';
import { SettlementFrame } from '../world/settlements/frame';
import type { GrownPlan } from '../world/settlements/grown/types';
import type { PlaceView } from './places';

export const TOWN_SIGHTS = [
  'guildhall door',
  'guildhall room',
  'guildhall kitchen',
  'bell tower',
  'temple door',
  'temple room',
  'inn door',
  'inn room',
  'inn kitchen',
  'smithy',
  'practice yard',
  'notice board',
  'specialty',
  'street',
] as const;
/** What a place shows in its settlement. */
export type TownSight = (typeof TOWN_SIGHTS)[number];

/** A walker's eye (m). */
const EYE = 1.7;

type P2 = [number, number];

/**
 * The view of `sight` in `plan` nearest to `near` (a unit direction) and to the way it looks,
 * or null where the settlement has none. `radius` is the planet's (m).
 */
export function townStop(
  plan: Pick<GrownPlan, 'center' | 'streets' | 'grown' | 'wall'>,
  radius: number,
  sight: TownSight,
  near: Readonly<Vec3d>,
  heading: number,
): PlaceView | null {
  const frame = new SettlementFrame(plan.center, radius);
  const { houses, doors, places, streets, specialty } = plan.grown;
  let old: P2 = frame.toPlane(near.x, near.y, near.z);
  const far = (q: { x: number; y: number }): number => Math.hypot(q.x - old[0], q.y - old[1]);
  const inHouse = (x: number, y: number): boolean =>
    houses.some((h) => {
      const [c, s] = [Math.cos(h.angle), Math.sin(h.angle)];
      const [dx, dy] = [x - h.x, y - h.y];
      return (
        Math.abs(c * dx + s * dy) < h.halfLength + 0.8 &&
        Math.abs(c * dy - s * dx) < h.halfWidth + 0.8
      );
    });
  /** Whether no house stands between two points, but for the last `short` meters. */
  const clear = (a: P2, b: P2, short: number): boolean => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let d = 0; d < l - short; d += 0.5)
      if (inHouse(a[0] + ((b[0] - a[0]) * d) / l, a[1] + ((b[1] - a[1]) * d) / l)) return false;
    return true;
  };
  const view = (from: P2, to: P2, pitch: number, altitude?: number): PlaceView => ({
    spot: new Vec3d(...frame.toSphere(from[0], from[1])).normalize(),
    heading: Math.PI / 2 - Math.atan2(to[1] - from[1], to[0] - from[0]),
    pitch,
    height: EYE,
    ...(altitude === undefined ? {} : { altitude }),
  });
  /** The first of the points before `to`, at the turns and distances given, that sees it. */
  const before = (to: P2, out: number, turns: number[], dists: number[], short: number) => {
    for (const d of dists)
      for (const turn of turns) {
        const from: P2 = [to[0] + d * Math.cos(out + turn), to[1] + d * Math.sin(out + turn)];
        if (clear(from, to, short)) return view(from, to, 2 * DEG);
      }
    return null;
  };
  const nearest = <T extends { x: number; y: number }>(list: T[]): T[] =>
    list.sort((a, b) => far(a) - far(b));

  switch (sight) {
    case 'guildhall door':
    case 'inn door':
    case 'guildhall room':
    case 'inn room': {
      const type = sight.startsWith('inn') ? 'inn' : 'guildhall';
      const door = nearest(
        doors.filter((d) => d.enters !== null && houses[d.house]!.type === type),
      )[0];
      if (!door) return null;
      const at: P2 = [door.x, door.y];
      if (sight.endsWith('door'))
        return before(at, Math.atan2(door.outY, door.outX), [0, 0.4, -0.4], [6.5, 5, 4], 3);
      const end = places.find(
        (p) =>
          p.house === door.house && p.inside && p.kind === (type === 'inn' ? 'bar' : 'high seat'),
      );
      if (!end) return null;
      const from: P2 = [door.x - 2.8 * door.outX, door.y - 2.8 * door.outY];
      return view(from, [end.x, end.y], -3 * DEG, houses[door.house]!.floorZ + EYE);
    }
    case 'temple door':
    case 'temple room': {
      const door = nearest(doors.filter((d) => houses[d.house]!.type === 'temple' && d.main))[0];
      if (!door) return null;
      const at: P2 = [door.x, door.y];
      const out = Math.atan2(door.outY, door.outX);
      if (sight === 'temple door')
        return before(at, out, [0, 0.35, -0.35, 0.7, -0.7], [17, 14, 11, 8], 3);
      const from: P2 = [door.x - 1.1 * door.outX, door.y - 1.1 * door.outY];
      const h = houses[door.house]!;
      return view(from, [h.x, h.y], -2 * DEG, h.floorZ + EYE);
    }
    case 'guildhall kitchen':
    case 'inn kitchen': {
      const type = sight.startsWith('inn') ? 'inn' : 'guildhall';
      const cook = nearest(
        places.filter((p) => p.kind === 'kitchen' && houses[p.house!]!.type === type),
      )[0];
      if (!cook) return null;
      // From the other end of the kitchen, across the house.
      const h = houses[cook.house!]!;
      const v: P2 = [-Math.sin(h.angle), Math.cos(h.angle)];
      const at = (cook.x - h.x) * v[0] + (cook.y - h.y) * v[1];
      const by = -Math.sign(at || 1) * (h.halfWidth - 1.1) - at;
      const from: P2 = [cook.x + by * v[0], cook.y + by * v[1]];
      return view(from, [cook.x, cook.y], -6 * DEG, h.floorZ + EYE);
    }
    case 'bell tower': {
      const hall = houses.find((h) => h.type === 'guildhall' && h.tower);
      if (!hall) return null;
      // From a street about 110 m away that sees its upper half over the roofs.
      const top = hall.floorZ + 17;
      let best: { score: number; from: P2; pitch: number } | null = null;
      for (const { points: q } of plan.streets)
        for (let i = 0; i + 1 < q.length; i += 2) {
          const from: P2 = [q[i]!, q[i + 1]!];
          const l = Math.hypot(from[0] - hall.x, from[1] - hall.y);
          const score = Math.abs(l - 110);
          if (l < 60 || l > 260 || (best && score >= best.score)) continue;
          const by = houses.reduce((a, h) =>
            Math.hypot(h.x - from[0], h.y - from[1]) < Math.hypot(a.x - from[0], a.y - from[1])
              ? h
              : a,
          );
          const eye = (by.frontZ ?? by.floorZ) + EYE;
          const hidden = houses.some((h) => {
            if (h === hall) return false;
            const [dx, dy] = [(hall.x - from[0]) / l, (hall.y - from[1]) / l];
            const along = (h.x - from[0]) * dx + (h.y - from[1]) * dy;
            const off = Math.abs((h.y - from[1]) * dx - (h.x - from[0]) * dy);
            if (along < 0 || along > l - 10 || off > Math.min(h.halfLength, h.halfWidth) + 1)
              return false;
            return h.floorZ + 4 + 3 * h.stories > eye + ((top - eye) * along) / l;
          });
          if (!hidden) best = { score, from, pitch: Math.atan2(top - 6 - eye, l) };
        }
      return best && view(best.from, [hall.x, hall.y], best.pitch);
    }
    case 'smithy':
      for (const h of nearest(houses.filter((q) => q.type === 'smithy' && q.state === 'sound'))) {
        const out = h.angle - Math.PI / 2;
        const to: P2 = [h.x + h.halfWidth * Math.cos(out), h.y + h.halfWidth * Math.sin(out)];
        const v = before(to, out, [0.2, -0.2, 0.6, -0.6], [8, 6.5, 5], 3);
        if (v) return v;
      }
      return null;
    case 'practice yard':
    case 'notice board': {
      // The yard by a gate, where the settlement has one.
      const gate = sight === 'practice yard' && plan.wall?.gates.find((g) => g.road);
      if (gate) old = [gate.x, gate.y];
      for (const q of nearest(places.filter((p) => p.kind === sight && !p.inside))) {
        const to: P2 = [q.x + 1.6 * Math.cos(q.facing), q.y + 1.6 * Math.sin(q.facing)];
        const v = before(to, q.facing + Math.PI, [0.4, -0.4, 0, 0.9, -0.9], [6, 4.5, 3], 2);
        if (v) return v;
      }
      return null;
    }
    case 'specialty':
    case 'street': {
      const made = houses.filter((h) => h.trade !== null && h.trade === specialty);
      if (sight === 'specialty' && made.length) {
        const mean = (f: (h: P2) => number) =>
          made.reduce((a, h) => a + f([h.x, h.y]), 0) / made.length;
        old = [mean((p) => p[0]), mean((p) => p[1])];
      }
      // Along the street nearest to there, as nearly the way the place looked as it runs.
      const ahead = Math.PI / 2 - heading;
      let best: { score: number; from: P2; to: P2 } | null = null;
      for (const [k, { points: q }] of plan.streets.entries()) {
        const side = streets[k]!.role === 'main' ? 0 : 6;
        for (let i = 0; i + 1 < q.length; i += 2) {
          const from: P2 = [q[i]!, q[i + 1]!];
          const off = Math.hypot(from[0] - old[0], from[1] - old[1]) + side;
          if (best && off >= best.score) continue;
          for (const way of [-2, 2]) {
            let j = i;
            while (
              q[j + way] !== undefined &&
              Math.hypot(q[j]! - from[0], q[j + 1]! - from[1]) < 25
            )
              j += way;
            const to: P2 = [q[j]!, q[j + 1]!];
            if (Math.hypot(to[0] - from[0], to[1] - from[1]) < 12) continue;
            const turn = Math.cos(Math.atan2(to[1] - from[1], to[0] - from[0]) - ahead);
            const score = off + 20 * (1 - turn);
            if ((!best || score < best.score) && clear(from, to, 0)) best = { score, from, to };
          }
        }
      }
      return best && view(best.from, best.to, 1.72 * DEG);
    }
  }
}
