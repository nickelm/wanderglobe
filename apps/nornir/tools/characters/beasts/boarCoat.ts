/**
 * What grows on the boar (P-056): a close coat of bristles, a mane on the shoulders, the crest that
 * stands from the brow down the back, a tail with a tuft, tusks and eyes, and its paint: dark legs
 * and a dark snout, grizzled cheeks, all from the four dyes of a coat.
 */
import { mergeMeshes } from '../skinMesh';
import type { MeshData } from '../skinMesh';
import { noise } from '../troll/noise';
import { carried, clamp01, mix, rope, smooth } from '../troll/sdf';
import type { Form } from '../troll/sdf';
import type { Stand } from '../troll/stand';
import { Growth, unit } from '../troll/strand';
import { dot } from '../vec';
import type { V3 } from '../vec';
import type { HeadMarks } from './bear';
import {
  boarEar,
  boarForms,
  boarLips,
  boarMarks,
  boarTail,
  boarTusks,
  crestForm,
  crestLine,
} from './boar';
import type { CrestPoint, Tusk } from './boar';
import type { BeastBody } from './body';
import { sow } from './coat';
import { eyesOf, FACE } from './features';
import type { HeadPaint } from './hide';
import { groundFor, layCards, tuftAt } from './locks';
import type { Card, CardLevel, Drawn, Strip, TuftSpot } from './locks';
import { LOCK_PATCH, px, TOOTH_PATCH } from './make';
import type { BeastHead } from './make';

// ---- The tufts it has of its own ----

/** The crest's stiff bristles, dark with split pale ends; grizzled ones; and those of its dark legs. */
const TINTED = px(6, 680, 640, 794);
const CREST: Strip = { patch: TINTED, of: 8, from: 0, count: 4 };
const GRIZZLED: Strip = { patch: TINTED, of: 8, from: 4, count: 2 };
const DARK: Strip = { patch: TINTED, of: 8, from: 6, count: 2 };

function tintedAt(u: number, v: number): TuftSpot {
  const k = Math.min(7, Math.floor(u * 8));
  const own = u * 8 - k;
  const t = tuftAt(k < 6 ? k % 5 : k - 1, own, v);
  const hair = t.tone - 0.43;
  if (k >= 6) return { ...t, tone: 0.25 + 0.6 * hair, g: 0 };
  const tip = smooth(0.62, 0.86, t.along);
  if (k >= 4) return { ...t, tone: t.tone + 0.03 * tip, g: 0.12 + 0.42 * tip };
  // Blunt: the last of a lock is a hair as thin as a wire, which stands in the air alone.
  const there = t.there && t.along < 0.92;
  return { ...t, there, tone: mix(0.2 + 0.5 * hair, 0.4 + hair, tip), g: 0.5 * tip };
}

/** How dark the coat is at a place of the body, 0 to 1: legs and arms toward their ends, and the spine. */
type Pattern = (p: V3, n: V3) => number;
function patternOf(b: BeastBody): Pattern {
  const [, py] = b.hip;
  const [, ny] = b.neck;
  const [reach, end] = [b.shoulder[0], b.wrist[0]];
  return ([x, y, z], n) => {
    const rag = 0.3 * (noise(x * 11, y * 7, z * 11, 87) - 0.5);
    const t = (Math.abs(x) - reach) / (end - reach);
    const arm = smooth(0.42, 0.78, t + rag) * smooth(b.shoulder[1] - 0.3, b.shoulder[1] - 0.2, y);
    const leg = smooth(0.62, 0.34, y / py + rag);
    const spine =
      smooth(0.12, 0.05, Math.abs(x) + 0.25 * rag) *
      smooth(0, -0.4, n[2] + (y > ny - 0.05 ? n[2] - n[1] : 0)) *
      smooth(py - 0.05, py + 0.2, y);
    return Math.max(arm, leg, 0.9 * spine);
  };
}

