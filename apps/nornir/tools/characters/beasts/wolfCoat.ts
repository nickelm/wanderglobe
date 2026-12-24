/**
 * What grows on the wolf (P-056): its coat, a mane down neck and shoulders, the ruff of its cheeks,
 * its tail, teeth and eyes, and its paint: dark guard hairs in a saddle over the back, pale on the
 * muzzle's sides, the throat and the belly, all from the four dyes of a coat.
 */
import { TriangleTree } from '../fitGeometry';
import { mergeMeshes } from '../skinMesh';
import type { MeshData } from '../skinMesh';
import { noise } from '../troll/noise';
import { clamp01, mix, smooth } from '../troll/sdf';
import type { Form } from '../troll/sdf';
import type { Stand } from '../troll/stand';
import { dot } from '../vec';
import type { V3 } from '../vec';
import type { HeadMarks } from './bear';
import { headSide } from './body';
import type { BeastBody } from './body';
import { sow } from './coat';
import { eyesOf, FACE, rooted, teethOf } from './features';
import type { Tooth } from './features';
import type { HeadPaint } from './hide';
import { layCards, tuftAt } from './locks';
import type { CardLevel, Drawn, Strip, TuftSpot } from './locks';
import { LOCK_PATCH, px } from './make';
import type { BeastHead } from './make';
import { earAxes, lipLine, tailLine, wolfForms, wolfMarks } from './wolf';

// ---- The tufts it has of its own ----

/** Dark guard hairs, banded before the tip as a wolf's are, pale ones, and those of the tail's black end. */
const TINTED = px(6, 680, 640, 794);
const DARK: Strip = { patch: TINTED, of: 8, from: 0, count: 4 };
const PALE: Strip = { patch: TINTED, of: 8, from: 4, count: 3 };
const BLACK: Strip = { patch: TINTED, of: 8, from: 7, count: 1 };

function tintedAt(u: number, v: number): TuftSpot {
  const k = Math.min(7, Math.floor(u * 8));
  const t = tuftAt(k % 4, u * 8 - k, v);
  if (k === 7) return { ...t, tone: 0.2 + 0.4 * (t.tone - 0.43), g: 0 };
  if (k >= 4) return { ...t, tone: t.tone + 0.02, g: 0.7 };
  // Gray wool at the root, a pale band, a black tip.
  const band = smooth(0.3, 0.45, t.along) * smooth(0.72, 0.56, t.along);
  const tip = smooth(0.56, 0.74, t.along);
  return {
    ...t,
    tone: mix(t.tone - 0.13 + 0.035 * band, 0.19 + 0.4 * (t.tone - 0.43), tip),
    g: 0.1 * band,
  };
}

/**
 * How dark and how pale the coat is at a place of the body, 0 to 1 each, ragged where they meet;
 * `tufts` is how much of the pale its tufts have too: on a limb a single pale one would be a stray.
 */
type Pattern = (p: V3, n: V3) => { dark: number; pale: number; tufts: number };

