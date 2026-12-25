import { it } from 'vitest';
import { hasSite, loadSite } from './grownSites';
import { TerrainEdits } from '../src/world/edits';
import { Vec3d } from '../src/core/vec3d';
import { SettlementFrame } from '../src/world/settlements/frame';
import { groundOperators } from '../src/world/settlements/grown/groundOps';
import { patchHeight } from '../src/world/settlements/grown/groundPatch';
import { finishedGround, growSettlement } from '../src/world/settlements/grown';
import { PACKS } from '../src/world/settlements/grown/packs';
import { footprintCorners } from '../src/world/settlements/grown/lines';
const dir = '/tmp/claude-0/s/277912194949/scratchpad/patches';
it('x', () => {
  for (const id of (process.env.SITES ?? '23,2,69,386,881,480').split(',').map(Number)) {
    if (!hasSite(id, dir)) continue;
    const s = loadSite(id, dir);
    const plan = growSettlement(s.input, s.patch, s.seed, PACKS['medieval-north']!);
    const frame = new SettlementFrame(s.input.center, s.radius);
    const skipped: string[] = [];
    let t = performance.now();
    const ops = groundOperators(plan, frame, { ref: id, radius: s.radius, patch: s.patch, skipped });
    const e = new TerrainEdits({ radius: s.radius });
    e.adoptSettlement('a', ops);
    const ms = performance.now() - t;
    const fin = finishedGround(plan, s.patch);
    const d = new Vec3d();
    const at = (x: number, y: number) => e.apply(d.set(...frame.toSphere(x, y)), patchHeight(s.patch, x, y));
    const sets: Record<string, [number, number][]> = { street: [], edge: [], house: [], front: [] };
    plan.streets.forEach((st, i) => {
      const h = plan.grown.streets[i]!.halfWidth;
      for (let k = 0; k + 3 < st.points.length; k += 2) {
        const [ax, ay, bx, by] = st.points.slice(k, k + 4) as [number, number, number, number];
        const l = Math.hypot(bx - ax, by - ay) || 1;
        for (let q = 0; q < l; q += 3) {
          const x = ax + ((bx - ax) * q) / l, y = ay + ((by - ay) * q) / l;
          sets.street!.push([x, y]);
          for (const g of [-h, h]) sets.edge!.push([x - ((by - ay) / l) * g, y + ((bx - ax) / l) * g]);
        }
      }
    });
    for (const h of plan.grown.houses) {
      const [c, n] = [Math.cos(h.angle), Math.sin(h.angle)];
      for (const u of [-1, 0, 1]) for (const v of [-1, 1]) sets.house!.push([h.x + u * h.halfLength * c - v * (h.halfWidth + 0.3) * n, h.y + u * h.halfLength * n + v * (h.halfWidth + 0.3) * c]);
      sets.front!.push([h.x + (h.halfWidth + 1) * n, h.y - (h.halfWidth + 1) * c]);
    }
    console.log(id, s.input.name, 'houses', plan.grown.houses.length, 'benches', plan.grown.benches.length, 'streets', plan.streets.length, 'stairs', plan.grown.stairs.length, 'ops', ops.length, 'pieces', e.stack.pieceOp.length, `${ms.toFixed(0)} ms`, 'skipped', skipped.length, skipped.slice(0, 4).join('; '));
    for (const [k, pts] of Object.entries(sets)) {
      const dz = pts.map(([x, y]) => [Math.abs(at(x, y) - fin(x, y)), x, y, at(x, y), fin(x, y)]).sort((a, b) => a[0]! - b[0]!);
      const q = (f: number) => dz[Math.min(dz.length - 1, Math.floor(f * dz.length))]![0]!.toFixed(3);
      console.log('  ', k, dz.length, 'median', q(0.5), 'p90', q(0.9), 'p99', q(0.99), 'max', q(1), 'worst at', dz.at(-1)!.slice(1).map((v) => v.toFixed(1)).join(' '));
    }
  }
});
