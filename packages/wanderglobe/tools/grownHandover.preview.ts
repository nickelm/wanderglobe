/**
 * Whether a grown tree's change of form shows (WP-2.248c), headless on a plain, without a world: each
 * tree drawn from one eye in both forms of a hand-over, near and middle at 40 m, middle and impostor
 * at 200 m, under several suns and seasons; the pair's silhouette, color and brightness side by side.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/grownHandover.preview.ts
 *   env: TREES (treeKitFile.ts; grown), IDS=oak-grown,…, LIGHTS=noon,low,against,fall,snow,
 *        ANGLES=n (the tree turned, 3), AT=near,far, OUT (tools/out/handover), ATLAS=1 (the baked
 *        frames as PNGs), WOOD=leafy,fir (instead, how many layers of trees a pixel inside a dense
 *        wood is drawn, with grown trees and with today's: grownOakCount.ts), WALK=1 (instead, a walk
 *        toward five trees over each border, a frame a step: how much a step changes the picture,
 *        beside the same walk with one form throughout)
 *
 * A pair's `cover` is the pixels that the tree changes over the empty plain, second form over first;
 * `luma` and `rgb` the mean over the pixels that either form changes, with the sky that shows through,
 * 0 to 255 as displayed.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import type { InstancedBufferGeometry, Mesh, Object3D } from 'three/webgpu';
import { float } from 'three/tsl';
import type { Vec3d } from '../src/core/vec3d';
import { WARMEST_PHASE } from '../src/render/common/seasons';
import { hash01 } from '../src/render/common/kit/cellMesh';
import { ForestLayer } from '../src/render/world/forest/forestLayer';
import { grownLeafAtlas } from '../src/render/world/forest/grownTree';
import type { TerrainRenderer } from '../src/render/world/terrain/terrainRenderer';
import { CROWN_SPACING, INSTANCE_FLOATS, TREE_HEIGHT } from '../src/world/placement/trees';
import type { TreeKind } from '../src/world/placement/trees';
import { grownShapes, treeShaper } from '../src/world/placement/treeShapes';
import { testGpu } from '../tests/gpu/device';
import { headlessRenderer } from '../tests/gpu/renderer';
import { KitStage, roll } from './grownKit.scene';
import { crownLayers } from './grownOakCount';
import { encodePng } from './png';
import { readTrees } from './treeKitFile';

const env = process.env;
const W = 320;
const H = 320;
const OUT = env.OUT ?? join(import.meta.dirname, 'out', 'handover');

/** Sun elevation and azimuth (degrees; the eye looks north), °C at the tree. */
const LIGHTS: Record<string, { sun: [number, number]; warm: number }> = {
  noon: { sun: [50, 215], warm: 18 },
  low: { sun: [9, 262], warm: 18 },
  against: { sun: [8, 12], warm: 18 },
  fall: { sun: [40, 215], warm: 8.4 },
  snow: { sun: [30, 215], warm: -6 },
};

