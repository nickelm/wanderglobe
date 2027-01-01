/**
 * The forest floor's saplings and bushes on a stage, as the specs draw them and as grown plants
 * (WP-2.159), drawn by the floor's own layer (`GroundCoverLayer`): to PNGs, with their triangles and
 * draws, and how much they blink as the eye walks.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/undergrowth.preview.ts
 *   env: KIT=<file.glb> another build of the tree kit, W, H, OUT (default tools/out/undergrowth),
 *        LOOK=today,grown, SHOTS (below; `all`), IDS=sapling-fir-slim,… for the shot `each`,
 *        AT=x,y,z,x,y,z[,fov] the shot `at`, WIND (m/s), TIME (s), FAR=1 the far forms everywhere,
 *        BLINK=40 frames of a walk through the thicket at a time of BLINK_STEP m (0.03) a frame, in a
 *        wind of 9 m/s, BESIDE=1 compiles pipelines beside the page as the app does, ATLAS=1 the
 *        painted sprays alone.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import type { Mesh } from 'three/webgpu';
import { Vec3d } from '../src/core/vec3d';
import { hash01 } from '../src/render/common/kit/cellMesh';
import type { GrownTree } from '../src/render/common/models/treeKit';
import { DrawingPipelines } from '../src/render/common/drawingPipelines';
import { WARMEST_PHASE } from '../src/render/common/seasons';
import { FLOOR_KIT } from '../src/render/world/ground/coverKit';
import { PAINT_COVER } from '../src/render/world/ground/coverPaint';
import type { ItemKind } from '../src/render/world/ground/coverKit';
import { GroundCoverLayer, runsOf } from '../src/render/world/ground/groundCoverLayer';
import { isBirch, spraysAtlas } from '../src/render/world/ground/undergrowth';
import { TerrainRenderer } from '../src/render/world/terrain/terrainRenderer';
import type { LeafAtlas } from '../src/workers/leafKit';
import { sprayAtlas } from '../src/workers/sprayKit';
import { testGpu } from '../tests/gpu/device';
import { headlessRenderer } from '../tests/gpu/renderer';
import { KitStage, roll } from './grownKit.scene';
import { encodePng } from './png';
import { readTrees } from './treeKitFile';

const env = process.env;
const OUT = env.OUT ?? join(import.meta.dirname, 'out', 'undergrowth');
const W = Number(env.W ?? 960);
const H = Number(env.H ?? 544);

type P3 = [number, number, number];
/** A plant: its kind, x, y, scale and turn. */
type Spot = [ItemKind, number, number, number, number];
interface Shot {
  from: P3;
  to: P3;
  fov?: number;
  /** °C; the plants' yearly mean is 12. */
  warm?: number;
  sun?: [number, number];
  spots: 'row' | 'thicket' | 'firs';
}
const NOON: [number, number] = [50, 215];
const THICKET: Shot = { from: [0, -9, 1.7], to: [0, 6, 0.5], fov: 55, spots: 'thicket' };
const SHOTS: Record<string, Shot> = {
  row: { from: [0, -7.4, 1.7], to: [0, 0, 0.72], fov: 50, spots: 'row' },
  rowwinter: { from: [0, -7.4, 1.7], to: [0, 0, 0.72], fov: 50, warm: -5, spots: 'row' },
  rowsnow: { from: [0, -7.4, 1.7], to: [0, 0, 0.72], fov: 50, warm: -8, spots: 'row' },
  rowfall: { from: [0, -7.4, 1.7], to: [0, 0, 0.72], fov: 50, warm: 8.4, spots: 'row' },
  rowabove: { from: [0, -5, 7], to: [0, 0, 0.4], fov: 55, spots: 'row' },
  rowaway: { from: [0, -24, 1.7], to: [0, 0, 0.9], fov: 22, spots: 'row' },
  rowturn: { from: [0, -20, 1.7], to: [0, 0, 0.9], fov: 22, spots: 'row' },
  thicket: THICKET,
  thicketlow: { ...THICKET, sun: [12, 262] },
  thicketagainst: { ...THICKET, sun: [14, 12] },
  thicketfall: { ...THICKET, warm: 8.4 },
  thicketwinter: { ...THICKET, warm: -5 },
  firs: { ...THICKET, spots: 'firs' },
};

