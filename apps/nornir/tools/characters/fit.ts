/**
 * Fits the bodies under the garments (P-051).
 *
 * The packs have only two heavy bodies, wider than the outfits. Every point of a body gets an
 * axis point inside its limb, blended by its bone weights, and one number: how far it stays out
 * from the axis, 1 where it was. The garments bound that number from above (a ray from the axis
 * outward finds their inmost cloth), and a smooth field below the bounds, solved over the mesh,
 * moves the body: no dent can show, because neighbors move alike, and muscles keep their shape
 * because they shrink with the limb. The heavy build is the same solve against the garments'
 * heavy build.
 */
import type { Rig } from '../../src/game/animation';
import { lowestWithin, placeGraph, smoothField, TriangleTree } from './fitGeometry';
import type { PlaceGraph } from './fitGeometry';
import { BONE_END, positionsAt, smoothNormals, weld } from './skinMesh';
import type { MeshData } from './skinMesh';

/** Tuning of the fit (m where not said otherwise). */
export const FIT = {
  /** Air between skin and cloth. */
  margin: 0.004,
  /** Rings of neighbors the bounds are lowered by, and the field smoothed over: about 2 cm. */
  rings: 2,
  /** How far a bound is felt along free skin. */
  reach: 0.05,
  /** A bound far below its neighbors' is a seam's lining: the least share of their median. */
  outlier: 0.9,
  /** The least share of its distance from the axis that skin may be pushed to. */
  least: 0.8,
  /** The same between the legs, where trousers are cut higher than the bodies. */
  crotch: 0.7,
  /** Hits nearer to the axis than this share of the skin's distance are not the garment. */
  inner: 0.35,
  /** How far outside the skin cloth is looked for. */
  outer: 0.06,
  sweeps: 600,
  /** How often what still pierces is pushed in. */
  rounds: 4,
  /** Limb by limb: places along a bone where the sections are matched, and how closely. */
  sections: 5,
  looseness: 0.97,
  /** Cloth further out than this share is loose and says nothing about the limb. */
  loose: 1.35,
  scale: [0.75, 1.06] as const,
  shift: 0.05,
};

/** The bone each bone's flesh is wrapped round, as the ends of a segment. */
function segments(rig: Rig): Float64Array {
  const out = new Float64Array(rig.count * 6);
  rig.names.forEach((name, i) => {
    const j = BONE_END[name] ? rig.index(BONE_END[name]) : i;
    for (let k = 0; k < 3; k++) {
      out[i * 6 + k] = rig.restModelT[i * 3 + k];
      out[i * 6 + 3 + k] = rig.restModelT[(j < 0 ? i : j) * 3 + k];
    }
  });
  return out;
}

/** For each place of a mesh the point inside the limb that its skin is wrapped round. */
export function axisPoints(m: MeshData, g: PlaceGraph, rig: Rig): Float64Array {
  const seg = segments(rig);
  const out = new Float64Array(g.count * 3);
  for (let i = 0; i < g.count; i++) {
    const v = g.vertex[i];
    for (let k = 0; k < 4; k++) {
      const w = m.weights[v * 4 + k];
      if (w === 0) continue;
      const o = m.joints[v * 4 + k] * 6;
      let along = 0;
      let length = 0;
      for (let c = 0; c < 3; c++) {
        const d = seg[o + 3 + c] - seg[o + c];
        along += d * (m.position[v * 3 + c] - seg[o + c]);
        length += d * d;
      }
      const t = length > 0 ? Math.max(0, Math.min(1, along / length)) : 0;
      for (let c = 0; c < 3; c++)
        out[i * 3 + c] += w * (seg[o + c] + t * (seg[o + 3 + c] - seg[o + c]));
    }
  }
  return smoothField(g, out, 4, 3);
}

/** How far a limb may be scaled and moved to match, and the air left (a share of the radius). */
export interface MatchLimits {
  looseness: number;
  scale: readonly [number, number];
  shift: number;
}

/**
 * The first step: each limb is moved and scaled across its bone until its sections match the
 * cloth's, where the cloth is close. The packs' bodies hold their arms and legs a few centimeters
 * beside the sleeves; pushing the skin in alone would leave a thread of a limb. It works the
 * other way round too: a glove brought to a hand, with the hand as the cloth.
 */
