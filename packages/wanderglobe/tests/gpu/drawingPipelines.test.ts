/**
 * Drawing without a wait for the GPU's compiler (`DrawingPipelines`): no pipeline is ever compiled
 * where it is drawn, what is not ready is left out and told, and the scene drawn ahead of a world
 * leaves nothing of it to compile. The device counts what it is asked for.
 */
import {
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  MeshBasicNodeMaterial,
  PerspectiveCamera,
  Scene,
} from 'three/webgpu';
import { positionGeometry, vec3, vec4, cameraNear } from 'three/tsl';
import { StorageBufferAttribute } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { CubeGrid } from '../../src/core/cubeGrid';
import { TableNodes } from '../../src/render/common/tableNodes';
import { DrawingPipelines } from '../../src/render/common/drawingPipelines';
import { drawAhead } from '../../src/render/firstPicture';
import { WorldScene } from '../../src/render/world/worldScene';
import { DEFAULT_PLANET_PARAMS } from '../../src/world/params';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();
// three waits for a frame between the steps of a kernel's shader.
(globalThis as Record<string, unknown>).requestAnimationFrame ??= (f: () => void) =>
  setTimeout(f, 0);

/** Counts the drawing pipelines a device is asked for, until `stop`. */
function counted(device: GPUDevice) {
  const { createRenderPipeline: now, createRenderPipelineAsync: later } = device;
  const asked = { sync: [] as string[], beside: [] as string[] };
  device.createRenderPipeline = (d) => {
    asked.sync.push(d.label ?? '');
    return now.call(device, d);
  };
  device.createRenderPipelineAsync = (d) => {
    asked.beside.push(d.label ?? '');
    return later.call(device, d);
  };
  return Object.assign(asked, {
    stop: () =>
      Object.assign(device, { createRenderPipeline: now, createRenderPipelineAsync: later }),
  });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Draws until nothing is left out. */
async function untilWhole(
  draw: () => boolean,
  seconds: number,
  pipelines?: DrawingPipelines,
): Promise<number> {
  const end = performance.now() + seconds * 1000;
  for (let n = 1; ; n++) {
    if (draw()) return n;
    if (performance.now() > end) throw new Error(`still without ${pipelines?.waiting.join(', ')}`);
    await wait(pipelines ? 200 : 20);
  }
}

describe.skipIf(!gpu)('DrawingPipelines', () => {
  /** A triangle over the whole view, as wide as clip space. */
  const cover = (material: MeshBasicNodeMaterial) => {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const mesh = new Mesh(g, material);
    mesh.frustumCulled = false;
    material.vertexNode = vec4(positionGeometry.xy, 0.5, 1);
    return mesh;
  };

  it('leaves out what is not ready, says so, and draws it once it is', async () => {
    const head = await headlessRenderer(gpu!.device, 64, 64);
    const asked = counted(gpu!.device);
    const pipelines = DrawingPipelines.on(head.renderer);
    expect(DrawingPipelines.of(head.renderer)).toBe(pipelines);
    const material = new MeshBasicNodeMaterial({ name: 'red' });
    material.colorNode = vec3(1, 0, 0);
    const scene = new Scene();
    const mesh = cover(material);
    scene.add(mesh);
    const camera = new PerspectiveCamera();
    const draw = () => {
      const before = pipelines.skipped;
      pipelines.begin();
      head.renderer.render(scene, camera);
      return pipelines.skipped === before;
    };
    expect(draw()).toBe(false);
    // Three's own quad to the output beside it.
    expect(pipelines.waiting).toContain('red');
    expect(pipelines.asked('red')).toBe(true);
    expect((await head.readRgb())[0]).toBe(0);
    expect(await untilWhole(draw, 20)).toBeGreaterThan(1);
    expect(pipelines.waiting).toEqual([]);
    expect(pipelines.asked('red')).toBe(false);
    expect((await head.readRgb())[0]).toBeGreaterThan(200);
    expect(asked.sync).toEqual([]);
    const own = () => asked.beside.filter((name) => /red|other/.test(name));
    expect(own()).toHaveLength(1);

    // The last mesh of a material goes, another comes: three would compile again.
    scene.remove(mesh);
    mesh.geometry.dispose();
    (mesh as unknown as { dispatchEvent(e: object): void }).dispatchEvent({ type: 'dispose' });
    scene.add(cover(material));
    expect(draw()).toBe(true);
    expect(own()).toHaveLength(1);

    // The material's end lets the pipeline go as well.
    material.dispose();
    scene.clear();
    scene.add(cover(new MeshBasicNodeMaterial({ name: 'other' })));
    await untilWhole(draw, 20);
    expect(own()).toHaveLength(2);
    expect(gpu!.errors).toEqual([]);
    asked.stop();
    head.dispose();
  });

  it('lets go of what was never drawn without a harm to the rest', async () => {
    const head = await headlessRenderer(gpu!.device, 64, 64);
    const pipelines = DrawingPipelines.on(head.renderer);
    const scene = new Scene();
    const camera = new PerspectiveCamera();
    const lit = (name: string) => {
      const material = new MeshBasicNodeMaterial({ name });
      // The camera's uniforms are one group that all draws of a pass share.
      material.colorNode = vec3(cameraNear.mul(10), 0, 0);
      return material;
    };
    scene.add(cover(lit('stays')));
    const draw = () => {
      const before = pipelines.skipped;
      pipelines.begin();
      head.renderer.render(scene, camera);
      return pipelines.skipped === before;
    };
    await untilWhole(draw, 20);
    // Three that go before their shader is written, their pipeline made, or a frame drawn.
    for (let i = 0; i < 3; i++) {
      const goes = cover(lit(`goes ${i}`));
      goes.material.colorNode = vec3(cameraNear.mul(10), i / 10, 0);
      scene.add(goes);
      expect(draw()).toBe(false);
      for (let j = 0; j < i; j++) {
        await wait(5);
        draw();
      }
      scene.remove(goes);
      goes.geometry.dispose();
      (goes as unknown as { dispatchEvent(e: object): void }).dispatchEvent({ type: 'dispose' });
      goes.material.dispose();
      camera.near = 0.1 * (i + 1);
      camera.updateProjectionMatrix();
      draw();
    }
    await untilWhole(draw, 20);
    expect((await head.readRgb())[0]).toBeGreaterThan(200);
    // The last draw that shares them goes, and one of the same material comes: its shader is kept.
    const [last] = scene.children as Mesh[];
    scene.remove(last!);
    last!.geometry.dispose();
    (last as unknown as { dispatchEvent(e: object): void }).dispatchEvent({ type: 'dispose' });
    draw();
    scene.add(cover(last!.material as MeshBasicNodeMaterial));
    expect(draw()).toBe(true);
    expect((await head.readRgb())[0]).toBeGreaterThan(200);
    expect(gpu!.errors).toEqual([]);
    head.dispose();
  });

  it('reads the next table through the same pipeline (`TableNodes`)', async () => {
    const head = await headlessRenderer(gpu!.device, 64, 64);
    const asked = counted(gpu!.device);
    const nodes = new TableNodes();
    const table = (...v: number[]) => new StorageBufferAttribute(new Float32Array(v), 4);
    const material = new MeshBasicNodeMaterial({ name: 'table' });
    const at = nodes.index('at', 0);
    const node = nodes.table('colors', table(1, 0, 0, 1), 'vec4');
    material.colorNode = node.element(at).xyz;
    const scene = new Scene();
    scene.add(cover(material));
    const camera = new PerspectiveCamera();
    head.renderer.render(scene, camera);
    const first = (await head.readRgb()).slice(0, 3);
    expect(first[0]).toBeGreaterThan(200);
    expect(first[1]).toBe(0);
    // A longer table, and the color in another place of it.
    expect(nodes.table('colors', table(1, 0, 0, 1, 0, 1, 0, 1), 'vec4')).toBe(node);
    expect(nodes.index('at', 1)).toBe(at);
    head.renderer.render(scene, camera);
    const second = (await head.readRgb()).slice(0, 3);
    expect(second[0]).toBe(0);
    expect(second[1]).toBeGreaterThan(200);
    expect(asked.sync.filter((name) => name.includes('table'))).toHaveLength(1);
    expect(gpu!.errors).toEqual([]);
    asked.stop();
    head.dispose();
  });

  it('has the view ready before a world is there', async () => {
    const { radius } = DEFAULT_PLANET_PARAMS;
    const head = await headlessRenderer(gpu!.device, 256, 128);
    const asked = counted(gpu!.device);
    const pipelines = DrawingPipelines.on(head.renderer);
    const view = new WorldScene(head.renderer, { radius, grid: new CubeGrid(64), input: false });
    view.resize(head.width, head.height);
    const ahead = drawAhead(view, { radius, forms: false });
    await untilWhole(() => view.drawAhead(), 280, pipelines);
    for (const name of ['ground', 'ground depth', 'canopy shell', 'trees', 'ground cover'])
      expect(asked.beside.join(), name).toContain(name);
    // Again, whole, with nothing more to ask for.
    const n = asked.beside.length;
    expect(view.drawAhead()).toBe(true);
    ahead.end();
    expect(asked.beside).toHaveLength(n);
    // The view's own frame: every pipeline of the post chain is there.
    view.render(0);
    const chain = (names: string[]) => names.filter((s) => /post|bloom|Background/.test(s));
    expect(chain(pipelines.waiting)).toEqual([]);
    // Three's own for a texture's smaller sizes, of a few milliseconds, as the textures are made.
    expect(asked.sync.filter((name) => !name.startsWith('mipmap'))).toEqual([]);
    expect(gpu!.errors).toEqual([]);
    asked.stop();
    view.dispose();
    head.dispose();
  }, 400_000);
});