/** The atlas as it is cut: leaves in a plain green on white. */
function atlasPicture(a: LeafAtlas): void {
  const n = a.size;
  const rgb = new Uint8Array(n * n * 3);
  const top = a.mips[0]!;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = ((n - 1 - y) * n + x) * 4;
      const on = top[i + 3]! > 127;
      const v = top[i]!;
      rgb.set(on ? [v * 0.6, v * 1.1, v * 0.3] : [235, 235, 245], (y * n + x) * 3);
    }
  writeFileSync(join(OUT, 'atlas.png'), encodePng(n, n, rgb));
  const covers = a.covers.map((c) => c.toFixed(2)).join(' ');
  console.log(`atlas ${n}², painted in ${a.ms.toFixed(0)} ms, covers ${covers}`);
}

const FLOOR_OF: Record<string, ItemKind> = {
  'sapling-fir': 'floor-sapling-fir',
  'sapling-broad': 'floor-sapling-leaf',
  'sapling-birch': 'floor-sapling-leaf',
  bush: 'floor-bush',
};
const MEAN = 12;

/** A turn (rad) that draws shape `k` of `n` of a species, the `m`th of them. */
function turnOf(species: string, k: number, n: number, m = 0): number {
  for (let i = 0; ; i++) {
    const t = hash01(i, 77) * 2 * Math.PI;
    if (Math.floor(((((t * 17.31) % 1) + 1) % 1) * n * 0.99999) !== k) continue;
    if (species === 'sapling-birch' && !isBirch(t, MEAN)) continue;
    if (species === 'sapling-broad' && isBirch(t, MEAN)) continue;
    if (m-- === 0) return t;
  }
}

/** One of each shape of the kit side by side, as the kit's file names them. */
function rowOf(plants: readonly GrownTree[]): Spot[] {
  return plants.map((p, i) => {
    const all = plants.filter((q) => q.about.kind === p.about.kind);
    const turn = turnOf(p.about.kind, all.indexOf(p), all.length);
    return [FLOOR_OF[p.about.kind]!, (i - (plants.length - 1) / 2) * 1.55, 0, 1, turn];
  });
}

/** Plants about the eye's path, by the floor's sizes: a leafy wood's, or a conifer wood's. */
function thicket(firs: boolean): Spot[] {
  const out: Spot[] = [];
  for (let i = 0; i < 420; i++) {
    const [x, y] = [(hash01(i, 1) - 0.5) * 44, hash01(i, 2) * 60 - 10];
    if (Math.abs(x) < 0.9 && y < 2) continue;
    const r = hash01(i, 3);
    const kind: ItemKind =
      r < (firs ? 0.25 : 0.55)
        ? 'floor-bush'
        : r < (firs ? 0.35 : 0.9)
          ? 'floor-sapling-leaf'
          : 'floor-sapling-fir';
    out.push([kind, x, y, 0.6 + 0.9 * hash01(i, 4), hash01(i, 5) * 2 * Math.PI]);
  }
  return out;
}

/** What the tool reaches of the layer: the floor's rules are not asked where things stand. */
interface Inside {
  chunks: Map<string, object>;
  meshes: Map<string, Mesh>;
  plantWind: {
    velocity: { value: { set(x: number, y: number, z: number): void } };
    time: { value: number };
  };
  air: { at: { value: { set(x: number, y: number, z: number): void } }; time: { value: number } };
  anchor: Vec3d;
  drawn: readonly { kind: ItemKind }[];
  fill(eye: Vec3d, ranges: number[]): Generator<void, void>;
}