it('compares the forms at their hand-overs', { timeout: 3_600_000 }, async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  mkdirSync(OUT, { recursive: true });
  const head = await headlessRenderer(gpu.device, W, H, 4);
  const stage = new KitStage(head.renderer, true);
  stage.camera.aspect = W / H;
  const kit = readTrees(env.TREES ?? 'grown');
  const layer = new ForestLayer(
    { exaggerationUniform: float(1) } as unknown as TerrainRenderer,
    stage.lighting,
    stage.climate,
    stage.land,
  );
  // The dead trees of the kit stand in no wood.
  const woods = Object.values(grownShapes(kit.values())).flatMap((l) => l.map((x) => x.id));
  layer.grow(Promise.resolve(kit), head.renderer);
  await new Promise((r) => setTimeout(r, 50));
  while (!layer.step()) {
    await gpu.finish();
    await new Promise((r) => setTimeout(r, 20));
  }
  await gpu.finish();
  if (gpu.errors.length) throw new Error(gpu.errors.join('\n'));
  const grown = layer.grown!;
  console.log(
    `${grown.layers.length} layers, ${(grown.bytes.atlas / 1e6).toFixed(1)} MB; baked in ` +
      `${grown.baker.stats.ms.toFixed(0)} ms, ${grown.baker.stats.longest.toFixed(1)} ms at most`,
  );
  if (env.ATLAS) {
    const { color, normal, columns, rows } = grown.atlas;
    const backend = head.renderer.backend as unknown as { get(t: object): { texture: GPUTexture } };
    for (const [name, t] of Object.entries({ color, normal })) {
      const w = columns * 512;
      const h = rows * 512;
      const buffer = gpu.device.createBuffer({
        size: w * h * 4,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      const e = gpu.device.createCommandEncoder();
      e.copyTextureToBuffer({ texture: backend.get(t).texture }, { buffer, bytesPerRow: w * 4 }, [
        w,
        h,
      ]);
      gpu.device.queue.submit([e.finish()]);
      await buffer.mapAsync(GPUMapMode.READ);
      const px = new Uint8Array(buffer.getMappedRange());
      const rgb = new Uint8Array(w * h * 3);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = ((h - 1 - y) * w + x) * 4;
          const on = name === 'normal' || px[i + 3]! > 0;
          for (let c = 0; c < 3; c++)
            rgb[(y * w + x) * 3 + c] = on ? (px[i + c]! * px[i + 3]!) / 255 : 40;
        }
      buffer.unmap();
      writeFileSync(join(OUT, `atlas-${name}.png`), encodePng(w, h, rgb));
    }
  }
  stage.layer.group.add(layer.group);
  const inner = layer as unknown as {
    build(inst: object): { shown: boolean; nearest: number; meshes: Mesh[] };
    compact(tile: object, eye: Vec3d, ex: number, near: boolean): void;
    dispose(tile: object): void;
    pages: { show(on: boolean): void; place(eye: Vec3d): void };
  };
  const relative = (o: Object3D, at: Readonly<Vec3d>) =>
    o.position.set(at.x - stage.eye.x, at.y - stage.eye.y, at.z - stage.eye.z);
  const draw = async () => {
    stage.draw();
    stage.draw();
    await gpu.finish();
    return await head.readRgb();
  };

  const ids = env.WOOD || env.WALK ? [] : (env.IDS?.split(',') ?? woods);
  const angles = Number(env.ANGLES ?? 3);
  const lights = (env.LIGHTS ?? 'noon,low,against,fall').split(',');
  const tiers = layer.tiers;
  const origin = stage.point(0, 0, roll(0, 0));
  const up = origin.clone().normalize();
  for (const wood of env.WOOD?.split(',') ?? []) countWood(wood);
  if (env.WALK) await walk();
  /** Over 40 m and over 200 m toward a row of trees, with the hand-over and without. */
  async function walk(): Promise<void> {
    const [w0, d0] = [tiers.meshRange.value, grown.near.value];
    const all = env.IDS?.split(',') ?? woods.slice(0, 5);
    for (const [name, from, to, step] of [
      ['near', 47, 33, 1],
      ['far', 236, 164, 4],
    ] as const) {
      const lists = new Map<string, number[]>();
      const own = new Map<string, number[]>();
      all.forEach((id, i) => {
        const kind = `tree-${id.slice(0, id.lastIndexOf('-'))}` as TreeKind;
        const shape = grown.shapes[kind]!.findIndex((s) => s.id === id);
        const e = stage
          .point((i - (all.length - 1) / 2) * (name === 'near' ? 7 : 12), 0, roll(0, 0))
          .sub(origin);
        const key = `${kind}/whole`;
        const scale = 15 / TREE_HEIGHT[kind];
        lists.set(key, [
          ...(lists.get(key) ?? []),
          ...[e.x, e.y, e.z, up.x, up.y, up.z, 0, scale, 1 + i, 1, 12, 0, 0],
        ]);
        own.set(key, [...(own.get(key) ?? []), shape]);
      });
      const tile = inner.build({
        lists: new Map([...lists].map(([k, l]) => [k, Float32Array.from(l)])),
        shapes: new Map([...own].map(([k, l]) => [k, Uint8Array.from(l)])),
        origin: origin.clone(),
        part: {},
      });
      tile.nearest = 0;
      tile.shown = true;
      const frames: Record<string, Uint8Array[]> = { handed: [], one: [] };
      for (let d = from; d >= to; d -= step)
        for (const how of ['handed', 'one'] as const) {
          stage.look([0, -d, 1.7], [0, 0, 7], name === 'near' ? 50 : 17);
          // One form throughout: the middle one, which both borders have a side of.
          tiers.meshRange.value = how === 'one' ? 1e4 : w0;
          grown.near.value = how === 'one' ? 0 : d0;
          inner.compact(tile, stage.eye, 1, true);
          grown.gather((tile as unknown as { close: never[] }).close, stage.eye, 1, 1e3);
          grown.place(stage.eye);
          inner.pages.show(how === 'handed');
          inner.pages.place(stage.eye);
          frames[how]!.push(await draw());
        }
      const change = (list: Uint8Array[]) =>
        list.slice(1).map((p, k) => {
          let sum = 0;
          for (let i = 0; i < p.length; i++) sum += Math.abs(p[i]! - list[k]![i]!);
          return sum / p.length;
        });
      const show = (l: number[]) => l.map((x) => x.toFixed(2)).join(' ');
      console.log(
        `walk ${name}, ${from} to ${to} m, change a step (0 to 255): with the hand-over ` +
          `${show(change(frames.handed!))}; one form ${show(change(frames.one!))}`,
      );
      writeFileSync(join(OUT, `walk-${name}.png`), sheet(frames.handed!));
      for (const m of tile.meshes) m.removeFromParent();
      inner.dispose(tile);
    }
  }

  /** A dense wood on the crown lattice round an eye at a walker's height, 230 m out. */
  function countWood(wood: string): void {
    const shaper = treeShaper(grown.shapes, 7);
    const mix: [TreeKind, number][] =
      wood === 'fir'
        ? [
            ['tree-fir', 0.7],
            ['tree-pine', 1],
          ]
        : [
            ['tree-broadleaf', 0.45],
            ['tree-oak', 0.8],
            ['tree-birch', 1],
          ];
    const lists = new Map<string, number[]>();
    const own = new Map<string, number[]>();
    for (let b = -21; b <= 21; b++)
      for (let a = -21; a <= 21; a++) {
        const x = (a + 0.25 + 0.5 * hash01(a, b)) * CROWN_SPACING;
        const y = (b + 0.25 + 0.5 * hash01(b, a + 99)) * CROWN_SPACING;
        // Nobody stands against a trunk.
        if (Math.hypot(x - 5.5, y - 5.5) < 5) continue;
        const pick = hash01(a + 7, b - 31);
        const kind = mix.find(([, to]) => pick < to)![0];
        const at = stage.point(x, y, roll(x, y));
        const scale = (17 * (0.85 + 0.25 * hash01(a - 3, b + 5))) / TREE_HEIGHT[kind];
        const key = `${kind}/whole`;
        if (!lists.has(key)) lists.set(key, []);
        if (!own.has(key)) own.set(key, []);
        own.get(key)!.push(shaper(kind, { ...at, scale, open: 0, lone: false }));
        const e = at.clone().sub(origin);
        lists
          .get(key)!
          .push(e.x, e.y, e.z, up.x, up.y, up.z, 0, scale, 6.283 * hash01(a, b + 50), 1, 12, 0, 0);
      }
    stage.look([5.5, 5.5, 1.7], [60, 40, 4], 45);
    const older = new ForestLayer(
      { exaggerationUniform: float(1) } as unknown as TerrainRenderer,
      stage.lighting,
      stage.climate,
      stage.land,
    );
    for (const which of ['today', 'grown'] as const) {
      const its = which === 'grown' ? inner : (older as unknown as typeof inner);
      const tile = its.build({
        lists: new Map([...lists].map(([k, l]) => [k, Float32Array.from(l)])),
        shapes:
          which === 'grown'
            ? new Map([...own].map(([k, l]) => [k, Uint8Array.from(l)]))
            : undefined,
        origin: origin.clone(),
        part: {},
      });
      tile.nearest = 0;
      tile.shown = true;
      its.compact(tile, stage.eye, 1, true);
      const close = (tile as unknown as { close: never[] }).close;
      grown.gather(which === 'grown' ? close : [], stage.eye, 1, 200);
      grown.place(stage.eye);
      for (const m of tile.meshes) relative(m, origin);
      const meshes = (which === 'grown' ? (grown.group.children as Mesh[]) : tile.meshes)
        .filter(
          (m) =>
            (which === 'today' || m.visible) &&
            (m.geometry as InstancedBufferGeometry).instanceCount > 0,
        )
        .sort((p, q) => p.renderOrder - q.renderOrder);
      let triangles = 0;
      for (const m of meshes) {
        const g = m.geometry as InstancedBufferGeometry;
        triangles += ((g.index?.count ?? g.getAttribute('position').count) / 3) * g.instanceCount;
      }
      const [w, h] = [640, 360];
      stage.camera.aspect = w / h;
      stage.camera.updateProjectionMatrix();
      const c = crownLayers(stage.camera, meshes, grownLeafAtlas, w, h);
      console.log(
        `${wood} wood, ${which}: ${meshes.length} draws, ${(triangles / 1e6).toFixed(2)} M triangles; ` +
          `${((100 * c.covered) / (w * h)).toFixed(0)}% of the frame, per pixel there ` +
          `${c.drawn.toFixed(1)} layers, ${c.run.toFixed(2)} run, ${c.lit.toFixed(2)} lit`,
      );
      for (const m of tile.meshes) m.removeFromParent();
    }
    stage.camera.aspect = W / H;
    older.dispose();
  }
  const sums = new Map<string, number[]>();
  for (const at of (env.AT ?? 'near,far').split(',')) {
    const d = at === 'near' ? 40 : 200;
    for (const name of lights) {
      const light = LIGHTS[name]!;
      stage.setSun(...light.sun);
      stage.land.seasonPhase.value = WARMEST_PHASE + 0.25;
      stage.land.temperatureOffset.value = light.warm - 12;
      const strip: Uint8Array[] = [];
      for (const id of ids) {
        const kind = `tree-${id.slice(0, id.lastIndexOf('-'))}` as TreeKind;
        const shapes = grown.shapes[kind]!;
        const own = shapes.findIndex((s) => s.id === id);
        const { height, spread } = shapes[own]!;
        const size = Math.max(height, spread * 2) * 1.15;
        stage.look([0, -d, 1.7], [0, 0, height / 2], (2 * Math.atan(size / 2 / d) * 180) / Math.PI);
        for (let k = 0; k < angles; k++) {
          const angle = (k / angles) * 2 * Math.PI + 0.4;
          const data = new Float32Array(INSTANCE_FLOATS);
          data.set([0, 0, 0, up.x, up.y, up.z, 0, height / TREE_HEIGHT[kind], angle, 1, 12]);
          const key = `${kind}/whole`;
          const tile = inner.build({
            lists: new Map([[key, data]]),
            shapes: new Map([[key, Uint8Array.of(own)]]),
            origin: origin.clone(),
            part: {},
          });
          tile.nearest = 0;
          tile.shown = true;
          tile.shown = true;
          const show = async (form: 'none' | 'near' | 'middle' | 'impostor') => {
            tiers.meshRange.value = form === 'impostor' ? 0 : 1e4;
            grown.near.value = form === 'near' ? 1e4 : 0;
            inner.compact(tile, stage.eye, 1, form !== 'impostor');
            const close = (tile as unknown as { close: never[] }).close;
            grown.gather(form === 'none' || form === 'impostor' ? [] : close, stage.eye, 1, 1e3);
            grown.place(stage.eye);
            inner.pages.show(form === 'impostor');
            inner.pages.place(stage.eye);
            return draw();
          };
          const none = await show('none');
          const pair =
            at === 'near'
              ? [await show('near'), await show('middle')]
              : [await show('middle'), await show('impostor')];
          if (k === 0) strip.push(...pair);
          const m = pair.map((p) => measure(p, pair, none));
          const line = [
            m[1]!.cover / m[0]!.cover,
            m[0]!.luma,
            m[1]!.luma,
            overlap(pair[0]!, pair[1]!, none),
            ...m[0]!.rgb,
            ...m[1]!.rgb,
          ];
          const where = `${at} ${name} ${id}`;
          const sum = sums.get(where) ?? line.map(() => 0);
          line.forEach((x, i) => (sum[i]! += x / angles));
          sums.set(where, sum);
          for (const mesh of tile.meshes) {
            mesh.removeFromParent();
            (mesh.geometry as InstancedBufferGeometry).dispose();
          }
        }
        if (gpu.errors.length) throw new Error(gpu.errors.join('\n'));
      }
      writeFileSync(join(OUT, `${at}-${name}.png`), sheet(strip));
    }
  }
  for (const [where, s] of sums)
    console.log(
      `${where.padEnd(28)} cover ×${s[0]!.toFixed(3)}, same ${(100 * s[3]!).toFixed(0)}%, luma ` +
        `${s[1]!.toFixed(1)} → ${s[2]!.toFixed(1)}, rgb ${s
          .slice(4, 7)
          .map((x) => x.toFixed(0))
          .join(' ')} → ${s
          .slice(7)
          .map((x) => x.toFixed(0))
          .join(' ')}`,
    );
  stage.dispose();
  head.dispose();
});