export function boarHead(s: Stand, body: BeastBody): BeastHead {
  const m = boarMarks(s);
  const forms = boarForms(s);
  const line = crestLine(s, body, forms);
  forms.push(crestForm(line, [...body.forms, ...forms]));
  const dark = patternOf(body);
  const [, hy, hz] = m.head;
  return {
    shape: 'boar',
    body: 'boar.body',
    cell: [0, 448, 640, 224],
    spill: 64,
    reach: 0.6,
    forms,
    sheets: [new Set(['muzzle', 'jaw', 'disc']), new Set(['ear'])],
    at: m.head,
    paint: paintOf(s),
    markings: (p, n, share, fur) => {
      const hoof = clamp01(1.4 * share('hoof') - 0.2);
      const d = dark(p, n) * (1 - fur.b);
      const ridge = clamp01(share('crest'));
      const streak = 0.05 * (noise(p[0] * 60, p[1] * 8, p[2] * 60, 88) - 0.5);
      return {
        tone: mix(fur.tone - 0.17 * Math.max(d, ridge), 0.5 + streak, hoof),
        g: fur.g * (1 - hoof),
        b: Math.max(fur.b, hoof),
        height: fur.height * (1 - hoof),
      };
    },
    strips: [{ patch: TINTED, at: tintedAt }],
    // The coat's pale color, yellowed at the gum.
    teeth: (_u, v) => ({ tone: mix(0.5, 0.82, smooth(0, 0.35, v)), g: 1, b: 0, height: 0 }),
    care: (p) => {
      const face = smooth(hz + 0.02, hz + 0.12, p[2]);
      const ear = p[1] > hy + 0.14 && Math.abs(p[0]) > 0.06 ? 1.2 : 0;
      return 1 + 1.6 * Math.max(face, ear);
    },
    lie: lieOf(m),
    grown: (skin, skull, level, seen) => {
      const under = level < 2 ? undefined : groundFor(mergeMeshes([seen.skin, seen.skull]));
      return {
        body: coat(s, body, forms, dark, skin, level, under),
        head: mergeMeshes([
          ruff(s, body, forms, line, skull, level, under),
          tusks(s, forms, level),
        ]),
      };
    },
    eyes: (level) => eyesOf(s, m, [0.75, 0.05, 0.85], level),
  };
}

const COAT: readonly CardLevel[] = [
  { rings: 4, keep: 1, wide: 1, long: 1 },
  { rings: 3, keep: 0.45, wide: 1.6, long: 1.12 },
  { rings: 2, keep: 0.21, wide: 2.5, long: 1.25 },
];

