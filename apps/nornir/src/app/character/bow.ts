/**
 * The bow's string and its arrow (P-051): the string follows the hand that draws it, and an arrow
 * lies on it until it is let go. Both belong to the character's one mesh and each has a palette
 * entry of its own: the string's middle is carried by one, the arrow by the other. The files know
 * nothing of it: the worker cuts the string at its middle and makes the arrow from the bow's own
 * colors as it reads the bows.
 */
import type { CharacterAnimator } from '../../game/animation';
import type { LibraryMesh } from './library';

/** The parts of the catalog that carry a bow's string. */
export const isStrung = (part: string): boolean => part.startsWith('bow.limbs.');
/** The arrow's name in the library. */
export const ARROW_MESH = 'bow.arrow';
/** The string's vertices this close to its middle go with the hand (m along the bow). */
export const STRING_MIDDLE = 0.02;

/** Long triangles of a bow's mesh are its string's (m). */
const LONG = 1;
/** Length and thickness, and where the feathers and the head begin (m from the nock). */
const ARROW = { length: 0.76, thick: 0.0045, feathers: [0.03, 0.15], fin: 0.021, head: 0.7 };

/** The mesh with another vertex in the middle of each of the string's long edges. */
export function cutString(m: LibraryMesh): LibraryMesh {
  const { position: p } = m;
  const grown = { position: [...p], normal: [...m.normal], uv: [...m.uv], edge: [...m.edge] };
  const index: number[] = [];
  const cuts = new Map<string, number>();
  const cut = (a: number, b: number): number => {
    const key = a < b ? `${a}/${b}` : `${b}/${a}`;
    const known = cuts.get(key);
    if (known !== undefined) return known;
    const i = grown.edge.length;
    for (let k = 0; k < 3; k++) {
      grown.position.push(k === 1 ? 0 : (p[a * 3 + k] + p[b * 3 + k]) / 2);
      grown.normal.push(m.normal[a * 3 + k] + m.normal[b * 3 + k]);
    }
    for (let k = 0; k < 2; k++) grown.uv.push((m.uv[a * 2 + k] + m.uv[b * 2 + k]) / 2);
    grown.edge.push(m.edge[a]);
    cuts.set(key, i);
    return i;
  };
  for (let t = 0; t < m.index.length; t += 3) {
    const v = [m.index[t], m.index[t + 1], m.index[t + 2]];
    const y = v.map((i) => p[i * 3 + 1]);
    if (Math.max(...y) - Math.min(...y) < LONG) {
      index.push(...v);
      continue;
    }
    // One corner is alone at its end: it is turned to the front.
    const alone = v.findIndex(
      (_, k) => y[k] > 0 !== y[(k + 1) % 3] > 0 && y[k] > 0 !== y[(k + 2) % 3] > 0,
    );
    const [a, b, c] = [0, 1, 2].map((k) => v[(alone + k) % 3]);
    const [ab, ac] = [cut(a, b), cut(a, c)];
    index.push(a, ab, ac, ab, b, c, ab, c, ac);
  }
  return {
    ...m,
    vertices: grown.edge.length,
    position: Float32Array.from(grown.position),
    normal: Float32Array.from(grown.normal),
    uv: Float32Array.from(grown.uv),
    edge: Uint8Array.from(grown.edge),
    index: Uint16Array.from(index),
  };
}

/** An arrow along +z from its nock, in the wood, the leather and the bone of a bow's mesh. */
export function arrowOf(bow: LibraryMesh): LibraryMesh {
  const { position: p } = bow;
  const uvOf = (better: (a: number, b: number) => boolean): [number, number] => {
    let best = 0;
    for (let i = 1; i < bow.vertices; i++) if (better(i, best)) best = i;
    return [bow.uv[best * 2], bow.uv[best * 2 + 1]];
  };
  const y = (i: number) => Math.abs(p[i * 3 + 1]);
  const wood = uvOf((a, b) => y(a) < y(b));
  const bone = uvOf((a, b) => y(a) > y(b));
  let string = 0;
  for (let t = 0; t < bow.index.length; t += 3) {
    const [a, b] = [bow.index[t], bow.index[t + 1]];
    if (Math.abs(p[a * 3 + 1] - p[b * 3 + 1]) > LONG) string = a;
  }
  const leather: [number, number] = [bow.uv[string * 2], bow.uv[string * 2 + 1]];

  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const vertex = (at: readonly number[], n: readonly number[], c: readonly number[]) => {
    position.push(...at);
    normal.push(...n);
    uv.push(...c);
    return position.length / 3 - 1;
  };
  const cone = (z0: number, r0: number, z1: number, r1: number, c: readonly number[]) => {
    const sides = 4;
    const ring = (z: number, r: number) =>
      Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * 2 * Math.PI;
        const [x, y] = [Math.cos(a), Math.sin(a)];
        return vertex([x * r, y * r, z], [x, y, 0], c);
      });
    const [a, b] = [ring(z0, r0), ring(z1, r1)];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      index.push(a[i], a[j], b[j], a[i], b[j], b[i]);
    }
  };
  const { length, thick, feathers, fin, head } = ARROW;
  cone(0, thick, head, thick, wood);
  cone(head - 0.012, thick * 2.8, length, 0, bone);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * 2 * Math.PI + Math.PI / 2;
    const [x, y] = [Math.cos(a), Math.sin(a)];
    // One sheet: the material draws both sides.
    const n = [-y, x, 0];
    const q = [
      vertex([0, 0, feathers[0]], n, leather),
      vertex([x * fin, y * fin, feathers[0]], n, leather),
      vertex([x * fin * 0.7, y * fin * 0.7, feathers[1] - 0.04], n, leather),
      vertex([0, 0, feathers[1]], n, leather),
    ];
    index.push(q[0], q[1], q[2], q[0], q[2], q[3]);
  }
  return {
    vertices: position.length / 3,
    position: Float32Array.from(position),
    normal: Float32Array.from(normal),
    uv: Float32Array.from(uv),
    index: Uint16Array.from(index),
    joints: null,
    weights: null,
    region: null,
    build: null,
    edge: new Uint8Array(position.length / 3).fill(255),
  };
}

