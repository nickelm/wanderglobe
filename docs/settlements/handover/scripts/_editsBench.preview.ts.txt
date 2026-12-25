import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { tileForDirection } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { TerrainEdits } from '../src/world/edits';
import { SettlementFrame } from '../src/world/settlements/frame';
import { groundOperators } from '../src/world/settlements/grown/groundOps';
const R = 500_000;
it('bench', () => {
  const c = latLonToDirection(0.6, 1.1);
  const frame = new SettlementFrame([c.x, c.y, c.z], R);
  for (const n of [6, 14, 28]) {
    const benches: any[] = [], streets: any[] = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = (i - n / 2) * 62, y = (j - n / 2) * 42;
      benches.push({ ring: [x, y, x + 20, y, x + 40, y + 1, x + 58, y, x + 58, y + 34, x + 20, y + 35, x, y + 34], z: 100 + j * 2.5, tilt: [0, 0] });
    }
    for (let j = 0; j < n; j++) for (let k = 0; k < Math.ceil(n / 5); k++) {
      const p: number[] = [], z: number[] = [];
      for (let i = 0; i <= 5; i++) for (const f of [0, 0.5]) { p.push((k * 5 + i + f - n / 2) * 62, (j - n / 2) * 42 + 38 + 2 * Math.sin(i + f)); z.push(101 + j * 2.5); }
      streets.push({ role: j % 4 ? 'lane' : 'street', points: p, z, halfWidth: 2 });
      streets.push({ role: 'alley', points: p.map((_, q) => p[q ^ 1]!), z, halfWidth: 1.2 });
    }
    const plan: any = { streets: streets.map((s) => ({ points: s.points })), pads: [], grown: { benches, streets, stairs: [] } };
    let t0 = performance.now();
    const ms = () => { const t = performance.now(); const d = t - t0; t0 = t; return d.toFixed(1); };
    const ops = groundOperators(plan, frame, { ref: 1, radius: R });
    const a = ms();
    const e = new TerrainEdits({ radius: R });
    e.adoptSettlement('x', ops);
    const b = ms();
    const near = Array.from({ length: 2000 }, (_, i) => tileForDirection(new Vec3d(...frame.toSphere(((i * 37) % 3000) - 1500, ((i * 91) % 3000) - 1500)), 8 + (i % 5)));
    t0 = performance.now();
    for (const t of near) e.stack.reachedSince(t, 0);
    const d = ms();
    const pts = Array.from({ length: 20000 }, (_, i) => new Vec3d(...frame.toSphere(((i * 37) % (n * 60)) - n * 30, ((i * 91) % (n * 40)) - n * 20)));
    t0 = performance.now();
    for (const p of pts) e.apply(p, 120);
    const f = ms();
    let most = 0;
    for (const p of pts.slice(0, 400)) most = Math.max(most, e.stack.piecesForTile(tileForDirection(p, 12)).length);
    console.log(`${ops.length} ops, ${e.stack.pieceOp.length} pieces: make ${a} ms, adopt ${b} ms, newestOn x2000 ${d} ms, apply ${(Number(f) / 20).toFixed(1)} us, L12 list ${most}, L6 ${e.stack.piecesForTile(tileForDirection(c, 6)).length}, L9 ${e.stack.piecesForTile(tileForDirection(c, 9)).length}, L10 ${e.stack.piecesForTile(tileForDirection(c, 10)).length}`);
  }
});