export function matchSections(
  m: MeshData,
  rig: Rig,
  cloth: readonly TriangleTree[],
  held: RegExp,
  limits: MatchLimits = FIT,
): Float32Array {
  const seg = segments(rig);
  const K = FIT.sections;
  // Per bone and section: scale and shift along each of the two axes across the bone.
  const fit = new Float64Array(rig.count * K * 4);
  for (let i = 0; i < fit.length; i += 4) fit[i] = fit[i + 2] = 1;
  const axes = rig.names.map((_, b) => across(seg.subarray(b * 6, b * 6 + 6)));
  const limbs = limbsOf(m, rig);
  const { graph, axis, out, radius } = limbs;
  const bound = boundsUnder(limbs, cloth);
  const sums = new Float64Array(rig.count * K * 2 * 5);
  const local = (b: number, p: readonly number[], v: number[]) => {
    const { along, one, two, length } = axes[b];
    const d = [0, 1, 2].map((k) => p[k] - seg[b * 6 + k]);
    const dot = (u: readonly number[]) => u[0] * d[0] + u[1] * d[1] + u[2] * d[2];
    v[0] = Math.max(0, Math.min(1, dot(along) / length)) * (K - 1);
    v[1] = dot(one);
    v[2] = dot(two);
  };
  const q = [0, 0, 0];
  const r = [0, 0, 0];
  for (let i = 0; i < graph.count; i++) {
    if (!(bound[i] < FIT.loose)) continue;
    const v = graph.vertex[i];
    const here = [0, 1, 2].map((k) => m.position[v * 3 + k]);
    const there = here.map((_, k) => axis[i * 3 + k] + bound[i] * radius[i] * out[i * 3 + k]);
    for (let k = 0; k < 4; k++) {
      const w = m.weights[v * 4 + k];
      const b = m.joints[v * 4 + k];
      if (w < 0.2 || held.test(rig.names[b])) continue;
      local(b, here, q);
      local(b, there, r);
      for (let s = 0; s < K; s++) {
        const hat = w * Math.max(0, 1 - Math.abs(q[0] - s));
        if (hat === 0) continue;
        for (let c = 0; c < 2; c++) {
          const o = (b * K + s) * 10 + c * 5;
          const [x, y] = [q[1 + c], r[1 + c]];
          sums[o] += hat;
          sums[o + 1] += hat * x;
          sums[o + 2] += hat * y;
          sums[o + 3] += hat * x * x;
          sums[o + 4] += hat * x * y;
        }
      }
    }
  }
  for (let b = 0; b < rig.count; b++) {
    for (let s = 0; s < K; s++)
      for (let c = 0; c < 2; c++) {
        const [n, x, y, xx, xy] = sums.subarray(
          (b * K + s) * 10 + c * 5,
          (b * K + s) * 10 + c * 5 + 5,
        );
        const o = (b * K + s) * 4 + c * 2;
        if (n < 6) {
          fit[o] = NaN;
          continue;
        }
        const wide = xx - (x * x) / n;
        const scale = wide > 1e-6 ? (xy - (x * y) / n) / wide : 1;
        fit[o] = limits.looseness * Math.max(limits.scale[0], Math.min(limits.scale[1], scale));
        fit[o + 1] = Math.max(-limits.shift, Math.min(limits.shift, (y - fit[o] * x) / n));
      }
    fillSections(fit.subarray(b * K * 4, (b + 1) * K * 4));
  }
  const p = new Float32Array(m.position.length);
  for (let v = 0; v < p.length / 3; v++) {
    const here = [0, 1, 2].map((k) => m.position[v * 3 + k]);
    for (let k = 0; k < 4; k++) {
      const w = m.weights[v * 4 + k];
      if (w === 0) continue;
      const b = m.joints[v * 4 + k];
      local(b, here, q);
      const s = Math.min(K - 2, Math.floor(q[0]));
      const f = q[0] - s;
      const at = (c: number) => {
        const o = (b * K + s) * 4 + c;
        return fit[o] * (1 - f) + fit[o + 4] * f;
      };
      const d1 = (at(0) - 1) * q[1] + at(1);
      const d2 = (at(2) - 1) * q[2] + at(3);
      const { one, two } = axes[b];
      for (let c = 0; c < 3; c++) p[v * 3 + c] += w * (here[c] + d1 * one[c] + d2 * two[c]);
    }
  }
  return p;
}