/** Close and stiff on flanks, belly and limbs, long on the shoulders. */
function coat(
  s: Stand,
  b: BeastBody,
  head: readonly Form[],
  dark: Pattern,
  skin: MeshData,
  level: number,
  seen: Drawn | undefined,
) {
  const forms = [...b.forms, ...head].filter((f) => !FACE.has(f.name));
  const [, py, pz] = b.hip;
  const [, ny] = b.neck;
  const [reach, end] = [b.shoulder[0], b.wrist[0]];
  const sy = b.shoulder[1];
  const ball = s.joint('ball_l')[2];
  const far = (lift: number) => (level < 2 ? lift : Math.min(lift, 0.08));
  const locks = sow(skin, 0.049, 'boar/coat', (p, n) => {
    const [x, y, z] = p;
    const lx = Math.abs(x);
    const side = Math.sign(x) || 1;
    const toss = noise(x * 61, y * 61, z * 61, 78);
    const legs = dark(p, n) > 0.5 + 0.45 * (toss - 0.5);
    // The tail is thin: only its tuft is hair.
    if (lx < 0.07 && z < pz - 0.27 && y < py + 0.12) return null;
    // Nor does anything hang down between its legs as it crouches to strike.
    if (lx < 0.13 && y < py - 0.02 && y > py - 0.45 && (n[1] < -0.2 || lx < 0.05)) return null;
    // The crest has the middle of the back.
    if (lx < 0.05 && n[2] < 0 && y > mix(py, ny, 0.32)) return null;
    if (lx > reach + 0.04 && (y > sy - 0.19 || lx > reach + 0.15)) {
      const t = (lx - reach) / (end - reach);
      if (t > (n[1] > 0.35 ? 1.1 : 1) || n[1] < -0.85) return null;
      const behind = smooth(0.0, -0.6, n[2]);
      const upper = smooth(0.45, 0.0, t);
      const strap = x > 0 ? smooth(0.42, 0.58, t) * smooth(-0.3, 0.1, n[1]) : 0;
      if (strap > 0.9) return null;
      return {
        keep: 0.6 + 0.4 * Math.max(behind, upper),
        long: mix(0.085 + 0.09 * upper + 0.03 * behind, 0.05, strap),
        wide: 0.032,
        short: true,
        lie: [side, 0, -0.3],
        lift: far(mix(0.05 + 0.06 * upper, 0.01, strap)),
        flat: strap,
        hang: 0,
        strip: legs ? DARK : undefined,
      };
    }
    if (y < 0.17) {
      // Down over the foot to the hooves.
      if (y < 0.095 || n[1] < -0.2 || z > ball - 0.05) return null;
      return {
        keep: 0.9,
        long: 0.07,
        wide: 0.034,
        short: true,
        lie: [0.2 * n[0], -0.7, 0.8 * n[2]],
        lift: 0.08,
        strip: DARK,
      };
    }
    if (y < py - 0.1) {
      const back = smooth(0.1, -0.6, n[2]);
      const thigh = smooth(0.5, 0.85, y);
      return {
        keep: 0.7 + 0.3 * Math.max(back, thigh),
        long: 0.075 + 0.05 * thigh + 0.02 * back,
        wide: 0.031,
        short: true,
        lie: [0, -1, -0.2],
        lift: far(0.05),
        strip: legs ? DARK : undefined,
      };
    }
    const back = smooth(0.1, -0.5, n[2]);
    const high = smooth(ny - 0.5, ny - 0.12, y);
    const flank = smooth(0.3, 0.8, Math.abs(n[0]));
    return {
      keep: clamp01(0.7 + 0.3 * Math.max(back, high)),
      long:
        (0.105 + 0.1 * high + 0.02 * flank) *
        (level < 2 ? 1 : 1 - 0.4 * high * smooth(0.12, 0.2, lx)),
      wide: 0.035 + 0.01 * high,
      lie: [0.35 * side * high, -1, -0.15 * back],
      lift: far(0.05 + 0.12 * high * Math.max(back, 0.4)),
      strip: legs
        ? level < 2
          ? CREST
          : DARK
        : level < 1 && high > 0.3 && toss > 0.6
          ? GRIZZLED
          : undefined,
    };
  });
  return layCards(s, forms, locks, COAT[level], LOCK_PATCH, 'boar/coat', seen);
}

/** From the disc back over the face, down where it comes to the throat. */
const lieOf =
  (m: Pick<HeadMarks, 'nose' | 'head'>) =>
  (p: V3): V3 => {
    const d = [0, 1, 2].map((k) => p[k] - m.nose[k]);
    const l = Math.hypot(...d) || 1;
    const down = m.head[1] - p[1];
    const fall = Math.max(
      0.7 * smooth(m.head[2] + 0.06, m.head[2] - 0.16, p[2]) * smooth(-0.15, 0.08, down),
      1.6 * smooth(0.16, 0.26, down),
    );
    return [d[0] / l, d[1] / l - 1.2 * fall, d[2] / l];
  };

