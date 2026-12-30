/**
 * What the wind and the feet leave on the ground of an earthen settlement (WP-2.210): dust blown
 * against walls and into corners, and dry tufts, bushes and stones along them, behind the houses
 * and at the settlement's edge. Laid last, on what the plan has left free: never in a door, on a
 * way between doors and streets, in a lane's middle, or at the foot of a stair or a ladder. It draws
 * from a stream of its own, so a plan without it is the plan it was.
 *
 * The plants and stones are the ground cover's own kinds (`world/groundCover.ts`), drawn by its
 * layer; the drifts are drawn with the houses they lie against (`render/world/city/drifts.ts`).
 */
import * as exact from '../../../core/exact';
import type { Rng } from '../../../core/rng';
import type { CoverKind } from '../../groundCover';
import type { HouseBuild } from './composeTypes';
import { footprint } from './lines';
import { Room, Taken } from './room';
import { houseSolids } from './solids';
import type { PlanSolid } from './solids';
import type { GrownPlan } from './types';

/** The cover kinds a settlement is dressed with; `Dressing.plants` names them by index. */
export const DRESS_KINDS: readonly CoverKind[] = [
  'cover-tuft-dry',
  'cover-bush-dry',
  'cover-pebbles',
  'cover-boulder-small',
  'cover-fern',
  'cover-fern-tall',
  'cover-bush',
  'cover-tuft',
];
const TUFT = 0;
const BUSH = 1;
const PEBBLES = 2;
const STONE = 3;
const GREEN = { fern: 4, tall: 5, bush: 6, tuft: 7 } as const;

/** Numbers per plant or stone: kind, x, y, angle, scale. */
export const PLANT_FIELDS = 5;
/**
 * Numbers per drift: its house; from (x0, y0) to (x1, y1) along the wall, the way out of it on the
 * right; how far it reaches from the wall; how high it lies in its middle and at each end (m), an
 * end being 0 but in a corner; the floor it lies on (m), or `DRIFT_OPEN` on the open ground; a
 * hash 0..1.
 */
export const DRIFT_FIELDS = 11;
export const DRIFT_OPEN = -1e6;

export interface Dressing {
  /** The ground is a wet land's: trodden about the houses and on the ways alone (WP-2.229). */
  damp?: true;
  plants: Float32Array;
  drifts: Float32Array;
}

/** Tuning, for look alone (m, and shares). */
const LOOK = {
  /** A drift's length, reach and height. */
  length: [1.1, 3.4],
  reach: [0.28, 0.75],
  high: [0.07, 0.24],
  /** Share of the wall that has one: in the lee, to the wind, and at an inner corner. */
  share: [0.3, 0.62, 0.9],
  /** Things to a meter of wall, and round a house in the open. */
  foot: 0.2,
  open: 9,
  /** How far round a house the open ground is dressed, and one at the edge. */
  round: [2.5, 13],
  edge: [4, 26],
} as const;

const PITCH = 0.5;

interface Edge {
  ax: number;
  ay: number;
  ux: number;
  uy: number;
  /** Out of the wall. */
  ox: number;
  oy: number;
  length: number;
  floor: number;
}

/** The sides of a wall's or a block's rectangle, counterclockwise. */
function edgesOf(q: PlanSolid): Edge[] {
  const c = exact.cos(q.angle);
  const s = exact.sin(q.angle);
  const { halfLength: l, halfWidth: w } = q;
  const at = (u: number, v: number) => [q.x + c * u - s * v, q.y + s * u + c * v] as const;
  const side = (u0: number, v0: number, u1: number, v1: number): Edge => {
    const [ax, ay] = at(u0, v0);
    const [bx, by] = at(u1, v1);
    const length = exact.hypot(bx - ax, by - ay);
    const [ux, uy] = [(bx - ax) / length, (by - ay) / length];
    return { ax, ay, ux, uy, ox: uy, oy: -ux, length, floor: q.base };
  };
  return [side(-l, -w, l, -w), side(l, -w, l, w), side(l, w, -l, w), side(-l, w, -l, -w)];
}

