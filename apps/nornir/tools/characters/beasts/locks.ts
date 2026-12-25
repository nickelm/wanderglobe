/**
 * A beast's fur as cards (P-056): flat strips that lie along the skin, each with a tuft of chunky
 * locks painted on it. The mask's alpha cuts the tuft out of its card, so that the locks end where
 * they like and in hairs, at the price of no triangle.
 */
import { rng } from '@nickelm/wanderglobe/core';
import { TriangleTree } from '../fitGeometry';
import type { MeshData } from '../skinMesh';
import { cross } from '../vec';
import type { V3 } from '../vec';
import type { Spot } from '../troll/bake';
import { fallOf } from '../troll/hair';
import type { Lock } from '../troll/hair';
import { cloud } from '../troll/noise';
import { carried, clamp01, mix, smooth } from '../troll/sdf';
import type { Form } from '../troll/sdf';
import type { Stand } from '../troll/stand';
import { unit } from '../troll/strand';
import type { Patch } from '../troll/strand';

// ---- What is painted on a card ----

/** One lock of a tuft; places and widths in shares of the card's width, lengths of its length. */
interface Painted {
  /** Its middle at the root and at the tip, and how far it swings out between them. */
  from: number;
  to: number;
  bow: number;
  half: number;
  /** Where it begins and ends. */
  rise: number;
  long: number;
  /** Its own shade, and the hairs it is made of: how much later each begins and sooner it ends, and its shade. */
  shade: number;
  hairs: { late: number; short: number; shade: number }[];
}

/** The tufts there are: `shaggy` ones for the trunk, `short` ones for limbs and head, which are darker. */
export const TUFTS = { shaggy: 5, short: 3 } as const;
const COUNT = TUFTS.shaggy + TUFTS.short;

const PAINTED: readonly (readonly Painted[])[] = Array.from({ length: COUNT }, (_, k) => {
  const r = rng(1983, `characters/beast/tuft/${k}`);
  const near = (a: number) => 2 * a * (r.nextFloat() - 0.5);
  const short = k >= TUFTS.shaggy;
  const n = (short ? 7 : 6) + (k % 2);
  // The longest somewhere about the middle, and neighbors never alike.
  const top = 0.35 + 0.3 * r.nextFloat();
  return Array.from({ length: n }, (_, i): Painted => {
    const x = (i + 0.5) / n;
    const from = 0.5 + 0.62 * (x - 0.5) + near(0.04);
    const long = clamp01(1.02 - 0.7 * Math.abs(x - top) - (i % 2 ? 0.3 : 0.08) * r.nextFloat());
    return {
      from,
      to: Math.min(0.93, Math.max(0.07, 0.5 + 0.92 * (x - 0.5) + near(0.08))),
      bow: near(0.05),
      half: (short ? 0.076 : 0.086) * (0.8 + 0.55 * r.nextFloat()),
      rise: 0.02 + 0.16 * r.nextFloat(),
      long,
      shade: near(0.075),
      hairs: Array.from({ length: 5 }, () => ({
        late: r.nextFloat(),
        short: r.nextFloat(),
        shade: near(1),
      })),
    };
  })
    .map((l) => ({ l, over: r.nextFloat() }))
    .sort((a, b) => a.over - b.over)
    .map(({ l }) => l);
});

/** What is at a place of a tuft's card; `along` its lock from the root (0) to the tip (1). */
export type TuftSpot = Spot & { there: boolean; along: number };

/** What is at a place of a tuft's card, `u` across and `v` from the root (0) to the tip (1). */
export function tuftAt(k: number, u: number, v: number): TuftSpot {
  let shadow = 0;
  let nearest = { away: Infinity, tone: 0.5, along: 0 };
  const short = k >= TUFTS.shaggy;
  for (const [i, l] of PAINTED[k].entries()) {
    const s = (v - l.rise) / (l.long - l.rise);
    const t = clamp01(s);
    const middle = mix(l.from, l.to, t ** 1.2) + l.bow * Math.sin(Math.PI * t);
    // Out of the skin, full to past the middle, then drawn together.
    const half =
      l.half * (0.45 + 0.75 * smooth(0, 0.22, t) + 0.15 * t) * Math.max(0.07, 1 - t ** 1.9);
    const q = (u - middle) / half;
    const at = Math.min(l.hairs.length - 1, Math.max(0, ((q + 1) / 2) * l.hairs.length));
    const hair = l.hairs[Math.floor(at)];
    const ends = 1 - 0.17 * hair.short - 0.12 * q * q;
    const starts = 0.12 * hair.late;
    const away = Math.max(Math.abs(q) - 1, 0) * half + 0.5 * Math.max(0, s - ends, starts - s);
    const round = Math.sqrt(Math.max(0, 1 - Math.min(1, q * q)));
    // Far from it only its color counts, for what the eye mixes in from there.
    const line = away < 0.05 ? cloud(u * 42, v * 1.6, i, 401 + k, 2) - 0.5 : 0;
    const tone =
      (short ? 0.39 : 0.43) +
      l.shade +
      0.2 * line +
      0.035 * hair.shade +
      // Dark where it comes out from under the others, light at the end; its flanks in the shade.
      mix(-0.02, 0.09, smooth(0.15, 0.95, s)) -
      0.09 * (1 - round) +
      0.03 * smooth(0.5, 0, Math.abs(q + 0.25));
    if (away === 0)
      return {
        tone: tone - 0.1 * shadow,
        g: 0.05 * smooth(0.5, 1, s),
        b: 0,
        height: 0.07 * round + 0.02 * line,
        there: true,
        along: t,
      };
    if (away < nearest.away) nearest = { away, tone, along: t };
    // It throws a shade on what lies beside it and beneath.
    shadow = Math.max(shadow, 1 - away / 0.04);
  }
  return { tone: nearest.tone, g: 0, b: 0, height: 0, there: false, along: nearest.along };
}

