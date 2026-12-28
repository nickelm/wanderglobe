/**
 * Lays out the pictures of the settlement report (P-065): for each recorded site a street, a
 * rooftop and a vista, their cameras found from the plan, as shots `VIEWS=biomeshots
 * BIOME_SHOTS=<file>` of the render preview draws. Env: `PATCHES` the folder of the recorded
 * sites, `SITES`, `SHOTS_OUT` the file, `PACK` the style pack (medieval-north).
 *
 * `SET=ground` lays out instead what shows whether a settlement belongs to its ground (WP-2.210):
 * a street, a roof, a wall's foot, a lane, a court and the settlement's edge, each at noon and
 * in a low sun (`HOURS`, 12 and 17.2). `SET=town` lays out its streets (`grownTownShots.ts`): a
 * lane, a dead end, the market, a gate from the road, the settlement from afar and from above.
 */
import { composeHouse } from '../src/world/settlements/grown/compose';
import { houseSolids } from '../src/world/settlements/grown/solids';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { SettlementFrame } from '../src/world/settlements/frame';
import { growSettlement } from '../src/world/settlements/grown';
import { patchHeight } from '../src/world/settlements/grown/groundPatch';
import { kitOf, PACKS } from '../src/world/settlements/grown/packs';
import type { GrownPlan, House } from '../src/world/settlements/grown/types';
import { loadSite } from './grownSites';
import { townShots } from './grownTownShots';

const OUT = process.env.SHOTS_OUT ?? 'tools/out/grown/shots.json';
const SHOWN: Partial<Record<House['type'], number>> = {
  inn: 4,
  hall: 3,
  shrine: 2.5,
  smithy: 2,
  shop: 2,
  mill: 2,
};

interface Eye {
  x: number;
  y: number;
  heading: number;
  score: number;
}

/** How much of a street shows from (x, y) looking along (ux, uy): houses in the view, no wall in the way. */
function streetScore(plan: GrownPlan, x: number, y: number, ux: number, uy: number): number {
  let score = 0;
  for (const h of plan.grown.houses) {
    const dx = h.x - x;
    const dy = h.y - y;
    const ahead = dx * ux + dy * uy;
    const side = Math.abs(dx * uy - dy * ux);
    const reach = Math.hypot(h.halfLength, h.halfWidth);
    if (Math.hypot(dx, dy) < reach + 1.5) return -1;
    if (ahead < 2 || ahead > 90) continue;
    // One in the middle of the way ends the view.
    if (ahead < 25 && side < reach) return -1;
    if (side > ahead * 0.75 + 2) continue;
    score += (SHOWN[h.type] ?? 1) * (1 - ahead / 110);
  }
  for (const p of plan.grown.props) {
    const ahead = (p.x - x) * ux + (p.y - y) * uy;
    const side = Math.abs((p.x - x) * uy - (p.y - y) * ux);
    const tree = p.part.includes(':');
    if (Math.abs(ahead) < (tree ? 11 : 6) && side < (tree ? 4.5 : 2.2) && p.solid) score -= 3;
    else if (ahead > 4 && ahead < 40 && side < ahead) score += 0.04;
  }
  return score;
}

function street(plan: GrownPlan): Eye {
  let best: Eye = { x: 0, y: 0, heading: 0, score: -Infinity };
  plan.streets.forEach((s, k) => {
    const g = plan.grown.streets[k]!;
    if (g.role === 'steps' || g.halfWidth < 1.4) return;
    for (let i = 0; i + 3 < s.points.length; i += 2) {
      const [ax, ay, bx, by] = s.points.slice(i, i + 4) as [number, number, number, number];
      const l = Math.hypot(bx - ax, by - ay);
      if (l < 0.5) continue;
      const [ux, uy] = [(bx - ax) / l, (by - ay) / l];
      for (const way of [1, -1])
        for (const turn of [-0.2, 0.2]) {
          const c = Math.cos(turn);
          const n = Math.sin(turn);
          const [vx, vy] = [way * (ux * c - uy * n), way * (ux * n + uy * c)];
          const score = streetScore(plan, ax, ay, vx, vy);
          if (score > best.score) best = { x: ax, y: ay, heading: Math.atan2(vx, vy), score };
        }
    }
  });
  return best;
}

