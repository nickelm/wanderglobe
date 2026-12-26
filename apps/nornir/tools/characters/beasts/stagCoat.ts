/**
 * What grows on the stag (P-056): a close smooth coat, a long dark mane round neck, throat and
 * breast as in autumn, a short tail in a pale patch, antlers and eyes, and its paint: dark legs, a
 * dark bridge and nose in a paler face, all from the four dyes of a coat.
 */
import { mergeMeshes } from '../skinMesh';
import type { MeshData } from '../skinMesh';
import { cloud, noise } from '../troll/noise';
import { clamp01, mix, rope, smooth } from '../troll/sdf';
import type { Form } from '../troll/sdf';
import type { Stand } from '../troll/stand';
import { Growth } from '../troll/strand';
import type { Patch } from '../troll/strand';
import { dot } from '../vec';
import type { V3 } from '../vec';
import type { HeadMarks } from './bear';
import { headSide } from './body';
import type { BeastBody } from './body';
import { sow } from './coat';
import { eyesOf, FACE } from './features';
import type { HeadPaint } from './hide';
import { groundFor, layCards, tuftAt } from './locks';
import type { CardLevel, Drawn, Strip, TuftSpot } from './locks';
import { LOCK_PATCH, px, TOOTH_PATCH } from './make';
import type { BeastHead, Stuff } from './make';
import { STAG_LOOK, stagAntlers, stagEar, stagForms, stagLips, stagMarks } from './stag';
import type { Branch } from './stag';

// ---- The tufts it has of its own ----

/** The mane's, dark with lighter ends; the pale ones of rump and tail; and those of its dark legs. */
const TINTED = px(6, 680, 640, 794);
const MANE: Strip = { patch: TINTED, of: 8, from: 0, count: 4 };
const PALE: Strip = { patch: TINTED, of: 8, from: 4, count: 2 };
const DARK: Strip = { patch: TINTED, of: 8, from: 6, count: 2 };

function tintedAt(u: number, v: number): TuftSpot {
  const k = Math.min(7, Math.floor(u * 8));
  const t = tuftAt(k < 6 ? k % 5 : k - 1, u * 8 - k, v);
  const hair = t.tone - 0.43;
  if (k >= 6) return { ...t, tone: 0.24 + 0.6 * hair, g: 0 };
  if (k >= 4) return { ...t, tone: t.tone + 0.03, g: 0.78 };
  const tip = smooth(0.35, 0.95, t.along);
  return { ...t, tone: mix(0.22, 0.33, tip) + 0.7 * hair, g: 0.06 * tip };
}

/** How dark, how pale and how much of the mane a place of the body is, 0 to 1 each. */
type Pattern = (p: V3, n: V3) => { dark: number; pale: number; mane: number };

function patternOf(b: BeastBody): Pattern {
  const [, py, pz] = b.hip;
  const [, ny] = b.neck;
  const [reach, end] = [b.shoulder[0], b.wrist[0]];
  return ([x, y, z], n) => {
    const lx = Math.abs(x);
    const rag = 0.4 * (noise(x * 10, y * 5, z * 10, 87) - 0.5);
    const t = (lx - reach) / (end - reach);
    const arm =
      smooth(0.4, 0.85, t + 0.5 * rag) * smooth(b.shoulder[1] - 0.3, b.shoulder[1] - 0.2, y);
    const leg = smooth(0.56, 0.3, y / py + 0.4 * rag);
    const spine =
      smooth(0.075, 0.03, lx + 0.1 * rag) * smooth(0, -0.4, n[2]) * smooth(py + 0.12, py + 0.3, y);
    // The patch lies round the tail, down the backs of the thighs, and is edged with dark hair.
    const out = Math.hypot(lx / 0.17, (y - py + 0.03) / (y > py - 0.03 ? 0.135 : 0.2)) + 0.25 * rag;
    const behind = smooth(-0.05, -0.35, n[2]) * smooth(pz + 0.02, pz - 0.08, z);
    const patch = smooth(1.06, 0.9, out) * behind;
    const edge = smooth(1.42, 1.1, out) * smooth(0.9, 1.04, out) * behind;
    const inner =
      smooth(-0.1, -0.7, Math.sign(x) * n[0] + rag) *
      smooth(py - 0.02, py - 0.1, y) *
      smooth(py - 0.42, py - 0.3, y);
    // The mane hangs from the neck over the breast and lies on the shoulders like a collar.
    const front = smooth(-0.2, 0.5, n[2]);
    const low = mix(ny - 0.14, ny - 0.36, front * smooth(0.22, 0.05, lx));
    const mane =
      smooth(low - 0.03, low + 0.05, y + 0.22 * rag) * smooth(0.27, 0.19, lx + 0.1 * rag);
    return {
      dark: Math.max(arm, leg, 0.8 * spine, 0.5 * edge, 0.7 * mane) * (1 - patch),
      pale: Math.max(patch, 0.3 * inner * (1 - leg)) * (1 - mane),
      mane,
    };
  };
}