/** Moves the string and the arrow of a bow in the hand. */
export class BowPull {
  /** The string's middle at rest, in the grip's frame (m); null while no bow is held. */
  rest: readonly number[] | null = null;
  private pull = 0;
  private since = 0;
  private had: 'none' | 'hand' | 'string' = 'none';
  private readonly way = new Float32Array([0, -1, 0]);

  /** Time passes also in the frames whose pose is left out. */
  wait(dt: number): void {
    this.since += dt;
  }

  /** Writes the string's entry at `string` and the arrow's after it; the bow's is at `bow`. */
  hang(body: CharacterAnimator, out: Float32Array, bow: number, string: number): void {
    const arrow = string + 16;
    const { rest, way, since: dt } = this;
    this.since = 0;
    out.copyWithin(string, bow, bow + 16);
    out.fill(0, arrow, arrow + 16);
    out[arrow + 15] = 1;
    const has = body.weaponInHand ? body.arrow : 'none';
    const { middle1R, middle3R } = body.rig.role;
    if (!rest || has === 'none' || middle1R < 0 || middle3R < 0) {
      this.pull = 0;
      this.had = 'none';
      return;
    }
    // Quickly with the hand once it is there, and let go at once.
    this.pull = has === 'string' ? Math.min(1, this.pull + dt / PULL) : 0;
    const { t } = body.model;
    for (let k = 0; k < 3; k++) {
      hand[k] = (t[middle1R * 3 + k] + t[middle3R * 3 + k]) / 2;
      still[k] = along(out, bow, rest, k);
      nock[k] = has === 'hand' ? hand[k] : still[k] + (hand[k] - still[k]) * this.pull;
      out[string + 12 + k] += has === 'string' ? nock[k] - still[k] : 0;
      ahead[k] = along(out, bow, OVER_HAND, k) - nock[k];
    }
    // Out of the quiver head down, then forward and onto the bow.
    if (has === 'hand') {
      if (this.had === 'none') {
        way[0] = way[2] = 0;
        way[1] = -1;
      }
      ahead[0] *= 0.3;
      ahead[1] = 0;
      ahead[2] = Math.abs(ahead[2]);
    } else if (this.had === 'none') for (let k = 0; k < 3; k++) way[k] = ahead[k];
    this.had = has;
    const l = Math.hypot(ahead[0], ahead[1], ahead[2]) || 1;
    const on = 1 - Math.exp(-dt * (has === 'hand' ? 7 : 20));
    for (let k = 0; k < 3; k++) way[k] += (ahead[k] / l - way[k]) * on;
    const w = Math.hypot(way[0], way[1], way[2]) || 1;
    for (let k = 0; k < 3; k++) way[k] /= w;
    // The bow's upper end is the arrow's up, as far as it is across it.
    const size = Math.hypot(out[bow], out[bow + 1], out[bow + 2]);
    let dot = 0;
    for (let k = 0; k < 3; k++) dot += (out[bow + 4 + k] / size) * way[k];
    for (let k = 0; k < 3; k++) up[k] = out[bow + 4 + k] / size - dot * way[k];
    const u = size / (Math.hypot(up[0], up[1], up[2]) || 1);
    for (let k = 0; k < 3; k++) {
      const a = (k + 1) % 3;
      const b = (k + 2) % 3;
      out[arrow + k] = u * (up[a] * way[b] - up[b] * way[a]);
      out[arrow + 4 + k] = u * up[k];
      out[arrow + 8 + k] = size * way[k];
      out[arrow + 12 + k] = nock[k];
    }
  }
}

/** The time the string takes to come to the hand (s). */
const PULL = 0.08;
/** Where the arrow passes the bow, in the grip's frame (m): over the hand, beside the wood. */
const OVER_HAND = [0.022, 0.05, 0];
const hand = new Float32Array(3);
const still = new Float32Array(3);
const nock = new Float32Array(3);
const ahead = new Float32Array(3);
const up = new Float32Array(3);
const along = (m: Float32Array, o: number, p: readonly number[], k: number): number =>
  m[o + k] * p[0] + m[o + 4 + k] * p[1] + m[o + 8 + k] * p[2] + m[o + 12 + k];