/** The whole strip: the tufts side by side with a little room between them. */
export function stripAt(u: number, v: number): TuftSpot {
  const k = Math.min(COUNT - 1, Math.floor(u * COUNT));
  return tuftAt(k, u * COUNT - k, v);
}

/** A row of tufts on the image, side by side: how many there are, and which of them are meant. */
export interface Strip {
  patch: Patch;
  of: number;
  from: number;
  count: number;
}

// ---- The cards ----

/** Rings of a card, how many of the cards there are, and how much larger they get. */
export interface CardLevel {
  rings: number;
  keep: number;
  wide: number;
  long: number;
}

export interface Card extends Lock {
  /** The skin's normal where it is rooted. */
  skin?: V3;
  /** Of the short tufts. */
  short: boolean;
  /** Out of a strip of the shape's own, in another tint than the coat's; the common one without. */
  strip?: Strip | undefined;
  /** Turned about its own length (rad): from the side it is a tuft as well, and no line. */
  roll: number;
  /** There at every level, in the place of another. */
  stays?: boolean;
}

/** How a card's width goes from root to tip: what the tuft needs and no more. */
const WIDTH = (t: number) => 0.86 + 0.5 * t - 0.62 * t * t;
/** How much farther off the skin a card's tip is than its root (m): it lies over the next one's root. */
const SHINGLE = 0.014;
/** How far the cards shade as one mass, by the skin's normal, and how round each is. */
const MASS = 0.7;
const ROUND = 0.35;

const NOWHERE: V3 = [0, 0, 0];
/** How deep a card's root is in the skin as it is drawn (m). */
const DEPTH = 0.012;

/** A skin as a level draws it. */
export interface Drawn {
  mesh: MeshData;
  tree: TriangleTree;
}
export const groundFor = (mesh: MeshData): Drawn => ({
  mesh,
  tree: new TriangleTree(mesh.position, mesh.index),
});

/** Corners whose bones differ by more than this share go different ways as the body moves. */
const APART = 0.25;
/** The farthest a card may go to a corner (m): farther on it would be in another part of the coat. */
const STRAY = 0.08;

/**
 * From a card's root to where it is as deep in a coarser skin, and the bones it goes with there. A
 * large triangle over a bent shoulder is a chord, which no mean of its corners' bones follows: there
 * the card sits on the nearest corner, or it would hang in the air. Null where that is far, or
 * another has it (`taken`): two there would be a knot.
 */
function ontoSkin({ mesh, tree }: Drawn, c: Card, taken: Set<string>) {
  const { triangle, point, weights } = tree.nearest(...c.root);
  const n = tree.normal(triangle);
  const shares = [0, 1, 2].map((e) => {
    const share = new Map<number, number>();
    for (let k = 0; k < 4; k++) {
      const at = mesh.index[triangle * 3 + e] * 4 + k;
      share.set(mesh.joints[at], (share.get(mesh.joints[at]) ?? 0) + mesh.weights[at]);
    }
    return share;
  });
  const near = weights.indexOf(Math.max(...weights));
  const differ = (a: Map<number, number>, b: Map<number, number>) =>
    [...new Set([...a.keys(), ...b.keys()])].reduce(
      (sum, j) => sum + Math.abs((a.get(j) ?? 0) - (b.get(j) ?? 0)) / 2,
      0,
    );
  const bent = shares.some((s) => differ(s, shares[near]) > APART);
  const corner = mesh.index[triangle * 3 + near] * 3;
  const to = bent ? [...mesh.position.subarray(corner, corner + 3)] : point;
  if (bent) {
    const key = to.map((v) => v.toFixed(3)).join();
    if (taken.has(key) || Math.hypot(...to.map((v, k) => v - point[k])) > STRAY) return null;
    taken.add(key);
  }
  const most = [...shares[near]].sort((a, b) => b[1] - a[1]);
  while (most.length < 4) most.push([0, 0]);
  return {
    moved: [0, 1, 2].map((k) => to[k] - DEPTH * n[k] - c.root[k]) as unknown as V3,
    bones: { joints: most.map(([j]) => j), weights: most.map(([, w]) => w) },
  };
}

