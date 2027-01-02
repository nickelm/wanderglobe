/**
 * The grown trees' file (P-078, WP-2.248) and their painted leaves, without a GPU: five kinds in four
 * shapes, the budgets, a trunk that carries every branch, no leaves in the air, two forms with one
 * outline, shapes that differ as their names say, an atlas that keeps its cover from level to level,
 * and the bytes the script wrote. The saplings and bushes of the same file: undergrowth.test.ts.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CARD_REACH, parseTrees, treeKitUrl } from '../src/render/common/models/treeKit';
import type { GrownTree, TreeAbout, TreeMesh } from '../src/render/common/models/treeKit';
import { leafAtlas, LEAF_CUT, LEAF_GRID, LEAF_SHEET } from '../src/workers/leafKit';
import { GROWN_KINDS } from '../src/render/world/forest/grownTree';
import { TREE_HEIGHT } from '../src/world/placement/trees';
import type { TreeKind } from '../src/world/placement/trees';

/**
 * The hash of `assets/kits/trees.glb`. A change of the grower changes it: build the file again with
 * tools/treeKit/build.py, look at the trees, and set the hash it prints.
 */
const SHA = '0825b85a4a3b06bca9cacaa82ccaaf4b262cb05b35bfbd02300e1490096ebc81';
/** Triangles: near (to 40 m) and middle (to 200 m, the class's budget in spec.ts). */
const BUDGET = [1500, 420] as const;

const bytes = readFileSync(fileURLToPath(treeKitUrl()));
const all = parseTrees(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
);
const trees = new Map([...all].filter(([, t]) => !t.about.plant));

type P = [number, number, number];
const at = (a: Float32Array, i: number): P => [a[i * 3]!, a[i * 3 + 1]!, a[i * 3 + 2]!];
const isCard = (m: TreeMesh, v: number) => m.offset[v * 4 + 3]! > 0;

/** The middles of a form's cards, and half their side. */
function cards(m: TreeMesh): { mid: P; half: number }[] {
  const out: { mid: P; half: number }[] = [];
  for (let i = 0; i < m.index.length; i += 6) {
    const v = m.index[i]!;
    if (!isCard(m, v)) {
      i -= 3;
      continue;
    }
    const arm = [0, 1, 2].map((k) => (m.offset[v * 4 + k]! / 127) * CARD_REACH);
    const p = at(m.position, v);
    out.push({
      mid: [p[0] - arm[0]!, p[1] - arm[1]!, p[2] - arm[2]!],
      half: Math.hypot(arm[0]!, arm[1]!, arm[2]!) / Math.SQRT2,
    });
  }
  return out;
}

/** The air between the leaves of two cards (m): they fill a disc of 0.8 of a card's half side. */
const apart = (a: { mid: P; half: number }, b: { mid: P; half: number }) =>
  Math.hypot(...a.mid.map((x, k) => x - b.mid[k]!)) - 0.8 * (a.half + b.half);

/** The wood's triangles as corner positions, grouped into pieces that share corners. */
function pieces(m: TreeMesh): P[][] {
  const ids = new Map<string, number>();
  const up: number[] = [];
  const find = (i: number): number => (up[i] === i ? i : (up[i] = find(up[i]!)));
  const corners: P[] = [];
  const tris: number[][] = [];
  for (let i = 0; i < m.index.length; i += 3) {
    const v = [0, 1, 2].map((k) => m.index[i + k]!);
    if (isCard(m, v[0]!)) continue;
    const t = v.map((q) => {
      const p = at(m.position, q);
      const key = p.map((x) => x.toFixed(3)).join();
      let id = ids.get(key);
      if (id === undefined) {
        ids.set(key, (id = up.length));
        up.push(id);
        corners.push(p);
      }
      return id;
    });
    up[find(t[1]!)] = find(t[0]!);
    up[find(t[2]!)] = find(t[0]!);
    tris.push(t);
  }
  const by = new Map<number, P[]>();
  for (const t of tris) {
    const list = by.get(find(t[0]!)) ?? [];
    by.set(find(t[0]!), list);
    list.push(...t.map((q) => corners[q]!));
  }
  return [...by.values()].sort((a, b) => b.length - a.length);
}

const CELL = 0.2;
const HALF = 14;
const N = (2 * HALF) / CELL;

