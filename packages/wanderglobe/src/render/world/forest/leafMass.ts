/**
 * Crowns given as masses (WP-2.294): a settlement may say where its leaves are, as ellipsoids, without
 * a tree of the trees' file: a living temple's, a guardian tree's. Each mass becomes leaf cards as the
 * grown trees have (`tools/treeKit/grow/crown.py`), in the same arrays (`TreeMesh`), so the same
 * material draws them (`settlementTrees.ts`).
 *
 * - **Near, middle and far** are laid out from the same draw, with fewer and larger cards each; the far
 *   form is what stands for an impostor, for no two such crowns are alike.
 * - **Nothing leaves its mass.** A card turns toward the eye about its middle, so its middle and its
 *   half width together stay within `LEAF_MASS.reach` of the radius: an open middle stays open.
 * - **Light** is the mass's: normals point out of the ellipsoid, and each corner knows how much sky
 *   the other masses leave it.
 *
 * Without three.js, for the tests.
 */
import { rng } from '../../../core/rng';
import type { Rng } from '../../../core/rng';
import { MASS_UNDER } from '../../../world/placement/crowns';
import type { LeafKind, LeafMass } from '../../../world/placement/crowns';
import { CARD_REACH } from '../../common/models/treeKit';
import type { TreeMesh } from '../../common/models/treeKit';
import { LEAF_GRID } from '../../../workers/leafKit';

type P3 = [number, number, number];

export const LEAF_MASS = {
  /** A card's middle and half width together, as a share of its mass's radius. */
  reach: 1.12,
  /** The side (m) of a card on a mass of 2 m, by kind, and the largest. */
  side: { leafy: 1.95, needle: 1.7, birch: 1.85 } as Readonly<Record<LeafKind, number>>,
  widest: 3.3,
  /** By form: how deep in the mass the cards' middles lie, their size, and the share of its skin they cover. */
  forms: [
    { deep: [0.5, 0.68], size: 1, cover: 0.95 },
    { deep: [0.4, 0.52], size: 1.35, cover: 0.9 },
    { deep: [0.2, 0.3], size: 2.2, cover: 0.85 },
  ] as const,
  /** Masses this near each other (m, rim to rim) make one crown, drawn together. */
  together: 14,
  /** How dense the leaves are to light, per meter. */
  dense: 0.42,
} as const;

/** The leaves' tiles in the atlas (`leafKit.ts`). */
const TILES: Readonly<Record<LeafKind, readonly number[]>> = {
  leafy: [2, 3],
  needle: [6],
  birch: [4, 5],
};
const CORNERS = [
  [-1, -1, -0.4],
  [1, -1, 0.4],
  [1, 1, 1],
  [-1, 1, -1],
] as const;

const unit = (v: P3): P3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: P3, b: P3): P3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** Masses near each other, kind by kind: what is drawn as one crown. */
export function crownsOf(masses: readonly LeafMass[]): LeafMass[][] {
  const left = new Set(masses);
  const out: LeafMass[][] = [];
  for (const first of masses) {
    if (!left.delete(first)) continue;
    const crown = [first];
    for (let k = 0; k < crown.length; k++) {
      const a = crown[k]!;
      for (const b of left) {
        if (b.kind !== a.kind) continue;
        const gap = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) - a.radius - b.radius;
        if (gap > LEAF_MASS.together) continue;
        left.delete(b);
        crown.push(b);
      }
    }
    out.push(crown);
  }
  return out;
}

/** Where a crown stands: its middle along the ground, the height of its lowest leaves, its reach (m). */
export function footOf(crown: readonly LeafMass[]): {
  x: number;
  y: number;
  z: number;
  reach: number;
} {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const m of crown)
    [m.x, m.y, m.z].forEach((v, i) => {
      const r = i === 2 ? m.half : m.radius;
      lo[i] = Math.min(lo[i]!, v - r);
      hi[i] = Math.max(hi[i]!, v + r);
    });
  return {
    x: (lo[0]! + hi[0]!) / 2,
    y: (lo[1]! + hi[1]!) / 2,
    z: lo[2]!,
    reach: Math.hypot(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!) / 2,
  };
}

/** A mass in the drawn tree's own frame, y up. */
interface Lump {
  c: P3;
  r: number;
  up: number;
  down: number;
}

