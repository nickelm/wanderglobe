/**
 * What a body meets of a composed house (P-065, stage 4), in the terms of
 * `world/obstacles/solid.ts`: one block to the eaves for each mass of an ordinary house, on the
 * ground floor's wall line whatever its lean and its jetties draw; porches and steps to walk on;
 * and for a house one can enter its walls with a gap at the door, its floors, stair and furniture.
 */
import { cos, sin } from '../../../core/exact';
import { SKIRT, skirtOf, type HouseBuild, type HouseSolid } from './composeTypes';
import type { House } from './types';
import { bowAt, type WarpParams } from './warp';

/** A solid in the settlement's plan frame: `box()`'s numbers, heights over the sphere (m). */
export interface PlanSolid {
  what: string;
  cls: HouseSolid['cls'];
  /** Its middle (m, the settlement's frame) and the direction of its length (rad from east). */
  x: number;
  y: number;
  angle: number;
  halfLength: number;
  halfWidth: number;
  base: number;
  top: number;
}

/** Whether (x, z) lies over a box grown by `by` m, which may stand turned. */
export function overSolid(s: HouseSolid, x: number, z: number, by = 0): boolean {
  let [u, v] = [x - s.x, z - s.z];
  if (s.turn) {
    const [c, q] = [cos(s.turn), sin(s.turn)];
    [u, v] = [u * c - v * q, u * q + v * c];
  }
  return Math.abs(u) < s.halfX + by && Math.abs(v) < s.halfZ + by;
}

/** Every collision box of a house, in the build frame, its foot `skirt` m under the ground. */
export function buildSolids(b: HouseBuild, skirt = SKIRT): HouseSolid[] {
  const out: HouseSolid[] = [...b.outside];
  if (b.fallen) return out;
  b.masses.forEach((m, i) => {
    // The main mass of an enterable house is its walls and what they hold.
    if (i === 0 && b.interior) out.push(...b.interior.solids);
    else if (b.raised?.open) return;
    else {
      const f = b.footprint[i]!;
      const x0 = f[0]!;
      const x1 = f[2]!;
      const z1 = -f[1]!;
      const z0 = -f[5]!;
      const block = (ax: number, bx: number, az: number, bz: number, base: number, top: number) =>
        out.push({
          what: 'building',
          cls: 'block',
          x: (ax + bx) / 2,
          z: (az + bz) / 2,
          halfX: (bx - ax) / 2,
          halfZ: (bz - az) / 2,
          base,
          top,
        });
      // A house on posts leaves the ground under its floor open.
      const low = b.raised ? b.raised.under : m.y0 - skirt;
      const open = (b.niches ?? []).filter((n) => n.mass === i).sort((p, q) => p.from - q.from);
      if (!open.length && i === 0 && b.warp.bow) {
        bowed(b.warp, [x0, x1, z0, z1], (ax, bx, az, bz) => block(ax, bx, az, bz, low, m.y1));
        return;
      }
      if (!open.length) {
        block(x0, x1, z0, z1, low, m.y1);
        return;
      }
      // Round open rooms: the block behind them all, piers between them, a floor and a head each.
      const { side, deep } = open[0]!;
      const alongX = side === 'front' || side === 'back';
      const near = side === 'front' ? z1 : side === 'back' ? z0 : side === 'right' ? x1 : x0;
      const inner = near + (side === 'front' || side === 'right' ? -deep : deep);
      const [n0, n1] = [Math.min(near, inner), Math.max(near, inner)];
      if (alongX) block(x0, x1, near === z1 ? z0 : n1, near === z1 ? n0 : z1, low, m.y1);
      else block(near === x1 ? x0 : n1, near === x1 ? n0 : x1, z0, z1, low, m.y1);
      const strip = (from: number, to: number, base: number, top: number) => {
        if (to - from < 0.01) return;
        if (alongX) block(from, to, n0, n1, base, top);
        else block(n0, n1, from, to, base, top);
      };
      let from = alongX ? x0 : z0;
      for (const n of open) {
        strip(from, n.from, low, m.y1);
        strip(n.from, n.to, n.head, m.y1);
        strip(n.from, n.to, low, 0.03);
        const floor = out[out.length - 1]!;
        floor.cls = 'step';
        from = n.to;
      }
      strip(from, alongX ? x1 : z1, low, m.y1);
    }
  });
  return out;
}

/** A house whose long walls run in a curve, as blocks end to end along its ridge. */
function bowed(
  w: WarpParams,
  [x0, x1, z0, z1]: [number, number, number, number],
  block: (ax: number, bx: number, az: number, bz: number) => void,
): void {
  const alongX = w.ridge === 'x';
  const [from, to] = alongX ? [x0, x1] : [z0, z1];
  const n = 2 * Math.ceil((to - from) / 8) + 1;
  for (let k = 0; k < n; k++) {
    const a = from + ((to - from) * k) / n;
    const c = from + ((to - from) * (k + 1)) / n;
    const keep = bowAt(w, (a + c) / 2);
    const side = (v: number) => w.spanMid + (v - w.spanMid) * keep;
    if (alongX) block(a, c, side(z0), side(z1));
    else block(side(x0), side(x1), a, c);
  }
}

/** The same in the settlement's plan, for `world/obstacles`. */
export function houseSolids(house: House, b: HouseBuild): PlanSolid[] {
  const c = cos(house.angle);
  const s = sin(house.angle);
  return buildSolids(b, skirtOf(house)).map((q) => ({
    what: q.what,
    cls: q.cls,
    x: house.x + c * q.x + s * q.z,
    y: house.y + s * q.x - c * q.z,
    angle: house.angle + (q.turn ?? 0),
    halfLength: q.halfX,
    halfWidth: q.halfZ,
    base: house.floorZ + q.base,
    top: house.floorZ + q.top,
  }));
}