/** A form's outline seen from the side at `turn`: wood as it is, a card as a round of leaves. */
function outline(m: TreeMesh, turn: number): Uint8Array {
  const out = new Uint8Array(N * N);
  const flat = (p: P): [number, number] => [
    (p[0] * Math.cos(turn) + p[2] * Math.sin(turn) + HALF) / CELL,
    (p[1] + 4) / CELL,
  ];
  const each = (
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    f: (x: number, y: number) => boolean,
  ) => {
    for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(N - 1, y1); y++)
      for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(N - 1, x1); x++)
        if (f(x + 0.5, y + 0.5)) out[y * N + x] = 1;
  };
  for (const c of cards(m)) {
    const [x, y] = flat(c.mid);
    const r = (c.half * 0.88) / CELL;
    each(x - r, x + r, y - r, y + r, (a, b) => (a - x) ** 2 + (b - y) ** 2 < r * r);
  }
  for (const list of pieces(m))
    for (let i = 0; i < list.length; i += 3) {
      const [a, b, c] = [flat(list[i]!), flat(list[i + 1]!), flat(list[i + 2]!)];
      const side = (p: number[], q: number[], x: number, y: number) =>
        (q[0]! - p[0]!) * (y - p[1]!) - (q[1]! - p[1]!) * (x - p[0]!);
      each(
        Math.min(a[0], b[0], c[0]),
        Math.max(a[0], b[0], c[0]),
        Math.min(a[1], b[1], c[1]),
        Math.max(a[1], b[1], c[1]),
        (x, y) => {
          const s = [side(a, b, x, y), side(b, c, x, y), side(c, a, x, y)];
          return s.every((v) => v >= 0) || s.every((v) => v <= 0);
        },
      );
    }
  return out;
}

function segmentDistance(p: P, list: P[]): number {
  let best = Infinity;
  for (let i = 0; i < list.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const a = list[i + k]!;
      const b = list[i + ((k + 1) % 3)]!;
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
      const l = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
      const s = (p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2];
      const t = Math.min(1, Math.max(0, s / (l || 1)));
      best = Math.min(best, Math.hypot(...[0, 1, 2].map((q) => p[q]! - a[q]! - d[q]! * t)));
    }
  return best;
}

/** Whether a point lies in a closed mesh: how often a level ray out of it crosses the skin. */
function inside(p: P, list: P[]): boolean {
  const d: P = [0.8123, 0.0417, 0.5817];
  let hits = 0;
  for (let i = 0; i < list.length; i += 3) {
    const [a, b, c] = [list[i]!, list[i + 1]!, list[i + 2]!];
    const e = [0, 1, 2].map((k) => b[k]! - a[k]!) as P;
    const f = [0, 1, 2].map((k) => c[k]! - a[k]!) as P;
    const h = cross(d, f);
    const det = dot(e, h);
    if (Math.abs(det) < 1e-12) continue;
    const s = [0, 1, 2].map((k) => p[k]! - a[k]!) as P;
    const u = dot(s, h) / det;
    const q = cross(s, e);
    const v = dot(d, q) / det;
    if (u >= 0 && v >= 0 && u + v <= 1 && dot(f, q) / det > 0) hits++;
  }
  return hits % 2 === 1;
}
const dot = (a: P, b: P) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: P, b: P): P => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

const KINDS = ['oak', 'broadleaf', 'birch', 'poplar', 'fir', 'pine'];
const SHAPES = ['young', 'grown', 'broad', 'old'];
/** Wood without leaves. */
const DEAD = ['oak-dead', 'fir-dead'];
const isDead = (t: GrownTree) => DEAD.includes(t.id);