function patternOf(b: BeastBody): Pattern {
  const [, py] = b.hip;
  const [, ny] = b.neck;
  const [reach, end] = [b.shoulder[0], b.wrist[0]];
  return ([x, y, z], n) => {
    const lx = Math.abs(x);
    const rag = 0.45 * (noise(x * 9, y * 4, z * 9, 77) - 0.5);
    // An arm hangs down: what looks up in the stand is its outer side then.
    const t = clamp01((lx - reach) / (end - reach));
    const arm = smooth(reach, reach + 0.08, lx);
    const back = smooth(0.25, -0.55, n[2] + rag);
    const high = smooth(py - 0.05, py + 0.35, y);
    const tail = smooth(-0.2, -0.3, z - b.hip[2]) * smooth(py + 0.2, py, y);
    const saddle = Math.max(
      back * (0.35 + 0.65 * high) * smooth(py - 0.3, py, y),
      // The cape of the shoulders comes a little to the front.
      smooth(ny - 0.36, ny - 0.16, y) *
        smooth(0.13, 0.26, lx + 0.3 * rag) *
        smooth(0.95, 0.4, n[2]),
      tail *
        Math.max(smooth(0.2, -0.6, n[2] + rag), 1.4 * smooth(py - 0.42, py - 0.54, y + 0.1 * rag)),
    );
    const outer = smooth(0.05, 0.7, n[1] + rag) * smooth(0.75, 0.1, t);
    const front =
      smooth(0.25, 0.7, n[2] + rag) *
      smooth(0.2, 0.09, lx + 0.07 * smooth(py + 0.4, py, y) + 0.12 * rag);
    const inner = smooth(-0.1, -0.7, Math.sign(x) * n[0] + rag) * smooth(py, py - 0.12, y);
    const under = smooth(-0.1, -0.7, n[1] + rag);
    const breast = front * smooth(py - 0.02, py + 0.3, y);
    return {
      dark: mix(saddle, 0.7 * outer, arm),
      pale: mix(Math.max(breast, 0.3 * inner), 0.3 * under, arm) * (1 - tail),
      tufts: breast * (1 - arm) * (1 - tail),
    };
  };
}

const stripFor = ({ dark, tufts }: ReturnType<Pattern>, p: V3): Strip | undefined => {
  // The edge between two tints is one of tufts, some of either.
  const toss = 0.5 + 0.45 * (noise(p[0] * 61, p[1] * 61, p[2] * 61, 78) - 0.5);
  return dark > toss ? DARK : tufts > toss ? PALE : undefined;
};

/** Where the head's own mask gives way to the body's pattern: 1 at the cut between them. */
const joinOf =
  (b: BeastBody) =>
  (p: V3): number =>
    smooth(0.11, 0.0, headSide(b, p));

export function wolfHead(s: Stand, body: BeastBody): BeastHead {
  const m = wolfMarks(s);
  const forms = wolfForms(s);
  const pattern = patternOf(body);
  const [, hy, hz] = m.head;
  return {
    shape: 'wolf',
    body: 'wolf.body',
    cell: [0, 448, 640, 224],
    spill: 64,
    forms,
    sheets: [new Set(['muzzle', 'jaw', 'nose']), new Set(['ear'])],
    at: m.head,
    paint: paintOf(s, joinOf(body)),
    markings: (p, n, _share, fur) => {
      const { dark, pale } = pattern(p, n);
      return {
        ...fur,
        tone: fur.tone - 0.17 * dark * (1 - fur.b) + 0.02 * pale,
        g: Math.max(fur.g, 0.72 * pale * (1 - dark)),
      };
    },
    strips: [{ patch: TINTED, at: tintedAt }],
    // The coat's pale color, which every coat has lighter than its horn.
    teeth: (_u, v) => ({ tone: mix(0.5, 0.74, smooth(0, 0.4, v)), g: 1, b: 0, height: 0 }),
    care: (p) => {
      const face = smooth(hz + 0.02, hz + 0.1, p[2]);
      const ear = p[1] > hy + 0.12 ? 1.2 : 0;
      return 1 + 1.6 * Math.max(face, ear);
    },
    lie: lieOf(m),
    grown: (skin, skull, level, seen) => {
      // Far away the skin has sunk under some of the roots, and what hangs on it goes along.
      const under = level < 2 ? undefined : groundFor(mergeMeshes([seen.skin, seen.skull]));
      return {
        body: coat(s, body, forms, pattern, skin, level, under),
        head: mergeMeshes([
          ruff(s, body, forms, pattern, skull, level, under),
          teethOf(s, forms, rooted(forms, teeth(s, level)), level),
        ]),
      };
    },
    eyes: (level) => eyesOf(s, m, [0.42, 0.04, 1], level),
  };
}

