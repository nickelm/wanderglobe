/**
 * The grass carpet drawn from a field whose nodes keep their slots (`GrassField`): the clumps,
 * the shells and the flowers find each node through the patch's first node modulo its size, and
 * the picture is the one the layer drew before (`helpers/grassLayerOld.ts`: the same nodes row by
 * row from the patch's corner, the shells' lattice meters a vertex attribute), each part pixel
 * for pixel, with the slots' wrap under the clumps and, in a second field, the blade lattices'
 * wrap under the shells. Nodes sent as ranges give the picture of all sent whole. And the
 * carpet's place in the frame's draws (`CARPET_ORDER`) is not seen: the picture at order 0 is
 * the same.
 */
import { describe, expect, it } from 'vitest';
import type { Mesh } from 'three/webgpu';
import { cubeFaceUvToDirection, directionToCubeFace } from '../../src/core/coords';
import { PLANET_RADIUS } from '../../src/core/units';
import { Vec3d } from '../../src/core/vec3d';
import { fieldNodes, GrassField, NODE_DONE } from '../../src/render/world/ground/grassField';
import { CARPET_ORDER, GrassLayer } from '../../src/render/world/ground/grassLayer';
import { ROOT_INPUTS } from '../../src/render/world/ground/groundRoots';
import { TerrainRenderer } from '../../src/render/world/terrain/terrainRenderer';
import { KitStage, roll } from '../../tools/grownKit.scene';
import { GrassLayer as OldGrassLayer } from '../grassLayerOld';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();
const SIZE = 256;
const R = PLANET_RADIUS;
const REACH = 30;

/** The layer as it was, as far as the test drives it. */
interface OldInner {
  group: { visible: boolean };
  flowers: GrassLayer['flowers'];
  gpu: { inputs: Record<string, { needsUpdate: boolean }> };
  u: Inner['u'];
  materials: unknown;
  kernel: unknown;
  field: unknown;
  clumps: Mesh;
  shells: Mesh;
  clumpMaterial(): unknown;
  shellMaterial(): unknown;
  rootKernel(): never;
  upload(f: unknown): void;
  fillShells(range: number): void;
  fillClumps(f: unknown, spacing: number, range: number): void;
}

interface Inner {
  gpu: { inputs: Record<string, { array: Float32Array; needsUpdate: boolean }> };
  u: {
    n: { value: number };
    bx: { value: number };
    by: { value: number };
    radius: { value: number };
    offset: { value: { set(x: number, y: number, z: number): void } };
    range: { value: number };
    shellRange: { value: number };
  };
  materials: unknown;
  kernel: unknown;
  wholeUnsent: boolean;
  clumps: Mesh;
  shells: Mesh;
  clumpMaterial(): unknown;
  shellMaterial(): unknown;
  rootKernel(): never;
  upload(f: GrassField, shifted: boolean): boolean;
  fitShells(f: GrassField, range: number): void;
  fillClumps(f: GrassField, spacing: number, range: number): void;
}