/** Its whiskered cheeks and throat, the crest, and the tail's tuft. */
function ruff(
  s: Stand,
  b: BeastBody,
  head: readonly Form[],
  line: readonly CrestPoint[],
  skull: MeshData,
  level: number,
  seen: Drawn | undefined,
) {
  const forms = [...b.forms, ...head].filter((f) => !FACE.has(f.name) && f.name !== 'nostril');
  const m = boarMarks(s);
  const [, hy, hz] = m.head;
  const lie = lieOf(m);
  const locks: Card[] = sow(skull, 0.04, 'boar/ruff', (p, n) => {
    const lx = Math.abs(p[0]);
    const side = Math.sign(p[0]) || 1;
    if (Math.hypot(lx - m.ear[0] - 0.03, (p[1] - m.ear[1] - 0.07) / 1.6, p[2] - m.ear[2]) < 0.1)
      return null;
    // The crest has the middle.
    if (lx < 0.06 && n[2] < 0.3) return null;
    if (p[2] > hz - 0.02 && n[1] < -0.5) return null;
    if (p[2] > hz + 0.1 && p[1] > hy - 0.27) return null;
    const nape = smooth(0.1, -0.5, n[2]) * smooth(hz + 0.02, hz - 0.06, p[2]);
    const cheek =
      smooth(0.25, 0.7, Math.abs(n[0])) *
      smooth(hy + 0.06, hy - 0.03, p[1]) *
      smooth(hz + 0.1, hz + 0.02, p[2]);
    const throat = smooth(hy - 0.17, hy - 0.26, p[1]);
    const most = Math.max(nape, cheek, throat);
    if (most < 0.12) return null;
    const way = lie(p);
    const toss = noise(p[0] * 61, p[1] * 61, p[2] * 61, 78);
    return {
      keep: 0.55 + 0.45 * most,
      long: 0.08 + 0.075 * Math.max(cheek, 0.8 * throat) + 0.09 * nape,
      wide: 0.03 + 0.012 * most,
      lie: [way[0] + 0.8 * side * cheek, way[1] - 0.3 * cheek, way[2] - 0.2 * cheek],
      lift: 0.08 + 0.25 * Math.max(cheek, 0.6 * nape),
      hang: 0.25,
      strip: level < 2 && (cheek > 0.35 || toss > 0.6) ? GRIZZLED : undefined,
    };
  });
  const own = [...locks, ...(level < 2 ? crest(line) : []), ...tuft(b, level < 2 ? CREST : DARK)];
  const cards = layCards(s, forms, own, COAT[level], LOCK_PATCH, 'boar/ruff', seen);
  return level < 2 ? cards : mergeMeshes([cards, farCrest(s, forms, line)]);
}

/** Numbers without a pattern, 0 to 1. */
const rand = (i: number) => {
  const v = Math.sin(i * 12.9898) * 43758.5453;
  return v - Math.floor(v);
};

/** A place of the crest, `t` from the brow (0) to where it runs out (1), and how tall it is there. */
function crestAt(line: readonly CrestPoint[], t: number) {
  const f = clamp01(t) * (line.length - 1);
  const j = Math.min(line.length - 2, Math.floor(f));
  const [a, b] = [line[j], line[j + 1]];
  const between = (p: V3, q: V3) => p.map((v, k) => mix(v, q[k], f - j)) as unknown as V3;
  return {
    at: between(a.at, b.at),
    up: unit(between(a.up, b.up)),
    back: unit(b.at.map((v, k) => v - a.at[k]) as unknown as V3),
    // Short on the brow and where it runs out.
    tall: smooth(0.02, 0.36, t) * smooth(1.1, 0.75, t),
  };
}
const lengthOf = (line: readonly CrestPoint[]) =>
  line.reduce(
    (l, p, i) =>
      i === 0 ? l : l + Math.hypot(...[0, 1, 2].map((k) => p.at[k] - line[i - 1].at[k])),
    0,
  );

/** The rows of the crest: how far out each stands (m), how far it leans out and back. */
const ROWS = [
  { x: 0.016, out: 0.16, lean: 0.5 },
  { x: -0.016, out: -0.16, lean: 0.5 },
  { x: 0, out: 0, lean: 1 },
  { x: 0.034, out: 0.7, lean: 0.8 },
  { x: -0.034, out: -0.7, lean: 0.8 },
] as const;

/**
 * The crest: rows of stiff bristles on the ridge that lean back, the inner ones upright and the
 * outer ones spread, so that it is a fan from before and behind; longest over neck and shoulders.
 */