/** Where the head's own paint gives way to the body's pattern: 1 at the cut between them. */
const joinOf =
  (b: BeastBody) =>
  (p: V3): number =>
    smooth(0.13, 0.0, headSide(b, p));

export function stagHead(s: Stand, body: BeastBody): BeastHead {
  const m = stagMarks(s);
  const forms = stagForms(s, body);
  const pattern = patternOf(body);
  const [, hy, hz] = m.head;
  return {
    shape: 'stag',
    body: 'stag.body',
    cell: [0, 448, 640, 224],
    spill: 64,
    reach: 0.6,
    forms,
    sheets: [new Set(['muzzle', 'jaw', 'nose']), new Set(['ear'])],
    at: m.head,
    paint: paintOf(s, joinOf(body)),
    markings: (p, n, share, fur) => {
      const hoof = clamp01(1.4 * share('hoof') - 0.2);
      const { dark, pale } = pattern(p, n);
      // The tail is the coat's own red on the pale patch, with a dark line down its back.
      const tail = clamp01(1.5 * share('tail'));
      const streak = 0.05 * (noise(p[0] * 60, p[1] * 8, p[2] * 60, 88) - 0.5);
      const fair = pale * (1 - tail);
      return {
        tone: mix(
          fur.tone - 0.19 * Math.max(dark, 0.6 * tail) * (1 - fur.b) + 0.04 * fair,
          0.27 + streak,
          hoof,
        ),
        g: Math.max(fur.g, 0.78 * fair) * (1 - hoof),
        b: Math.max(fur.b, hoof),
        height: fur.height * (1 - hoof),
      };
    },
    strips: [{ patch: TINTED, at: tintedAt }],
    teeth: antler,
    care: (p) => {
      const face = smooth(hz + 0.0, hz + 0.08, p[2]);
      const ear = p[1] > hy && Math.abs(p[0]) > 0.085 ? 1.2 : 0;
      return 1 + 1.6 * Math.max(face, ear);
    },
    lie: lieOf(m),
    grown: (skin, skull, level, seen) => {
      const under = level < 2 ? undefined : groundFor(mergeMeshes([seen.skin, seen.skull]));
      return {
        body: coat(s, body, forms, pattern, skin, level, under),
        head: mergeMeshes([ruff(s, body, forms, skull, level, under), antlers(s, forms, level)]),
      };
    },
    eyes: (level) => eyesOf(s, m, STAG_LOOK, level),
  };
}

const COAT: readonly CardLevel[] = [
  { rings: 4, keep: 1, wide: 1, long: 1 },
  { rings: 3, keep: 0.45, wide: 1.6, long: 1.12 },
  { rings: 2, keep: 0.21, wide: 2.5, long: 1.25 },
];

const stripFor = ({ dark, pale, mane }: ReturnType<Pattern>, p: V3): Strip | undefined => {
  const toss = 0.5 + 0.45 * (noise(p[0] * 61, p[1] * 61, p[2] * 61, 78) - 0.5);
  return mane > toss ? MANE : pale > 0.8 * toss ? PALE : dark > toss ? DARK : undefined;
};