describe.skipIf(!gpu)('the grass carpet on a field whose nodes keep their slots (GPU)', () => {
  it('draws the picture the layer drew before', { timeout: 900_000 }, async () => {
    // Four samples, as the app: the flowers' edges are alpha to coverage there.
    const head = await headlessRenderer(gpu!.device, SIZE, SIZE, 4);
    const stage = new KitStage(head.renderer, false);
    stage.camera.aspect = 1;
    const terrain = new TerrainRenderer(stage.lighting);
    terrain.land.bloom.strength.value = 1;
    terrain.land.seasonPhase.value = (160 - 79) / 365;
    stage.look([0, -9, 1.7], [0, 6, 0.2], 60);
    stage.setSun(50, 215);
    const eye = stage.eye.clone();
    const ground = (x: number, y: number) => stage.point(x, y, roll(x, y));
    const d = new Vec3d();

    /** Every node of `f` computed: a green meadow with a bare patch, on the stage's rolling plain. */
    const fill = (f: GrassField) => {
      const n = f.n;
      const { pos, up, color, landform, slope, wrapped } = f.data;
      for (let k = 0; k < n * n; k++) {
        const [a, b] = [k % n, Math.floor(k / n)];
        const s = f.slotOf(k);
        cubeFaceUvToDirection(f.face, (f.i0 + a) / f.scale, (f.j0 + b) / f.scale, d);
        const [x, y] = stage.frame.toPlane(d.x, d.y, d.z);
        const h = roll(x, y) + 0.6 * Math.sin(x / 3) * Math.cos(y / 4);
        f.begin(s);
        pos[s * 4] = d.x * (R + h) - f.anchor.x;
        pos[s * 4 + 1] = d.y * (R + h) - f.anchor.y;
        pos[s * 4 + 2] = d.z * (R + h) - f.anchor.z;
        pos[s * 4 + 3] = 500;
        up.set([d.x, d.y, d.z, Math.hypot(x - 4, y - 3) < 2.5 ? 0 : 1], s * 4);
        color.set([0.12, 0.2, 0.05, 0], s * 4);
        landform.set([0.2, 0, 0, 0], s * 4);
        slope.set([0.1 * Math.sin(x / 3), 0, 0.1 * Math.cos(y / 4), 0], s * 4);
        wrapped.set([1000 + x, 200, 300 + y], s * 4);
        f.end(s, k, NODE_DONE);
      }
    };
    const differ = (a: Uint8Array, b: Uint8Array, by = 0) => {
      let count = 0;
      for (let q = 0; q < a.length; q += 3)
        if (
          Math.abs(a[q]! - b[q]!) > by ||
          Math.abs(a[q + 1]! - b[q + 1]!) > by ||
          Math.abs(a[q + 2]! - b[q + 2]!) > by
        )
          count++;
      return count;
    };
    const place = (l: { u: Inner['u']; clumps: Mesh; shells: Mesh }, anchor: Vec3d) => {
      l.u.radius.value = R;
      l.u.range.value = 20;
      l.u.shellRange.value = REACH;
      const off = anchor.clone().sub(eye);
      l.u.offset.value.set(off.x, off.y, off.z);
      return (m: Mesh) => m.position.set(off.x, off.y, off.z);
    };

    /** Today's layer on field `f`, uploaded as the layer uploads it. */
    const today = (f: GrassField) => {
      const grass = new GrassLayer(terrain, stage.lighting);
      const inner = grass as unknown as Inner;
      stage.scene.add(grass.group);
      inner.materials = { clump: inner.clumpMaterial(), shell: inner.shellMaterial() };
      inner.kernel = inner.rootKernel();
      const put = place(inner, f.anchor);
      inner.fitShells(f, REACH);
      inner.fillClumps(f, 0.42, 20);
      [inner.clumps, inner.shells].forEach(put);
      expect(inner.upload(f, true)).toBe(true);
      expect(inner.u.bx.value).toBe(f.baseX);
      expect(inner.u.by.value).toBe(f.baseY);
      return { grass, inner };
    };
    /** The layer as it was on the same nodes, row by row from the patch's corner. */
    const before = (f: GrassField) => {
      const n = f.n;
      const old = new OldGrassLayer(terrain, stage.lighting) as unknown as OldInner;
      stage.scene.add(old.group as never);
      const data = Object.fromEntries(
        ROOT_INPUTS.map((name) => {
          const a = new Float32Array(n * n * 4);
          for (let k = 0; k < n * n; k++)
            a.set(f.data[name].subarray(f.slotOf(k) * 4, f.slotOf(k) * 4 + 4), k * 4);
          return [name, a];
        }),
      );
      const field = {
        face: f.face,
        i0: f.i0,
        j0: f.j0,
        n,
        scale: f.scale,
        anchor: f.anchor.clone(),
        data,
        state: new Uint8Array(n * n).fill(NODE_DONE),
        queue: new Int32Array(0),
        next: 0,
        mown: n * n,
      };
      old.materials = { clump: old.clumpMaterial(), shell: old.shellMaterial() };
      old.kernel = old.rootKernel();
      const put = place(old, f.anchor);
      old.field = field;
      old.fillShells(REACH);
      old.upload(field);
      old.fillClumps(field, 0.42, 20);
      [old.clumps, old.shells].forEach(put);
      old.group.visible = false;
      return { old, field };
    };
    interface Drawn {
      group: { visible: boolean };
      flowers: GrassLayer['flowers'];
      gpu: { inputs: Record<string, { needsUpdate: boolean }> };
      kernel: unknown;
      clumps: Mesh;
      shells: Mesh;
    }
    const layers: Drawn[] = [];
    type Part = 'all' | 'clumps' | 'shells' | 'flowers';
    /** The frame with `l` alone in it, its nodes as the GPU holds them now (`whole`: sent again). */
    const frame = async (l: Drawn, field: unknown, part: Part = 'all', whole = true) => {
      for (const other of layers) other.group.visible = other === l;
      l.clumps.visible = part === 'all' || part === 'clumps';
      l.shells.visible = part === 'all' || part === 'shells';
      l.flowers.enabled = part === 'all' || part === 'flowers';
      if (whole) for (const v of Object.values(l.gpu.inputs)) v.needsUpdate = true;
      await head.renderer.computeAsync(l.kernel as never);
      l.flowers.update(eye, field as never, undefined, head.renderer);
      if (l.flowers.enabled) expect(await l.flowers.count(head.renderer)).toBeGreaterThan(50);
      stage.draw();
      await gpu!.finish();
      stage.draw();
      await gpu!.finish();
      return head.readRgb();
    };

    // A field round the stage's middle on a lattice a hair finer than a meter, picked so that
    // its first node is deep in the buffers: the slots wrap a few meters from the middle, under
    // the clumps and in view, along both axes.
    const uv = directionToCubeFace(ground(0, 0).normalize());
    const scale = (Math.PI / 2) * R;
    const n = fieldNodes(REACH);
    const c = n >> 1;
    const mod = (v: number, m: number) => ((v % m) + m) % m;
    const near = (uvScaled: number) => {
      const wrapAt = n - mod(Math.floor(uvScaled) - c, n);
      return wrapAt > c - 8 && wrapAt < c + 8;
    };
    let finer = 1;
    while (!near(uv.u * scale * finer) || !near(uv.v * scale * finer)) finer -= 1e-6;
    const f = new GrassField(ground(0, 0), REACH, R * finer);
    expect(f.n).toBe(n);
    for (const base of [f.baseX, f.baseY]) expect(Math.abs(n - base - c)).toBeLessThan(8);
    fill(f);
    const now = today(f);
    const { grass, inner } = now;
    const was = before(f);
    layers.push(inner as unknown as Drawn, was.old);

    for (const l of layers) l.group.visible = false;
    stage.draw();
    await gpu!.finish();
    const bare = await head.readRgb();

    // Each part of the carpet, and all of it, as the layer drew it before.
    const kept = await frame(inner as unknown as Drawn, f);
    // The carpet is in the picture: a good part of it is not the bare plain's.
    expect(differ(kept, bare, 8) / (SIZE * SIZE)).toBeGreaterThan(0.2);
    for (const part of ['clumps', 'shells', 'flowers'] as const) {
      const a = await frame(inner as unknown as Drawn, f, part);
      const b = await frame(was.old, was.field, part);
      expect(differ(a, bare, 8), part).toBeGreaterThan(part === 'flowers' ? 20 : 2000);
      expect(differ(a, b), part).toBe(0);
    }
    // Together, where two of the parts meet in a sample, a pixel or two may round another way.
    const all = await frame(was.old, was.field);
    expect(differ(kept, all)).toBeLessThanOrEqual(4);
    expect(differ(kept, all, 2)).toBe(0);

    // Wrong slots would show: the nodes read as if the patch began elsewhere.
    inner.u.bx.value = (f.baseX + 7) % n;
    const wrong = await frame(inner as unknown as Drawn, f);
    expect(differ(wrong, kept, 8)).toBeGreaterThan(200);
    inner.u.bx.value = f.baseX;

    // The carpet's place in the frame's draws is not seen.
    const meshes = [inner.clumps, inner.shells, ...(grass.flowers.group.children as Mesh[])];
    expect(meshes).toHaveLength(3);
    for (const m of meshes) expect(m.renderOrder).toBe(CARPET_ORDER);
    for (const m of meshes) m.renderOrder = 0;
    const first = await frame(inner as unknown as Drawn, f);
    expect(differ(first, kept)).toBe(0);
    for (const m of meshes) m.renderOrder = CARPET_ORDER;

    // A change sent as ranges: grass cut in a disc, and the ground raised in another, go to the
    // GPU as the few ranges that hold them, and the picture is that of everything sent whole.
    inner.wholeUnsent = false;
    const { pos, up, slope } = f.data;
    const lattice = (k: number) => {
      cubeFaceUvToDirection(
        f.face,
        (f.i0 + (k % n)) / f.scale,
        (f.j0 + Math.floor(k / n)) / f.scale,
        d,
      );
      return stage.frame.toPlane(d.x, d.y, d.z);
    };
    for (let k = 0; k < n * n; k++) {
      const [x, y] = lattice(k);
      const s = f.slotOf(k);
      if (Math.hypot(x + 3, y - 2) < 2) f.cut(s);
      if (Math.hypot(x - 1, y + 2) < 1.5) {
        f.begin(s);
        for (let c = 0; c < 3; c++) pos[s * 4 + c]! += up[s * 4 + c]! * 0.4;
        slope[s * 4] = 0.3;
        f.end(s, k, NODE_DONE);
      }
    }
    expect(inner.upload(f, false)).toBe(true);
    expect(grass.stats.uploadRanges).toBeGreaterThan(5);
    expect(grass.stats.uploadCells).toBeLessThan(6 * n * n * 0.1);
    const ranges = await frame(inner as unknown as Drawn, f, 'all', false);
    expect(differ(ranges, kept, 8)).toBeGreaterThan(200);
    for (const name of ROOT_INPUTS) inner.gpu.inputs[name]!.array.set(f.data[name]);
    const whole = await frame(inner as unknown as Drawn, f);
    expect(differ(ranges, whole)).toBe(0);

    // The blade lattices' wrap (every 4096 lattice meters) under the shells: a lattice a hair
    // finer or coarser, picked so that the wrap's line runs four meters from the stage's middle.
    // No quad is drawn across it, before or now, and the lattice meters beyond it are the
    // wrapped numbers the attribute held.
    // The lattice point under the stage's middle, four short of a multiple of 4096.
    const turns = Math.round((uv.u * scale) / 4096);
    const w = new GrassField(ground(0, 0), REACH, (R * (turns * 4096 - 3.5)) / (uv.u * scale));
    expect(w.n).toBe(n);
    expect((((w.i0 + (n >> 1)) % 4096) + 4096) % 4096).toBe(4092);
    fill(w);
    const wrapNow = today(w);
    const wrapWas = before(w);
    layers.push(wrapNow.inner as unknown as Drawn, wrapWas.old);
    const a = await frame(wrapNow.inner as unknown as Drawn, w, 'shells');
    const b = await frame(wrapWas.old, wrapWas.field, 'shells');
    expect(differ(a, bare, 8)).toBeGreaterThan(2000);
    // The mesh has a column of quads less, and the picture is the one with the seam as before.
    const quads = (m: Mesh) => m.geometry.index!.count / 6;
    expect(quads(wrapNow.inner.shells)).toBe((n - 2) * (n - 1));
    expect(quads(inner.shells)).toBe((n - 1) * (n - 1));
    expect(differ(a, b)).toBe(0);
    head.dispose();
  });
});