const groundFor = (mesh: MeshData): Drawn => ({
  mesh,
  tree: new TriangleTree(mesh.position, mesh.index),
});

const COAT: readonly CardLevel[] = [
  { rings: 4, keep: 1, wide: 1, long: 1 },
  { rings: 3, keep: 0.45, wide: 1.6, long: 1.12 },
  { rings: 2, keep: 0.21, wide: 2.5, long: 1.25 },
];

/** Long over the shoulders, the neck, the breast and the tail; close on the waist, arms and shins. */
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
  const ball = s.joint('ball_l')[2];
  const tail = tailLine(b);
  // Two rings make a flat card: one that stands off is a scrap in the air.
  const far = (lift: number) => (level < 2 ? lift : Math.min(lift, 0.08));
  const locks = sow(skin, 0.044, 'wolf/coat', (p, n) => {
    const [x, y, z] = p;
    const lx = Math.abs(x);
    const side = Math.sign(x) || 1;
    const strip = stripFor(pattern(p, n), p);
    // ---- The tail: a bush, longest in the middle ----
    if (lx < 0.09 && z < pz - 0.2 && y < py + 0.12) {
      const i = tail.reduce(
        (best, q, k) =>
          Math.hypot(q[1] - y, q[2] - z) < Math.hypot(tail[best][1] - y, tail[best][2] - z)
            ? k
            : best,
        0,
      );
      const [a, c] = [tail[Math.max(0, i - 1)], tail[Math.min(tail.length - 1, i + 1)]];
      const t = i / (tail.length - 1);
      return {
        keep: 1,
        long: 0.12 + 0.08 * Math.sin(Math.PI * clamp01(0.15 + 0.8 * t)),
        wide: 0.05,
        lie: [c[0] - a[0], c[1] - a[1], c[2] - a[2]],
        lift: 0.3,
        hang: 0.1,
        strip: t > 0.8 ? BLACK : strip,
        // Every other one is there from afar: the bush is the tail's outline.
        stays: noise(x * 71, y * 71, z * 71, 80) > 0.5,
      };
    }
    if (lx > reach + 0.04 && (y > sy - 0.17 || lx > reach + 0.14)) {
      const t = (lx - reach) / (end - reach);
      // Over the back of the hand too, but for the fingers.
      if (t > (n[1] > 0.35 ? 1.13 : 1) || n[1] < -0.85) return null;
      const elbow = Math.exp(-(((t - 0.6) / 0.14) ** 2));
      const behind = smooth(0.0, -0.6, n[2]);
      const upper = smooth(0.4, 0.0, t);
      // Pressed down where a shield lies on the left forearm, and none right under its boards.
      const strap = x > 0 ? smooth(0.42, 0.58, t) * smooth(-0.3, 0.1, n[1]) : 0;
      if (strap > 0.9) return null;
      return {
        keep: 0.55 + 0.45 * Math.max(behind, upper),
        long: mix(0.085 + 0.075 * upper + 0.06 * behind * (0.4 + elbow), 0.05, strap),
        wide: 0.03,
        short: true,
        lie: [side, 0, -0.3],
        lift: far(mix(0.06 + 0.08 * upper, 0.01, strap)),
        flat: strap,
        hang: 0,
        strip,
      };
    }
    if (y < 0.17) {
      // Over the instep and the heel, down to the toes and the ground.
      if (y < 0.055 || n[1] < -0.2 || z > ball - 0.01) return null;
      return {
        keep: 0.8,
        long: 0.07,
        wide: 0.03,
        short: true,
        lie: [0.2 * n[0], -0.7, 0.8 * n[2]],
        lift: 0.08,
        strip,
      };
    }
    if (y < py - 0.1) {
      const back = smooth(0.1, -0.6, n[2]);
      const thigh = smooth(0.5, 0.85, y);
      // A feather behind the heel, as over a hock.
      const hock = back * smooth(0.42, 0.26, y);
      return {
        keep: 0.6 + 0.4 * Math.max(back, thigh),
        long: 0.08 + 0.05 * thigh + 0.04 * back + 0.02 * hock,
        wide: 0.031,
        short: true,
        lie: [0, -1, -0.2 - 0.3 * hock],
        lift: 0.05 + 0.08 * hock,
        strip,
      };
    }
    const back = smooth(0.1, -0.5, n[2]);
    const high = smooth(ny - 0.46, ny - 0.12, y);
    const breast = smooth(0.2, 0.7, n[2]) * smooth(ny - 0.55, ny - 0.25, y);
    const waist = Math.exp(-(((y - py - 0.17) / 0.14) ** 2));
    return {
      keep: clamp01(0.65 + 0.35 * Math.max(back, high)),
      long:
        (0.12 + 0.09 * high + 0.035 * breast + 0.03 * back * high - 0.025 * waist) *
        // The arm hangs down, and what lies on the shoulder then points out over it.
        (level < 2 ? 1 : 1 - 0.4 * high * smooth(0.12, 0.2, lx)),
      wide: 0.036 + 0.01 * high,
      lie: [0.35 * side * high, -1, -0.15 * back + 0.1 * breast],
      lift: far(0.06 + 0.16 * high * Math.max(back, 0.4)),
      strip,
    };
  });
  return layCards(s, forms, locks, COAT[level], LOCK_PATCH, 'wolf/coat', seen);
}

