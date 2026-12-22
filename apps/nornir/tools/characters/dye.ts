/**
 * Splits a painted base color into materials (P-051): what of a set is one cloth, one leather,
 * one metal. A set that comes in several colorways of one layout tells it best, since the texels
 * of one stuff change together; so a texel's features are its OKLab colors in all of them. The
 * rules (`dyeRules.ts`) point at a few places of each material in the texture; the rest follows
 * from the nearest color, and the UV islands and a cleanup of small specks steady it.
 */
import type { DyeChannel } from '../../src/game/items';
import { oklab } from './texturesImage';
import type { Plane } from './texturesImage';
import type { Islands } from './texturesMesh';

/** One stuff of a set. */
export interface MaterialRule {
  name: string;
  /** Places of it in the texture (u, v). None for a material told by the metalness alone. */
  at: readonly (readonly [number, number])[];
  /** Whether it is what the ORM image calls metal. */
  metal?: boolean;
  /** Whether it is kept where another has nearly the whole island: piping, a rim. */
  keep?: boolean;
}

/** What each material of a part is dyed as. Only the materials named here are looked for in it. */
export interface PartRule {
  /** The end of the source file's name, as in `Male_Ranger_Body`. */
  part: string;
  channels: Readonly<Record<string, DyeChannel>>;
}

export interface SplitOptions {
  /** An island that is this much of one material is all of it. */
  whole: number;
  /** A connected patch of fewer texels joins what surrounds it. */
  speck: number;
}

/** How much the lightness counts against the hue: shading is lightness. */
const LIGHTNESS = 0.6;

/** The material of each texel (an index into `rules`), −1 where no mesh goes. */
export function splitMaterials(
  colors: readonly Plane[],
  metalness: Float32Array | null,
  regions: Islands,
  rules: readonly MaterialRule[],
  /** Which materials an island may be of, by the parts that use it. */
  allowed: (parts: ReadonlySet<string>) => (material: string) => boolean,
  options: SplitOptions,
): Int8Array {
  const size = colors[0].width;
  const dims = colors.length * 3;
  const feature = (texel: number, out: Float64Array) => {
    colors.forEach((p, k) => {
      const lab = oklab(p.data[3 * texel], p.data[3 * texel + 1], p.data[3 * texel + 2]);
      out[3 * k] = lab[0] * LIGHTNESS;
      out[3 * k + 1] = lab[1] * 2;
      out[3 * k + 2] = lab[2] * 2;
    });
  };
  const f = new Float64Array(dims);
  // One reference color for each place the rules point at.
  const refs: { rule: number; mean: Float64Array }[] = [];
  rules.forEach((rule, index) => {
    for (const [u, v] of rule.at) {
      const mean = new Float64Array(dims);
      let n = 0;
      for (let dy = -4; dy <= 4; dy++)
        for (let dx = -4; dx <= 4; dx++) {
          const x = Math.min(size - 1, Math.max(0, Math.round(u * size) + dx));
          const y = Math.min(size - 1, Math.max(0, Math.round(v * size) + dy));
          feature(y * size + x, f);
          for (let d = 0; d < dims; d++) mean[d] += f[d];
          n++;
        }
      refs.push({ rule: index, mean: mean.map((v) => v / n) });
    }
  });
  const may = regions.parts.map((parts) => {
    const allow = allowed(parts);
    return rules.map((r) => allow(r.name));
  });
  const metalRule = rules.findIndex((r) => r.metal);
  const out = new Int8Array(size * size).fill(-1);
  for (let i = 0; i < out.length; i++) {
    if (regions.id[i] < 0) continue;
    const mine = may[regions.id[i]];
    if (metalRule >= 0 && mine[metalRule] && metalness && metalness[i] > 0.5) {
      out[i] = metalRule;
      continue;
    }
    feature(i, f);
    let best = Infinity;
    for (const ref of refs) {
      if (!mine[ref.rule]) continue;
      let d = 0;
      for (let k = 0; k < dims; k++) d += (f[k] - ref.mean[k]) ** 2;
      if (d < best) {
        best = d;
        out[i] = ref.rule;
      }
    }
    // Rust and holes in a sheet that is all metal.
    if (out[i] < 0 && metalRule >= 0 && mine[metalRule]) out[i] = metalRule;
    if (out[i] < 0) throw new Error(`No material for ${[...regions.parts[regions.id[i]]].join()}`);
  }
  vote(out, regions, rules, options.whole);
  for (let pass = 0; pass < 2; pass++) despeck(out, regions.id, size, options.speck);
  return out;
}

/** Gives an island to one material where that has nearly all of it; what is kept stays. */
function vote(
  out: Int8Array,
  regions: Islands,
  rules: readonly MaterialRule[],
  whole: number,
): void {
  const free = rules.map((r) => !r.metal && !r.keep);
  const n = rules.length;
  const counts = new Int32Array(regions.count * n);
  for (let i = 0; i < out.length; i++)
    if (out[i] >= 0 && free[out[i]]) counts[regions.id[i] * n + out[i]]++;
  const win = Int8Array.from({ length: regions.count }, (_, id) => {
    const row = counts.subarray(id * n, (id + 1) * n);
    const sum = row.reduce((a, b) => a + b, 0);
    const best = row.indexOf(Math.max(...row));
    return sum > 0 && row[best] >= whole * sum ? best : -1;
  });
  for (let i = 0; i < out.length; i++)
    if (out[i] >= 0 && free[out[i]] && win[regions.id[i]] >= 0) out[i] = win[regions.id[i]];
}

/**
 * Gives connected patches below `speck` texels to the material most of their border touches,
 * within their island.
 */
function despeck(out: Int8Array, island: Int32Array, size: number, speck: number): void {
  const rules = Math.max(...new Set(out)) + 1;
  const seen = new Uint8Array(out.length);
  const stack: number[] = [];
  for (let start = 0; start < out.length; start++) {
    if (seen[start] || out[start] < 0) continue;
    const own = out[start];
    const patch: number[] = [];
    const border = new Int32Array(rules);
    seen[start] = 1;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop()!;
      patch.push(i);
      const x = i % size;
      const near = [i - size, i + size, x > 0 ? i - 1 : -1, x < size - 1 ? i + 1 : -1];
      for (const n of near) {
        if (n < 0 || n >= out.length || out[n] < 0 || island[n] !== island[i]) continue;
        if (out[n] !== own) border[out[n]]++;
        else if (!seen[n]) {
          seen[n] = 1;
          stack.push(n);
        }
      }
    }
    if (patch.length >= speck) continue;
    const most = Math.max(...border);
    if (most > 0) for (const i of patch) out[i] = border.indexOf(most);
  }
}