it('draws the undergrowth', { timeout: 3_600_000 }, async () => {
  mkdirSync(OUT, { recursive: true });
  if (env.ATLAS) return atlasPicture(sprayAtlas());
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const head = await headlessRenderer(gpu.device, W, H, 4);
  const pipelines = env.BESIDE ? DrawingPipelines.on(head.renderer) : null;
  const stage = new KitStage(head.renderer, env.POST !== '0');
  stage.camera.aspect = W / H;
  const kit = readTrees(env.KIT ?? 'grown');
  const plants = [...kit.values()].filter((t) => t.about.plant);
  const terrain = new TerrainRenderer(stage.lighting, stage.climate);
  // No ground to ask on the stage for the roots' color.
  PAINT_COVER.roots.value = 0;

  const origin = stage.point(0, 0, roll(0, 0));
  const layers = new Map<string, GroundCoverLayer>();
  for (const look of (env.LOOK ?? 'today,grown').split(',')) {
    const layer = new GroundCoverLayer(
      terrain,
      stage.lighting,
      stage.climate,
      stage.land,
      FLOOR_KIT,
    );
    if (look === 'grown') {
      layer.grow(Promise.resolve(kit), head.renderer);
      while (!layer.undergrowth) await new Promise((r) => setTimeout(r, 5));
    }
    layer.simpleFrom = env.FAR ? 0.01 : null;
    layer.fillBudgetMs = Infinity;
    layers.set(look, layer);
  }
  const inside = (l: GroundCoverLayer) => l as unknown as Inside;

  /** Stands the plants: one chunk for all. */
  const plant = (layer: GroundCoverLayer, spots: readonly Spot[]) => {
    const lists = new Map<ItemKind, number[]>();
    for (const [kind, x, y, scale, turn] of spots) {
      const p = stage.point(x, y, roll(x, y));
      const u = p.clone().normalize();
      const list = lists.get(kind) ?? [];
      lists.set(kind, list);
      const ground = [0.16, 0.2, 0.06];
      list.push(p.x - origin.x, p.y - origin.y, p.z - origin.z, 0, 0, 0, u.x, u.y, u.z);
      list.push(scale, turn, MEAN, 0, ...ground, 0, 0, 0);
    }
    const arrays = new Map([...lists].map(([k, l]) => [k, Float32Array.from(l)] as const));
    const runs = new Map([...arrays].map(([k, l]) => [k, runsOf(l)] as const));
    const tile = { face: 0, level: 9, x: 0, y: 0 };
    const chunk = {
      tile,
      part: { i: 0, j: 0 },
      origin,
      lift: 0,
      lists: arrays,
      roots: new Map(),
      runs,
    };
    inside(layer).chunks.clear();
    inside(layer).chunks.set('stage', chunk);
  };
  const fill = (layer: GroundCoverLayer) => {
    const l = inside(layer);
    for (const _ of l.fill(
      stage.eye.clone(),
      l.drawn.map((d) => FLOOR_KIT.range[d.kind] ?? 0),
    ));
  };
  const wind = (layer: GroundCoverLayer, speed: number, time: number) => {
    const { east, north } = stage.frame;
    const v = [0, 1, 2].map((c) => east[c]! * 0.93 * speed + north[c]! * 0.37 * speed) as P3;
    const l = inside(layer);
    l.plantWind.velocity.value.set(...v);
    l.air.at.value.set(...v);
    l.plantWind.time.value = l.air.time.value = time;
  };
  const draw = async (layer: GroundCoverLayer) => {
    const l = inside(layer);
    const at = l.anchor.clone().sub(stage.eye);
    for (const m of l.meshes.values()) m.position.set(at.x, at.y, at.z);
    stage.draw();
  };
  const show = async (layer: GroundCoverLayer) => {
    for (const l of layers.values()) l.group.removeFromParent();
    stage.layer.group.add(layer.group);
    // As the app does, until every pipeline is there.
    for (let i = 0; i < 400; i++) {
      const before = pipelines?.skipped ?? 0;
      await draw(layer);
      await gpu.finish();
      if (i > 0 && (pipelines?.skipped ?? 0) === before) break;
      await new Promise((r) => setTimeout(r, 20));
    }
    if (gpu.errors.length) throw new Error(gpu.errors.join('\n'));
  };

  if (env.AT) {
    const n = env.AT.split(',').map(Number);
    SHOTS.at = {
      from: n.slice(0, 3) as P3,
      to: n.slice(3, 6) as P3,
      fov: n[6] ?? 50,
      spots: (env.SPOTS as Shot['spots']) ?? 'thicket',
    };
  }
  const season = (warm = 18) => {
    stage.land.seasonPhase.value = WARMEST_PHASE + 0.25;
    stage.land.temperatureOffset.value = warm - 12;
  };
  const names = env.SHOTS === 'all' ? Object.keys(SHOTS) : (env.SHOTS ?? 'row').split(',');
  const jobs: [string, Shot, Spot[]][] = [];
  for (const name of names.filter((n) => n && n !== 'each')) {
    const shot = SHOTS[name];
    if (!shot) throw new Error(`no shot "${name}"; known: each, ${Object.keys(SHOTS)}`);
    jobs.push([name, shot, shot.spots === 'row' ? rowOf(plants) : thicket(shot.spots === 'firs')]);
  }
  // Each shape by itself, as seen by someone who stands 3 m off.
  if (names.includes('each'))
    rowOf(plants).forEach((s, i) => {
      const { id, about } = plants[i]!;
      if (env.IDS && !env.IDS.split(',').includes(id)) return;
      const to: P3 = [0, 0, about.height * 0.48];
      const shot: Shot = { from: [0, -3, 1.7], to, fov: 46, spots: 'row' };
      jobs.push([id, shot, [[s[0], 0, 0, 1, s[4]]]]);
    });
  for (const [name, shot, spots] of jobs)
    for (const [look, layer] of layers) {
      stage.look(shot.from, shot.to, shot.fov);
      stage.setSun(...(shot.sun ?? NOON));
      season(Number(env.WARM ?? shot.warm ?? 18));
      plant(layer, spots);
      fill(layer);
      wind(layer, Number(env.WIND ?? 0), Number(env.TIME ?? 0));
      await show(layer);
      const path = join(OUT, `${name}-${look}${env.FAR ? '-far' : ''}.png`);
      writeFileSync(path, encodePng(W, H, await head.readRgb()));
      const meshes = [...inside(layer).meshes.values()].filter((m) => m.visible);
      const { instances, triangles } = layer.stats;
      console.log(`${path}: ${instances} plants, ${triangles} triangles, ${meshes.length} draws`);
    }

  if (env.BLINK)
    for (const [look, layer] of layers) {
      const count = Number(env.BLINK);
      const step = Number(env.BLINK_STEP ?? 0.03);
      season();
      stage.setSun(...NOON);
      const still = { jumps: 0, turns: 0 };
      const views: [P3, P3][] = [
        [
          [0, -6, 1.7],
          [0, 6, 0.9],
        ],
        [
          [-6, 2, 1.7],
          [6, 8, 0.8],
        ],
      ];
      for (const [from, to] of views) {
        // None within arm's length of the way: what passes there crosses the whole frame.
        const clear = (x: number, y: number) => {
          const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
          const k = ((x - from[0]) * dx + (y - from[1]) * dy) / (dx * dx + dy * dy);
          const near = Math.min(1, Math.max(0, k));
          return Math.hypot(x - from[0] - near * dx, y - from[1] - near * dy) > 2.2;
        };
        plant(
          layer,
          thicket(false).filter(([, x, y]) => clear(x, y)),
        );
        const last: Float32Array[] = [];
        const way = [to[0] - from[0], to[1] - from[1]] as const;
        const l = Math.hypot(...way);
        for (let i = 0; i < count; i++) {
          const go = [(way[0] / l) * step * i, (way[1] / l) * step * i] as const;
          const at: P3 = [from[0] + go[0], from[1] + go[1], from[2]];
          stage.look(at, [to[0] + go[0], to[1] + go[1], to[2]], 55);
          if (i === 0) fill(layer);
          wind(layer, Number(env.WIND ?? 9), 5 + i / 60);
          if (i === 0) await show(layer);
          await draw(layer);
          await gpu.finish();
          last.push(blurred(await head.readRgb()));
          if (last.length > 3) last.shift();
          if (last.length < 3) continue;
          const [a, b, c] = last as [Float32Array, Float32Array, Float32Array];
          for (let k = 0; k < a.length; k++) {
            const [p, q] = [b[k]! - a[k]!, c[k]! - b[k]!];
            if (Math.abs(q) > 3) still.jumps++;
            // There and back again: a blink, and not a leaf that passes.
            if (p * q < 0 && Math.min(Math.abs(p), Math.abs(q)) > 3) still.turns++;
          }
        }
      }
      const per = (x: number) => (x / (count - 2) / views.length).toFixed(1);
      console.log(
        `${look}: ${per(still.jumps)} pixels a frame whose mean over 7 × 7 jumps by more than 3 of ` +
          `255, ${per(still.turns)} that jump back the next frame (${W} × ${H}, ${step} m a frame)`,
      );
    }
  if (layers.get('grown')?.undergrowth) {
    const { ms, bytes } = spraysAtlas();
    console.log(`sprays painted in ${ms.toFixed(0)} ms, ${(bytes / 1e6).toFixed(1)} MB`);
  }
  for (const l of layers.values()) l.dispose();
  stage.dispose();
  head.dispose();
});

/** A frame's lightness, each pixel the mean over 7 × 7. */
function blurred(rgb: Uint8Array): Float32Array {
  const sum = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3;
      row += 0.2126 * rgb[i]! + 0.7152 * rgb[i + 1]! + 0.0722 * rgb[i + 2]!;
      sum[(y + 1) * (W + 1) + x + 1] = sum[y * (W + 1) + x + 1]! + row;
    }
  }
  const out = new Float32Array((W - 6) * (H - 6));
  for (let y = 0; y < H - 6; y++)
    for (let x = 0; x < W - 6; x++) {
      const [a, b] = [y * (W + 1) + x, (y + 7) * (W + 1) + x];
      out[y * (W - 6) + x] = (sum[b + 7]! - sum[b]! - sum[a + 7]! + sum[a]!) / 49;
    }
  return out;
}