/** Sections no cloth is near take their neighbor's fit; a bone without any stays as it is. */
function fillSections(fit: Float64Array): void {
  const n = fit.length / 4;
  const own = Array.from({ length: n }, (_, s) => !Number.isNaN(fit[s * 4] + fit[s * 4 + 2]));
  for (let s = 0; s < n; s++) {
    if (own[s]) continue;
    let from = -1;
    for (let d = 1; d < n && from < 0; d++) from = own[s - d] ? s - d : own[s + d] ? s + d : -1;
    fit.set(from < 0 ? [1, 0, 1, 0] : fit.subarray(from * 4, from * 4 + 4), s * 4);
  }
}

/** The direction along a bone and two across it: the second nearest to forward, or up. */
function across(seg: Float64Array) {
  const d = [seg[3] - seg[0], seg[4] - seg[1], seg[5] - seg[2]];
  const length = Math.max(1e-6, Math.sqrt(d[0] ** 2 + d[1] ** 2 + d[2] ** 2));
  const along = length > 1e-5 ? d.map((v) => v / length) : [0, 1, 0];
  const ahead = Math.abs(along[2]) < 0.7 ? [0, 0, 1] : [0, 1, 0];
  const dot = along[0] * ahead[0] + along[1] * ahead[1] + along[2] * ahead[2];
  const t = ahead.map((v, k) => v - dot * along[k]);
  const l = Math.sqrt(t[0] ** 2 + t[1] ** 2 + t[2] ** 2);
  const two = t.map((v) => v / l);
  const one = [
    along[1] * two[2] - along[2] * two[1],
    along[2] * two[0] - along[0] * two[2],
    along[0] * two[1] - along[1] * two[0],
  ];
  return { along, one, two, length };
}

/** A body ready to be fitted: its places, axis points and directions. */
export interface Limbs {
  graph: PlaceGraph;
  axis: Float64Array;
  /** Unit vectors from the axis point to the skin, and the distances. */
  out: Float64Array;
  radius: Float64Array;
  /** The least share of the radius a place may be pushed to. */
  least: Float64Array;
}

export function limbsOf(m: MeshData, rig: Rig): Limbs {
  const graph = placeGraph(m, weld(m.position));
  const axis = axisPoints(m, graph, rig);
  const out = new Float64Array(graph.count * 3);
  const radius = new Float64Array(graph.count);
  for (let i = 0; i < graph.count; i++) {
    const v = graph.vertex[i] * 3;
    const d = [0, 1, 2].map((k) => m.position[v + k] - axis[i * 3 + k]);
    radius[i] = Math.max(1e-4, Math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]));
    for (let k = 0; k < 3; k++) out[i * 3 + k] = d[k] / radius[i];
  }
  const pelvis = rig.index('pelvis');
  const least = new Float64Array(graph.count).fill(FIT.least);
  for (let i = 0; i < graph.count; i++)
    for (let k = 0; k < 4; k++) {
      const v = graph.vertex[i] * 4 + k;
      if (m.joints[v] === pelvis && m.weights[v] > 0.2 && out[i * 3 + 1] < -0.5)
        least[i] = FIT.crotch;
    }
  return { graph, axis, out, radius, least };
}

/** A mesh thicker by a factor about the axes of its limbs. */
export function widen(m: MeshData, rig: Rig, factor: number): MeshData {
  const limbs = limbsOf(m, rig);
  const share = new Float64Array(limbs.graph.count).fill(factor);
  const shape = shapeBy(limbs, share);
  if (!m.buildPosition) return withShapes(m, shape, null, limbs.graph.of);
  const heavy = shape.map((v, i) => v + factor * m.buildPosition![i]);
  return withShapes(m, shape, heavy, limbs.graph.of);
}