/** Directions to ask for the sky in, and each one's share of its light. */
const SKY = Array.from({ length: 20 }, (_, i) => {
  const y = 1 - (2 * (i + 0.5)) / 20;
  const s = Math.sqrt(1 - y * y);
  const a = Math.PI * (1 + Math.sqrt(5)) * i;
  const way: P3 = [s * Math.cos(a), y, s * Math.sin(a)];
  return { way, glow: y > 0 ? 0.55 + 0.45 * y : 0.28 * (1 + y) };
});

/** The share of the sky a point of the crown sees past its leaves. */
function skyAt(lumps: readonly Lump[], p: P3, n: P3): number {
  let sum = 0;
  let of = 0;
  for (const { way, glow } of SKY) {
    const w = glow * Math.max(0, n[0] * way[0] + n[1] * way[1] + n[2] * way[2] + 0.25);
    if (w === 0) continue;
    let leaves = 0;
    for (const m of lumps) {
      const k = [m.r * 0.85, (m.up + m.down) * 0.425, m.r * 0.85] as const;
      const o = [
        (p[0] - m.c[0]) / k[0],
        (p[1] - m.c[1] - (m.up - m.down) / 2) / k[1],
        (p[2] - m.c[2]) / k[2],
      ] as const;
      const d = [way[0] / k[0], way[1] / k[1], way[2] / k[2]] as const;
      const a = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
      const b = o[0] * d[0] + o[1] * d[1] + o[2] * d[2];
      const disc = b * b - a * (o[0] * o[0] + o[1] * o[1] + o[2] * o[2] - 1);
      if (disc <= 0) continue;
      const root = Math.sqrt(disc);
      leaves += Math.max(0, Math.min((root - b) / a, 9) - Math.max((-b - root) / a, 0));
    }
    sum += w * Math.exp(-LEAF_MASS.dense * leaves);
    of += w;
  }
  return of ? sum / of : 1;
}

/**
 * A crown's cards in the frame of a tree that stands at `foot` turned by `turn` (rad): form 0 near, 1
 * middle, 2 far. Its masses are of one kind.
 */
