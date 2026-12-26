/** Puts a beast's meshes together (P-056): a body, one shape's head and coat, and their image. */
import { mergeMeshes, subMesh } from '../skinMesh';
import type { MeshData } from '../skinMesh';
import { CUT } from '../../../src/game/character/manifest';
import { levelsOf } from '../simplify';
import { SIZE } from '../texturesAtlas';
import { layOut } from '../troll/atlas';
import { bakeSheet, blank, bleed, put } from '../troll/bake';
import type { Images, Spot } from '../troll/bake';
import { skinOf, without } from '../troll/make';
import { clamp01, mix, smooth } from '../troll/sdf';
import type { Form } from '../troll/sdf';
import type { Stand } from '../troll/stand';
import { Growth, unit } from '../troll/strand';
import type { Patch } from '../troll/strand';
import { cloud } from '../troll/noise';
import type { V3 } from '../vec';
import { headSide } from './body';
import type { BeastBody, Claw } from './body';
import { groundOf } from './coat';
import { hide } from './hide';
import type { HeadPaint } from './hide';
import { stripAt } from './locks';
import type { TuftSpot } from './locks';

/**
 * The image: the body's charts in the upper rows, below them the head's cell, and at the foot the
 * strips of what grows. The common set (`beast`) has cells for four heads of 512 × 224, two by two,
 * three of them free; a shape with a set of its own puts there what it likes.
 */
export const BODY_ROWS = 448;
/** Left, top, width and height (px). */
export type Cell = readonly [number, number, number, number];
export const px = (...v: readonly [number, number, number, number]): Patch =>
  v.map((x) => x / 1024) as unknown as Patch;
export const LOCK_PATCH = px(6, 904, 640, 1018);
export const HORN_PATCH = px(654, 904, 740, 1018);
export const TOOTH_PATCH = px(754, 904, 820, 1018);
export const EYE_PATCH = px(904, 904, 1018, 1018);

/** What a shape adds to a body. */
export interface BeastHead {
  shape: string;
  /** The id of the body's part: the common one, or the shape's own. */
  body: string;
  /** Where on the image its head is painted. */
  cell: Cell;
  forms: Form[];
  /** The names of those that stand before others, a sheet of the image for each set: the snout. */
  sheets: readonly ReadonlySet<string>[];
  /** The middle of its skull. */
  at: V3;
  /** The way its fur lies. */
  lie: (p: V3) => V3;
  paint: HeadPaint;
  /** The same for the body, where its coat has a pattern. */
  markings?: HeadPaint;
  /** Strips of tufts beside the common one, with what is painted on them. */
  strips?: readonly { patch: Patch; at: (u: number, v: number) => TuftSpot }[];
  /**
   * How far the paint runs on past its charts (texels). A triangle of a far mesh may span two of
   * them, and shows as a black slit what is empty between.
   */
  spill: number;
  /** What its teeth are painted with, where that is not the common paint. */
  teeth?: Stuff;
  /** How far before the middle of its skull its snout may end (m); 0.45 without it. */
  reach?: number;
  /** Where the mesh keeps more of its triangles. */
  care: (p: readonly number[]) => number;
  /**
   * Its coat, ruff and teeth at a level, and the coat of the body below it: sown on the finest
   * skins, and `seen` are the two as that level draws them.
   */
  grown: (
    skin: MeshData,
    skull: MeshData,
    level: number,
    seen: { skin: MeshData; skull: MeshData },
  ) => { body: MeshData; head: MeshData };
  eyes: (level: number) => MeshData;
}

const TRIANGLES = { body: [3900, 1700, 600], head: [3800, 1200, 380] } as const;

export interface BeastPart {
  part: string;
  levels: MeshData[];
}