/** Short and smooth everywhere but on breast and shoulders, where the mane hangs. */
function coat(
  s: Stand,
  b: BeastBody,
  head: readonly Form[],
  pattern: Pattern,
  skin: MeshData,
  level: number,
  seen: Drawn | undefined,
) {
  const forms = [...b.forms, ...head].filter((f) => !FACE.has(f.name));
  const [, py, pz] = b.hip;
  const [, ny] = b.neck;
  const [reach, end] = [b.shoulder[0], b.wrist[0]];
  const sy = b.shoulder[1];
  const ankle = s.joint('foot_l');
  // A long tuft that stands off is a few loose hairs from afar: there the mane lies close.
  const far = (lift: number) => (level < 2 ? lift : Math.min(lift, 0.06));
  const locks = sow(skin, 0.043, 'stag/coat', (p, n) => {
    const [x, y, z] = p;
    const lx = Math.abs(x);
    const side = Math.sign(x) || 1;
    const here = pattern(p, n);
    // A tuft that hangs into the patch is one of the patch's, or the coat above would hide it.
    const hung = pattern([x, y - 0.045, z], n);
    const strip = stripFor({ ...here, pale: Math.max(here.pale, hung.pale) }, p);
    // ---- The tail: a short brush ----
    if (lx < 0.06 && z < pz - 0.2 && y < py + 0.13) {
      return {
        keep: 1,
        long: 0.095,
        wide: 0.036,
        lie: [0, -1, -0.25],
        lift: 0.2,
        strip: lx < 0.03 ? MANE : undefined,
        stays: noise(x * 71, y * 71, z * 71, 80) > 0.5,
      };
    }
    // Nothing hangs down between its legs.
    if (lx < 0.1 && y < py - 0.02 && y > py - 0.4 && (n[1] < -0.35 || (lx < 0.04 && n[2] > -0.3)))
      return null;
    if (lx > reach + 0.04 && (y > sy - 0.17 || lx > reach + 0.14)) {
      const t = (lx - reach) / (end - reach);
      if (t > (n[1] > 0.35 ? 1.12 : 1) || n[1] < -0.85) return null;
      const behind = smooth(0.0, -0.6, n[2]);
      const upper = smooth(0.4, 0.0, t);
      const strap = x > 0 ? smooth(0.42, 0.58, t) * smooth(-0.3, 0.1, n[1]) : 0;
      if (strap > 0.9) return null;
      return {
        keep: 0.55 + 0.45 * Math.max(behind, upper),
        long: mix(0.058 + 0.055 * upper + 0.02 * behind, 0.045, strap),
        wide: 0.03,
        short: true,
        lie: [side, 0, -0.3],
        lift: far(mix(0.04 + 0.05 * upper, 0.01, strap)),
        flat: strap,
        hang: 0,
        strip,
      };
    }
    if (y < py - 0.1) {
      // The cannon under the hock is bare bone and paint, with a feather behind the fetlock.
      const back = smooth(0.1, -0.6, n[2]);
      if (y < ankle[1] + 0.02 || n[1] < -0.3) return null;
      const thigh = smooth(0.55, 0.9, y);
      const cannon = smooth(0.36, 0.26, y);
      if (cannon > 0.5 && back < 0.4) return null;
      return {
        keep: 0.6 + 0.4 * Math.max(back, thigh),
        long: 0.05 + 0.055 * thigh + 0.012 * back,
        wide: 0.03 - 0.006 * cannon,
        short: true,
        lie: [0, -1, -0.2],
        lift: far(0.02 + 0.015 * thigh),
        strip,
      };
    }
    const back = smooth(0.1, -0.5, n[2]);
    const high = smooth(ny - 0.4, ny - 0.1, y);
    const loin = smooth(py, py + 0.25, y);
    const { mane } = here;
    return {
      keep: clamp01(0.68 + 0.32 * Math.max(back, high, mane)),
      long:
        (0.085 + 0.012 * loin + 0.035 * high + 0.115 * mane) *
        (level < 2 ? 1 : 1 - 0.45 * Math.max(mane, high * smooth(0.12, 0.2, lx))),
      wide: 0.034 + 0.01 * mane,
      lie: [(0.3 * high - 0.15 * mane) * side, -1, -0.15 * back],
      lift: far(0.02 + 0.02 * loin + 0.05 * high + 0.12 * mane),
      hang: mix(0.3, 0.55, mane),
      strip,
    };
  });
  return layCards(s, forms, locks, COAT[level], LOCK_PATCH, 'stag/coat', seen);
}

/** From the nose back over the face, down where it comes to the throat. */
const lieOf =
  (m: Pick<HeadMarks, 'nose' | 'head'>) =>
  (p: V3): V3 => {
    const d = [0, 1, 2].map((k) => p[k] - m.nose[k]);
    const l = Math.hypot(...d) || 1;
    const down = m.head[1] - p[1];
    const fall = Math.max(
      0.8 * smooth(m.head[2] + 0.04, m.head[2] - 0.16, p[2]) * smooth(-0.12, 0.08, down),
      1.8 * smooth(0.13, 0.22, down),
    );
    return [d[0] / l, d[1] / l - 1.2 * fall, d[2] / l];
  };

