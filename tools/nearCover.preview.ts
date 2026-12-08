/**
 * The near cover kit's contact sheet (WP-2.31, P-022 package 3), on the CPU
 * rasterizer of the model previews (tools/modelRaster.ts):
 *
 *   tools/out/wp231/contact-sheet.png  one row per new kind: the full model in a
 *       three-quarter view, its far model (`<id>-lod`) in the same frame where the
 *       kind has one, the full model beside existing kinds for scale (a grass tuft for
 *       stones, mushrooms and ferns, the walker for ferns, stumps and logs, a boulder
 *       for logs), and the full model from above; on a checkered ground plate whose
 *       squares the row's label gives, which hides what a model sinks into the ground
 *   tools/out/wp231/lineup.png  every new kind on one plate at one scale with the walker,
 *       a grass tuft and a boulder
 *   tools/out/wp231/near-cover.txt  each model's triangles and built size
 *
 * The models show their spec colors; in the scene the cover layer gives the plant
 * groups (`dark`, `mid`, `light`: the ferns) the color of the ground under them.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/nearCover.preview.ts
 *   CELL_W=420 CELL_H=280  (tile size)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { buildModel } from '../src/render/common/models/builder';
import type { BuiltModel } from '../src/render/common/models/builder';
import { MODEL_SPECS } from '../src/render/common/models/library';
import { hexToLinear } from '../src/render/common/models/palettes';
import { draw, view } from './modelRaster';
import { encodePng } from './png';
import { composeSheet } from './sheet';

const CELL_W = Number(process.env.CELL_W ?? 420);
const CELL_H = Number(process.env.CELL_H ?? 280);

type V = [number, number, number];

/** A model placed in a scene: at a point, turned by yaw (rad) about y. */
interface Placed {
  model: BuiltModel;
  at: V;
  yaw?: number;
}

/** Joins placed models and a checkered ground plate into one triangle list. */
function scene(items: Placed[], plate: { half: number; check: number }): BuiltModel {
  const pos: number[] = [];
  const nrm: number[] = [];
  const col: number[] = [];
  const ao: number[] = [];
  const sft: number[] = [];
  const tnt: number[] = [];
  for (const { model: m, at, yaw = 0 } of items) {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const turn = (x: number, y: number, z: number): V => [x * c + z * s, y, -x * s + z * c];
    for (let i = 0; i < m.position.length; i += 3) {
      const p = turn(m.position[i]!, m.position[i + 1]!, m.position[i + 2]!);
      pos.push(at[0] + p[0], at[1] + p[1], at[2] + p[2]);
      nrm.push(...turn(m.normal[i]!, m.normal[i + 1]!, m.normal[i + 2]!));
      const k = i / 3;
      sft.push(...turn(m.soft[k * 4]!, m.soft[k * 4 + 1]!, m.soft[k * 4 + 2]!), m.soft[k * 4 + 3]!);
      tnt.push(m.tint[i]!, m.tint[i + 1]!, m.tint[i + 2]!);
      col.push(m.color[i]!, m.color[i + 1]!, m.color[i + 2]!);
    }
    for (const a of m.ao) ao.push(a);
  }
  // The plate: squares of `check` m in two shades of a muted olive ground, at y = 0.
  const shades = ['#6E7550', '#646B48'].map((h) => hexToLinear(h));
  const n = Math.ceil(plate.half / plate.check);
  for (let i = -n; i < n; i++)
    for (let j = -n; j < n; j++) {
      const x0 = i * plate.check;
      const z0 = j * plate.check;
      const x1 = x0 + plate.check;
      const z1 = z0 + plate.check;
      const shade = shades[(i + j) & 1]!;
      for (const t of [
        [x0, z0, x0, z1, x1, z1],
        [x0, z0, x1, z1, x1, z0],
      ]) {
        for (let k = 0; k < 3; k++) {
          pos.push(t[k * 2]!, 0, t[k * 2 + 1]!);
          nrm.push(0, 1, 0);
          sft.push(0, 1, 0, 1);
          tnt.push(...shade);
          col.push(...shade);
          ao.push(1);
        }
      }
    }
  const position = Float32Array.from(pos);
  const min: V = [Infinity, Infinity, Infinity];
  const max: V = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < position.length; i++) {
    min[i % 3] = Math.min(min[i % 3]!, position[i]!);
    max[i % 3] = Math.max(max[i % 3]!, position[i]!);
  }
  const triangles = position.length / 9;
  return {
    id: 'scene',
    name: 'scene',
    class: 'cover',
    triangles,
    position,
    normal: Float32Array.from(nrm),
    color: Float32Array.from(col),
    ao: Float32Array.from(ao),
    soft: Float32Array.from(sft),
    tint: Float32Array.from(tnt),
    paint: new Float32Array(triangles * 9).map((_, i) => (i % 3 === 2 ? 255 : 0)),
    material: new Uint8Array(triangles).fill(255),
    group: new Uint16Array(triangles),
    groupNames: [],
    emissives: [],
    bounds: { min, max },
  };
}