function crest(line: readonly CrestPoint[]): Card[] {
  const n = Math.round(lengthOf(line) / 0.038);
  return Array.from({ length: ROWS.length * n }, (_, i): Card => {
    const row = i % ROWS.length;

    const t = (Math.floor(i / ROWS.length) + 0.5 * rand(i) + 0.25 * row) / n;
    const { at, up, back, tall } = crestAt(line, t);
    // Between the ears it is a comb, and a fan over the neck and the shoulders.
    const fan = 0.35 * smooth(0, 0.2, t) + 0.65 * smooth(0.36, 0.6, t);
    const x = fan * ROWS[row].x;
    const out = fan * ROWS[row].out;
    // They lie back on the brow, stand up over the crown, the middle ones the most, since they are
    // what is seen from in front, and lie down again toward the end.
    const lean =
      ROWS[row].lean * (row === 2 ? 0.25 + 0.75 * smooth(0.35, 0.6, t) : 1) +
      1.3 * smooth(0.2, 0.02, t) +
      0.7 * smooth(0.62, 0.95, t);
    const fall = 0.14 + 0.2 * smooth(0.62, 0.95, t);
    return {
      root: [at[0] + x, at[1], at[2]],
      start: [out + 0.14 * (rand(i + 500) - 0.5), up[1] + lean * back[1], up[2] + lean * back[2]],
      fall: [0, fall * back[1], fall * back[2]],
      length: (0.07 + 0.195 * tall) * (row < 2 ? 1 : 0.85) * (0.8 + 0.4 * rand(i + 900)),
      // It begins as a thin dark line between the eyes.
      wide: (0.036 + 0.012 * tall) * (0.4 + 0.6 * smooth(0.02, 0.2, t)),
      off: 0.004,
      short: false,
      strip: t < 0.13 + 0.06 * rand(i + 1700) ? DARK : CREST,
      roll: 0.5 * (rand(i + 1300) - 0.5),
      stays: row < 2,
    };
  });
}

/** Where a tuft stands across the ribbon, for who comes from before or behind. */
const ACROSS = [0.2, 0.32, 0.45, 0.58, 0.72];
/** The ribbon's tufts along the ridge, and how deep they are rooted (m). */
const ALONG = 13;
const SUNK = 0.05;

/**
 * From afar the crest is one ribbon with a ragged edge and a few tufts across it, all drawn from
 * both sides: a few cards on so coarse a skin would be scraps in the air.
 */
function farCrest(s: Stand, forms: readonly Form[], line: readonly CrestPoint[]): MeshData {
  // Without the pale ends: a thin one is a light in the air at 30 m.
  const [u0, v0, u1, v1] = DARK.patch;
  const cell = (u1 - u0) / DARK.of;
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const joints: number[] = [];
  const weights: number[] = [];
  const index: number[] = [];
  /** One tuft from both sides: its two feet as places of the line and how far to the side each is. */
  const stand = (design: number, feet: readonly (readonly [number, number])[], tall: number) => {
    const middle = crestAt(line, (feet[0][0] + feet[1][0]) / 2);
    const across = feet[0][1] !== feet[1][1];
    const { up, back } = middle;
    const way = unit([0, 1, 2].map((k) => up[k] + 0.5 * back[k]) as unknown as V3);
    for (const side of [1, -1]) {
      const first = position.length / 3;
      const face: V3 = across ? [0, -side * way[2], side * way[1]] : [side, 0, 0];
      for (const high of [0, 1])
        for (const [e, [t, x]] of feet.entries()) {
          const at = across ? middle : crestAt(line, t);
          const bones = carried(forms, at.at, 0.022, (b) => s.rig.index(b));
          const to = high ? tall * (0.13 + 0.19 * at.tall) : -SUNK;
          position.push(x * (0.75 + 0.5 * high), at.at[1] + to * way[1], at.at[2] + to * way[2]);
          normal.push(...unit([0, 1, 2].map((k) => face[k] + 0.6 * up[k]) as unknown as V3));
          uv.push(u0 + cell * (DARK.from + (design % DARK.count) + e), high ? v1 : v0);
          joints.push(...bones.joints);
          weights.push(...bones.weights);
        }
      const [a, b, c, d] = [first, first + 1, first + 2, first + 3];
      index.push(...(side > 0 ? [a, b, c, b, d, c] : [a, c, b, b, c, d]));
    }
  };
  for (let i = 0; i < ALONG; i++)
    stand(
      i,
      [
        [(i - 0.2) / ALONG, 0],
        [(i + 1.2) / ALONG, 0],
      ],
      1,
    );
  for (const [i, t] of ACROSS.entries())
    stand(
      i,
      [
        [t, t < 0.5 ? 0.065 : 0.1],
        [t, t < 0.5 ? -0.065 : -0.1],
      ],
      0.75,
    );
  return {
    position: Float32Array.from(position),
    normal: Float32Array.from(normal),
    uv: Float32Array.from(uv),
    joints: Uint8Array.from(joints),
    weights: Float32Array.from(weights),
    index: Uint32Array.from(index),
  };
}

