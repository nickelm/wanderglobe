/**
 * Lays out the pictures of the settlement report (P-065): for each recorded site a street, a
 * rooftop and a vista, their cameras found from the plan, as shots `VIEWS=biomeshots
 * BIOME_SHOTS=<file>` of the render preview draws. Env: `PATCHES` the folder of the recorded
 * sites, `SITES`, `SHOTS_OUT` the file.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { SettlementFrame } from '../src/world/settlements/frame';
import { growSettlement } from '../src/world/settlements/grown';
import { patchHeight } from '../src/world/settlements/grown/groundPatch';
import { PACKS } from '../src/world/settlements/grown/packs';
import type { GrownPlan, House } from '../src/world/settlements/grown/types';
import { loadSite } from './grownSites';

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

it('lays out the settlement report’s shots', () => {
  const shots: unknown[] = [];
  for (const id of (process.env.SITES ?? '').split(',').map(Number)) {
    const { input, patch, seed, radius } = loadSite(id);
    const plan = growSettlement(input, patch, seed, PACKS['medieval-north']!);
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
  writeFileSync(OUT, `${JSON.stringify({ seed: '1983', shots }, null, 1)}\n`);
}, 600_000);