/** Lays cards over the skin, each hung on the bones where it is rooted. */
export function layCards(
  s: Pick<Stand, 'rig'>,
  forms: readonly Form[],
  cards: readonly Card[],
  { rings: most, keep, wide, long }: CardLevel,
  patch: Patch,
  key: string,
  /** The skin as this level draws it, where a card must sit on that and go with it. */
  seen?: Drawn,
): MeshData {
  const r = rng(1983, `characters/${key}`);
  const drawn = cards.map((c) => ({
    rank: r.nextFloat() - (c.stays ? 1 : 0),
    design: r.nextFloat(),
    turned: r.nextFloat(),
  }));
  const ranks = drawn.map((d) => d.rank).sort((a, b) => a - b);
  const last = ranks[Math.max(0, Math.ceil(keep * cards.length) - 1)];
  const taken = new Set<string>();
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const joints: number[] = [];
  const weights: number[] = [];
  const index: number[] = [];
  const common = {
    shaggy: { patch, of: COUNT, from: 0, count: TUFTS.shaggy },
    short: { patch, of: COUNT, from: TUFTS.shaggy, count: TUFTS.short },
  };
  const cellOf = (c: Card, design: number) => {
    const { patch: p, of, from, count } = c.strip ?? common[c.short ? 'short' : 'shaggy'];
    const cell = (p[2] - p[0]) / of;
    const k = from + Math.floor(design * count);
    return [p[0] + k * cell, p[0] + (k + 1) * cell, p[1], p[3]] as const;
  };
  for (const [i, c] of cards.entries()) {
    const { rank, design, turned } = drawn[i];
    if (rank > last) continue;
    // A short one needs no more than a bend.
    const rings = c.short ? Math.min(3, most) : most;
    const { path, face } = fallOf(forms, { ...c, length: c.length * long }, design);
    const on = seen
      ? ontoSkin(seen, c, taken)
      : { moved: NOWHERE, bones: carried(forms, c.root, 0.022, (b) => s.rig.index(b)) };
    if (!on) continue;
    const { moved, bones } = on;
    const [u0, u1, v0, v1] = cellOf(c, design);
    const first = position.length / 3;
    for (let j = 0; j < rings; j++) {
      const t = j / (rings - 1);
      const at = Math.round(t * (path.length - 1));
      // One side of a card is drawn: from afar it is plane, or half of it would hang there alone.
      const [a, b] = seen
        ? [path[0], path[path.length - 1]]
        : [path[Math.max(0, at - 2)], path[Math.min(path.length - 1, at + 2)]];
      const along = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
      const flat = unit(cross(along, face));
      const out = cross(flat, along);
      // Flat where it leaves the skin.
      const roll = seen ? 0 : c.roll * smooth(0, 0.7, t);
      const [cos, sin] = [Math.cos(roll), Math.sin(roll)];
      const side = flat.map((x, n) => cos * x + sin * out[n]);
      const w = c.wide * wide * WIDTH(t);
      for (const e of [-1, 1]) {
        for (let n = 0; n < 3; n++)
          position.push(path[at][n] + moved[n] + SHINGLE * t * face[n] + e * w * side[n]);
        normal.push(
          ...unit(
            [0, 1, 2].map(
              (n) => (1 - MASS) * out[n] + MASS * face[n] + ROUND * e * flat[n],
            ) as unknown as V3,
          ),
        );
        uv.push(e > 0 === turned > 0.5 ? u0 : u1, v0 + (v1 - v0) * t);
        joints.push(...bones.joints);
        weights.push(...bones.weights);
      }
      if (j > 0) {
        const p = first + 2 * j;
        index.push(p - 2, p - 1, p, p - 1, p + 1, p);
      }
    }
  }
  return {
    position: Float32Array.from(position),
    normal: Float32Array.from(normal),
    uv: Float32Array.from(uv),
    joints: Uint8Array.from(joints),
    weights: Float32Array.from(weights),
    index: Uint32Array.from(index),
  };
}