/** The largest share of its distance from the axis that each place may keep under the cloth. */
export function boundsUnder(
  limbs: Limbs,
  cloth: readonly TriangleTree[],
  margin = FIT.margin,
): Float64Array {
  const { graph, axis, out, radius } = limbs;
  const bound = new Float64Array(graph.count).fill(Infinity);
  for (let i = 0; i < graph.count; i++) {
    const o = axis.subarray(i * 3, i * 3 + 3);
    const d = out.subarray(i * 3, i * 3 + 3);
    for (const tree of cloth) {
      const hit = tree.ray(o, d, FIT.inner * radius[i], radius[i] + FIT.outer)[0];
      if (!hit) continue;
      const slant = Math.max(0.4, Math.abs(hit.facing));
      bound[i] = Math.min(bound[i], (hit.distance - margin / slant) / radius[i]);
    }
  }
  return withoutOutliers(limbs, bound);
}

function withoutOutliers(limbs: Limbs, bound: Float64Array): Float64Array {
  const { graph: g, least } = limbs;
  return bound.map((v, i) => {
    if (v === Infinity) return v;
    const near = [v];
    for (let e = g.start[i]; e < g.start[i + 1]; e++) {
      const j = g.next[e];
      near.push(bound[j]);
      for (let f = g.start[j]; f < g.start[j + 1]; f++) near.push(bound[g.next[f]]);
    }
    near.sort((a, b) => a - b);
    const middle = near[near.length >> 1];
    return Math.max(least[i], middle === Infinity ? v : Math.max(v, FIT.outlier * middle));
  });
}

/**
 * A smooth field at or below the bounds, near `rest` (1 a place) where nothing presses. Bounds are
 * lowered over `FIT.rings` neighbors first, so that smoothing the solution cannot lift it above
 * them again.
 */
export function smoothUnder(
  g: PlaceGraph,
  bound: Float64Array,
  rest: Float64Array,
  held: (place: number) => boolean,
): Float64Array {
  const low = lowestWithin(g, bound, FIT.rings);
  const s = rest.map((r, i) => Math.min(r, low[i]));
  for (let sweep = 0; sweep < FIT.sweeps; sweep++)
    for (let n = 0; n < g.count; n++) {
      const i = sweep % 2 === 0 ? n : g.count - 1 - n;
      if (held(i)) continue;
      let sum = 0;
      let total = 0;
      for (let e = g.start[i]; e < g.start[i + 1]; e++) {
        sum += g.weight[e] * s[g.next[e]];
        total += g.weight[e];
      }
      if (total === 0) continue;
      // The spring to `rest` that makes a disturbance fade over `reach`.
      const edge = (g.start[i + 1] - g.start[i]) / total;
      const pull = total * (edge / FIT.reach) ** 2;
      const v = (sum + pull * rest[i]) / (total + pull);
      s[i] = Math.min(low[i], s[i] + 1.5 * (v - s[i]));
    }
  return smoothField(g, s, FIT.rings);
}

/** The body with each place at `share` of its distance from the axis. */
export function shapeBy(limbs: Limbs, share: Float64Array): Float32Array {
  const { graph, axis, out, radius } = limbs;
  const p = new Float32Array(graph.of.length * 3);
  graph.of.forEach((i, v) => {
    for (let k = 0; k < 3; k++)
      p[v * 3 + k] = axis[i * 3 + k] + share[i] * radius[i] * out[i * 3 + k];
  });
  return p;
}

/**
 * Lowers the bounds where cloth still lies in the skin of `position`: a wide triangle of cloth can
 * cut through a limb between the rays. Returns how many samples pierce.
 */
export function lowerPierced(
  limbs: Limbs,
  index: Uint32Array,
  position: Float32Array,
  share: Float64Array,
  bound: Float64Array,
  cloth: readonly TriangleTree[],
  margin = FIT.margin,
): number {
  const { graph, radius, out } = limbs;
  const body = new TriangleTree(position, index);
  let pierced = 0;
  for (const tree of cloth)
    for (let t = 0; t < tree.index.length / 3; t++)
      for (const w of SAMPLES) {
        const p = tree.at(t, w);
        const near = body.nearest(p[0], p[1], p[2], 0.02);
        if (near.triangle < 0) continue;
        const n = body.normal(near.triangle);
        const high = [0, 1, 2].reduce((h, k) => h + n[k] * (p[k] - near.point[k]), 0);
        if (high >= margin * 0.5) continue;
        // Cloth that faces away from the skin is another layer's far side.
        const c = tree.normal(t);
        if (Math.abs(c[0] * n[0] + c[1] * n[1] + c[2] * n[2]) < 0.3) continue;
        if (high < 0) pierced++;
        for (let k = 0; k < 3; k++) {
          const i = graph.of[index[near.triangle * 3 + k]];
          const lean = [0, 1, 2].reduce((h, q) => h + n[q] * out[i * 3 + q], 0);
          const step = (margin * 0.75 - high) / (radius[i] * Math.max(0.5, lean));
          bound[i] = Math.min(bound[i], Math.max(limbs.least[i], share[i] - Math.min(0.1, step)));
        }
      }
  return pierced;
}