/** From the nose back over the face, down where it comes to the throat. */
const lieOf =
  (m: Pick<HeadMarks, 'nose' | 'head'>) =>
  (p: V3): V3 => {
    const d = [0, 1, 2].map((k) => p[k] - m.nose[k]);
    const l = Math.hypot(...d) || 1;
    const down = m.head[1] - p[1];
    const fall = Math.max(
      0.8 * smooth(m.head[2] + 0.06, m.head[2] - 0.16, p[2]) * smooth(-0.15, 0.08, down),
      1.8 * smooth(0.11, 0.2, down),
    );
    return [d[0] / l, d[1] / l - 1.2 * fall, d[2] / l];
  };

/** Where the face and the neck are pale (cheeks, jaw, throat) and where dark (crown and nape), 0 to 1. */
function maskOf(m: HeadMarks) {
  const [, hy, hz] = m.head;
  return ([x, y, z]: V3, n: V3) => {
    const rag = 0.03 * (noise(x * 30, y * 30, z * 12, 79) - 0.5);
    // Under a line from the nose past the eye to the ear's root, and no farther back than that.
    const top = m.eye[1] + 0.012 - 0.16 * smooth(hz + 0.08, hz + 0.4, z);
    const side = smooth(-0.35, 0, n[2] + 4 * rag);
    const cheek =
      smooth(top + 0.012, top - 0.03, y + rag) * Math.max(side, smooth(hz, hz + 0.05, z));
    const throat = smooth(hy - 0.13, hy - 0.18, y) * smooth(-0.35, 0.1, n[2]);
    const pale = Math.max(cheek, throat);
    const crown = smooth(hy, hy + 0.06, y) * smooth(hz + 0.12, hz, z + rag);
    return { pale, dark: (1 - pale) * Math.max(crown, smooth(0, -0.5, n[2])) };
  };
}