const built = new Map<string, BuiltModel>();
const model = (id: string): BuiltModel => {
  let m = built.get(id);
  if (!m) {
    const spec = MODEL_SPECS[id];
    if (!spec) throw new Error(`no model "${id}"`);
    m = buildModel(spec);
    built.set(id, m);
  }
  return m;
};

const size = (m: BuiltModel): V => [0, 1, 2].map((k) => m.bounds.max[k]! - m.bounds.min[k]!) as V;
const cm = (x: number) => `${Math.round(x * 100)} CM`;
const meters = (x: number) => `${x.toFixed(x < 1 ? 2 : 1)} M`;

/** A row: the kind, its scale references (left of it) and the plate's squares (m). */
interface Row {
  id: string;
  refs: string[];
  check: number;
  /** The size the label names. */
  label: (m: BuiltModel) => string;
}

const KINDS: Row[] = [
  ...['cover-fern', 'cover-fern-tall'].map((id) => ({
    id,
    refs: ['figure-walker', 'cover-tuft'],
    check: 0.25,
    label: (m: BuiltModel) => `${meters(m.bounds.max[1])} HIGH`,
  })),
  ...['cover-stump-low', 'cover-stump'].map((id) => ({
    id,
    refs: ['figure-walker'],
    check: 0.25,
    label: (m: BuiltModel) => `${meters(m.bounds.max[1])} HIGH`,
  })),
  ...['cover-log-3', 'cover-log-6', 'cover-log-10'].map((id) => ({
    id,
    refs: ['figure-walker', 'cover-boulder'],
    check: 1,
    label: (m: BuiltModel) => `${meters(size(m)[0])} LONG`,
  })),
  ...['cover-mushrooms-brown', 'cover-mushrooms-tan', 'cover-mushrooms-red'].map((id) => ({
    id,
    refs: ['cover-tuft'],
    check: 0.1,
    label: (m: BuiltModel) => `${cm(m.bounds.max[1])} HIGH`,
  })),
  ...['cover-stone-small', 'cover-stone', 'cover-stone-large'].map((id) => ({
    id,
    refs: ['cover-tuft'],
    check: 0.1,
    label: (m: BuiltModel) => `${cm(Math.max(size(m)[0], size(m)[2]))} ACROSS`,
  })),
];