export function dressGround(
  plan: GrownPlan,
  builds: readonly HouseBuild[],
  room: Room,
  ground: (x: number, y: number) => number,
  r: Rng,
): Dressing {
  const g = plan.grown;
  const plants: number[] = [];
  const drifts: number[] = [];
  // Walls as a body meets them, and the places nothing may lie in.
  const walls = new Room(() => false);
  const ways = new Room(() => false);
  const spot = (x: number, y: number, half: number) => footprint(x, y, 0, half, half);
  const solids = g.houses.map((h, k) =>
    houseSolids(h, builds[k]!).filter((q) => q.top - q.base > 0.4 && q.top > h.floorZ + 0.25),
  );
  for (const list of solids)
    for (const q of list)
      walls.take(Taken.House, footprint(q.x, q.y, q.angle, q.halfLength, q.halfWidth));
  const { nodes, links } = g.walk;
  for (let i = 0; i + 1 < links.length; i += 2) {
    const [a, b] = [links[i]! * 3, links[i + 1]! * 3];
    ways.strip(Taken.Path, [nodes[a]!, nodes[a + 1]!, nodes[b]!, nodes[b + 1]!], 0.55);
  }
  for (const d of g.doors)
    ways.take(Taken.Path, spot(d.x + 0.7 * d.outX, d.y + 0.7 * d.outY, 0.5 * d.width + 0.45));
  for (const p of g.places) ways.take(Taken.Path, spot(p.x, p.y, 0.7));
  g.houses.forEach((h, k) => {
    const b = builds[k]!;
    const c = exact.cos(h.angle);
    const s = exact.sin(h.angle);
    for (const q of [...(b.ladders ?? []), ...(b.stair ? [b.stair] : [])])
      ways.take(
        Taken.Path,
        spot(h.x + c * q.foot[0] + s * q.foot[2], h.y + s * q.foot[0] - c * q.foot[2], 0.95),
      );
  });
  /** What stands in the way of something low, besides walls and ways. */
  const things = Taken.Fence | Taken.Prop | Taken.Step | Taken.Gate | Taken.Wall | Taken.Soft;
  const free = (x: number, y: number, half: number, mask: number): boolean => {
    const f = spot(x, y, half);
    return !ways.meets(f, 0) && !walls.meets(f, -0.02) && room.free(f, 0, mask);
  };
  // The wind comes from one side over the whole settlement.
  const wind = r.fork('wind').range(0, 2 * Math.PI);
  const [wx, wy] = [exact.cos(wind), exact.sin(wind)];
  const put = (kind: number, x: number, y: number, scale: number, own: Rng) =>
    plants.push(kind, x, y, own.range(0, 2 * Math.PI), scale);

  g.houses.forEach((h, k) => {
    const own = r.fork(h.id);
    const b = builds[k]!;
    const c = exact.cos(h.angle);
    const s = exact.sin(h.angle);
    /** The floor of the house's own court under a point, or the open ground. */
    const floorAt = (x: number, y: number): number => {
      const q = b.court;
      if (!q) return DRIFT_OPEN;
      const u = c * (x - h.x) + s * (y - h.y);
      const w = s * (x - h.x) - c * (y - h.y);
      return u > q.x0 && u < q.x1 && w > q.z0 && w < q.z1 ? h.floorZ + q.floor : DRIFT_OPEN;
    };
    for (const q of solids[k]!)
      for (const e of edgesOf(q)) {
        // Where along the side dust can lie: open ground before it, near the wall's foot.
        const n = Math.floor(e.length / PITCH);
        if (n < 2) continue;
        const pitch = e.length / n;
        const at = (i: number, out: number) =>
          [
            e.ax + e.ux * pitch * (i + 0.5) + e.ox * out,
            e.ay + e.uy * pitch * (i + 0.5) + e.oy * out,
          ] as const;
        const open: boolean[] = [];
        for (let i = 0; i < n; i++) {
          const [x, y] = at(i, 0.2);
          const floor = floorAt(x, y);
          const under = floor === DRIFT_OPEN ? ground(x, y) : floor;
          open.push(q.base < under + 0.05 && q.top > under + 0.4 && free(x, y, 0.12, things));
        }
        for (let i = 0; i < n;) {
          if (!open[i]) {
            i++;
            continue;
          }
          let j = i;
          while (j < n && open[j]) j++;
          // An inner corner: another wall stands where the run ends.
          const [px, py] = at(i - 1, 0.2);
          const [qx, qy] = at(j, 0.2);
          const corner = [
            walls.meets(spot(px, py, 0.12), 0) !== 0,
            walls.meets(spot(qx, qy, 0.12), 0) !== 0,
          ];
          layDrifts(e, i * pitch, j * pitch, corner as [boolean, boolean]);
          i = j;
        }
      }

    function layDrifts(e: Edge, from: number, to: number, corner: [boolean, boolean]): void {
      const windward = e.ox * wx + e.oy * wy > 0.2;
      let a = from;
      while (to - a > 0.7) {
        const first = a === from && corner[0];
        let length = Math.min(to - a, own.range(LOOK.length[0], LOOK.length[1]));
        if (to - a - length < 0.7) length = to - a;
        const last = a + length > to - 0.05 && corner[1];
        const share = LOOK.share[first || last ? 2 : windward ? 1 : 0]!;
        if (own.nextFloat() < share) {
          const more = (windward ? 1.15 : 0.85) * (first || last ? 1.2 : 1);
          const high = own.range(LOOK.high[0], LOOK.high[1]) * more;
          let reach = own.range(LOOK.reach[0], LOOK.reach[1]) * more;
          const mid = a + length / 2;
          const [mx, my] = [e.ax + e.ux * mid, e.ay + e.uy * mid];
          // In a lane it keeps to the wall.
          if (room.meets(spot(mx + e.ox * 0.4, my + e.oy * 0.4, 0.2), 0, Taken.Street))
            reach = Math.min(reach, 0.42);
          const end = (x: number) => [e.ax + e.ux * x, e.ay + e.uy * x] as const;
          drifts.push(
            k,
            ...end(a),
            ...end(a + length),
            reach,
            high,
            first ? high * 1.25 : 0,
            last ? high * 1.25 : 0,
            floorAt(mx + e.ox * 0.2, my + e.oy * 0.2),
            own.nextFloat(),
          );
        }
        // Weeds and stones at the foot, where nobody treads.
        const count = own.nextFloat() < LOOK.foot * length ? own.int(3) + 1 : 0;
        for (let q = 0; q < count; q++) {
          const t = a + own.range(0.15, length - 0.15);
          const out = own.range(0.12, 0.4);
          const [x, y] = [e.ax + e.ux * t + e.ox * out, e.ay + e.uy * t + e.oy * out];
          const u = own.nextFloat();
          const scale = own.nextFloat();
          if (floorAt(x, y) !== DRIFT_OPEN || !free(x, y, 0.1, things)) continue;
          if (u < 0.5) put(TUFT, x, y, 0.3 + 0.35 * scale, own);
          else if (u < 0.85) put(PEBBLES, x, y, 0.5 + 0.5 * scale, own);
          else put(STONE, x, y, 0.3 + 0.3 * scale, own);
        }
        a += length;
      }
    }

    // The open ground round it, thinner with the distance; farther out at the settlement's edge.
    const from = exact.hypot(h.x, h.y) || 1;
    const outer = !walls.meets(spot(h.x + (h.x / from) * 24, h.y + (h.y / from) * 24, 9), 0);
    const [near, far] = outer ? LOOK.edge : LOOK.round;
    const tries = Math.round(LOOK.open * (outer ? 3 : 1));
    for (let i = 0; i < tries; i++) {
      const away = own.nextFloat();
      const bearing = own.range(0, 2 * Math.PI);
      const [u, scale] = [own.nextFloat(), own.nextFloat()];
      const d = exact.hypot(h.halfLength, h.halfWidth) * 0.8 + near + (far - near) * away * away;
      const [x, y] = [h.x + d * exact.cos(bearing), h.y + d * exact.sin(bearing)];
      const bush = u < (outer ? 0.2 : 0.07);
      if (!free(x, y, bush ? 0.6 : 0.3, things | Taken.Street)) continue;
      if (bush) put(BUSH, x, y, 0.4 + 0.45 * scale, own);
      else if (u < 0.55) {
        // Tufts stand in twos and threes.
        for (let q = own.int(3); q >= 0; q--) {
          const [px, py] = [x + own.range(-0.5, 0.5), y + own.range(-0.5, 0.5)];
          if (free(px, py, 0.1, things | Taken.Street)) put(TUFT, px, py, 0.4 + 0.45 * scale, own);
        }
      } else if (u < 0.9) put(PEBBLES, x, y, 0.6 + 0.8 * scale, own);
      else put(STONE, x, y, 0.4 + 0.6 * scale, own);
    }
  });
  return { plants: Float32Array.from(plants), drifts: Float32Array.from(drifts) };
}

