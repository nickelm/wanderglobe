/**
 * The colors of a settlement's lamps, and the small lights in the crowns of its trees (WP-2.266;
 * `StylePack.festoon`). A lamp's glass, its glow and the light it throws take one color, found
 * here from the lamp's own place, so that the three agree. The lights in the crowns are points
 * that glow and light nothing: they join the draw of the lamps' glow and show after dark alone.
 */
import { buildModel } from '../../common/models/builder';
import { MODEL_SPECS } from '../../common/models/library';
import { hash01 } from '../../common/kit/cellMesh';
import { kitOf } from '../../../world/settlements/grown/packs';
import type { House, Prop } from '../../../world/settlements/grown/types';
import type { StylePack } from '../../../world/settlements/grown/stylePack';
import { isColored, plantModel } from './kitProps';

type Rgb = readonly [number, number, number];

export const FESTOON = {
  /** A crown light's size with its halo (m), its strength beside a lamp's, and how far it stands
   * off the leaves (m). */
  size: 0.32,
  strength: 1.5,
  off: 0.24,
  /** Points kept on a crown, of which a tree lights its own share, and the least between two (m). */
  points: 420,
  gap: 0.38,
  /** The most lights in one settlement: where they would be more, each tree carries fewer. */
  most: 14000,
} as const;

/** The light of a freestanding lamp (linear rgb), or null where it burns as the pack's others. */
export function lampLight(pack: StylePack | null, p: Pick<Prop, 'part' | 'seed'>): Rgb | null {
  const f = pack?.festoon;
  if (!f || !isColored(p.part)) return null;
  const share = p.part === pack.greens?.hung ? 1 : f.posts;
  if (hash01(p.seed, 41) >= share) return null;
  return f.colors[Math.floor(hash01(p.seed, 43) * f.colors.length)]!;
}

/** The glass that burns with a light (linear rgb): the light's hue, paled. */
export function glassOf(light: Rgb): [number, number, number] {
  const most = Math.max(...light);
  return light.map((v) => 0.3 + (0.7 * v) / most) as [number, number, number];
}

/** The color of every lamp of a plan, by its place in `lanterns`: null where it is the pack's. */
export function lampLights(
  pack: StylePack | null,
  props: readonly Prop[],
  lanterns: ArrayLike<number>,
): (Rgb | null)[] {
  const out: (Rgb | null)[] = Array.from({ length: Math.floor(lanterns.length / 3) }, () => null);
  for (const p of props) {
    const light = lampLight(pack, p);
    if (!light) continue;
    let [least, at] = [1.5, -1];
    for (let i = 0; i < out.length; i++) {
      const d = Math.hypot(lanterns[3 * i]! - p.x, lanterns[3 * i + 1]! - p.y);
      if (d < least) [least, at] = [d, i];
    }
    if (at >= 0) out[at] = light;
  }
  return out;
}

const CROWNS = new Map<string, Float32Array>();

