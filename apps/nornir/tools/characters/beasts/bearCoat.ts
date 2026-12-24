/** What grows on the bear (P-056): its coat, the ruff and cheeks, its teeth and eyes, and its paint. */
import { mergeMeshes } from '../skinMesh';
import type { MeshData } from '../skinMesh';
import { clamp01, mix, smooth } from '../troll/sdf';
import type { Form } from '../troll/sdf';
import type { Stand } from '../troll/stand';
import { Growth, unit } from '../troll/strand';
import { cross } from '../vec';
import type { V3 } from '../vec';
import { bearForms, bearMarks, lipLine } from './bear';
import type { BeastBody } from './body';
import { sow } from './coat';
import type { HeadPaint } from './hide';
import { layCards } from './locks';
import type { Card, CardLevel } from './locks';
import { EYE_PATCH, LOCK_PATCH, TOOTH_PATCH } from './make';
import type { BeastHead } from './make';

export function bearHead(s: Stand, body: BeastBody): BeastHead {
  const m = bearMarks(s);
  const forms = bearForms(s);
  const [, hy, hz] = m.head;
  return {
    shape: 'bear',
    forms,
    snout: new Set(['muzzle', 'jaw', 'nose']),
    at: m.head,
    paint: paintOf(s),
    care: (p) => {
      const face = smooth(hz + 0.02, hz + 0.12, p[2]);
      const ear = p[1] > hy + 0.12 ? 1 : 0;
      return 1 + 1.6 * Math.max(face, ear);
    },
    lie: lieOf(m),
    grown: (skin, skull, level) => ({
      body: coat(s, body, forms, skin, level),
      head: mergeMeshes([ruff(s, body, forms, skull, level), teeth(s, forms, level)]),
    }),
    eyes: (level) => eyes(s, level),
  };
}

const COAT: readonly CardLevel[] = [
  { rings: 4, keep: 1, wide: 1, long: 1 },
  { rings: 3, keep: 0.45, wide: 1.6, long: 1.15 },
  { rings: 2, keep: 0.17, wide: 2.5, long: 1.35 },
];
/** Forms that a tuft lies over; the small ones of the face it would only stumble on. */
const FACE = new Set(['mouth', 'nostril', 'earCup', 'socket', 'lid', 'sole']);

/** Shaggy at the shoulders, the back, the forearms, the flanks and the thighs; short on the belly. */
function coat(s: Stand, b: BeastBody, head: readonly Form[], skin: MeshData, level: number) {
  const forms = [...b.forms, ...head].filter((f) => !FACE.has(f.name));
  const [, py] = b.hip;
  const [, ny] = b.neck;
  const [reach, end] = [b.shoulder[0], b.wrist[0]];
  const sy = b.shoulder[1];
  const locks = sow(skin, 0.05, 'bear/coat', (p, n) => {
    const [x, y] = p;
    const lx = Math.abs(x);
    const side = Math.sign(x) || 1;
    // The flank is as far out as the shoulder, under it.
    if (lx > reach + 0.05 && (y > sy - 0.2 || lx > reach + 0.16)) {
      // The arm hangs down: what is its underside in the stand is its inner side then.
      const t = (lx - reach) / (end - reach);
      if (t > 1.0 || n[1] < -0.75) return null;
      const elbow = Math.exp(-(((t - 0.62) / 0.22) ** 2));
      const behind = smooth(0.1, -0.6, n[2]);
      return {
        keep: 0.6 + 0.4 * Math.max(elbow, behind, smooth(0.35, 0, t)),
        long: 0.16 + 0.08 * elbow + 0.04 * behind - 0.05 * smooth(0.75, 1, t),
        wide: 0.038,
        short: true,
        lie: [side, 0, -0.35],
        lift: 0.12,
        hang: 0,
      };
    }
    if (y < 0.2) return null;
    if (y < py - 0.12) {
      const back = smooth(0.2, -0.6, n[2]);
      const outer = n[0] * side > 0 ? smooth(0.35, 0.8, Math.abs(n[0])) : 0;
      return {
        keep: 0.75 + 0.25 * Math.max(back, outer),
        long: 0.15 + 0.05 * smooth(0.2, 0.4, y),
        wide: 0.038,
        short: true,
        lie: [0, -1, -0.15],
        lift: 0.08,
      };
    }
    const flank = smooth(0.25, 0.75, Math.abs(n[0]));
    const back = smooth(0.1, -0.5, n[2]);
    const high = smooth(ny - 0.42, ny - 0.1, y);
    const belly = (1 - flank) * (1 - back);
    return {
      keep: clamp01(0.55 + 0.4 * flank + 0.4 * back + 0.4 * high),
      long: 0.17 + 0.05 * flank + 0.06 * high * (1 - 0.4 * belly) + 0.03 * back,
      wide: 0.044 + 0.008 * high,
      lie: [0.25 * side * high, -1, -0.12 * (1 - belly)],
      lift: 0.08 + 0.06 * high,
    };
  });
  return layCards(s, forms, locks, COAT[level], LOCK_PATCH, 'bear/coat');
}