interface Shot {
  kind: string;
  x: number;
  y: number;
  heading: number;
  /** Over the drawn ground (m). */
  height: number;
  pitch: number;
  fov: number;
}

/** The ground's own shots of a plan, by the houses' walls as a body meets them. */
function groundShots(plan: GrownPlan, h: (x: number, y: number) => number): Shot[] {
  const pack = PACKS[plan.grown.pack]!;
  const { houses, doors, streets } = plan.grown;
  const builds = houses.map((q) => composeHouse(q, pack, kitOf(pack), plan.grown.past.stone));
  const solids = houses.flatMap((q, k) => houseSolids(q, builds[k]!));
  const blocked = (x: number, y: number, gap: number) =>
    solids.some((q) => {
      const c = Math.cos(q.angle);
      const s = Math.sin(q.angle);
      const [dx, dy] = [x - q.x, y - q.y];
      return (
        q.top - q.base > 0.5 &&
        Math.abs(dx * c + dy * s) < q.halfLength + gap &&
        Math.abs(-dx * s + dy * c) < q.halfWidth + gap
      );
    });
  const clear = (x: number, y: number, a: number, far: number) => {
    let t = 0.4;
    while (t < far && !blocked(x + Math.sin(a) * t, y + Math.cos(a) * t, 0.05)) t += 0.4;
    return t;
  };
  const out: Shot[] = [];
  const s = street(plan);
  out.push({ kind: 'street', ...s, height: 1.7, pitch: -0.05, fov: 1.15 });
  const mx = houses.reduce((a, q) => a + q.x, 0) / houses.length;
  const my = houses.reduce((a, q) => a + q.y, 0) / houses.length;
  // From the tallest house near the middle, over its parapet toward most of the others.
  const roofs = houses.map((q, k) => {
    const top = Math.max(...builds[k]!.masses.map((m) => m.y1));
    const d = Math.hypot(q.x - mx, q.y - my);
    return { q, m: builds[k]!.masses.find((b) => b.y1 === top)!, top, score: top * 6 - d };
  });
  const r = roofs.sort((a, b) => b.score - a.score)[0]!;
  let look = { a: 0, n: -1 };
  for (let k = 0; k < 24; k++) {
    const a = (k * Math.PI) / 12;
    const n = houses.filter((q) => {
      const [dx, dy] = [q.x - r.q.x, q.y - r.q.y];
      const ahead = dx * Math.sin(a) + dy * Math.cos(a);
      return (
        ahead > 12 && ahead < 110 && Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) < ahead * 0.7
      );
    }).length;
    if (n > look.n) look = { a, n };
  }
  const [cu, cz] = [(r.m.x0 + r.m.x1) / 2, (r.m.z0 + r.m.z1) / 2];
  const [ca, sa] = [Math.cos(r.q.angle), Math.sin(r.q.angle)];
  const reach = Math.max(r.m.x1 - r.m.x0, r.m.z1 - r.m.z0) / 2 + 0.6;
  const rx = r.q.x + ca * cu + sa * cz + Math.sin(look.a) * reach;
  const ry = r.q.y + sa * cu - ca * cz + Math.cos(look.a) * reach;
  out.push({
    kind: 'rooftop',
    x: rx,
    y: ry,
    heading: look.a,
    height: r.q.floorZ + r.top + 1.7 - h(rx, ry),
    pitch: -0.24,
    fov: 1.15,
  });
  // A house's back or side wall with open ground before it, its foot from 2.6 m.
  const foot = houses
    .flatMap((q, k) => {
      if (q.state === 'ruined' || q.state === 'burnt' || q.type === 'shed') return [];
      const b = builds[k]!.base;
      return [-1, 1].map((side) => {
        const u = side > 0 ? b.x1 : b.x0;
        const w = (b.z0 + b.z1) / 2;
        const px = q.x + Math.cos(q.angle) * u + Math.sin(q.angle) * w;
        const py = q.y + Math.sin(q.angle) * u - Math.cos(q.angle) * w;
        const a = Math.atan2(Math.cos(q.angle) * side, Math.sin(q.angle) * side);
        return { px, py, a, open: clear(px, py, a, 9), d: Math.hypot(px - mx, py - my) };
      });
    })
    .sort((a, b) => b.open - b.d * 0.05 - (a.open - a.d * 0.05))[0]!;
  const fa = foot.a + 0.75;
  const [fx, fy] = [foot.px + Math.sin(fa) * 2.9, foot.py + Math.cos(fa) * 2.9];
  out.push({
    kind: 'foot',
    x: fx,
    y: fy,
    heading: fa + Math.PI,
    height: 1.4,
    pitch: -0.36,
    fov: 0.95,
  });
  // Down a lane, a little to its side.
  let lane = { x: 0, y: 0, a: 0, score: -1 };
  plan.streets.forEach((t, k) => {
    const g = streets[k]!;
    if (g.role !== 'lane' && g.role !== 'alley' && g.role !== 'street') return;
    for (let i = 0; i + 3 < t.points.length; i += 2) {
      const [ax, ay, bx, by] = t.points.slice(i, i + 4) as [number, number, number, number];
      if (Math.hypot(bx - ax, by - ay) < 0.5) continue;
      for (const way of [1, -1]) {
        const a = Math.atan2(way * (bx - ax), way * (by - ay));
        if (blocked(ax, ay, 0.6) || Math.hypot(ax - s.x, ay - s.y) < 15) continue;
        const free = clear(ax, ay, a, 30);
        const beside = [-3, 3].reduce(
          (n, o) =>
            n +
            [4, 8, 12, 16].filter((f) =>
              blocked(
                ax + Math.sin(a) * f + Math.cos(a) * o,
                ay + Math.cos(a) * f - Math.sin(a) * o,
                0.8,
              ),
            ).length,
          0,
        );
        const score = Math.min(free, 25) / 10 + beside;
        if (score > lane.score) lane = { x: ax, y: ay, a, score };
      }
    }
  });
  out.push({
    kind: 'lane',
    x: lane.x,
    y: lane.y,
    heading: lane.a,
    height: 1.6,
    pitch: -0.2,
    fov: 1.1,
  });
  // Into a court from over its gate, so that the lane and the court's floor show together.
  const courts = houses.flatMap((q, k) => {
    const c = builds[k]!.court;
    if (!c || q.state === 'ruined' || q.state === 'burnt') return [];
    const door = doors.find((e) => e.house === k && e.main);
    return [{ q, c, size: (c.x1 - c.x0) * (c.z1 - c.z0), door, d: Math.hypot(q.x - mx, q.y - my) }];
  });
  const yard = courts.sort((a, b) => b.size - b.d * 0.3 - (a.size - a.d * 0.3))[0];
  if (yard) {
    const { q, c } = yard;
    const [u, w] = [(c.x0 + c.x1) / 2, c.z1 + 3.4];
    const x = q.x + Math.cos(q.angle) * u + Math.sin(q.angle) * w;
    const y = q.y + Math.sin(q.angle) * u - Math.cos(q.angle) * w;
    const a = Math.atan2(-Math.sin(q.angle), Math.cos(q.angle));
    out.push({
      kind: 'court',
      x,
      y,
      heading: a,
      height: q.floorZ + 3.3 - h(x, y),
      pitch: -0.42,
      fov: 1.15,
    });
  }
  // The outermost house from the open side, the desert behind it to both sides.
  const edge = houses
    .map((q) => ({ q, d: Math.hypot(q.x - mx, q.y - my) }))
    .filter((e) => e.q.state !== 'ruined')
    .sort((a, b) => b.d - a.d)[Math.floor(houses.length * 0.12)]!.q;
  const ea = Math.atan2(edge.x - mx, edge.y - my) + 1.15;
  const [ex, ey] = [edge.x + Math.sin(ea) * 21, edge.y + Math.cos(ea) * 21];
  out.push({
    kind: 'edge',
    x: ex,
    y: ey,
    heading: ea + Math.PI - 0.12,
    height: 1.7,
    pitch: -0.08,
    fov: 1.15,
  });
  return out;
}