/** The ruff that stands out from the cheeks, and the mane from between the ears down the neck. */
function ruff(
  s: Stand,
  b: BeastBody,
  head: readonly Form[],
  pattern: Pattern,
  skull: MeshData,
  level: number,
  seen: Drawn | undefined,
) {
  const join = joinOf(b);
  const forms = [...b.forms, ...head].filter((f) => !FACE.has(f.name));
  const m = wolfMarks(s);
  const mask = maskOf(m);
  const [, hy, hz] = m.head;
  const lie = lieOf(m);
  const locks = sow(skull, 0.036, 'wolf/ruff', (p, n) => {
    const lx = Math.abs(p[0]);
    const side = Math.sign(p[0]) || 1;
    // Nothing on the ears nor right before them, and the crown's own paint is hair enough.
    if (Math.hypot(lx - m.ear[0] - 0.02, (p[1] - m.ear[1] - 0.09) / 1.8, p[2] - m.ear[2]) < 0.085)
      return null;
    if (p[1] > hy + 0.07) return null;
    // Under the jaw one would stand out before the throat.
    if (p[2] > hz - 0.02 && n[1] < -0.5) return null;
    // The jaw and the muzzle stay short.
    if (p[2] > hz + 0.075 && p[1] > hy - 0.17) return null;
    const nape = smooth(0.0, -0.5, n[2]) * smooth(hz + 0.02, hz - 0.06, p[2]);
    const cheek =
      smooth(0.25, 0.7, Math.abs(n[0])) *
      smooth(hy + 0.06, hy - 0.02, p[1]) *
      smooth(hz + 0.075, hz + 0.01, p[2]);
    const throat = smooth(hy - 0.12, hy - 0.2, p[1]);
    const most = Math.max(nape, cheek, throat);
    if (most < 0.12) return null;
    const { pale, dark } = mask(p, n);
    // Down to the cut more and more of them are the body's.
    const [toss, much] = [81, 82].map((seed) => noise(p[0] * 67, p[1] * 67, p[2] * 67, seed));
    const ours = join(p) > 0.5 + 0.9 * (toss - 0.5);
    const way = lie(p);
    // The lowest row ends raggedly from afar too, and not as a hem.
    const rag = level < 2 ? 1 : 1 + 1.2 * join(p) * (much - 0.5);
    return {
      keep: 0.55 + 0.45 * most,
      long: rag * (0.08 + 0.1 * Math.max(cheek, 0.8 * throat) + 0.11 * nape),
      wide: 0.03 + 0.014 * most,
      lie: [way[0] + 1.3 * side * cheek, way[1] - 0.25 * cheek, way[2] - 0.2 * cheek],
      lift: 0.1 + 0.4 * Math.max(cheek, 0.6 * nape),
      hang: 0.25,
      strip: ours ? stripFor(pattern(p, n), p) : pale > 0.5 ? PALE : dark > 0.5 ? DARK : undefined,
    };
  });
  return layCards(s, forms, locks, COAT[level], LOCK_PATCH, 'wolf/ruff', seen);
}

/** Long fangs near the end of the muzzle, small teeth between them and along the sides; from between the lips. */
function teeth(s: Stand, level: number): Tooth[] {
  const line = lipLine(s);
  const out: Tooth[] = [];
  // The lower jaw is narrower than the lips.
  const within = 0.55;
  for (const x of [1, -1]) {
    const [u, l] = [line(0.45 * x), line(0.36 * x)];
    out.push({
      at: [u[0] * 0.96, u[1], u[2]],
      way: -1,
      long: 0.035,
      thick: 0.0062,
      back: 0.006,
    });
    out.push({
      at: [l[0] * within, l[1], l[2]],
      way: 1,
      long: 0.027,
      thick: 0.0056,
      back: 0.004,
    });
    if (level === 2) continue;
    for (const t of [0.53, 0.6, 0.67, 0.74]) {
      const p = line(t * x);
      out.push({ at: [p[0] * 0.97, p[1], p[2]], way: -1, long: 0.015, thick: 0.0052 });
    }
    for (const t of [0.05, 0.13]) {
      const p = line(t * x);
      out.push({ at: [p[0], p[1], p[2] - 0.006], way: -1, long: 0.011, thick: 0.0036 });
    }
  }
  return out;
}

/**
 * A mask: dark down the bridge and over the crown, pale cheeks, lips, throat and a spot over each
 * eye, a dark line from the eye's corner back, dark backs to the ears; nose, lips and lids bare.
 */