/** From the nose back over the face, and down where it comes to the cheeks and the neck. */
const lieOf =
  (m: { nose: V3; head: V3 }) =>
  (p: V3): V3 => {
    const d = [0, 1, 2].map((k) => p[k] - m.nose[k]);
    const l = Math.hypot(...d) || 1;
    const down = m.head[1] - p[1];
    const fall = Math.max(
      smooth(m.head[2] + 0.1, m.head[2] - 0.16, p[2]) * smooth(-0.2, 0.05, down),
      2 * smooth(0.13, 0.22, down),
    );
    return [d[0] / l, d[1] / l - 1.3 * fall, d[2] / l];
  };

/** The ruff of the cheeks and the neck, a crown between the ears, and the stub of a tail. */
function ruff(s: Stand, b: BeastBody, head: readonly Form[], skull: MeshData, level: number) {
  const forms = [...b.forms, ...head].filter((f) => !FACE.has(f.name));
  const m = bearMarks(s);
  const [, hy, hz] = m.head;
  const lie = lieOf(m);
  const rand = (i: number) => {
    const v = Math.sin(i * 12.9898) * 43758.5453;
    return v - Math.floor(v);
  };
  const locks: Card[] = sow(skull, 0.036, 'bear/ruff', (p) => {
    const lx = Math.abs(p[0]);
    // How far behind the face, whose fur is short: the cheeks stand out, the crown lies flat.
    const top = smooth(hy - 0.02, hy + 0.1, p[1]);
    // And the throat has as much, or the chest would start in a ring.
    // The jaw over it stays short.
    const under = smooth(hz + 0.17, hz + 0.09, p[2]) * smooth(hy - 0.15, hy - 0.23, p[1]);
    const throat = 0.75 * Math.max(under, smooth(hy - 0.21, hy - 0.25, p[1]));
    const behind = Math.max(smooth(hz + 0.1 - 0.13 * top, hz - 0.12 - 0.06 * top, p[2]), throat);
    // The crown's own paint is hair enough: tufts there stand up like a comb.
    if (behind <= 0 || top > 0.8) return null;
    if (Math.hypot(lx - m.ear[0], p[1] - m.ear[1], p[2] - m.ear[2]) < 0.095) return null;
    return {
      keep: 0.5 + 0.5 * behind,
      long: 0.09 + 0.115 * behind - 0.05 * top,
      wide: 0.028 + 0.018 * behind,
      short: top > 0.3,
      lie: lie(p),
      lift: mix(0.2 + 0.1 * behind, 0, top),
      flat: top,
      hang: mix(0.35, 0.5, top),
    };
  });
  const put = (from: V3, to: V3, lock: Omit<Card, 'root'>) => {
    // From the middle out to the skin along a ray.
    const d = unit(to);
    let [lo, hi] = [0, 0.6];
    const inside = (t: number) =>
      forms.some(
        (f) => f.join >= 0 && f.at(from[0] + t * d[0], from[1] + t * d[1], from[2] + t * d[2]) < 0,
      );
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2;
      if (inside(mid)) lo = mid;
      else hi = mid;
    }
    locks.push({
      ...lock,
      root: [0, 1, 2].map((k) => from[k] + (lo - 0.014) * d[k]) as unknown as V3,
    });
  };
  let k = 0;
  // ---- The tail, a tuft and no more ----
  const [, py, pz] = b.hip;
  for (let i = 0; i < 12; i++) {
    const a = i * 2.4;
    const r = 0.35 * Math.sqrt((i + 0.5) / 12);
    put([0, py + 0.1, pz], [r * Math.cos(a), r * Math.sin(a) * 0.8, -1], {
      start: [0.7 * r * Math.cos(a), -0.15 + r * Math.sin(a), -0.75],
      fall: [0, -0.9, 0.1],
      length: 0.13 + 0.04 * rand(k++),
      wide: 0.04,
      off: 0.015 + 0.03 * rand(k++),
      short: false,
      roll: rand(k++) - 0.5,
    });
  }
  return layCards(s, forms, locks, COAT[level], LOCK_PATCH, 'bear/ruff');
}