/**
 * What grows by itself in a settlement of a wet land (WP-2.229): ferns and tufts at the posts'
 * feet and along the fences, taller ferns and bushes behind the houses and at the edge.
 */
export function dressGreen(plan: GrownPlan, room: Room, r: Rng): Dressing {
  const plants: number[] = [];
  const put = (kind: number, x: number, y: number, scale: number, own: Rng): void => {
    const f = footprint(x, y, 0, 0.25 * scale, 0.25 * scale);
    if (!room.free(f, 0.1, Taken.All & ~Taken.Soft)) return;
    plants.push(kind, x, y, own.range(0, 2 * Math.PI), scale);
  };
  for (const h of plan.grown.houses) {
    const own = r.fork(h.id);
    const [c, s] = [exact.cos(h.angle), exact.sin(h.angle)];
    const at = (u: number, v: number): [number, number] => [
      h.x + c * u - s * v,
      h.y + s * u + c * v,
    ];
    // Along its sides and its back, where nobody treads: -v is the front.
    for (let k = 3 + own.int(5); k > 0; k--) {
      const t = own.range(-1, 1);
      const out = own.range(0.3, 1.3);
      const side = own.int(3);
      const [x, y] =
        side === 0
          ? at(t * h.halfLength, h.halfWidth + out)
          : at((side === 1 ? 1 : -1) * (h.halfLength + out), t * h.halfWidth);
      const u = own.nextFloat();
      put(u < 0.45 ? GREEN.fern : u < 0.75 ? GREEN.tuft : GREEN.tall, x, y, own.range(0.5, 1), own);
    }
    // Clumps in the ground behind it.
    for (let k = own.int(3); k > 0; k--) {
      const [x, y] = at(own.range(-1.4, 1.4) * h.halfLength, h.halfWidth + own.range(3, 15));
      for (let i = 2 + own.int(3); i > 0; i--) {
        const u = own.nextFloat();
        put(
          u < 0.4 ? GREEN.bush : u < 0.8 ? GREEN.tall : GREEN.fern,
          x + own.range(-1.6, 1.6),
          y + own.range(-1.6, 1.6),
          own.range(0.6, 1.15),
          own,
        );
      }
    }
  }
  for (const p of plan.grown.props) {
    if (p.part !== 'fence-slat') continue;
    const own = r.fork(`${Math.round(p.x * 8)}/${Math.round(p.y * 8)}`);
    if (own.nextFloat() > 0.4) continue;
    const side = own.nextFloat() < 0.5 ? 0.45 : -0.45;
    const t = own.range(-1, 1);
    const [c, s] = [exact.cos(p.angle), exact.sin(p.angle)];
    const kind = own.nextFloat() < 0.6 ? GREEN.fern : GREEN.tuft;
    put(kind, p.x + c * t - s * side, p.y + s * t + c * side, own.range(0.5, 0.95), own);
  }
  return { damp: true, plants: Float32Array.from(plants), drifts: new Float32Array(0) };
}