const changed = (a: Uint8Array, b: Uint8Array, i: number) =>
  Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!) > 24;

/** The pixels a form changes, and the mean color over those that either of the two does. */
function measure(p: Uint8Array, pair: readonly Uint8Array[], none: Uint8Array) {
  let cover = 0;
  let any = 0;
  const rgb = [0, 0, 0];
  for (let i = 0; i < p.length; i += 3) {
    if (changed(p, none, i)) cover++;
    if (!pair.some((q) => changed(q, none, i))) continue;
    any++;
    for (let c = 0; c < 3; c++) rgb[c]! += p[i + c]!;
  }
  for (let c = 0; c < 3; c++) rgb[c]! /= Math.max(any, 1);
  return { cover, rgb, luma: 0.2126 * rgb[0]! + 0.7152 * rgb[1]! + 0.0722 * rgb[2]! };
}

/** The share of the pixels either form changes that both do. */
function overlap(a: Uint8Array, b: Uint8Array, none: Uint8Array): number {
  let both = 0;
  let any = 0;
  for (let i = 0; i < a.length; i += 3) {
    const x = changed(a, none, i);
    const y = changed(b, none, i);
    if (x && y) both++;
    if (x || y) any++;
  }
  return both / Math.max(any, 1);
}

/** The pairs, one below the other, a tree a column. */
function sheet(frames: Uint8Array[]): Buffer {
  const n = Math.ceil(frames.length / 2);
  const out = new Uint8Array(n * W * 2 * H * 3);
  frames.forEach((f, k) => {
    const ox = Math.floor(k / 2) * W;
    const oy = (k % 2) * H;
    for (let y = 0; y < H; y++)
      out.set(f.subarray(y * W * 3, (y + 1) * W * 3), ((oy + y) * n * W + ox) * 3);
  });
  return encodePng(n * W, 2 * H, out);
}