/** Two pairs of fangs and the small teeth between them. */
function teeth(s: Stand, head: readonly Form[], level: number): MeshData {
  const g = new Growth(
    s,
    head.filter((f) => f.name === 'head'),
  );
  const line = lipLine(s);
  const cone = (at: V3, down: number, long: number, thick: number, back = 0) => {
    const n = level === 0 && long > 0.02 ? 3 : 2;
    g.tube(
      Array.from({ length: n }, (_, i) => {
        const t = i / (n - 1);
        const r = t === 1 ? 0 : thick * (1 - 0.35 * t);
        return {
          at: [at[0], at[1] + down * (long * t - 0.006), at[2] - back * t * t] as V3,
          wide: r,
          thick: r,
        };
      }),
      [0, 0, 1],
      level === 0 ? 5 : 3,
      TOOTH_PATCH,
    );
  };
  for (const x of [1, -1]) {
    const upper = line(0.36 * x);
    cone([upper[0] * 0.97, upper[1] + 0.012, upper[2] + 0.002], -1, 0.036, 0.0075, 0.004);
    const lower = line(0.27 * x);
    cone([lower[0] * 0.92, lower[1] - 0.012, lower[2] - 0.002], 1, 0.031, 0.0068, 0.003);
    if (level === 2) continue;
    for (const t of [0.48, 0.57, 0.66]) {
      const p = line(t * x);
      cone([p[0] * 0.97, p[1] + 0.01, p[2]], -1, 0.0165, 0.006);
    }
    for (const t of [0.05, 0.14, 0.23]) {
      const p = line(t * x);
      cone([p[0], p[1] + 0.013, p[2] - 0.004], -1, 0.0115, 0.0044);
      if (t < 0.2) cone([p[0] * 0.9, p[1] - 0.013, p[2] - 0.006], 1, 0.009, 0.0038);
    }
  }
  return g.mesh();
}