export async function beastSet(
  s: Stand,
  body: BeastBody,
  head: BeastHead,
  { paint = true, log = () => undefined }: { paint?: boolean; log?: (line: string) => void } = {},
): Promise<{ parts: BeastPart[]; images: Images }> {
  const forms = [...body.forms, ...head.forms];
  // Each is cut from the whole shape, and they overlap a little at the neck.
  const low: [number, number, number] = [-1.7, -0.03, -0.8];
  const lap = 0.02;
  const skin = without(
    await skinOf(forms, s, [low, [1.7, body.neck[1] + 0.45, 0.8]], 0.01, 5600, (p) =>
      Math.abs(p[0]) > body.wrist[0] - 0.05 ? 1.8 : p[1] < 0.16 ? 1.4 : 1,
    ),
    (x, y, z) => headSide(body, [x, y, z]) > lap / 2,
  );
  // Where they lie over each other the head's skin is the outer one.
  for (let i = 0; i < skin.position.length; i += 3) {
    const under = 0.006 * smooth(-0.03, 0, headSide(body, skin.position.subarray(i, i + 3)));
    for (let k = 0; k < 3; k++) skin.position[i + k] -= under * skin.normal[i + k];
  }
  const [, hy, hz] = head.at;
  const skull = without(
    await skinOf(
      forms,
      s,
      [
        [-0.45, hy - 0.5, hz - 0.45],
        [0.45, hy + 0.35, hz + (head.reach ?? 0.45)],
      ],
      0.0065,
      TRIANGLES.head[0] * 1.25,
      head.care,
    ),
    (x, y, z) => headSide(body, [x, y, z]) < -lap,
  );
  const wide = layOut(
    [{ mesh: skin, size: (x) => (Math.abs(x) > body.wrist[0] ? 1.25 : 1) }],
    SIZE,
    BODY_ROWS,
  );
  const [cx, cy, w, h] = head.cell;
  // A chart is laid out from in front, and the snout stands before the throat: each on its own.
  const solid = forms.filter((f) => f.join >= 0);
  const sheet = (t: number): number => {
    const at = [0, 1, 2].map(
      (k) =>
        [0, 1, 2].reduce((sum, e) => sum + skull.position[skull.index[t * 3 + e] * 3 + k], 0) / 3,
    );
    const d = solid.map((f) => f.at(at[0], at[1], at[2]));
    const { name } = solid[d.indexOf(Math.min(...d))];
    return head.sheets.findIndex((s) => s.has(name));
  };
  const of = Array.from({ length: skull.index.length / 3 }, (_, t) => sheet(t));
  const size = (_x: number, _y: number, z: number) => (z > hz + 0.08 ? 1.5 : 1);
  const cell = layOut(
    [...head.sheets.keys(), -1].map((is) => ({ mesh: subMesh(skull, (t) => of[t] === is), size })),
    w,
    h,
  );
  const [skinUv] = wide.meshes;
  const skullUv = mergeMeshes(cell.meshes);
  for (let i = 0; i < skullUv.uv.length; i += 2) {
    skullUv.uv[i] = (skullUv.uv[i] * w + cx) / SIZE;
    skullUv.uv[i + 1] = (skullUv.uv[i + 1] * w + cy) / SIZE;
  }
  log(
    `${wide.charts} charts, ${wide.perMeter.toFixed(0)} texels a meter; head ${cell.charts}, ${cell.perMeter.toFixed(0)}`,
  );
  const images = blank(SIZE);
  if (paint) {
    const painter = hide(body, head, groundOf([skin, skull]));
    bakeSheet(images, skinUv, forms, painter);
    bakeSheet(images, skullUv, forms, painter);
    strips(images, head.teeth);
    for (const { patch, at } of [{ patch: LOCK_PATCH, at: stripAt }, ...(head.strips ?? [])])
      tufts(images, patch, at);
    bleed(images, head.spill);
  } else {
    images.mask.fill(128);
    images.surface.fill(128);
  }
  const cut = async (mesh: MeshData, triangles: readonly number[]) =>
    (
      await levelsOf(
        mesh,
        triangles.map((n, i) => ({ triangles: n, rough: i === 2 })),
      )
    ).map((l) => l.mesh);
  const skins = await cut(skinUv, TRIANGLES.body);
  const skulls = await cut(skullUv, TRIANGLES.head);
  const grown = [0, 1, 2].map((l) =>
    head.grown(skin, skull, l, { skin: skins[l], skull: skulls[l] }),
  );
  const claws = [0, 1, 2].map((l) => clawMesh(s, body, l));
  return {
    images,
    parts: [
      { part: head.body, levels: skins },
      { part: `${head.shape}.head`, levels: skulls },
      { part: `${head.shape}.coat`, levels: grown.map((g, l) => mergeMeshes([g.body, claws[l]])) },
      { part: `${head.shape}.ruff`, levels: grown.map((g) => g.head) },
      { part: `${head.shape}.eyes`, levels: [0, 1, 2].map(head.eyes) },
    ],
  };
}

function clawMesh(s: Stand, body: BeastBody, level: number): MeshData {
  const g = new Growth(
    s,
    body.forms.filter((f) => ['finger', 'toe'].includes(f.name)),
  );
  for (const c of body.claws)
    g.tube(clawRings(c, level), [0, 1, 0], level === 0 ? 5 : 3, HORN_PATCH);
  return g.mesh();
}

function clawRings(c: Claw, level: number) {
  const n = [5, 3, 2][level];
  const [a, b] = [unit(c.along), unit(c.bend)];
  return Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1);
    // An arc: straight out, then over and down.
    const [u, v] = [Math.sin(1.25 * t) / 1.25, (1 - Math.cos(1.25 * t)) / 1.25];
    const r = t === 1 ? 0 : c.thick * (1 - 0.72 * t ** 1.3);
    return {
      at: [0, 1, 2].map(
        (k) => c.at[k] + c.long * (u * a[k] + v * b[k]) - 0.012 * (1 - t) * a[k],
      ) as unknown as V3,
      wide: r * 0.85,
      thick: r,
    };
  });
}

