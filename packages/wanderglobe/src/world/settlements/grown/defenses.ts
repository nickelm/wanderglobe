/**
 * The standing wall in parts (P-065, stage 6): curtain bays along its sections, towers, gates that
 * face the field, and what a siege left of it. The plan's `wall` says where; this sets the kit's
 * parts on the finished ground, each bay following it, with their feet in the earth.
 */
import * as exact from '../../../core/exact';
import type { Rng } from '../../../core/rng';
import { kitId } from './grammarParts';
import type { KitManifest } from './kitManifest';
import type { HeightAt } from './levels';
import { arcs, onLine } from './lines';
import type { GrownPlan, Prop } from './types';

/** The parts' own sizes (m), as the kit's scripts draw them. */
const PARTS = {
  bay: 7.2,
  gate: 5.07,
  timberBay: 2.4,
  timberGate: 2.45,
  ruin: 3.6,
};

/** How long (years) a breach stays closed with timber alone. */
const TIMBER = 80;

export function layDefenses(
  plan: GrownPlan,
  kit: KitManifest | null,
  ground: HeightAt,
  r: Rng,
  /** The pack's own parts for the wall's (`StylePack.props`). */
  own: Readonly<Record<string, string>> = {},
): { props: Prop[]; lanterns: number[] } {
  const props: Prop[] = [];
  const lanterns: number[] = [];
  const wall = plan.wall;
  if (!wall) return { props, lanterns };
  const timber = plan.grown.palisade === true;
  const has = (id: string) => kitId(kit, id) !== null;
  // Smooth earth shows an open joint that courses of stone hide.
  const massive = has('parapet-mud-bay');
  // A bank is mended with earth, not closed with timber.
  const earth = own['town-wall-bay'] !== undefined;
  const add = (p: Omit<Prop, 'seed' | 'solid'>): void => {
    const part = own[p.part] ?? p.part;
    if (has(part)) props.push({ ...p, part, seed: r.nextUint32(), solid: true });
  };
  const marks = plan.grown.wallMarks ?? [];
  // The middle of what it guards.
  let [mx, my, n] = [0, 0, 0];
  for (const q of wall.sections)
    for (let i = 0; i < q.points.length; i += 2, n++) {
      mx += q.points[i]!;
      my += q.points[i + 1]!;
    }
  mx /= Math.max(1, n);
  my /= Math.max(1, n);

  /** Bays between two points of a section, their feet on the lower ground. */
  const run = (
    part: string,
    bay: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    scale = 1,
  ): void => {
    const d = exact.hypot(x1 - x0, y1 - y0);
    const n = Math.max(1, Math.round(d / (bay * scale)));
    const angle = exact.atan2(y1 - y0, x1 - x0);
    for (let i = 0; i < n; i++) {
      const [ax, ay] = [x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n];
      const [bx, by] = [x0 + ((x1 - x0) * (i + 1)) / n, y0 + ((y1 - y0) * (i + 1)) / n];
      const z0 = ground(ax, ay);
      const z1 = ground(bx, by);
      const x = 0.5 * (ax + bx);
      const y = 0.5 * (ay + by);
      add({
        part,
        x,
        y,
        z: 0.5 * (z0 + z1) + Math.min(0, ground(x, y) - 0.5 * (z0 + z1)),
        angle,
        // A hand's breadth of overlap hides the joints where the line bends.
        stretch: (d / n / bay + (massive ? 0.05 : 0.012)) / scale,
        scale,
        grade: (z1 - z0) / (d / n),
      });
    }
  };

  // Counterclockwise sections have the field on their right, where the parts' fronts look.
  for (const s of wall.sections) {
    const p = s.points;
    const arc = arcs(p);
    const length = arc[arc.length - 1]!;
    const bay = timber ? PARTS.timberBay * 2 : PARTS.bay;
    const n = Math.max(1, Math.round(length / bay));
    for (let i = 0; i < n; i++) {
      const a = onLine(p, arc, (i * length) / n);
      const b = onLine(p, arc, ((i + 1) * length) / n);
      const x = 0.5 * (a.x + b.x);
      const y = 0.5 * (a.y + b.y);
      const mended = marks.find(
        (m) => m.kind === 'patched' && exact.hypot(m.x - x, m.y - y) < m.length / 2,
      );
      const since = mended ? plan.grown.past.presentYear - mended.year : 0;
      if (timber) run('palisade-bay', PARTS.timberBay, a.x, a.y, b.x, b.y);
      // Closed with timber at first; built up again in stone later, and never as high.
      else if (mended && since < TIMBER && !earth && has('palisade-bay'))
        run('palisade-bay', PARTS.timberBay, a.x, a.y, b.x, b.y, 1.75);
      else if (mended) run('town-wall-bay', PARTS.bay, a.x, a.y, b.x, b.y, 0.9);
      else run('town-wall-bay', PARTS.bay, a.x, a.y, b.x, b.y);
    }
    // Broken ends beside a breach: the part's whole side is its +x.
    if (timber) continue;
    for (const [a, way] of [
      [0, 1],
      [length, -1],
    ] as const) {
      const o = onLine(p, arc, a);
      if (
        !marks.some(
          (m) => m.kind === 'breached' && exact.hypot(m.x - o.x, m.y - o.y) < m.length / 2 + 2.5,
        )
      )
        continue;
      const x = o.x - way * o.tx * 0.5 * PARTS.ruin;
      const y = o.y - way * o.ty * 0.5 * PARTS.ruin;
      add({
        part: 'town-wall-ruin',
        x,
        y,
        z: ground(x, y),
        angle: exact.atan2(way * o.ty, way * o.tx),
        stretch: 1,
        scale: 1,
        grade: 0,
      });
    }
  }
  if (!timber)
    for (const t of wall.towers) {
      const c = exact.cos(t.angle);
      const s = exact.sin(t.angle);
      const at = [-1, 1].flatMap((i) =>
        [-1, 1].map((j) => ground(t.x + 2.7 * (i * c - j * s), t.y + 2.7 * (i * s + j * c))),
      );
      add({
        part: 'town-wall-tower',
        x: t.x,
        y: t.y,
        z: Math.min(...at) + 0.2,
        angle: t.angle,
        stretch: 1,
        scale: 1,
        grade: 0,
      });
    }
  for (const g of wall.gates) {
    // Its front looks away from the town.
    const out = exact.sin(g.angle) * (g.x - mx) - exact.cos(g.angle) * (g.y - my) > 0;
    const angle = out ? g.angle : g.angle + Math.PI;
    const part = timber ? 'palisade-gate' : 'town-gate';
    const scale = g.halfLength / (timber ? PARTS.timberGate : PARTS.gate);
    const z = ground(g.x, g.y);
    add({ part, x: g.x, y: g.y, z, angle, stretch: 1, scale, grade: 0 });
    const anchors = kit?.parts[own[part] ?? part]?.anchors ?? {};
    const c = exact.cos(angle);
    const s = exact.sin(angle);
    for (const id of ['lamp', 'lamp2']) {
      const q = anchors[id];
      if (q)
        lanterns.push(
          g.x + scale * (c * q[0] + s * q[2]),
          g.y + scale * (s * q[0] - c * q[2]),
          z + scale * q[1],
        );
    }
  }
  return { props, lanterns };
}
