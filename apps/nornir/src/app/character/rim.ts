/**
 * Where a sheet of cloth ends (P-051): how far each vertex is from the hem one sees, and the way
 * round that hem, so that the material can draw a trim along it. Worked out as a mesh is read.
 */

/** How far from its edge a piece still knows of it (m). */
export const EDGE_REACH = 0.128;
/** `ring`: the hem's radius in steps of this (m), and `RING_LEG` more where it goes round a leg. */
export const RING_STEP = 0.004;
export const RING_LEG = 128;

/** In the bind pose: what is further out and higher than this is an arm (m), and the axes. */
export const ARM = [0.24, 1.1] as const;
export const ARM_Y = 1.42;
export const LEG_X = 0.085;

export interface Rim {
  /** 255ths of `EDGE_REACH`. */
  edge: Uint8Array;
  ring: Uint8Array;
}

/** A sheet is turned under at its hem, no more than this (m). */
const TURNED = 0.028;

/** Two sheets whose open edges lie this close are sewn together, as a band to its cloth (m). */
const SEWN = 0.0055;

/** The number of the connected sheet each vertex is of. */
function whole(
  n: number,
  edges: Iterable<number>,
  ends: (key: number) => [number, number],
): (v: number) => number {
  const up = Int32Array.from({ length: n }, (_, i) => i);
  const top = (v: number): number => {
    while (up[v] !== v) v = up[v] = up[up[v]];
    return v;
  };
  for (const key of edges) {
    const [a, b] = ends(key);
    up[top(a)] = top(b);
  }
  return top;
}

/** The open edges' vertices that lie on another sheet's, each with the nearest of them. */
function sewn(
  position: Float32Array,
  open: ReadonlySet<number>,
  sheet: (v: number) => number,
): [number, number][] {
  const cell = (v: number) => [0, 1, 2].map((k) => Math.floor(position[v * 3 + k] / SEWN));
  const near = new Map<string, number[]>();
  for (const v of open) {
    const key = cell(v).join();
    const list = near.get(key);
    if (list) list.push(v);
    else near.set(key, [v]);
  }
  const out: [number, number][] = [];
  for (const v of open) {
    const [x, y, z] = cell(v);
    let best = -1;
    let least = SEWN;
    for (let i = 0; i < 27; i++) {
      const key = [x - 1 + (i % 3), y - 1 + (((i / 3) | 0) % 3), z - 1 + ((i / 9) | 0)].join();
      for (const o of near.get(key) ?? []) {
        if (sheet(o) === sheet(v)) continue;
        const l = Math.hypot(...[0, 1, 2].map((k) => position[o * 3 + k] - position[v * 3 + k]));
        if (l < least) [best, least] = [o, l];
      }
    }
    if (best >= 0) out.push([v, best]);
  }
  return out;
}

/** What goes round one leg is no wider than this (m). */
const LEG = 0.16;
/** A hem that runs up and down is taken in pieces this high (m). */
const TALL = 0.2;

/** The `ring` of a vertex on a hem: the mean radius of the hem about its limb's axis. */
function ringsOf(
  position: Float32Array,
  d: Float32Array,
  edges: Iterable<number>,
  ends: (key: number) => [number, number],
): (v: number) => number {
  const n = d.length;
  const own = [...edges].filter((key) => ends(key).every((v) => d[v] === 0));
  const hem = whole(n, own, ends);
  const groups = new Map<string, number[]>();
  const nameOf = (v: number) => `${hem(v)}/${Math.round(position[v * 3 + 1] / TALL)}`;
  for (let v = 0; v < n; v++) {
    if (d[v] !== 0) continue;
    const list = groups.get(nameOf(v));
    if (list) list.push(v);
    else groups.set(nameOf(v), [v]);
  }
  const out = new Map<string, number>();
  for (const [name, list] of groups) {
    const mean = (f: (x: number, y: number, z: number) => number) =>
      list.reduce(
        (s, v) => s + f(position[v * 3], position[v * 3 + 1], position[v * 3 + 2]) / list.length,
        0,
      );
    const [x, y] = [mean((a) => a), mean((_, b) => b)];
    const arm = Math.abs(x) > ARM[0] && y > ARM[1];
    const round = (axis: number) => mean((a, _, c) => Math.hypot(Math.abs(a) - axis, c));
    const leg = !arm && Math.abs(x) > 0.05 && y < 0.95 && round(LEG_X) < LEG;
    const r = arm ? mean((_, b, c) => Math.hypot(b - ARM_Y, c)) : round(leg ? LEG_X : 0);
    const steps = Math.min(RING_LEG - 1, Math.max(1, Math.round(r / RING_STEP)));
    out.set(name, steps + (leg ? RING_LEG : 0));
  }
  return (v) => out.get(nameOf(v)) ?? 1;
}

