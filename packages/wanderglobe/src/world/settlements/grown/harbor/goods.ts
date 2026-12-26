/** What stands on a harbor's wharf and jetties (WP-2.201): casks, carts, nets, benches, lanterns. */
import * as exact from '../../../../core/exact';
import type { Rng } from '../../../../core/rng';
import { CRANE, deckAt, RACK } from '../../../structures/piles';
import { footprint } from '../lines';
import { between, Taken } from '../room';
import type { Room } from '../room';
import type { Harbor, Prop } from '../types';

export interface Wharf {
  harbor: Harbor;
  room: Room;
  has(part: string): boolean;
  /** Sets a part down on the deck there; null where something stands already. */
  put(part: string, x: number, y: number, angle: number): Prop | null;
}

/** Keeps the wharf from the streets' trees and posts: call it before anything is planted. */
export function claimWharf(h: Harbor, room: Room): void {
  for (const d of h.decks)
    room.take(Taken.Terrace, footprint(d.x, d.y, d.angle, d.halfLength + 0.8, d.halfWidth + 0.8));
}

/** Room kept free along the street's side of the wharf, for whoever walks there (m). */
const LANE = 1.4;

export function furnishHarbor(o: Wharf, people: number, r: Rng): void {
  const { harbor: h, room } = o;
  // The ways on: each jetty with its mouth, the steps, and the cranes with the rope before them.
  for (const j of h.jetties) {
    const l = exact.hypot(j.x1 - j.x0, j.y1 - j.y0);
    const [nx, ny] = [(j.x1 - j.x0) / l, (j.y1 - j.y0) / l];
    room.take(
      Taken.Path,
      between(j.x0 - nx * 30, j.y0 - ny * 30, j.x0 + nx, j.y0 + ny, j.halfWidth),
    );
  }
  for (const q of h.slopes) {
    const l = exact.hypot(q.x1 - q.x0, q.y1 - q.y0);
    const [nx, ny] = [(q.x1 - q.x0) / l, (q.y1 - q.y0) / l];
    room.take(Taken.Path, between(q.x1, q.y1, q.x1 + nx * 2.2, q.y1 + ny * 2.2, q.halfWidth + 0.2));
  }
  for (const c of h.cranes ?? [])
    room.take(Taken.Prop, footprint(c.x, c.y, c.angle, CRANE.half + 0.7, CRANE.half + 0.7));

  const town = people >= 900;
  const goods = town
    ? ['barrels', 'handcart', 'barrels', 'barrels', 'bench']
    : ['barrels', 'bench', 'handcart'];
  for (let i = 0; i + 3 < h.wharf.length; i += 4) {
    const [x0, y0, x1, y1] = h.wharf.slice(i, i + 4) as [number, number, number, number];
    const l = exact.hypot(x1 - x0, y1 - y0);
    const [tx, ty] = [(x1 - x0) / l, (y1 - y0) / l];
    // Out to the water: the deck's own side of the walk.
    const deck = h.decks.find(
      (d) =>
        d.kind === 'walk' &&
        Math.abs((d.x - (x0 + x1) / 2) * tx + (d.y - (y0 + y1) / 2) * ty) < 0.5 &&
        exact.hypot(d.x - (x0 + x1) / 2, d.y - (y0 + y1) / 2) < d.halfWidth + 1,
    );
    if (!deck) continue;
    const wx = deck.x - (x0 + x1) / 2;
    const wy = deck.y - (y0 + y1) / 2;
    const w = exact.hypot(wx, wy) || 1;
    const [nx, ny] = [wx / w, wy / w];
    const out = w + deck.halfWidth;
    const angle = exact.atan2(ty, tx);
    let light = r.range(3, 9);
    for (let a = r.range(1.5, 4); a < l - 1.5; a += r.range(2.2, town ? 4 : 6)) {
      const at = (v: number): [number, number] => [x0 + tx * a + nx * v, y0 + ty * a + ny * v];
      if (a > light && o.has('lantern-post')) {
        if ([0.7, 1, 1.4].some((e) => o.put('lantern-post', ...at(out - e), angle))) {
          light = a + 19;
          continue;
        }
      }
      const v = r.range(LANE, Math.max(LANE + 0.1, out - 1.5));
      const spot = at(v);
      if (r.nextFloat() < (town ? 0.16 : 0.5)) {
        const turn = angle + r.range(-0.3, 0.3);
        const f = footprint(...spot, turn, RACK.half + 0.2, RACK.spread / 2 + 0.3);
        const lies = [-1, 1].every((s) =>
          [-1, 1].every((q) => {
            const u = a + s * (RACK.half + 0.3);
            const b = v + q * (RACK.spread / 2 + 0.7);
            return u > 0 && u < l && b > 0.3 && b < out;
          }),
        );
        if (lies && !room.meets(f, 0.3, Taken.All & ~Taken.Terrace)) {
          room.take(Taken.Prop, f);
          h.racks.push({ x: spot[0], y: spot[1], z: deckAt(h, ...spot) ?? h.top, angle: turn });
        }
        continue;
      }
      const part = r.pick(goods);
      if (!o.has(part)) continue;
      o.put(part, ...spot, part === 'bench' ? angle : r.range(0, 2 * Math.PI));
      // A cargo put ashore stands together.
      if (part !== 'barrels' || !town) continue;
      for (let k = r.int(3); k > 0; k--) {
        const turn = r.range(0, 2 * Math.PI);
        const away = r.range(1.2, 1.9);
        o.put(
          'barrels',
          spot[0] + away * exact.cos(turn),
          spot[1] + away * exact.sin(turn),
          r.range(0, 2 * Math.PI),
        );
      }
    }
  }
  // A light at each jetty's end, and posts to moor at along it.
  const posts: NonNullable<Harbor['bollards']> = [];
  for (const j of h.jetties) {
    const l = exact.hypot(j.x1 - j.x0, j.y1 - j.y0);
    const [nx, ny] = [(j.x1 - j.x0) / l, (j.y1 - j.y0) / l];
    const at = (u: number, v: number): [number, number] => [
      j.x0 + nx * u - ny * v,
      j.y0 + ny * u + nx * v,
    ];
    if (o.has('lantern-post'))
      for (const v of [0.45, -0.45])
        if (o.put('lantern-post', ...at(l - 0.5, v * 2 * (j.halfWidth - 0.5)), exact.atan2(ny, nx)))
          break;
    for (let u = 4, k = 0; u < l - 4; u += 4.5, k++) {
      const [x, y] = at(u, (k % 2 ? 1 : -1) * (j.halfWidth - 0.16));
      posts.push({ x, y, z: deckAt(h, x, y) ?? h.top });
    }
  }
  if (posts.length) h.bollards = posts;
}