/** The mane of the neck: longest at the throat, shorter up behind the ears. */
function ruff(
  s: Stand,
  b: BeastBody,
  head: readonly Form[],
  skull: MeshData,
  level: number,
  seen: Drawn | undefined,
) {
  const forms = [...b.forms, ...head].filter((f) => !FACE.has(f.name));
  const m = stagMarks(s);
  const [, hy, hz] = m.head;
  const lie = lieOf(m);
  const locks = sow(skull, 0.036, 'stag/ruff', (p, n) => {
    const lx = Math.abs(p[0]);
    // Nothing on the ears, and the face is short.
    if (p[1] > hy + 0.02) return null;
    if (lx > m.ear[0] && p[1] > hy - 0.05) return null;
    if (p[2] > hz + 0.02 && p[1] > hy - 0.17) return null;
    if (p[2] > hz - 0.02 && n[1] < -0.6) return null;
    const down = smooth(hy + 0.02, hy - 0.16, p[1]);
    const throat = smooth(0.1, 0.6, n[2]);
    if (down < 0.05) return null;
    const way = lie(p);
    return {
      keep: 0.6 + 0.4 * down,
      long: (0.075 + down * (0.085 + 0.045 * throat)) * (level < 2 ? 1 : 0.65),
      wide: 0.03 + 0.013 * down,
      lie: [way[0], way[1] - 0.6, way[2]],
      lift: level < 2 ? 0.08 + 0.16 * down : 0.07,
      hang: 0.45,
      strip: MANE,
    };
  });
  return layCards(s, forms, locks, COAT[level], LOCK_PATCH, 'stag/ruff', seen);
}

/** Dark and grooved at the root, brown along the beam, bone at the tips. */
const antler: Stuff = (u, v) => {
  const groove = cloud(u * 18, v * 3, 0, 461, 2) - 0.5;
  const tip = smooth(0.45, 0.95, v);
  const root = smooth(0.4, 0.0, v);
  return {
    tone: mix(0.5 - 0.2 * root + 0.55 * groove * (1 - tip), 0.6 + 0.06 * groove, tip),
    g: tip,
    b: 1 - tip,
    height: 0,
  };
};

/** What part of the antler's paint a point of the beam has, by how far along it is. */
const shade = (t: number) => 0.62 * t;

/** The antlers: a grooved beam with a burr at its root, and the tines out of it. */
function antlers(s: Stand, head: readonly Form[], level: number): MeshData {
  const g = new Growth(
    s,
    head.filter((f) => f.name === 'head'),
  );
  // From afar they are what it is known by: thicker, and never thinner than the eye can hold.
  const fat = [1, 1.12, 1.55][level];
  const tube = (
    line: Branch,
    steps: number,
    sides: number,
    from: number,
    to: number,
    burr = false,
  ) => {
    const [x0, y0, x1, y1] = TOOTH_PATCH;
    const patch: Patch = [x0, mix(y0, y1, from), x1, mix(y0, y1, to)];
    const path = rope(line, steps);
    const rings = path.map(([x, y, z, r], i) => {
      const last = i === path.length - 1;
      const wide = last ? 0 : Math.max(r, 0.004) * fat;
      return { at: [x, y, z] as V3, wide, thick: wide };
    });
    if (burr) {
      const [a, c] = rings;
      const at = (t: number) => a.at.map((v, k) => mix(v, c.at[k], t)) as unknown as V3;
      const ring = (t: number, r: number) => ({ at: at(t), wide: r * a.wide, thick: r * a.wide });
      rings.splice(1, 0, ring(0.25, 1.32), ring(0.55, 0.98));
    }
    g.tube(rings, [0.3, 0, 1], sides, patch);
  };
  for (const { beam, tines } of stagAntlers(s)) {
    tube(beam, [3, 2, 1][level], [7, 5, 4][level], 0, 1, level === 0);
    for (const t of tines) {
      const near = beam.reduce(
        (best, q, i) =>
          Math.hypot(...[0, 1, 2].map((k) => q[k] - t[0][k])) <
          Math.hypot(...[0, 1, 2].map((k) => beam[best][k] - t[0][k]))
            ? i
            : best,
        0,
      );
      const line = level === 2 ? [t[0], t[t.length - 1]] : t;
      tube(line, [3, 2, 1][level], [6, 4, 3][level], shade(near / (beam.length - 1)), 1);
    }
  }
  return g.mesh();
}