it('lays out the settlement report’s shots', () => {
  const shots: unknown[] = [];
  let world = '1983';
  for (const id of (process.env.SITES ?? '').split(',').map(Number)) {
    const { input, patch, seed, radius } = loadSite(id);
    world = String(seed);
    const plan = growSettlement(input, patch, seed, PACKS[process.env.PACK ?? 'medieval-north']!);
    const frame = new SettlementFrame(plan.center, radius);
    const h = (x: number, y: number) => patchHeight(patch, x, y);
    const out: [number, number, number] = [0, 0, 0];
    const at = (x: number, y: number) => {
      frame.toSphere(x, y, out);
      const d = new Vec3d(...out).normalize();
      return { lat: Math.asin(d.y), lon: Math.atan2(d.x, d.z) };
    };
    const name = plan.name.toLowerCase().replace(/[^a-z]+/g, '-');
    const north = plan.center[1] > 0;
    const put = (
      kind: string,
      x: number,
      y: number,
      heading: number,
      height: number,
      pitch: number,
      fov: number,
      hours: number,
    ) => {
      const { lat, lon } = at(x, y);
      shots.push({
        id: `${kind}-${id}-${name}`,
        day: north ? 200 : 17,
        weather: 'clear',
        localHours: hours,
        pose: { lat, lon, heading, pitch, height, fov },
      });
    };
    if (process.env.SET === 'ground' || process.env.SET === 'town') {
      for (const q of (process.env.SET === 'town' ? townShots : groundShots)(plan, h))
        for (const hours of (process.env.HOURS ?? '12,17.2').split(',').map(Number))
          put(
            `${q.kind}-${hours < 15 ? 'noon' : 'low'}`,
            q.x,
            q.y,
            q.heading,
            q.height,
            q.pitch,
            q.fov,
            hours,
          );
      const g = plan.grown;
      console.log(
        `${id} ${plan.name}: ${g.houses.length} houses, ${g.streets.length} streets, ${g.props.length} props`,
      );
      continue;
    }
    // The middle of the houses, and how far most of them lie.
    const hs = plan.grown.houses;
    const mx = hs.reduce((a, q) => a + q.x, 0) / hs.length;
    const my = hs.reduce((a, q) => a + q.y, 0) / hs.length;
    const far = hs.map((q) => Math.hypot(q.x - mx, q.y - my)).sort((a, b) => a - b)[
      Math.floor(hs.length * 0.7)
    ]!;
    const s = street(plan);
    put('street', s.x, s.y, s.heading, 1.7, 0.03, 1.15, 15);
    // Over the roofs, from a little behind the street's eye toward the town's middle.
    const rx = s.x - mx;
    const ry = s.y - my;
    const rl = Math.hypot(rx, ry) || 1;
    const from = Math.min(45, far * 0.5);
    const [qx, qy] = [mx + (rx / rl) * from, my + (ry / rl) * from];
    put('rooftop', qx, qy, Math.atan2(mx - qx, my - qy), 13, -0.16, 1.15, 16);
    // The vista: from the side where the ground falls away most, so that the town stands up.
    let best = { a: 0, score: -Infinity };
    const D = Math.min(far * 1.25 + 60, 420);
    for (let k = 0; k < 24; k++) {
      const a = (k * Math.PI) / 12;
      const g = h(mx + D * Math.sin(a), my + D * Math.cos(a));
      if (!Number.isFinite(g)) continue;
      const score = h(mx, my) - g - (g > h(mx, my) + 10 ? 50 : 0);
      if (score > best.score) best = { a, score };
    }
    const [vx, vy] = [mx + D * Math.sin(best.a), my + D * Math.cos(best.a)];
    const up = 24 + D * 0.26;
    const drop = Math.max(0, h(vx, vy)) + up - h(mx, my);
    put('vista', vx, vy, best.a + Math.PI, up, -Math.atan2(drop, D) + 0.06, 0.95, 16.5);
    console.log(
      `${id} ${plan.name}: street ${s.score.toFixed(1)} at ${s.x.toFixed(0)}, ${s.y.toFixed(0)}; vista from ${D.toFixed(0)} m`,
    );
  }
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, `${JSON.stringify({ seed: world, shots }, null, 1)}\n`);
}, 600_000);
