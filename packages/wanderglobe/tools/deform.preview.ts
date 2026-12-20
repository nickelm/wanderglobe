/**
 * The deformation brushes on a sample hill (WP-2.101a, P-043): a sheet of panels, each 1 km
 * square seen from above — the hill unedited, then under each of the five brushes at their
 * bounds (push along an S-bend, pull along a capsule, pinch across an axis, swell, twist), a
 * baked page of a general field (WP-2.101b), the stress set with its page and river pin, and a
 * deliberately folding push beyond its bound. Each panel
 * draws the hill's hillshade and 10 m contours where the drawn ground came from (`h(φ(x))`), a
 * 50 m grid of the source coordinates (the moves made visible), the brushes' footprints in
 * orange and the pins in blue; a red pixel marks a triangle of the folding check that folds.
 * The log lists each panel's record check and folding check.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/deform.preview.ts
 *
 * Env: PX (300: a panel's pixels), STEP (2: the folding check's raster, m), OUT (tools/out/wp2101).
 *
 * Output: OUT/deform-sheet.png and OUT/deform-checks.json.
 *
 * Generated worlds have no deformation records yet (nothing produces them before the director),
 * so the folding check on seeds 1983, 4, 7 and 27 has no record to check: the stress set stands
 * in for them.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { foldingCheck } from '../src/world/edits/checks';
import { DeformField, pageOperator, recordCheck } from '../src/world/edits/deform';
import type { DeformOperator, DeformPin } from '../src/world/edits/deform';
import { atLimit, deformStressSet, stressPage } from '../src/world/edits/deformStress';
import { localFrame, offsetPoint } from '../src/world/edits/frame';
import { encodePng } from './png';

const env = process.env;
const PX = Number(env.PX ?? 300);
const STEP = Number(env.STEP ?? 2);
const OUT = env.OUT ?? 'tools/out/wp2101';
const SPAN = 1000;
const R = PLANET_RADIUS;

const center = new Vec3d(0.3, 0.5, 0.8).normalize();
const { east, north } = localFrame(center);
const at = (along: number, across: number, heading = 0.4) =>
  offsetPoint(center, heading, along, across, R);
/** A direction's local coordinates (m east, m north of the center). */
const local = (d: Readonly<Vec3d>): [number, number] => {
  const k = R / d.dot(center);
  return [d.dot(east) * k, d.dot(north) * k];
};
const dirAt = (e: number, n: number) =>
  center
    .clone()
    .addScaled(east, e / R)
    .addScaled(north, n / R)
    .normalize();

// The sample hill: a dome of 140 m with a ridge running off it and some texture.
const noise = new Noise3(rng(1983, 'deform-preview'));
const hill = (e: number, n: number) => {
  const r2 = (e * e + n * n) / (330 * 330);
  const ridge = Math.exp(-(((n - 0.35 * e) / 90) ** 2)) * Math.exp(-(((e - 200) / 400) ** 2));
  const tex = 6 * noise.noise(e / 70, n / 70, 0.5) + 2.5 * noise.noise(e / 25, n / 25, 3.1);
  return 140 * Math.exp(-r2) + 60 * ridge + tex;
};

interface Panel {
  name: string;
  ops: DeformOperator[];
  pins: DeformPin[];
}