/** A paler face with a dark bridge, a dark nose and chin line, pale lips' sides, ears with pale down. */
function paintOf(s: Stand, join: (p: V3) => number): HeadPaint {
  const m = stagMarks(s);
  const [, hy, hz] = m.head;
  const line = stagLips(s);
  const lips = Array.from({ length: 31 }, (_, i) => line((i / 15 - 1) * 0.98));
  return ([x, y, z], n, share, fur) => {
    const lx = Math.abs(x);
    const side = Math.sign(x) || 1;
    let { tone, b, height } = fur;
    const rag = 0.025 * (noise(x * 30, y * 30, z * 12, 79) - 0.5);
    const face = smooth(hz - 0.06, hz + 0.03, z) * smooth(hy - 0.24, hy - 0.18, y);
    tone = mix(tone, 0.45 + 0.6 * (tone - 0.43), face);
    height *= 1 - 0.6 * face;

    // ---- Pale and dark ----
    const crown = smooth(hy + 0.03, hy + 0.08, y) * smooth(hz + 0.14, hz + 0.04, z);
    const bridge =
      smooth(0.034, 0.014, lx + rag) * smooth(0.2, 0.65, n[1]) * smooth(hz + 0.08, hz + 0.16, z);
    const cheek =
      smooth(m.eye[1] - 0.015, m.eye[1] - 0.06, y + rag) *
      smooth(hz - 0.02, hz + 0.05, z) *
      smooth(hz + 0.37, hz + 0.28, z + rag);
    const chin = smooth(hy - 0.125, hy - 0.15, y) * smooth(hz + 0.2, hz + 0.27, z);
    const mane = Math.max(
      smooth(hy - 0.04, hy - 0.16, y) * smooth(hz + 0.07, hz + 0.0, z),
      smooth(hy - 0.165, hy - 0.2, y) * smooth(hz + 0.19, hz + 0.11, z),
    );
    tone -= 0.08 * crown + 0.1 * bridge + 0.13 * mane;
    let g = Math.max(0.34 * cheek * (1 - mane), 0.8 * chin);
    // A dark band right behind the nose, over the pale lips.
    const band = smooth(hz + 0.3, hz + 0.345, z) * smooth(hy - 0.155, hy - 0.13, y);
    tone -= 0.14 * band;
    g *= 1 - band;
    const eye = Math.hypot(lx - m.eye[0], (y - m.eye[1]) * 1.15, (z - m.eye[2]) * 0.8);
    // A light ring round the eye, and dark right at it, with a line that runs down from its corner.
    const ring = smooth(0.062, 0.045, eye) * smooth(0.028, 0.038, eye);
    g = Math.max(g, 0.5 * ring);
    tone += 0.05 * ring;
    const tear =
      smooth(0.01, 0.003, Math.abs(y - m.eye[1] + 0.012 + 0.55 * (z - m.eye[2] - 0.02))) *
      smooth(0.015, 0.03, z - m.eye[2]) *
      smooth(0.075, 0.05, z - m.eye[2]);
    const dark = Math.max(0.85 * smooth(0.034, 0.024, eye), 0.6 * tear);
    tone = mix(tone, 0.24, dark);
    g *= 1 - dark;

    // ---- Ears: pale down in the cup, a dark rim ----
    const ear = clamp01(share('ear') + share('earCup'));
    if (ear > 0.02) {
      const [across, up, look] = stagEar(side);
      const at: V3 = [x - side * m.ear[0], y - m.ear[1], z - m.ear[2]];
      const high = dot(at, up);
      // The rim is as wide as the leaf's edge says, not as its thin side is turned.
      const half = 0.054 * Math.sin(Math.PI * clamp01(0.12 + (0.8 * high) / 0.235));
      const cup =
        smooth(-0.1, 0.3, dot(n, look)) *
        smooth(0.02, 0.06, high) *
        smooth(0.225, 0.17, high) *
        smooth(0.95 * half, 0.7 * half, Math.abs(dot(at, across)));
      const hair = 0.3 * (fur.tone - 0.43);
      tone = mix(tone, mix(0.36 - 0.1 * smooth(0.15, 0.22, high), 0.46, cup) + hair, ear);
      height *= 1 - ear;
      g = mix(g, 0.72 * cup, ear);
    }

    // ---- What is bare ----
    const away = Math.min(...lips.map((q) => Math.hypot(x - q[0], y - q[1], z - q[2])));
    const lip = smooth(0.018, 0.012, away);
    const nose = smooth(
      1.35,
      1.15,
      Math.hypot(x / 0.04, (y - m.nose[1]) / 0.032, (z - m.nose[2]) / 0.026),
    );
    const rim = smooth(0.031, 0.026, eye);
    const bare = Math.max(lip, nose, rim);
    tone = mix(tone, 0.36 + 0.12 * smooth(0, 0.8, n[1]) * nose, bare);
    height *= 1 - bare;
    g = mix(g, 1, bare);
    b = mix(b, 1, bare);
    const body = join([x, y, z]);
    return {
      tone: mix(tone, fur.tone, body),
      g: mix(g, fur.g, body),
      b: mix(b, fur.b, body),
      height: mix(height, fur.height, body),
    };
  };
}