describe.each([...trees.values()].map((t) => [t.id, t] as [string, GrownTree]))('%s', (_, tree) => {
  const [near, middle] = tree.forms;

  it('keeps its budgets', () => {
    tree.forms.forEach((m, k) => expect(m.index.length / 3).toBeLessThanOrEqual(BUDGET[k]!));
    for (const m of tree.forms) expect(m.position.length / 3).toBeLessThan(65536);
  });

  it('stands on the ground and reaches under it', () => {
    for (const m of tree.forms) {
      const y = pieces(m)[0]!.map((p) => p[1]);
      expect(Math.min(...y)).toBeLessThan(-0.6);
      expect(Math.max(...y)).toBeGreaterThan(tree.about.height * 0.6);
    }
  });

  it('carries every branch on the body: nothing hangs in the air', () => {
    const [body, ...rest] = pieces(near);
    expect(body!.length / 3).toBeGreaterThan(100);
    // The middle of a branch's foot, a ring of three corners, lies in its limb.
    const foot = (q: P[]) =>
      [0, 1, 2].map((k) => (q[0]![k]! + q[6]![k]! + q[12]![k]!) / 3) as unknown as P;
    // Two centimeters off a limb as thin as itself is still in the bark.
    for (const branch of rest) {
      const p = foot(branch);
      expect(inside(p, body!) || segmentDistance(p, body!) < 0.02).toBe(true);
    }
    // The measure itself: two meters aside, most would hang in the air.
    const aside = rest.map((q) => foot(q)).filter(([x, y, z]) => inside([x + 2, y, z], body!));
    expect(aside.length).toBeLessThanOrEqual(rest.length / 3);
    expect(pieces(middle)).toHaveLength(1);
  });

  it('keeps every spray of leaves in a mass or on the wood', () => {
    const wood = pieces(near).flat();
    for (const m of tree.forms)
      for (const c of cards(m)) {
        const inside = Math.min(
          ...tree.about.masses.map(([x, y, z, r, tall]) =>
            Math.hypot((c.mid[0] - x!) / r!, (c.mid[1] - y!) / tall!, (c.mid[2] - z!) / r!),
          ),
        );
        // A fir's boughs stand on its bole, storey by storey, and some reach past the others.
        const far = tree.about.kind === 'fir' ? 1.45 : 1.15;
        // The middle form has a spray here and there that carries on from one mass to the next, and a
        // pine's spray that stood by itself is drawn in to its neighbor, a little off its pad.
        const touch = cards(m).filter((o) => o !== c && apart(o, c) < 0).length;
        const joins =
          touch > (m === middle ? 1 : 0) && (m === middle || tree.about.kind === 'pine');
        expect(inside < far || joins || segmentDistance(c.mid, wood) < 0.6).toBe(true);
      }
  });

  it('has no spray by itself in the air, near or middle', () => {
    if (isDead(tree) || tree.about.kind === 'fir') return;
    for (const m of tree.forms) {
      const wood = pieces(m).flat();
      const all = cards(m);
      const alone = all.filter(
        (c) =>
          !all.some((o) => o !== c && apart(o, c) < 0.02) &&
          segmentDistance(c.mid, wood) > 0.8 * c.half,
      );
      expect(alone).toHaveLength(0);
    }
  });

  it('leaves no clump of the middle form in the air, where its branches are gone', () => {
    if (isDead(tree) || ['fir', 'pine'].includes(tree.about.kind)) return;
    const wood = pieces(middle).flat();
    const all = cards(middle);
    // From the wood outward, by leaves that touch: every card is reached.
    const held = new Set(all.filter((c) => segmentDistance(c.mid, wood) < 0.8 * c.half));
    for (let size = -1; size !== held.size;) {
      size = held.size;
      for (const c of all) if ([...held].some((o) => apart(o, c) < 0.02)) held.add(c);
    }
    expect(all.length - held.size).toBe(0);
  });

  it('has the same outline near and middle, from every side', () => {
    for (const turn of [0, 0.8, 1.6, 2.4]) {
      const [a, b] = [outline(near, turn), outline(middle, turn)];
      let both = 0;
      let any = 0;
      a.forEach((v, i) => {
        both += v & b[i]!;
        any += v | b[i]!;
      });
      // Bare limbs are a cell or two wide here, and the middle form leaves their twigs out.
      expect(both / any, `at ${turn} rad`).toBeGreaterThan(isDead(tree) ? 0.7 : 0.86);
    }
  });

  it('says what it is made of', () => {
    const { about } = tree;
    expect(GROWN_KINDS[about.kind]).toBeDefined();
    expect(LEAF_SHEET).toContain(about.leaf);
    // The wood comes first in the index, then the cards.
    tree.forms.forEach((m, k) => {
      const wood = about.wood![k]! * 3;
      expect(isCard(m, m.index[wood - 1]!)).toBe(false);
      if (isDead(tree)) expect(m.index.length).toBe(wood);
      else expect(isCard(m, m.index[wood]!)).toBe(true);
    });
    if (!isDead(tree)) expect(about.clear).toBeLessThan(0.6 * about.height);
  });
});