/** The tuft at the tail's end. */
function tuft(b: BeastBody, strip: Strip): Card[] {
  const tail = boarTail(b);
  return Array.from({ length: 10 }, (_, i): Card => {
    const a = i * 2.4;
    const [x, y, z] = tail[tail.length - 1 - (i % 3)];
    return {
      root: [x, y + 0.01, z],
      start: [0.35 * Math.cos(a), -1, 0.35 * Math.sin(a)],
      fall: [0, -0.8, 0],
      length: 0.12 + 0.04 * rand(i + 40),
      wide: 0.03,
      off: 0.004,
      short: false,
      strip,
      roll: rand(i + 60) - 0.5,
      stays: i % 2 === 0,
    };
  });
}

/** The tusks, long ones below and short ones above, out of the lips. */
function tusks(s: Stand, head: readonly Form[], level: number): MeshData {
  const g = new Growth(
    s,
    head.filter((f) => f.name === 'head'),
  );
  const { lower, upper } = boarTusks(s);
  for (const x of [1, -1])
    for (const [line, steps] of [
      [lower, [3, 2, 1]],
      [upper, [2, 1, 1]],
    ] as const) {
      // The right one is a little more worn.
      const [gum] = line;
      const worn = x > 0 ? 1 : 0.9;
      const own = line.map((q) => q.map((v, k) => (k < 3 ? mix(gum[k], v, worn) : v)) as Tusk[0]);
      const path = level === 2 ? own.filter((_, i) => i % 2 === 0 || i === own.length - 1) : own;
      g.tube(
        rope(path, steps[level]).map(([a, y, z, r], i, all) => {
          // They are what it is known by from afar.
          const wide = i === all.length - 1 ? 0 : Math.max(r, 0.002) * [1, 1.1, 1.4][level];
          return { at: [x * a, y, z] as V3, wide, thick: wide };
        }),
        [0, 0, 1],
        [7, 5, 4][level],
        TOOTH_PATCH,
      );
    }
  return g.mesh();
}