const spline = () => {
  const pts: number[] = [];
  for (let s = -360; s <= 360; s += 20) {
    const p = at(s, 40 * Math.sin(s / 180));
    pts.push(p.x, p.y, p.z);
  }
  return { kind: 'spline' as const, points: Float64Array.from(pts) };
};
const stress = deformStressSet(center, R);
const folding: DeformOperator = {
  brush: 'push',
  footprint: { kind: 'capsule', a: at(-200, 0, 2.0), b: at(200, 0, 2.0) },
  reach: 60,
  amount: 15,
  source: { kind: 'test', ref: 0 },
};
const panels: Panel[] = [
  { name: 'the hill', ops: [], pins: [] },
  { name: 'push (spline)', ops: [atLimit('push', spline(), 400, 0)], pins: [] },
  {
    name: 'pull (capsule)',
    ops: [atLimit('pull', { kind: 'capsule', a: at(-250, 0, 1.6), b: at(250, 0, 1.6) }, 400, 0)],
    pins: [],
  },
  {
    name: 'pinch (axis)',
    ops: [
      atLimit(
        'pinch',
        { kind: 'disc', center: at(0, 0), axis: at(10, 0).sub(at(0, 0)).normalize() },
        380,
        0,
      ),
    ],
    pins: [],
  },
  { name: 'swell', ops: [atLimit('swell', { kind: 'disc', center: at(0, 0) }, 380, 0)], pins: [] },
  { name: 'twist', ops: [atLimit('twist', { kind: 'disc', center: at(0, 0) }, 400, 0)], pins: [] },
  // A baked page of a general field (WP-2.101b): the stress set's, alone.
  { name: 'page (general field)', ops: [pageOperator(stressPage(center))], pins: [] },
  { name: 'stress set + page + pin', ops: stress.ops, pins: stress.pins },
  { name: 'fold (beyond bound)', ops: [folding], pins: [] },
];

function footprintMask(ops: DeformOperator[], pins: DeformPin[], e: number, n: number): number {
  const px = SPAN / PX;
  const near = (a: Vec3d, b: Vec3d, w: number) => {
    const [ax, ay] = local(a);
    const [bx, by] = local(b);
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((e - ax) * dx + (n - ay) * dy) / l2)) : 0;
    return Math.hypot(e - ax - t * dx, n - ay - t * dy) < w;
  };
  for (const p of pins) {
    const a = p.kind === 'capsule' ? p.a : p.center;
    const b = p.kind === 'capsule' ? p.b : p.center;
    if (near(new Vec3d().copy(a), new Vec3d().copy(b), Math.max(p.radius, 1.2 * px))) return 2;
  }
  for (const op of ops) {
    const f = op.footprint;
    if (f.kind === 'capsule' && near(new Vec3d().copy(f.a), new Vec3d().copy(f.b), 1.2 * px))
      return 1;
    if (f.kind === 'spline')
      for (let k = 0; k + 5 < f.points.length; k += 3) {
        const a = new Vec3d(f.points[k]!, f.points[k + 1]!, f.points[k + 2]!);
        const b = new Vec3d(f.points[k + 3]!, f.points[k + 4]!, f.points[k + 5]!);
        if (near(a, b, 1.2 * px)) return 1;
      }
    if (f.kind === 'disc') {
      const [cx, cy] = local(new Vec3d().copy(f.center));
      if (Math.abs(Math.hypot(e - cx, n - cy) - op.reach) < 1.2 * px) return 1;
    }
    if (f.kind === 'page') {
      // The page's square (its own frame, near enough the panel's at the center).
      const [cx, cy] = local(f.page.center);
      const h = op.reach;
      const u = Math.abs(e - cx);
      const v = Math.abs(n - cy);
      if ((Math.abs(u - h) < 1.2 * px && v <= h) || (Math.abs(v - h) < 1.2 * px && u <= h))
        return 1;
    }
  }
  return 0;
}