function paintOf(s: Stand, join: (p: V3) => number): HeadPaint {
  const m = wolfMarks(s);
  const [, hy, hz] = m.head;
  const mask = maskOf(m);
  const line = lipLine(s);
  const lips = Array.from({ length: 31 }, (_, i) => line((i / 15 - 1) * 0.96));
  return ([x, y, z], n, share, fur) => {
    const lx = Math.abs(x);
    const side = Math.sign(x) || 1;
    let { tone, b, height } = fur;
    const rag = 0.03 * (noise(x * 30, y * 30, z * 12, 79) - 0.5);
    const face = smooth(hz - 0.03, hz + 0.06, z) * smooth(hy - 0.22, hy - 0.16, y);
    // Short and smooth toward the nose.
    const snout = smooth(hz + 0.08, hz + 0.18, z) * face;
    tone = mix(tone, 0.45 + 0.75 * (tone - 0.43), snout);
    height *= 1 - 0.45 * snout;

    // ---- Pale and dark, and a dark bridge ----
    const { pale, dark } = mask([x, y, z], n);
    const bridge = snout * smooth(0.034, 0.016, lx + rag) * smooth(0.25, 0.7, n[1]);
    tone -= 0.06 * bridge + 0.13 * dark;
    // Light hairs through the dark, so that it is fur and no cap.
    let g = Math.max(0.72 * pale, 0.2 * dark * smooth(0.45, 0.6, fur.tone));
    tone += 0.02 * pale;
    // A spot over each eye.
    const spot =
      smooth(0.026, 0.01, Math.hypot(lx - m.eye[0] + 0.01, (y - m.eye[1] - 0.04) * 1.25)) *
      smooth(hz + 0.02, hz + 0.07, z);
    g = Math.max(g, 0.75 * spot);
    tone += 0.06 * spot;
    // From the eye's outer corner back and up, and from the inner one down the muzzle.
    const eye = Math.hypot(lx - m.eye[0], (y - m.eye[1]) * 1.25, (z - m.eye[2]) * 0.6);
    const out = lx - m.eye[0];
    const streak =
      smooth(0.013, 0.004, Math.abs(y - m.eye[1] - 0.45 * out)) *
      smooth(0.0, 0.012, out) *
      smooth(0.06, 0.03, out);
    const shade = Math.max(0.8 * smooth(0.04, 0.02, eye), 0.7 * streak);
    tone = mix(tone, 0.26, shade);
    g *= 1 - shade;

    // ---- Ears: pale down in the cup, dark at the back, the rim and the tip ----
    const ear = clamp01(share('ear') + share('earCup'));
    if (ear > 0.02) {
      const [, up, look] = earAxes(side);
      const high = dot([x - side * m.ear[0], y - m.ear[1], z - m.ear[2]], up);
      const into = smooth(0.1, 0.55, dot(n, look));
      const cup = into * smooth(0.0, 0.03, high) * smooth(0.17, 0.11, high);
      const hair = fur.tone - 0.43;
      tone = mix(tone, mix(0.29, 0.44, cup) + 0.25 * hair, ear);
      height *= 1 - ear;
      g = mix(g, 0.5 * cup, ear);
    }

    // ---- What is bare ----
    const away = Math.min(...lips.map((q) => Math.hypot(x - q[0], y - q[1], z - q[2])));
    const lip = smooth(0.0235, 0.0165, away);
    const inside = smooth(0.0165, 0.011, away);
    const nose = smooth(
      1.32,
      1.16,
      Math.hypot(x / 0.032, (y - m.nose[1]) / 0.027, (z - m.nose[2]) / 0.026),
    );
    const rim = smooth(0.0275, 0.022, eye);
    const bare = Math.max(lip, nose, rim);
    tone = mix(tone, 0.42 + 0.12 * smooth(0, 0.8, n[1]) * nose, bare);
    tone = mix(tone, 0.3, inside);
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