/** The front of two balls, painted by the way they look. */
function eyes(s: Stand, level: number): MeshData {
  const m = bearMarks(s);
  const [rings, sides] = [
    [5, 14],
    [3, 8],
    [1, 5],
  ][level];
  const bone = s.rig.index('Head');
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (const x of [1, -1]) {
    const look = unit([0.34 * x, 0.02, 1]);
    const u = unit(cross([0, 1, 0], look));
    const v = cross(look, u);
    const first = position.length / 3;
    for (let i = 0; i <= rings; i++) {
      const a = (i / rings) * 1.5;
      for (let j = 0; j < (i === 0 ? 1 : sides); j++) {
        const b = (j / sides) * 2 * Math.PI;
        const [p, q, r] = [Math.sin(a) * Math.cos(b), Math.sin(a) * Math.sin(b), Math.cos(a)];
        const d = [0, 1, 2].map((k) => p * u[k] + q * v[k] + r * look[k]);
        const c = [x * m.eye[0], m.eye[1], m.eye[2]];
        position.push(...d.map((w, k) => c[k] + m.eyeRadius * w));
        normal.push(...d);
        const [mx, my] = [(EYE_PATCH[0] + EYE_PATCH[2]) / 2, (EYE_PATCH[1] + EYE_PATCH[3]) / 2];
        const e = (EYE_PATCH[2] - EYE_PATCH[0]) / 2;
        uv.push(mx + e * (a / 1.5) * Math.cos(b), my - e * (a / 1.5) * Math.sin(b));
      }
    }
    const at = (i: number, j: number) => first + (i === 0 ? 0 : 1 + (i - 1) * sides + (j % sides));
    for (let i = 0; i < rings; i++)
      for (let j = 0; j < sides; j++) {
        if (i > 0) index.push(at(i, j), at(i + 1, j), at(i, j + 1));
        index.push(at(i, j + 1), at(i + 1, j), at(i + 1, j + 1));
      }
  }
  const n = position.length / 3;
  return {
    position: Float32Array.from(position),
    normal: Float32Array.from(normal),
    uv: Float32Array.from(uv),
    joints: Uint8Array.from({ length: n * 4 }, (_, i) => (i % 4 === 0 ? bone : 0)),
    weights: Float32Array.from({ length: n * 4 }, (_, i) => (i % 4 === 0 ? 1 : 0)),
    index: Uint32Array.from(index),
  };
}

/** A pale muzzle and brows, black lips round the teeth, a black nose, dark rims to the eyes. */
function paintOf(s: Stand): HeadPaint {
  const m = bearMarks(s);
  const [, hy, hz] = m.head;
  const line = lipLine(s);
  const lips = Array.from({ length: 31 }, (_, i) => line((i / 15 - 1) * 0.92));
  return ([x, y, z], n, share, fur) => {
    const lx = Math.abs(x);
    let { tone, g, b, height } = fur;
    const muzzle = smooth(0.17, 0.11, Math.hypot(x, 0.9 * (y - hy + 0.06)));
    // The chest stands as far out, but it is no face.
    const front = smooth(hz + 0.1, hz + 0.21, z) * smooth(hy - 0.24, hy - 0.19, y);
    g = Math.max(g * 0.6, 0.92 * front * (0.3 + 0.7 * muzzle));
    // Short and smooth toward the nose.
    tone = mix(tone, 0.44 + 0.7 * (tone - 0.43), front);
    height *= 1 - 0.4 * front;
    // Darker down the bridge and round the eyes, lighter over them.
    const bridge = front * smooth(0.035, 0.0, lx) * smooth(0.2, 0.8, n[1]);
    tone -= 0.09 * bridge;
    const eye = Math.hypot(lx - m.eye[0], (y - m.eye[1]) * 1.2, (z - m.eye[2]) * 0.6);
    tone -= 0.16 * smooth(0.05, 0.022, eye);
    g = Math.max(
      g,
      0.4 * smooth(0.034, 0.012, Math.hypot(lx - 0.06, y - hy - 0.098)) * smooth(hz, hz + 0.08, z),
    );
    // The cup of an ear is pale down.
    const cup =
      share('ear') *
      smooth(0.45, 0.8, n[2]) *
      smooth(0.055, 0.03, Math.hypot(lx - m.ear[0], y - m.ear[1] - 0.012));
    tone = mix(tone, 0.4, cup);
    g = mix(g, 0.7, cup);

    // ---- What is bare ----
    const away = Math.min(...lips.map((q) => Math.hypot(x - q[0], y - q[1], z - q[2])));
    const lip = smooth(0.031, 0.021, away);
    const inside = smooth(0.02, 0.012, away);
    const nose = smooth(
      1.32,
      1.16,
      Math.hypot(x / 0.052, (y - m.nose[1]) / 0.038, (z - m.nose[2]) / 0.03),
    );
    const rim = smooth(0.034, 0.027, eye);
    const bare = Math.max(lip, nose, rim);
    tone = mix(tone, 0.42 + 0.1 * smooth(0, 0.8, n[1]) * nose, bare);
    tone = mix(tone, 0.3, inside);
    height *= 1 - bare;
    g = mix(g, 1, bare);
    b = mix(b, 1, bare);
    return { tone, g, b, height };
  };
}