/** Points spread over a tree model's crown (x, y up, z; m), a little off its leaves. */
export function crownPoints(model: string): Float32Array {
  let out = CROWNS.get(model);
  if (out) return out;
  const m = buildModel(MODEL_SPECS[model]!);
  const faces: { at: number; sum: number }[] = [];
  let sum = 0;
  for (let t = 0; t < m.triangles; t++) {
    // Leaves are greener than any bark.
    const c = 9 * t;
    if (m.color[c + 1]! < 1.12 * m.color[c]!) continue;
    const e = (k: number, j: number) => m.position[c + 3 * k + j]! - m.position[c + j]!;
    const x = e(1, 1) * e(2, 2) - e(1, 2) * e(2, 1);
    const y = e(1, 2) * e(2, 0) - e(1, 0) * e(2, 2);
    const z = e(1, 0) * e(2, 1) - e(1, 1) * e(2, 0);
    faces.push({ at: c, sum: (sum += Math.hypot(x, y, z)) });
  }
  const points: number[] = [];
  for (let n = 0; n < 6 * FESTOON.points && points.length < 3 * FESTOON.points; n++) {
    const pick = hash01(n, 1) * sum;
    const f = faces.find((q) => q.sum >= pick);
    if (!f) break;
    let [u, v] = [hash01(n, 2), hash01(n, 3)];
    if (u + v > 1) [u, v] = [1 - u, 1 - v];
    const at = [0, 1, 2].map((j) => {
      const p = (k: number) => m.position[f.at + 3 * k + j]!;
      return p(0) * (1 - u - v) + p(1) * u + p(2) * v + FESTOON.off * m.normal[f.at + j]!;
    });
    let free = true;
    for (let i = 0; i < points.length && free; i += 3)
      free =
        Math.hypot(points[i]! - at[0]!, points[i + 1]! - at[1]!, points[i + 2]! - at[2]!) >=
        FESTOON.gap;
    if (free) points.push(...at);
  }
  CROWNS.set(model, (out = Float32Array.from(points)));
  return out;
}

/** One small light: its place on the plan, its height (m), and its color. */
export interface CrownLight {
  x: number;
  y: number;
  z: number;
  color: Rgb;
}

/** The lights in the trees that bear a house, where its part says they hang (`spark-0` and on). */
export function houseLights(pack: StylePack | null, houses: readonly House[]): CrownLight[] {
  const f = pack?.festoon;
  if (!f) return [];
  const out: CrownLight[] = [];
  for (const h of houses) {
    const rule = pack.houses[h.type];
    if (!rule?.whole || h.state === 'burnt' || h.state === 'ruined' || h.state === 'abandoned')
      continue;
    const anchors = kitOf(pack)?.parts[rule.whole.part]?.anchors ?? {};
    const [c, s] = [Math.cos(h.angle), Math.sin(h.angle)];
    for (let k = 0; anchors[`spark-${k}`]; k++) {
      const [u, up, w] = anchors[`spark-${k}`]!;
      const color = f.colors[Math.floor(hash01(h.seed + k, 59) * f.colors.length)]!;
      out.push({
        x: h.x + c * u + s * w,
        y: h.y + s * u - c * w,
        z: h.floorZ + up - rule.plinth,
        color,
      });
    }
  }
  return out;
}

/**
 * The lights in the crowns of a settlement's trees. `grown` gives the points of a tree that is drawn as
 * one of the forest's (`grownCrownPoints`, planted.ts), null for the others.
 */
export function crownLights(
  pack: StylePack | null,
  props: readonly Prop[],
  grown: (p: Prop) => Float32Array | null = () => null,
): CrownLight[] {
  const f = pack?.festoon;
  if (!f) return [];
  const out: CrownLight[] = [];
  const trees = props.filter((p) => p.part.startsWith('tree:') && hash01(p.seed, 47) < f.trees);
  const each = Math.min(f.lights, FESTOON.most / Math.max(1, trees.length));
  for (const p of trees) {
    const points = grown(p) ?? crownPoints(plantModel(p.part)!);
    const n = points.length / 3;
    const lit = Math.min(n, Math.round(each * p.scale * p.scale));
    const from = Math.floor(hash01(p.seed, 53) * n);
    const [c, s] = [Math.cos(p.angle), Math.sin(p.angle)];
    for (let k = 0; k < lit; k++) {
      // The list is in no order, so any run of it is spread over the whole crown.
      const i = 3 * ((from + k) % n);
      const [u, up, w] = [points[i]! * p.scale, points[i + 1]! * p.scale, points[i + 2]! * p.scale];
      const color = f.colors[Math.floor(hash01(p.seed + k, 59) * f.colors.length)]!;
      out.push({ x: p.x + c * u + s * w, y: p.y + s * u - c * w, z: p.z + up, color });
    }
  }
  return out;
}
