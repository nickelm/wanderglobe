/**
 * Cameras for a settlement's layout (WP-2.210), found from its plan: a lane, a dead end, the
 * market, a gate from the road, the settlement from afar and from above. No eye stands within a
 * house, a wall or what is set out in the streets.
 */
import { buildHouse, kitOf, PACKS } from '../src/world/settlements/grown/packs';
import { houseSolids } from '../src/world/settlements/grown/solids';
import type { GrownPlan } from '../src/world/settlements/grown/types';

export interface TownShot {
  kind: string;
  x: number;
  y: number;
  /** From north (y), clockwise. */
  heading: number;
  /** Over the drawn ground (m). */
  height: number;
  pitch: number;
  fov: number;
}

interface Box {
  x: number;
  y: number;
  c: number;
  s: number;
  hu: number;
  hv: number;
}

/** Whether a point is within `gap` m of what a body would meet there. */
export function blockedIn(plan: GrownPlan): (x: number, y: number, gap: number) => boolean {
  const pack = PACKS[plan.grown.pack]!;
  const kit = kitOf(pack)!;
  const cell = 12;
  const boxes = new Map<string, Box[]>();
  const add = (x: number, y: number, a: number, hu: number, hv: number): void => {
    const b = { x, y, c: Math.cos(a), s: Math.sin(a), hu, hv };
    const r = Math.hypot(hu, hv) + 2;
    for (let i = Math.floor((x - r) / cell); i <= Math.floor((x + r) / cell); i++)
      for (let j = Math.floor((y - r) / cell); j <= Math.floor((y + r) / cell); j++) {
        const list = boxes.get(`${i},${j}`);
        if (list) list.push(b);
        else boxes.set(`${i},${j}`, [b]);
      }
  };
  for (const h of plan.grown.houses)
    for (const q of houseSolids(h, buildHouse(h, pack, plan.grown.past.stone)))
      if (q.top - q.base > 0.5) add(q.x, q.y, q.angle, q.halfLength, q.halfWidth);
  for (const p of plan.grown.props) {
    if (p.part.includes(':')) {
      add(p.x, p.y, 0, 0.5, 0.5);
      continue;
    }
    const [c, s] = [Math.cos(p.angle), Math.sin(p.angle)];
    for (const q of kit.parts[p.part]?.solids ?? []) {
      // A gate's lintel is over one's head.
      if (q.kind !== 'block' || (q.at[1] - q.half[1]) * p.scale > 2.2) continue;
      const u = q.at[0] * p.stretch * p.scale;
      const v = q.at[2] * p.scale;
      add(
        p.x + c * u + s * v,
        p.y + s * u - c * v,
        p.angle,
        q.half[0] * p.stretch * p.scale,
        q.half[2] * p.scale,
      );
    }
  }
  return (x, y, gap) =>
    (boxes.get(`${Math.floor(x / cell)},${Math.floor(y / cell)}`) ?? []).some((b) => {
      const [dx, dy] = [x - b.x, y - b.y];
      return (
        Math.abs(dx * b.c + dy * b.s) < b.hu + gap && Math.abs(dy * b.c - dx * b.s) < b.hv + gap
      );
    });
}