// ---- The strips ----

export type Stuff = (u: number, v: number) => Spot;
/** Claws: dark and streaked, a little lighter to the tip. */
const horn: Stuff = (u, v) => ({
  tone: 0.42 + 0.16 * v + 0.14 * (cloud(u * 16, v * 1.5, 0, 421, 2) - 0.5),
  g: 0,
  b: 1,
  height: 0.001 * cloud(u * 26, v * 2, 0, 431, 2),
});
/** Teeth: horn's color, painted up to ivory; warm at the gum. */
const tooth: Stuff = (u, v) => ({
  tone: mix(0.72, 1, smooth(0, 0.4, v)) - 0.08 * cloud(u * 8, v * 3, 0, 441, 2),
  g: 0,
  b: 1,
  height: 0,
});
/** An eye from the front: a dark ring, the iris, the pupil. */
const eye: Stuff = (u, v) => {
  const r = Math.hypot(u - 0.5, v - 0.5) * 2;
  const a = Math.atan2(v - 0.5, u - 0.5);
  const ray = cloud(Math.cos(a) * 6, Math.sin(a) * 6, r * 2, 451, 2);
  const iris = smooth(0.26, 0.34, r) * smooth(0.72, 0.56, r);
  return {
    tone: 0.05 + iris * (0.34 + 0.3 * (ray - 0.5) + 0.14 * smooth(0.5, 0.3, r)),
    g: 0,
    b: 0,
    height: 0,
  };
};

const RIM = 4;
function strips(out: Images, teeth = tooth): void {
  const n = out.size;
  const all: [Patch, Stuff, number][] = [
    [HORN_PATCH, horn, 240],
    [TOOTH_PATCH, teeth, 0],
    [EYE_PATCH, eye, 0],
  ];
  for (const [patch, paint, relief] of all) {
    const [x0, y0, x1, y1] = patch.map((v) => Math.round(v * n));
    const at = (x: number, y: number) =>
      paint(
        Math.max(0, Math.min(1, (x - x0) / (x1 - x0))),
        Math.max(0, Math.min(1, (y - y0) / (y1 - y0))),
      );
    for (let y = y0 - RIM; y < Math.min(n, y1 + RIM); y++)
      for (let x = Math.max(0, x0 - RIM); x < Math.min(n, x1 + RIM); x++) {
        const nx = -relief * (at(x + 1, y).height - at(x - 1, y).height);
        const ny = relief * (at(x, y + 1).height - at(x, y - 1).height);
        const l = Math.hypot(nx, ny, 1);
        put(out, x, y, at(x, y), nx / l, ny / l, 1);
      }
  }
}

/** Points of a texel, along each side, that say how much of it a tuft covers. */
const FINE = 4;

/** A strip's tufts, with their alpha: each texel the mean of its points, and of those that are there. */
function tufts(out: Images, patch: Patch, strip: (u: number, v: number) => TuftSpot): void {
  const n = out.size;
  const [x0, y0, x1, y1] = patch.map((v) => Math.round(v * n));
  const alpha = out.alpha ?? new Uint8Array(n * n).fill(255);
  const at = (x: number, y: number) =>
    strip(clamp01((x - x0) / (x1 - x0)), clamp01((y - y0) / (y1 - y0)));
  for (let y = y0 - RIM; y < Math.min(n, y1 + RIM); y++)
    for (let x = x0 - RIM; x < x1 + RIM; x++) {
      const spots = Array.from({ length: FINE * FINE }, (_, i) =>
        at(x + ((i % FINE) + 0.5) / FINE, y + (Math.floor(i / FINE) + 0.5) / FINE),
      );
      const some = spots.filter((s) => s.there);
      const of = some.length > 0 ? some : spots;
      const mean = (k: 'tone' | 'g' | 'b') => of.reduce((s, p) => s + p[k], 0) / of.length;
      const slope = (dx: number, dy: number) => {
        const [a, b] = [at(x + 0.5 + dx, y + 0.5 + dy), at(x + 0.5 - dx, y + 0.5 - dy)];
        return a.there && b.there ? (a.height - b.height) * TUFT_RELIEF : 0;
      };
      const [nx, ny] = [-slope(1, 0), slope(0, 1)];
      const l = Math.hypot(nx, ny, 1);
      const light = 0.8 + 0.2 * smooth(0, 0.4, (y - y0) / (y1 - y0));
      put(
        out,
        x,
        y,
        { tone: mean('tone'), g: mean('g'), b: mean('b'), height: 0 },
        nx / l,
        ny / l,
        light,
      );
      alpha[y * n + x] = Math.round(255 * mix(CUT, 1, some.length / spots.length));
    }
  out.alpha = alpha;
}
const TUFT_RELIEF = 6;