describe.each(KINDS)('the shapes of a %s', (kind) => {
  const [young, grown, broad, old] = SHAPES.map((s) => trees.get(`${kind}-${s}`)!.about);

  it('are four, told apart by their size and their width', () => {
    for (const t of [grown!, old!]) expect(young!.height).toBeLessThan(0.75 * t.height);
    expect(young!.height).toBeLessThan(broad!.height);
    const wide = (t: TreeAbout) => (2 * t.spread) / t.height;
    expect(wide(broad!)).toBeGreaterThan(1.2 * wide(grown!));
    expect(broad!.height).toBeLessThan(grown!.height);
    expect(old!.girth).toBeGreaterThan(1.4 * grown!.girth);
    expect(young!.girth).toBeLessThan(0.6 * grown!.girth);
  });

  it('are as tall as the kind stands today', () => {
    const today = TREE_HEIGHT[`tree-${kind}` as TreeKind];
    expect(grown!.height / today).toBeGreaterThan(0.8);
    expect(grown!.height / today).toBeLessThan(1.15);
  });
});

describe('the file', () => {
  it('holds every kind in every shape', () => {
    expect([...trees.keys()].sort()).toEqual(
      [...KINDS.flatMap((k) => SHAPES.map((s) => `${k}-${s}`)), ...DEAD].sort(),
    );
  });

  it('is what the script wrote', () => {
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(SHA);
    expect(bytes.length).toBeLessThan(5e6);
  });

  // With Blender's Python named, the script itself: the same bytes again.
  it.skipIf(!process.env.TREE_KIT_PYTHON)(
    'is written again byte for byte',
    { timeout: 900_000 },
    () => {
      const out = join(mkdtempSync(join(tmpdir(), 'trees-')), 'trees.glb');
      const script = join(import.meta.dirname, '../tools/treeKit/build.py');
      execFileSync(process.env.TREE_KIT_PYTHON!, [script, '--jobs', '4', '--out', out]);
      expect(createHash('sha256').update(readFileSync(out)).digest('hex')).toBe(SHA);
    },
  );
});

describe('the painted leaves', () => {
  const tile = 128;
  const atlas = leafAtlas('oak', tile);

  it('are the same every time', () => {
    leafAtlas('oak', tile).mips.forEach((m, i) => expect(m).toEqual(atlas.mips[i]));
  });

  it('fill their cards well, and leave every tile’s edge clear', () => {
    LEAF_SHEET.forEach((kind, k) => {
      const [least, most] = kind === 'twig' ? [0.1, 0.4] : [0.3, 0.8];
      expect(atlas.covers[k], kind).toBeGreaterThan(least!);
      expect(atlas.covers[k], kind).toBeLessThan(most!);
    });
    const top = atlas.mips[0]!;
    const edges = Array.from({ length: LEAF_GRID }, (_, k) => [
      k * tile,
      (k + 1) * tile - 1,
    ]).flat();
    for (let i = 0; i < atlas.size; i++)
      for (const e of edges) {
        expect(top[(e * atlas.size + i) * 4 + 3]).toBeLessThan(LEAF_CUT * 255);
        expect(top[(i * atlas.size + e) * 4 + 3]).toBeLessThan(LEAF_CUT * 255);
      }
  });

  it('keep each tile’s cover from level to level', () => {
    for (const [i, m] of atlas.mips.entries()) {
      const n = atlas.size >> i;
      expect(m.length).toBe(n * n * 4);
      const side = tile >> i;
      LEAF_SHEET.forEach((kind, k) => {
        let over = 0;
        for (let y = 0; y < side; y++)
          for (let x = 0; x < side; x++) {
            const at = (Math.floor(k / LEAF_GRID) * side + y) * n + (k % LEAF_GRID) * side + x;
            if (m[at * 4 + 3]! > LEAF_CUT * 255) over++;
          }
        const off = Math.abs(over / (side * side) - atlas.covers[k]!);
        expect(off, `${kind} at level ${i}`).toBeLessThan(0.05);
      });
    }
  });
});
