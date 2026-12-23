/**
 * Meanders of the lowland rivers (stage 4 of the water session replaces this body with its own
 * simulation; until then the channel stage's migration runs at the plan's widths).
 */
import { MIGRATION_TUNING, migrate } from '../channels/migration';
import type { PlanPoint } from './planform';

export interface MeanderContext {
  radius: number;
  salt: number;
  /** At `u`, a river's place among the network's points: the share of meandering, 0 to 1. */
  meander: (u: number) => number;
  /** True in a lake. */
  wet: (u: number) => boolean;
  /** Room (m) to either side of the axis at its section `a`. */
  left: Float32Array;
  right: Float32Array;
}

export interface MeanderResult {
  line: PlanPoint[];
  oxbows: PlanPoint[][];
}

export function migrateRiver(axis: PlanPoint[], _id: number, c: MeanderContext): MeanderResult {
  let share = 0;
  let w = 0;
  for (const p of axis) {
    share += c.wet(p[4]!) ? 0 : c.meander(p[4]!);
    w += p[3]!;
  }
  share /= axis.length;
  w /= axis.length;
  let length = 0;
  for (let i = 1; i < axis.length; i++) {
    const a = axis[i - 1]!;
    const b = axis[i]!;
    length += Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!) * c.radius;
  }
  if (axis.length < 3 || share < 0.15 || length < 10 * w) return { line: axis, oxbows: [] };
  let j = 0;
  let last = 0;
  const s = new Float64Array(axis.length);
  for (let i = 1; i < axis.length; i++) {
    const a = axis[i - 1]!;
    const b = axis[i]!;
    s[i] = s[i - 1]! + Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!) * c.radius;
  }
  const room = (x: number): number => {
    if (x < last) j = 0;
    last = x;
    while (j + 2 < s.length && s[j + 1]! < x) j++;
    const p = axis[j]!;
    const a = Math.round(p[5]!);
    const room = Math.max(1.2 * w, Math.min(c.left[a]!, c.right[a]!));
    return c.wet(p[4]!) ? 0 : Math.min(room, 7 * w) * c.meander(p[4]!);
  };
  const m = migrate(axis, c.radius, room, MIGRATION_TUNING);
  return { line: m.line, oxbows: m.oxbows };
}