it('near cover kit contact sheet', () => {
  const out = join(import.meta.dirname, 'out', 'wp231');
  mkdirSync(out, { recursive: true });
  const threeQuarter = view(-Math.PI * 0.3, 0.42);
  const top = view(-Math.PI * 0.5, Math.PI / 2 - 0.0001);
  const opts = { w: CELL_W, h: CELL_H };
  const tiles: (Uint8Array | null)[][] = [];
  const labels: string[] = [];
  const lines: string[] = [];
  for (const row of KINDS) {
    const m = model(row.id);
    const far = MODEL_SPECS[`${row.id}-lod`] ? model(`${row.id}-lod`) : null;
    // References stand to the left (−z after the view's turn), spaced by their widths.
    const [sx, , sz] = size(m);
    const gap = Math.max(0.12, 0.25 * Math.max(sx, sz));
    let z = m.bounds.min[2] - gap;
    const refs: Placed[] = row.refs.map((id) => {
      const r = model(id);
      const w = size(r)[2];
      const at: V = [0, 0, z - r.bounds.max[2]];
      z -= w + gap;
      return { model: r, at };
    });
    const tile = () => new Uint8Array(CELL_W * CELL_H * 3);
    const own: Placed = { model: m, at: [0, 0, 0] };
    // Frame on the models only: the plate reaches past the view.
    const framing = (items: Placed[]) => {
      const bare = scene(items, { half: 0, check: 1 });
      const extent = Math.hypot(...size(bare));
      return {
        center: bare.bounds.min.map((v, k) => (v + bare.bounds.max[k]!) / 2) as V,
        size: extent * 1.05,
        plate: { half: extent * 1.6 + row.check, check: row.check },
      };
    };
    // Close: the model alone, and its far model in the same frame.
    const close = framing([own]);
    const a = tile();
    draw(a, CELL_W, 0, 0, scene([own], close.plate), threeQuarter, false, { ...opts, ...close });
    let b: Uint8Array | null = null;
    if (far) {
      b = tile();
      const farScene = scene([{ model: far, at: [0, 0, 0] }], close.plate);
      draw(b, CELL_W, 0, 0, farScene, threeQuarter, false, { ...opts, ...close });
    }
    // With scale: the references beside it.
    const wide = framing([own, ...refs]);
    const c = tile();
    draw(c, CELL_W, 0, 0, scene([own, ...refs], wide.plate), threeQuarter, false, {
      ...opts,
      ...wide,
    });
    const d = tile();
    const extent = Math.max(sx, sz) * 1.25;
    draw(d, CELL_W, 0, 0, scene([own], { half: extent * 1.2, check: row.check }), top, false, {
      ...opts,
      center: [(m.bounds.min[0] + m.bounds.max[0]) / 2, 0, (m.bounds.min[2] + m.bounds.max[2]) / 2],
      size: extent,
    });
    tiles.push([a, b, c, d]);
    const checks = row.check < 1 ? cm(row.check) : meters(row.check);
    labels.push(`${row.id.replace('cover-', '')} ${row.label(m)}, SQUARES ${checks}`);
    const dims = size(m)
      .map((v) => v.toFixed(3))
      .join(' x ');
    lines.push(
      `${row.id.padEnd(22)} ${String(m.triangles).padStart(3)} tris` +
        `${far ? `, far ${String(far.triangles).padStart(2)}` : '        '}` +
        `  size ${dims} m (x, y, z), top ${m.bounds.max[1].toFixed(3)} m`,
    );
  }
  const sheet = composeSheet({
    tileW: CELL_W,
    tileH: CELL_H,
    columns: ['NEAR', 'FAR, SAME FRAME', 'WITH SCALE', 'FROM ABOVE'],
    rows: labels,
    tiles,
    title: 'WP-2.31 NEAR COVER KIT',
  });
  writeFileSync(join(out, 'contact-sheet.png'), encodePng(sheet.width, sheet.height, sheet.rgb));

  // The lineup: every kind at one scale, logs behind, stumps and ferns in the middle,
  // mushrooms and stones in front, with the walker, a tuft and a boulder.
  const placed: Placed[] = [
    { model: model('cover-log-10'), at: [0.8, 0, -4.6], yaw: 0.35 },
    { model: model('cover-log-6'), at: [-2.6, 0, -2.0], yaw: 0.15 },
    { model: model('cover-log-3'), at: [4.0, 0, -1.6], yaw: -0.3 },
    { model: model('cover-boulder'), at: [6.6, 0, -0.4] },
    { model: model('figure-walker'), at: [-0.6, 0, 0.2] },
    { model: model('cover-stump'), at: [1.0, 0, 0.0] },
    { model: model('cover-stump-low'), at: [2.4, 0, 0.3] },
    { model: model('cover-fern-tall'), at: [-2.0, 0, 0.4] },
    { model: model('cover-fern'), at: [-3.6, 0, 0.6] },
    { model: model('cover-tuft'), at: [3.6, 0, 0.6] },
    { model: model('cover-mushrooms-brown'), at: [-1.2, 0, 1.5] },
    { model: model('cover-mushrooms-tan'), at: [-0.4, 0, 1.6] },
    { model: model('cover-mushrooms-red'), at: [0.4, 0, 1.5] },
    { model: model('cover-stone-small'), at: [1.3, 0, 1.6] },
    { model: model('cover-stone'), at: [1.9, 0, 1.5] },
    { model: model('cover-stone-large'), at: [2.7, 0, 1.6] },
  ];
  const W = 1600;
  const H = 800;
  const lineup = scene(placed, { half: 16, check: 0.5 });
  const img = new Uint8Array(W * H * 3);
  draw(img, W, 0, 0, lineup, view(Math.PI * 0.5, 0.5), false, {
    w: W,
    h: H,
    center: [1.0, 0.2, -1.4],
    size: 7.2,
  });
  writeFileSync(join(out, 'lineup.png'), encodePng(W, H, img));
  writeFileSync(join(out, 'near-cover.txt'), lines.join('\n') + '\n');
  console.info(lines.join('\n'));
});