it('draws the brushes on a sample hill and checks them', () => {
  mkdirSync(OUT, { recursive: true });
  const cols = 4;
  const rows = Math.ceil(panels.length / cols);
  const gap = 8;
  const W = cols * PX + (cols + 1) * gap;
  const H = rows * PX + (rows + 1) * gap;
  const rgb = new Uint8Array(W * H * 3).fill(235);
  const report: unknown[] = [];
  panels.forEach((panel, k) => {
    const field = new DeformField(R, panel.ops, panel.pins);
    const checks = recordCheck(field, STEP);
    const fold = foldingCheck(field, { step: STEP });
    const folds: [number, number][] = [];
    if (fold.folds > 0 && fold.worst.at) folds.push(local(fold.worst.at));
    report.push({
      panel: panel.name,
      records: checks.map((c) => ({
        brush: c.brush,
        ok: c.ok,
        folds: c.folds,
        problem: c.problem,
        det: [c.bounds.jMin, c.bounds.jMax],
        sigma: [c.bounds.sMin, c.bounds.sMax],
      })),
      folding: {
        triangles: fold.triangles,
        folds: fold.folds,
        outside: fold.outside,
        det: [fold.jMin, fold.jMax],
        sigma: [fold.sMin, fold.sMax],
      },
    });
    console.log(
      `${panel.name}: ${checks.map((c) => `${c.brush} ${c.ok ? 'ok' : c.folds ? 'FOLDS' : 'outside'}`).join(', ') || 'no records'}; ` +
        `folding check ${fold.folds} folds in ${fold.triangles} triangles, det [${fold.jMin.toFixed(3)}, ${fold.jMax.toFixed(3)}]`,
    );
    const ox = gap + (k % cols) * (PX + gap);
    const oy = gap + Math.floor(k / cols) * (PX + gap);
    const px = SPAN / PX;
    const src = new Vec3d();
    for (let j = 0; j < PX; j++)
      for (let i = 0; i < PX; i++) {
        const e = (i + 0.5) * px - SPAN / 2;
        const n = SPAN / 2 - (j + 0.5) * px;
        const d = dirAt(e, n);
        const [se, sn] = local(field.source(d, src));
        const h = hill(se, sn);
        // Hillshade from the northwest, by differences of the drawn surface.
        const [ee, en] = local(field.source(dirAt(e + px, n), src));
        const [ne, nn] = local(field.source(dirAt(e, n + px), src));
        const gx = (hill(ee, en) - h) / px;
        const gy = (hill(ne, nn) - h) / px;
        const shade = Math.max(
          0,
          Math.min(1, 0.55 + 0.45 * ((-gx * -0.7 + -gy * 0.7) / Math.hypot(gx, gy, 1) + 0.3)),
        );
        let c: [number, number, number] = [
          (0.55 + 0.35 * (h / 200)) * shade,
          (0.62 + 0.2 * (h / 200)) * shade,
          (0.45 + 0.1 * (h / 200)) * shade,
        ];
        // 10 m contours and the 50 m grid of where the ground came from.
        const cl = h / 10;
        if (Math.abs(cl - Math.round(cl)) < (0.06 * Math.hypot(gx, gy) * px) / 10 + 0.02)
          c = [c[0] * 0.55, c[1] * 0.5, c[2] * 0.45];
        const gu = se / 50;
        const gv = sn / 50;
        if (
          Math.abs(gu - Math.round(gu)) < 0.5 * (px / 50) ||
          Math.abs(gv - Math.round(gv)) < 0.5 * (px / 50)
        )
          c = [c[0] * 0.75 + 0.25, c[1] * 0.75 + 0.25, c[2] * 0.75 + 0.25];
        const fm = footprintMask(panel.ops, panel.pins, e, n);
        if (fm === 1) c = [0.95, 0.55, 0.1];
        if (fm === 2) c = [0.2, 0.45, 0.95];
        for (const [fe, fn] of folds)
          if (Math.hypot(e - fe, n - fn) < 6 * px) c = [0.9, 0.05, 0.05];
        const o = ((oy + j) * W + ox + i) * 3;
        rgb[o] = Math.round(255 * Math.max(0, Math.min(1, c[0])));
        rgb[o + 1] = Math.round(255 * Math.max(0, Math.min(1, c[1])));
        rgb[o + 2] = Math.round(255 * Math.max(0, Math.min(1, c[2])));
      }
  });
  writeFileSync(join(OUT, 'deform-sheet.png'), encodePng(W, H, rgb));
  writeFileSync(join(OUT, 'deform-checks.json'), JSON.stringify(report, null, 2));
  console.log(
    `wrote ${join(OUT, 'deform-sheet.png')} (${W} × ${H}), panels left to right, top to bottom: ${panels.map((p) => p.name).join('; ')}`,
  );
});