/** Grizzled cheeks, a dark snout and brow, the bare disc, lips and lids, ears dark with pale down. */
function paintOf(s: Stand): HeadPaint {
  const m = boarMarks(s);
  const [, hy, hz] = m.head;
  const line = boarLips(s);
  const [, gum] = boarTusks(s).upper;
  const lips = Array.from({ length: 31 }, (_, i) => line(i / 15 - 1));
  // The corner of the mouth runs on into the cheek as a crease, up and back.
  const [corner] = lips;
  const crease = Array.from({ length: 9 }, (_, i): V3 => {
    const t = i / 8;
    return [corner[0] - 0.036 * t, corner[1] + 0.03 * t * t, corner[2] - 0.095 * t];
  });
  return ([x, y, z], n, share, fur) => {
    const lx = Math.abs(x);
    const side = Math.sign(x) || 1;
    let { tone, g, b, height } = fur;
    const rag = 0.03 * (noise(x * 30, y * 30, z * 12, 79) - 0.5);
    const snout = smooth(hz + 0.12, hz + 0.3, z) * smooth(hy - 0.36, hy - 0.28, y);
    tone = mix(tone, 0.4 + 0.75 * (tone - 0.43), snout);
    height *= 1 - 0.45 * snout;
    // Dark toward the disc, down the bridge and over the crown; the cheeks are grizzled.
    const cheek =
      smooth(0.06, 0.12, lx + rag) *
      smooth(m.eye[1] - 0.01, m.eye[1] - 0.07, y + rag) *
      smooth(hz - 0.05, hz + 0.05, z) *
      smooth(hy - 0.23, hy - 0.13, y + rag) *
      smooth(hz + 0.27, hz + 0.16, z + rag);
    const ridge = smooth(0.05, 0.015, lx + rag) * smooth(0, 0.5, n[1] - n[2]);
    tone -= 0.13 * Math.max(smooth(hz + 0.2, hz + 0.38, z + rag), 0.8 * ridge);
    g = Math.max(g, 0.68 * cheek * smooth(0.33, 0.47, fur.tone));
    tone += 0.05 * cheek;
    const eye = Math.hypot(lx - m.eye[0], (y - m.eye[1]) * 1.25, (z - m.eye[2]) * 0.7);
    tone = mix(tone, 0.25, 0.75 * smooth(0.045, 0.02, eye));
    g *= 1 - smooth(0.045, 0.02, eye);

    // ---- Ears ----
    const ear = clamp01(share('ear') + share('earCup'));
    if (ear > 0.02) {
      const [, up, look] = boarEar(side);
      const high = dot([x - side * m.ear[0], y - m.ear[1], z - m.ear[2]], up);
      const cup =
        smooth(0.1, 0.55, dot(n, look)) * smooth(0.0, 0.03, high) * smooth(0.185, 0.12, high);
      tone = mix(tone, mix(0.27, 0.42, cup) + 0.25 * (fur.tone - 0.43), ear);
      height *= 1 - ear;
      g = mix(g, 0.42 * cup, ear);
    }

    // ---- What is bare ----
    const away = Math.min(...lips.map((q) => Math.hypot(x - q[0], y - q[1], z - q[2])));
    // The lip is dark round the upper tusk's root too, or that would lie on the pale cheek.
    const root = Math.hypot(lx - gum[0], y - gum[1], z - gum[2]);
    const lip = Math.max(smooth(0.03, 0.021, away), smooth(0.05, 0.036, root));
    const inside = smooth(0.024, 0.016, away);
    const disc =
      clamp01(1.5 * share('disc') - 0.25) * smooth(m.nose[2] - 0.03, m.nose[2] - 0.012, z);
    const rim = smooth(0.028, 0.022, eye);
    const bare = Math.max(lip, disc, rim);
    // The disc is darker inside its rim, and never one flat color.
    const inner = smooth(0.078, 0.055, Math.hypot(lx, y - m.nose[1]));
    const wet = 0.55 - 0.08 * inner + 0.09 * (noise(x * 70, y * 70, z * 70, 89) - 0.5);
    tone = mix(tone, mix(0.3, wet, disc), bare);
    tone = mix(tone, 0.22, inside);
    // The holes of the disc.
    const hole = smooth(0.024, 0.014, Math.hypot(lx - 0.0295, (y - m.nose[1]) * 0.75)) * disc;
    tone = mix(tone, 0.16, hole);
    const fold = Math.min(...crease.map((q) => Math.hypot(-lx - q[0], y - q[1], z - q[2])));
    tone = mix(tone, 0.2, 0.85 * smooth(0.027, 0.008, fold));
    g *= 1 - smooth(0.03, 0.012, fold);
    height *= 1 - bare;
    g = mix(g, 1, bare);
    b = mix(b, 1, bare);
    return { tone, g, b, height };
  };
}