/** Corners, edge middles and the middle of a triangle. */
const SAMPLES: readonly [number, number, number][] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
  [0.5, 0.5, 0],
  [0, 0.5, 0.5],
  [0.5, 0, 0.5],
  [1 / 3, 1 / 3, 1 / 3],
];

/** The shares of one build that put the body under the cloth. */
function solveShares(
  m: MeshData,
  limbs: Limbs,
  cloth: readonly TriangleTree[],
  rest: Float64Array,
  held: (place: number) => boolean,
): { share: Float64Array; pierced: number } {
  const bound = boundsUnder(limbs, cloth);
  let share = smoothUnder(limbs.graph, bound, rest, held);
  let pierced = 0;
  for (let round = 0; round <= FIT.rounds; round++) {
    pierced = lowerPierced(limbs, m.index, shapeBy(limbs, share), share, bound, cloth);
    if (pierced === 0 || round === FIT.rounds) break;
    share = smoothUnder(limbs.graph, bound, rest, held);
  }
  return { share, pierced };
}

/**
 * The body under the garments, with its heavy build. `held` names the bones whose flesh is not
 * matched to cloth (head, hands), `firm` those where it does not move at all (head, fingers): the
 * palm gives a little toward the wrist, so that no step shows there.
 */
export function fitUnder(
  m: MeshData,
  rig: Rig,
  garments: readonly MeshData[],
  held: RegExp,
  firm: RegExp,
): { mesh: MeshData; pierced: number[] } {
  const { id: of } = weld(m.position);
  const pierced: number[] = [];
  const shapes = [0, 1].map((build) => {
    const cloth = garments.map((g) => new TriangleTree(positionsAt(g, build), g.index));
    let matched = m;
    for (let i = 0; i < 2; i++)
      matched = { ...matched, position: matchSections(matched, rig, cloth, held) };
    const limbs = limbsOf(matched, rig);
    const { graph } = limbs;
    const fixed = new Uint8Array(graph.count);
    for (let i = 0; i < graph.count; i++) {
      let w = 0;
      for (let k = 0; k < 4; k++) {
        const v = graph.vertex[i] * 4 + k;
        if (firm.test(rig.names[m.joints[v]])) w += m.weights[v];
      }
      if (w > 0.95) fixed[i] = 1;
    }
    const rest = new Float64Array(graph.count).fill(1);
    const solved = solveShares(matched, limbs, cloth, rest, (i) => fixed[i] === 1);
    pierced.push(solved.pierced);
    return shapeBy(limbs, solved.share);
  });
  return { mesh: withShapes(m, shapes[0], shapes[1], of), pierced };
}

/** The mesh at new positions; its normals turn as the surface did and keep their detail. */
export function withShapes(
  m: MeshData,
  regular: Float32Array,
  heavy: Float32Array | null,
  of = weld(m.position).id,
): MeshData {
  const was = smoothNormals(m.position, m.index, of);
  const turn = (p: Float32Array) => {
    const now = smoothNormals(p, m.index, of);
    const n = m.normal.map((v, i) => v + now[i] - was[i]);
    for (let i = 0; i < n.length; i += 3) {
      const l = Math.sqrt(n[i] ** 2 + n[i + 1] ** 2 + n[i + 2] ** 2) || 1;
      for (let k = 0; k < 3; k++) n[i + k] /= l;
    }
    return n;
  };
  const normal = turn(regular);
  if (!heavy) return { ...m, position: regular, normal };
  const other = turn(heavy);
  return {
    ...m,
    position: regular,
    normal,
    buildPosition: heavy.map((v, i) => v - regular[i]),
    buildNormal: other.map((v, i) => v - normal[i]),
  };
}