export function massForm(
  crown: readonly LeafMass[],
  foot: Readonly<{ x: number; y: number; z: number }>,
  turn: number,
  form: 0 | 1 | 2,
): TreeMesh {
  const { kind } = crown[0]!;
  const [ct, st] = [Math.cos(turn), Math.sin(turn)];
  const lumps = crown.map((m): Lump => {
    const [dx, dy] = [m.x - foot.x, m.y - foot.y];
    return {
      c: [dx * ct + dy * st, m.z - foot.z, dy * ct - dx * st],
      r: m.radius,
      up: m.half,
      down: m.half * MASS_UNDER[kind],
    };
  });
  const top = Math.max(...lumps.map((m) => m.c[1] + m.up));
  const look = LEAF_MASS.forms[form];
  const tiles = TILES[kind];
  const rows = {
    position: [] as number[],
    normal: [] as number[],
    color: [] as number[],
    uv: [] as number[],
    card: [] as number[],
    offset: [] as number[],
    wind: [] as number[],
  };
  const byte = (v: number) => Math.round(255 * Math.min(1, Math.max(0, v)));
  const put = (r: Rng, m: Lump, d: P3, side: number, deep: number): void => {
    const tall = d[1] < 0 ? m.down : m.up;
    const mid: P3 = [
      m.c[0] + d[0] * m.r * deep,
      m.c[1] + d[1] * tall * deep,
      m.c[2] + d[2] * m.r * deep,
    ];
    // Deep in another mass nobody sees it.
    for (const o of lumps) {
      if (o === m) continue;
      const v = (mid[1] - o.c[1]) / (mid[1] < o.c[1] ? o.down : o.up);
      const [u, w] = [(mid[0] - o.c[0]) / o.r, (mid[2] - o.c[2]) / o.r];
      if (u * u + v * v + w * w < 0.36) return;
    }
    const ease = () => 0.42 * (r.nextFloat() + r.nextFloat() - 1) * 1.7;
    const n = unit([
      d[0] / m.r + ease() / m.r,
      d[1] / tall + ease() / tall,
      d[2] / m.r + ease() / m.r,
    ]);
    const any = unit([r.nextFloat() - 0.5, r.nextFloat() - 0.5, r.nextFloat() - 0.5]);
    // A birch's twigs hang; other leaves lie any way in the card.
    const t = unit(kind === 'birch' ? cross([0, 1, 0], n) : cross(n, any));
    const b = cross(n, t);
    const tile = tiles[Math.min(tiles.length - 1, Math.floor(r.nextFloat() * tiles.length))]!;
    const [hue, value, own] = [r.nextFloat() * 2 - 1, r.nextFloat() * 2 - 1, r.nextFloat()];
    // Neighbors match: a slow drift through the crown, and a little of a card's own.
    const drift =
      Math.sin(0.55 * mid[0] + 0.38 * mid[1] - 0.31 * mid[2] + 0.6) +
      Math.sin(-0.29 * mid[0] + 0.33 * mid[1] + 0.61 * mid[2] + 2.1);
    const tint = byte(0.5 + 0.5 * Math.min(1, Math.max(-1, 0.27 * drift + 0.2 * hue)));
    for (const [u, v, w] of CORNERS) {
      const arm = [0, 1, 2].map((c) => (side / 2) * (t[c]! * u + b[c]! * v)) as P3;
      const at = [mid[0] + arm[0], mid[1] + arm[1], mid[2] + arm[2]] as P3;
      const way: P3 = [
        (at[0] - m.c[0]) / m.r,
        (at[1] - m.c[1] + 0.2 * m.up) / tall,
        (at[2] - m.c[2]) / m.r,
      ];
      const nrm = unit(way);
      const ramp = 0.4 + 0.36 * Math.min(1, Math.max(-1, way[1])) + 0.05 * value;
      rows.position.push(...at);
      rows.normal.push(...nrm.map((x) => Math.round(127 * x)), 0);
      rows.color.push(
        byte(ramp),
        byte(skyAt(lumps, at, nrm)),
        tint,
        byte(kind === 'needle' ? 0.3 : 0.6),
      );
      rows.uv.push(
        ((tile % LEAF_GRID) + (u + 1) / 2) / LEAF_GRID,
        (Math.floor(tile / LEAF_GRID) + (v + 1) / 2) / LEAF_GRID,
      );
      rows.card.push(...n.map((x) => Math.round(127 * x)), Math.round(127 * w));
      rows.offset.push(...arm.map((x) => Math.round((127 * x) / CARD_REACH)), 127);
      rows.wind.push(
        byte(Math.pow(Math.max(0, mid[1] / top), 1.6)),
        byte(0.7),
        byte(0.6 + 0.4 * own),
        byte(own),
      );
    }
  };
  lumps.forEach((m, k) => {
    const r = rng(crown[k]!.seed, 'leaf mass').fork(String(form));
    const around = rng(crown[k]!.seed, 'leaf mass turn').nextFloat() * 2 * Math.PI;
    const most = 2 * (LEAF_MASS.reach - look.deep[1]) * m.r;
    const side = Math.min(
      LEAF_MASS.side[kind] * Math.sqrt(m.r / 2) * look.size,
      most,
      LEAF_MASS.widest,
    );
    const skin = 4 * Math.PI * m.r * (m.r + m.up + m.down) * (1 / 3);
    const n = Math.max(form === 2 ? 3 : 5, Math.round((look.cover * skin) / (side * side)));
    for (let i = 0; i < n; i++) {
      const y = 1 - (2 * (i + 0.5)) / n;
      const s = Math.sqrt(1 - y * y);
      const a = Math.PI * (1 + Math.sqrt(5)) * i + around;
      const off = () => 0.28 * (r.nextFloat() - 0.5);
      const d = unit([s * Math.cos(a) + off(), y + off(), s * Math.sin(a) + off()]);
      put(r, m, d, side * r.range(0.84, 1), r.range(look.deep[0], look.deep[1]));
    }
  });
  const count = rows.position.length / 3;
  const index = new Uint32Array((count / 4) * 6);
  for (let q = 0; q < count / 4; q++)
    [0, 1, 2, 0, 2, 3].forEach((c, i) => (index[q * 6 + i] = q * 4 + c));
  return {
    position: Float32Array.from(rows.position),
    normal: Int8Array.from(rows.normal),
    color: Uint8Array.from(rows.color),
    uv: Float32Array.from(rows.uv),
    card: Int8Array.from(rows.card),
    offset: Int8Array.from(rows.offset),
    wind: Uint8Array.from(rows.wind),
    index,
  };
}