/**
 * Each vertex's way along the mesh to its nearest open edge (an edge of one triangle only), in
 * 255ths of `EDGE_REACH`. Vertices split by a seam count as one. A hem that is turned under has
 * its open edge inside: there the way is counted from the fold, which is what one sees.
 */
export function rimOf(position: Float32Array, index: Uint16Array): Rim {
  const n = position.length / 3;
  const weld = new Int32Array(n);
  const seen = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const key = [0, 1, 2].map((k) => Math.round(position[i * 3 + k] * 4096)).join();
    const first = seen.get(key);
    if (first === undefined) seen.set(key, i);
    weld[i] = first ?? i;
  }
  // The edges, each with its first triangle and the most it is bent.
  const first = new Map<number, number>();
  const bent = new Map<number, number>();
  const pair = (a: number, b: number) => (a < b ? a * n + b : b * n + a);
  const normal = new Float32Array(index.length);
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
    const [ux, uy, uz] = [0, 1, 2].map((k) => position[b + k] - position[a + k]);
    const [vx, vy, vz] = [0, 1, 2].map((k) => position[c + k] - position[a + k]);
    const x = uy * vz - uz * vy;
    const y = uz * vx - ux * vz;
    const z = ux * vy - uy * vx;
    const l = Math.hypot(x, y, z) || 1;
    normal[i] = x / l;
    normal[i + 1] = y / l;
    normal[i + 2] = z / l;
    for (let k = 0; k < 3; k++) {
      const p = weld[index[i + k]];
      const q = weld[index[i + ((k + 1) % 3)]];
      if (p === q) continue;
      const key = pair(p, q);
      const o = first.get(key);
      if (o === undefined) first.set(key, i);
      else
        bent.set(
          key,
          normal[i] * normal[o] + normal[i + 1] * normal[o + 1] + normal[i + 2] * normal[o + 2],
        );
    }
  }
  const ends = (key: number): [number, number] => [Math.floor(key / n), key % n];
  const d = new Float32Array(n).fill(EDGE_REACH);
  /** The vertex of the hem each is nearest to. */
  const of = Int32Array.from({ length: n }, (_, i) => i);
  /** Lengths are relaxed over the edges until nothing gets shorter: a few rounds within the reach. */
  const spread = () => {
    for (let more = true; more;) {
      more = false;
      for (const key of first.keys()) {
        const [a, b] = ends(key);
        if (d[a] >= EDGE_REACH && d[b] >= EDGE_REACH) continue;
        // A hair more than the length, so that a rounding cannot make a circle shorter forever.
        const l =
          1e-6 +
          Math.hypot(
            position[a * 3] - position[b * 3],
            position[a * 3 + 1] - position[b * 3 + 1],
            position[a * 3 + 2] - position[b * 3 + 2],
          );
        if (d[a] + l < d[b] - 1e-7) {
          d[b] = d[a] + l;
          of[b] = of[a];
          more = true;
        } else if (d[b] + l < d[a] - 1e-7) {
          d[a] = d[b] + l;
          of[a] = of[b];
          more = true;
        }
      }
    }
  };
  const open = new Set<number>();
  for (const key of first.keys()) if (!bent.has(key)) for (const v of ends(key)) open.add(v);
  const joints = sewn(position, open, whole(n, first.keys(), ends));
  const joined = new Set(joints.flat());
  for (const v of open) if (!joined.has(v)) d[v] = 0;
  // From here on what is sewn together counts as one sheet.
  for (const [a, b] of joints) first.set(pair(a, b), 0);
  spread();
  const folds = [...bent].flatMap(([key, cos]) => {
    const [a, b] = ends(key);
    if (cos >= 0.5 || d[a] >= TURNED || d[b] >= TURNED) return [];
    // A pleat is bent as sharply but runs away from the hem.
    const long = Math.hypot(...[0, 1, 2].map((k) => position[a * 3 + k] - position[b * 3 + k]));
    return Math.abs(d[a] - d[b]) < 0.35 * long ? [a, b] : [];
  });
  for (const v of folds) [d[v], of[v]] = [0, v];
  if (folds.length > 0) spread();
  const rounds = ringsOf(position, d, first.keys(), ends);
  return {
    edge: Uint8Array.from({ length: n }, (_, i) => Math.round((255 * d[weld[i]]) / EDGE_REACH)),
    ring: Uint8Array.from({ length: n }, (_, i) => rounds(of[weld[i]])),
  };
}
