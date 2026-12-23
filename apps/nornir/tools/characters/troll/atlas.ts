/**
 * An atlas for modeled surfaces (P-051): the mesh falls into charts that face one way, each laid
 * flat along its mean normal, upright or on its side, and packed on shelves. Planar charts
 * keep angles well enough for paint that is baked from the shape itself.
 */
import { pickVertices } from '../skinMesh';
import type { MeshData } from '../skinMesh';

/** How far a triangle may lean from its chart's mean (cosine), and a last scrap's. */
const LEAN = 0.58;
const LEAN_LAST = 0.3;
/** Charts smaller than this share of triangles join a neighbor if they can. */
const SCRAP = 24;

interface Chart {
  triangles: number[];
  /** Flat coordinates (m times the zone's size) of each corner. */
  flat: Map<number, [number, number]>;
  w: number;
  h: number;
}

/** What goes into one atlas: a mesh, and how much finer than the rest it is painted at a point. */
export interface Sheet {
  mesh: MeshData;
  size: (x: number, y: number, z: number) => number;
}

function chartsOf({ mesh: m, size }: Sheet): Chart[] {
  const count = m.index.length / 3;
  const P = (v: number) => m.position.subarray(v * 3, v * 3 + 3);
  const normal: [number, number, number, number][] = [];
  const zone: number[] = [];
  for (let t = 0; t < count; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => P(m.index[t * 3 + k]));
    const u = [0, 1, 2].map((k) => b[k] - a[k]);
    const v = [0, 1, 2].map((k) => c[k] - a[k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1e-12;
    normal.push([n[0] / l, n[1] / l, n[2] / l, l / 2]);
    zone.push(size((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3));
  }
  const edges = new Map<number, number[]>();
  const n = m.position.length / 3;
  for (let t = 0; t < count; t++)
    for (let k = 0; k < 3; k++) {
      const [a, b] = [m.index[t * 3 + k], m.index[t * 3 + ((k + 1) % 3)]];
      const key = Math.min(a, b) * n + Math.max(a, b);
      edges.set(key, [...(edges.get(key) ?? []), t]);
    }
  const beside: number[][] = Array.from({ length: count }, () => []);
  for (const list of edges.values())
    if (list.length === 2) {
      beside[list[0]].push(list[1]);
      beside[list[1]].push(list[0]);
    }

  const chart = new Int32Array(count).fill(-1);
  const sums: number[][] = [];
  const grow = (seed: number, id: number, lean: number) => {
    const sum = [0, 0, 0];
    const queue = [seed];
    chart[seed] = id;
    // By rings, each round against the mean so far.
    for (let head = 0; head < queue.length; head++) {
      const t = queue[head];
      for (let k = 0; k < 3; k++) sum[k] += normal[t][k] * normal[t][3];
      const l = Math.hypot(...sum) || 1;
      for (const o of beside[t]) {
        if (chart[o] >= 0 || zone[o] !== zone[t]) continue;
        const c = (normal[o][0] * sum[0] + normal[o][1] * sum[1] + normal[o][2] * sum[2]) / l;
        if (c < lean) continue;
        chart[o] = id;
        queue.push(o);
      }
    }
    sums[id] = sum;
    return queue.length;
  };
  // The flattest places first: a triangle whose neighbors agree with it.
  const order = Array.from({ length: count }, (_, t) => t).sort((a, b) => {
    const calm = (t: number) =>
      beside[t].reduce(
        (s, o) =>
          s +
          normal[t][0] * normal[o][0] +
          normal[t][1] * normal[o][1] +
          normal[t][2] * normal[o][2],
        0,
      ) * Math.sqrt(normal[t][3]);
    return calm(b) - calm(a) || a - b;
  });
  let id = 0;
  for (const t of order) if (chart[t] < 0) grow(t, id++, LEAN);
  // Scraps go to the neighbor they lean from least.
  for (let round = 0; round < 4; round++) {
    const members: number[][] = Array.from({ length: id }, () => []);
    chart.forEach((c, t) => members[c].push(t));
    for (const [c, list] of members.entries()) {
      if (list.length === 0 || list.length > SCRAP) continue;
      let best = -1;
      let most = LEAN_LAST;
      const near = new Set(
        list
          .flatMap((t) => beside[t])
          .filter((o) => chart[o] !== c && zone[o] === zone[list[0]])
          .map((o) => chart[o]),
      );
      for (const o of [...near].sort((a, b) => a - b)) {
        const l = Math.hypot(...sums[o]) || 1;
        const least = Math.min(
          ...list.map(
            (t) =>
              (normal[t][0] * sums[o][0] + normal[t][1] * sums[o][1] + normal[t][2] * sums[o][2]) /
              l,
          ),
        );
        if (least > most) [best, most] = [o, least];
      }
      if (best < 0) continue;
      for (const t of list) chart[t] = best;
      members[best].push(...list);
      members[c] = [];
    }
  }

  const lists: number[][] = Array.from({ length: id }, () => []);
  chart.forEach((c, t) => lists[c].push(t));
  return lists
    .map((triangles, c) => ({ triangles, c }))
    .filter((x) => x.triangles.length > 0)
    .map(({ triangles, c }) => {
      const l = Math.hypot(...sums[c]) || 1;
      const N = sums[c].map((v) => v / l);
      const up = Math.abs(N[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1];
      const U = [
        up[1] * N[2] - up[2] * N[1],
        up[2] * N[0] - up[0] * N[2],
        up[0] * N[1] - up[1] * N[0],
      ];
      const ul = Math.hypot(...U);
      const T = U.map((v) => v / ul);
      const V = [N[1] * T[2] - N[2] * T[1], N[2] * T[0] - N[0] * T[2], N[0] * T[1] - N[1] * T[0]];
      const s = zone[triangles[0]];
      const raw = new Map<number, [number, number]>();
      for (const t of triangles)
        for (let k = 0; k < 3; k++) {
          const v = m.index[t * 3 + k];
          const p = P(v);
          raw.set(v, [
            s * (p[0] * T[0] + p[1] * T[1] + p[2] * T[2]),
            -s * (p[0] * V[0] + p[1] * V[1] + p[2] * V[2]),
          ]);
        }
      // Upright or on its side, wider than high: a grain laid askew shows the texels' steps.
      let best = { area: Infinity, a: 0, box: [0, 0, 0, 0] };
      for (const a of [0, Math.PI / 2]) {
        const [cs, sn] = [Math.cos(a), Math.sin(a)];
        const box = [Infinity, Infinity, -Infinity, -Infinity];
        for (const [x, y] of raw.values()) {
          const [q, r] = [cs * x - sn * y, sn * x + cs * y];
          box[0] = Math.min(box[0], q);
          box[1] = Math.min(box[1], r);
          box[2] = Math.max(box[2], q);
          box[3] = Math.max(box[3], r);
        }
        const [w, h] = [box[2] - box[0], box[3] - box[1]];
        if (h <= w * 1.001 && w * h < best.area - 1e-9) best = { area: w * h, a, box };
      }
      const [cs, sn] = [Math.cos(best.a), Math.sin(best.a)];
      const flat = new Map<number, [number, number]>();
      for (const [v, [x, y]] of raw)
        flat.set(v, [cs * x - sn * y - best.box[0], sn * x + cs * y - best.box[1]]);
      return { triangles, flat, w: best.box[2] - best.box[0], h: best.box[3] - best.box[1] };
    });
}

/** Shelves in a field of texels: the place of each chart, or null where they do not fit. */
function shelve(charts: readonly Chart[], scale: number, w: number, h: number, gap: number) {
  // A grid of taken cells: charts slip into the gaps of others' boxes.
  const cell = 4;
  const [cw, ch] = [Math.floor(w / cell), Math.floor(h / cell)];
  const taken = new Uint8Array(cw * ch);
  const places: [number, number][] = [];
  for (const c of charts) {
    const [bw, bh] = [c.w, c.h].map((v) => Math.ceil((v * scale + gap) / cell));
    const mask = coverOf(c, scale, bw, bh, cell, gap);
    let found: [number, number] | null = null;
    for (let y = 0; y + bh <= ch && !found; y++)
      for (let x = 0; x + bw <= cw && !found; x++) {
        let free = true;
        for (const [mx, my] of mask)
          if (taken[(y + my) * cw + x + mx]) {
            free = false;
            break;
          }
        if (free) found = [x, y];
      }
    if (!found) return null;
    for (const [mx, my] of mask) taken[(found[1] + my) * cw + found[0] + mx] = 1;
    places.push([found[0] * cell, found[1] * cell]);
  }
  return places;
}

/** The cells a chart's triangles touch, with the gap round them. */
function coverOf(c: Chart, scale: number, bw: number, bh: number, cell: number, gap: number) {
  const on = new Uint8Array(bw * bh);
  for (const tri of c.corners!) {
    const p = tri.map((v) => c.flat.get(v)!.map((q) => q * scale + gap / 2));
    const x0 = Math.floor((Math.min(p[0][0], p[1][0], p[2][0]) - gap / 2) / cell);
    const x1 = Math.floor((Math.max(p[0][0], p[1][0], p[2][0]) + gap / 2) / cell);
    const y0 = Math.floor((Math.min(p[0][1], p[1][1], p[2][1]) - gap / 2) / cell);
    const y1 = Math.floor((Math.max(p[0][1], p[1][1], p[2][1]) + gap / 2) / cell);
    // Small triangles: their boxes are close enough.
    for (let y = Math.max(0, y0); y <= Math.min(bh - 1, y1); y++)
      for (let x = Math.max(0, x0); x <= Math.min(bw - 1, x1); x++) on[y * bw + x] = 1;
  }
  const out: [number, number][] = [];
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (on[y * bw + x]) out.push([x, y]);
  return out;
}

interface Chart {
  corners?: number[][];
}

/**
 * Lays meshes out side by side on one image of `size` texels, in its upper `height` rows. Gives
 * them back with uvs, a vertex for each side of a seam, and the texels a meter has where a
 * sheet's size is 1.
 */
export function layOut(
  sheets: readonly Sheet[],
  size: number,
  height: number,
  gap = 5,
): { meshes: MeshData[]; perMeter: number; charts: number } {
  const all = sheets.flatMap((s, i) => chartsOf(s).map((c) => ({ ...c, i })));
  for (const c of all) {
    const { index } = sheets[c.i].mesh;
    c.corners = c.triangles.map((t) => [index[t * 3], index[t * 3 + 1], index[t * 3 + 2]]);
  }
  all.sort((a, b) => b.h - a.h || b.w - a.w || a.triangles[0] - b.triangles[0]);
  let [low, high] = [20, 1200];
  let places: [number, number][] | null = null;
  for (let i = 0; i < 9; i++) {
    const mid = (low + high) / 2;
    const p = shelve(all, mid, size, height, gap);
    if (p) [low, places] = [mid, p];
    else high = mid;
  }
  if (!places) throw new Error('atlas: the charts do not fit');
  const at = places;
  const meshes = sheets.map(({ mesh }, i) => {
    const list: number[] = [];
    const uv: number[] = [];
    const index = new Uint32Array(mesh.index.length);
    all.forEach((c, k) => {
      if (c.i !== i) return;
      const own = new Map<number, number>();
      for (const [v, [x, y]] of c.flat) {
        own.set(v, list.length);
        list.push(v);
        uv.push((at[k][0] + gap / 2 + x * low) / size, (at[k][1] + gap / 2 + y * low) / size);
      }
      for (const t of c.triangles)
        for (let e = 0; e < 3; e++) index[t * 3 + e] = own.get(mesh.index[t * 3 + e])!;
    });
    return { ...pickVertices(mesh, list), uv: Float32Array.from(uv), index };
  });
  return { meshes, perMeter: low, charts: all.length };
}