export function townShots(plan: GrownPlan, h: (x: number, y: number) => number): TownShot[] {
  const blocked = blockedIn(plan);
  const g = plan.grown;
  const out: TownShot[] = [];
  const eye = (kind: string, x: number, y: number, heading: number, o: Partial<TownShot> = {}) =>
    out.push({ kind, x, y, heading, height: 1.7, pitch: 0.02, fov: 1.15, ...o });
  const n = g.houses.length;
  const mx = g.houses.reduce((a, q) => a + q.x, 0) / n;
  const my = g.houses.reduce((a, q) => a + q.y, 0) / n;
  const far = g.houses.map((q) => Math.hypot(q.x - mx, q.y - my)).sort((a, b) => a - b)[
    Math.floor(n * 0.9)
  ]!;
  const free = (x: number, y: number, a: number, most: number): number => {
    let t = 0.4;
    while (t < most && !blocked(x + Math.sin(a) * t, y + Math.cos(a) * t, 0.1)) t += 0.4;
    return t;
  };
  /** Walls to both sides within reach, of the eight places looked at. */
  const walled = (x: number, y: number, a: number): number => {
    let k = 0;
    for (const f of [2, 5, 9, 13])
      for (const side of [1, -1])
        for (const o of [1.6, 2.6, 3.6, 4.6])
          if (
            blocked(
              x + Math.sin(a) * f + Math.cos(a) * o * side,
              y + Math.cos(a) * f - Math.sin(a) * o * side,
              0.3,
            )
          ) {
            k++;
            break;
          }
    return k;
  };
  // How many street ends lie at a point: a dead end's is alone.
  const ends = plan.streets.flatMap((s) => [s.points.slice(0, 2), s.points.slice(-2)]);
  const met = (x: number, y: number) =>
    plan.streets.filter((s) => {
      for (let i = 0; i < s.points.length; i += 2)
        if (Math.hypot(s.points[i]! - x, s.points[i + 1]! - y) < 2.5) return true;
      return false;
    }).length;
  let lane = { x: 0, y: 0, a: 0, score: -1 };
  let dead = { x: 0, y: 0, a: 0, score: -1 };
  plan.streets.forEach((t, k) => {
    const role = g.streets[k]!.role;
    if (role !== 'lane' && role !== 'alley' && role !== 'street') return;
    const p = t.points;
    if (Math.hypot(p[0]! - mx, p[1]! - my) > far) return;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const [ax, ay, bx, by] = p.slice(i, i + 4) as [number, number, number, number];
      if (Math.hypot(bx - ax, by - ay) < 0.5 || blocked(ax, ay, 0.5)) continue;
      for (const way of [1, -1]) {
        const a = Math.atan2(way * (bx - ax), way * (by - ay));
        const see = free(ax, ay, a, 26);
        const score = walled(ax, ay, a) + see / 9;
        if (see > 9 && score > lane.score) lane = { x: ax, y: ay, a, score };
      }
    }
    // Toward its blind end, from some way before it.
    for (const e of [p.slice(-2), p.slice(0, 2)] as [number, number][]) {
      if (ends.filter((q) => Math.hypot(q[0]! - e[0], q[1]! - e[1]) < 2.5).length > 1) continue;
      if (met(e[0], e[1]) > 1) continue;
      for (let i = 0; i < p.length; i += 2) {
        const [x, y] = [p[i]!, p[i + 1]!];
        const d = Math.hypot(x - e[0], y - e[1]);
        if (d < 8 || d > 17 || blocked(x, y, 0.5)) continue;
        const a = Math.atan2(e[0] - x, e[1] - y);
        const see = free(x, y, a, d + 8);
        const score = walled(x, y, a) + (see < d + 6 && see > d - 3 ? 4 : 0);
        if (score > dead.score) dead = { x, y, a, score };
      }
    }
  });
  if (lane.score > 0) eye('lane', lane.x, lane.y, lane.a);
  if (dead.score > 0) eye('deadend', dead.x, dead.y, dead.a);
  const square = g.plots.find((p) => p.use === 'market' || p.use === 'green');
  if (square) {
    const p = square.polygon;
    const cx = p.reduce((a, v, i) => a + (i % 2 ? 0 : v), 0) / (p.length / 2);
    const cy = p.reduce((a, v, i) => a + (i % 2 ? v : 0), 0) / (p.length / 2);
    let best = { x: cx, y: cy, a: 0, score: -1 };
    for (let i = 0; i < p.length; i += 2)
      for (const r of [0.8, 0.95, 1.08]) {
        const [x, y] = [cx + (p[i]! - cx) * r, cy + (p[i + 1]! - cy) * r];
        if (blocked(x, y, 0.6)) continue;
        for (const turn of [-0.3, 0, 0.3]) {
          const a = Math.atan2(cx - x, cy - y) + turn;
          const score = Math.min(free(x, y, a, 12), 12) + Math.hypot(x - cx, y - cy) * 0.2;
          if (score > best.score) best = { x, y, a, score };
        }
      }
    eye(square.use === 'market' ? 'market' : 'green', best.x, best.y, best.a);
    const [ux, uy] = [cx - best.x, cy - best.y];
    const l = Math.hypot(ux, uy) || 1;
    eye('square-above', cx - (ux / l) * 38, cy - (uy / l) * 38, Math.atan2(ux, uy), {
      height: 20,
      pitch: -0.4,
    });
  }
  // The gate of the broadest street, from the road before it.
  const gate = g.props
    .filter((p) => p.part === 'town-gate')
    .map((p) => {
      const k = plan.streets.findIndex((s) => {
        for (let i = 0; i < s.points.length; i += 2)
          if (Math.hypot(s.points[i]! - p.x, s.points[i + 1]! - p.y) < 4) return true;
        return false;
      });
      return { p, k, half: k < 0 ? 0 : g.streets[k]!.halfWidth };
    })
    .sort((a, b) => b.half - a.half)[0];
  if (gate) {
    const { p } = gate;
    const s = Math.sign(-Math.sin(p.angle) * (p.x - mx) + Math.cos(p.angle) * (p.y - my)) || 1;
    const a = Math.atan2(-Math.sin(p.angle) * s, Math.cos(p.angle) * s);
    for (const d of [24, 20, 28, 16, 12]) {
      const [x, y] = [p.x + Math.sin(a + 0.16) * d, p.y + Math.cos(a + 0.16) * d];
      if (blocked(x, y, 0.8)) continue;
      eye('gate', x, y, Math.atan2(p.x - x, p.y - y), { pitch: 0.08 });
      break;
    }
  }
  // Color: along a lane with cloths hung over it, and the guild's flags from the square and a street.
  let under = { x: 0, y: 0, a: 0, score: -1 };
  const hung = g.props.filter((p) => p.part === 'lane-cloth');
  for (const p of hung)
    for (const way of [1, -1]) {
      const a = Math.atan2(-Math.sin(p.angle) * way, Math.cos(p.angle) * way);
      for (const back of [6, 8, 10]) {
        const [x, y] = [p.x - Math.sin(a) * back, p.y - Math.cos(a) * back];
        if (blocked(x, y, 0.5)) continue;
        const see = free(x, y, a, 30);
        if (see < back + 5) continue;
        const more = hung.filter((q) => {
          const [dx, dy] = [q.x - x, q.y - y];
          const along = dx * Math.sin(a) + dy * Math.cos(a);
          return along > 3 && along < 45 && Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) < 5;
        }).length;
        const score = more * 3 + walled(x, y, a) + see / 9;
        if (score > under.score) under = { x, y, a, score };
      }
    }
  if (under.score > 0) eye('cloths', under.x, under.y, under.a, { pitch: 0.08 });
  const hall = g.houses.find((q) => q.type === 'guildhall');
  if (hall && square && g.props.some((p) => p.part === 'guild-mast')) {
    const [fx, fy] = [Math.sin(hall.angle), -Math.cos(hall.angle)];
    for (const [kind, off, side] of [
      ['guild', 21, 6],
      ['guild-far', 42, -14],
    ] as const)
      for (const k of [1, -1, 0.5, -0.5, 0, 1.6, -1.6]) {
        const x = hall.x + fx * (hall.halfWidth + off) - fy * side * k;
        const y = hall.y + fy * (hall.halfWidth + off) + fx * side * k;
        const a = Math.atan2(hall.x - x, hall.y - y);
        if (blocked(x, y, 2.4) || free(x, y, a, 14) < 12) continue;
        eye(kind, x, y, a, { pitch: 0.1 });
        break;
      }
    let way = { x: 0, y: 0, a: 0, score: -1 };
    plan.streets.forEach((t, k) => {
      if (g.streets[k]!.role !== 'main') return;
      for (let i = 0; i + 3 < t.points.length; i += 2) {
        const [x, y, qx, qy] = t.points.slice(i, i + 4) as [number, number, number, number];
        const d = Math.hypot(x - hall.x, y - hall.y);
        if (d < 45 || d > 130 || blocked(x, y, 0.6)) continue;
        const s = (hall.x - x) * (qx - x) + (hall.y - y) * (qy - y) > 0 ? 1 : -1;
        const a = Math.atan2((qx - x) * s, (qy - y) * s);
        const score = walled(x, y, a) + free(x, y, a, 40) / 5;
        if (score > way.score) way = { x, y, a, score };
      }
    });
    if (way.score > 0) eye('main', way.x, way.y, way.a, { pitch: 0.05 });
  }
  // Where the neighbors' houses stand among the settlement's own (WP-2.211): a street that shows
  // both, and the same from over it.
  let border = { x: 0, y: 0, a: 0, score: 0 };
  if (g.houses.some((q) => q.pack))
    plan.streets.forEach((t) => {
      for (let i = 0; i + 3 < t.points.length; i += 2) {
        const [x, y, qx, qy] = t.points.slice(i, i + 4) as [number, number, number, number];
        if (Math.hypot(qx - x, qy - y) < 0.5 || blocked(x, y, 0.8)) continue;
        for (const a of [Math.atan2(qx - x, qy - y), Math.atan2(x - qx, y - qy)]) {
          const seen = [0, 0];
          for (const q of g.houses) {
            const [dx, dy] = [q.x - x, q.y - y];
            const along = dx * Math.sin(a) + dy * Math.cos(a);
            const off = Math.abs(dx * Math.cos(a) - dy * Math.sin(a));
            if (q.type !== 'shed' && along > 9 && along < 55 && off < Math.min(along * 0.6, 17))
              seen[q.pack ? 1 : 0]! += 12 / (along + 6);
          }
          const score = Math.min(seen[0]!, seen[1]!) + Math.min(free(x, y, a, 26), 26) / 40;
          if (score > border.score) border = { x, y, a, score };
        }
      }
    });
  if (border.score > 0) {
    const { x, y, a } = border;
    eye('border', x, y, a, { pitch: 0.04 });
    eye('border-above', x - 22 * Math.sin(a), y - 22 * Math.cos(a), a, {
      height: 22,
      pitch: -0.36,
    });
  }
  // From afar: where the ground lies open and highest, and from over it.
  let best = { a: 0, score: -Infinity };
  const D = far * 1.25 + 90;
  for (let k = 0; k < 24; k++) {
    const a = (k * Math.PI) / 12;
    const z = h(mx + D * Math.sin(a), my + D * Math.cos(a));
    const mid = h(mx + 0.8 * D * Math.sin(a), my + 0.8 * D * Math.cos(a));
    if (Number.isFinite(z) && Number.isFinite(mid) && z - mid > best.score)
      best = { a, score: z - mid };
  }
  // On the road, where it is clear of trees: the farthest place of a broad street outside it.
  let road = { x: 0, y: 0, d: far + 60 };
  plan.streets.forEach((t, k) => {
    if (g.streets[k]!.role !== 'main') return;
    for (let i = 0; i < t.points.length; i += 2) {
      const [x, y] = [t.points[i]!, t.points[i + 1]!];
      const d = Math.hypot(x - mx, y - my);
      if (d > road.d && d < far + 260 && !blocked(x, y, 0.8)) road = { x, y, d };
    }
  });
  const [vx, vy] = road.x
    ? [road.x, road.y]
    : [mx + D * Math.sin(best.a), my + D * Math.cos(best.a)];
  eye('afar', vx, vy, Math.atan2(mx - vx, my - vy), { height: 5, fov: 0.95 });
  const A = Math.min(far * 1.1 + 25, 330);
  const [ox, oy] = [mx + A * Math.sin(best.a + 0.6), my + A * Math.cos(best.a + 0.6)];
  eye('above', ox, oy, best.a + 0.6 + Math.PI, { height: 14 + A * 0.42, pitch: -0.42 });
  return out;
}
