/**
 * Alluvial fans: where a river leaves steep ground for flat ground it can no longer carry its
 * gravel and drops it as a cone, on which it runs in shifting threads. The line under a fan is
 * raised from the hollow of the old profile onto the cone; the cone is a form (`forms.ts`).
 */
import { Vec3d } from '../../core/vec3d';
import type { WaterFeature } from './features';
import { fanFall } from './forms';
import type { Fan } from './forms';
import { hash3 } from './hash';
import { LP, LP_FIELDS } from './lines';
import { ChannelType, EX_FLAGS } from './types';

export const FAN_TUNING = {
  /** Least slope above the apex (m/m), and the most the slope below may be of it. */
  steep: 0.022,
  ease: 0.55,
  /** A fan's own slope (m/m). */
  slope: [0.004, 0.09] as [number, number],
  /** Bankfull discharge of the rivers that build them (m³/s). */
  flood: [3, 260] as [number, number],
  /** Radius (m): base + perFlood · √Qbf, varied by a fifth. */
  radius: [600, 95] as [number, number],
  radiusMax: 2300,
  /** The cone stands at least this high over the old ground at its middle (m). */
  lift: 2.5,
  /** Dry or gravelly country, 0 to 1, from which fans form. */
  coarse: 0.4,
};

/** Puts fans on a line in place; `coarse(u)` tells how dry or gravelly the country at `u` is. */
export function placeFans(
  L: Float64Array,
  coarse: (u: number) => number,
  salt: number,
  river: number,
  forms: Fan[],
  features: WaterFeature[],
): void {
  const t = FAN_TUNING;
  const m = L.length / LP_FIELDS;
  const st = (i: number) => L[i * LP_FIELDS + LP.station]!;
  const surf = (i: number) => L[i * LP_FIELDS + LP.surf]!;
  let after = -Infinity;
  let up = 0;
  let down = 0;
  for (let i = 3; i < m - 4; i++) {
    const s = st(i);
    if (s < after) continue;
    while (up < i && st(up + 1) <= s - 800) up++;
    const rise = (surf(up) - surf(i)) / Math.max(1, s - st(up));
    if (s - st(up) < 600 || rise < t.steep) continue;
    const o = i * LP_FIELDS;
    const q = L[o + LP.qbf]!;
    if (q < t.flood[0] || q > t.flood[1] || L[o + LP.trough]! > 0.6) continue;
    if (coarse(L[o + LP.u]!) < t.coarse) continue;
    const r = Math.min(
      t.radiusMax,
      (t.radius[0] + t.radius[1] * Math.sqrt(q)) * (0.8 + 0.4 * hash3(river, i, salt ^ 0x3fa)),
    );
    down = Math.max(down, i);
    while (down < m - 1 && st(down) < s + r) down++;
    if (st(down) < s + 0.9 * r) break;
    const run = st(down) - s;
    const fall = surf(i) - surf(down);
    const g = fall / run;
    if (g < t.slope[0] || g > t.slope[1] || g > t.ease * rise) continue;
    let lift = Infinity;
    let clear = true;
    for (let j = i; j <= down; j++) {
      const x = (st(j) - s) / run;
      if ((L[j * LP_FIELDS + LP.type]! & EX_FLAGS.drowned) !== 0) clear = false;
      if (x > 0.35 && x < 0.65)
        lift = Math.min(lift, surf(i) - fall * fanFall(x) - surf(j) - L[j * LP_FIELDS + LP.cut]!);
    }
    if (!clear || lift < t.lift) continue;
    const a = new Vec3d(L[o]!, L[o + 1]!, L[o + 2]!);
    const e = down * LP_FIELDS;
    const b = new Vec3d(L[e]!, L[e + 1]!, L[e + 2]!);
    const top = surf(i);
    for (let j = i; j <= down; j++) {
      const k = j * LP_FIELDS;
      const x = (st(j) - s) / run;
      const on = Math.min(1, 6 * x, 4 * (1 - x) + 0.25);
      L[k + LP.surf] = Math.max(surf(j), top - fall * fanFall(x));
      L[k + LP.cut]! *= 1 - on;
      L[k + LP.width]! *= 1 + 0.9 * on;
      L[k + LP.depth]! *= 1 - 0.3 * on;
      L[k + LP.braid] = Math.max(L[k + LP.braid]!, 0.85 * on);
      L[k + LP.canyon]! *= 1 - on;
      L[k + LP.floor] = L[k + LP.floorRight] = 40 + L[k + LP.width]!;
      L[k + LP.wall]! += (0.05 - L[k + LP.wall]!) * on;
      if (on > 0.6) L[k + LP.type] = ChannelType.Braided + (L[k + LP.type]! & ~15);
    }
    const bank = L[o + LP.left]!;
    forms.push({ kind: 'fan', a, b, levelA: top + bank, levelB: top - fall + 0.5 * bank });
    features.push({
      kind: 'fan',
      x: b.x,
      y: b.y,
      z: b.z,
      height: top,
      river,
      size: run,
      width: L[o + LP.width]!,
      flood: q,
      depth: fall,
    });
    after = st(down) + 2000;
  }
}
