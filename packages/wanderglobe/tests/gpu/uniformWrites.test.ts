/**
 * An object's uniforms in one write (`writeUniformsOnce`): the picture is the one three draws
 * with a write for each changed value, and the writes are fewer.
 */
import { describe, expect, it } from 'vitest';
import {
  Color,
  Mesh,
  MeshBasicNodeMaterial,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  Vector3,
} from 'three/webgpu';
import { uniform, vec3 } from 'three/tsl';
import { countQueueWrites } from '../../src/dev/bench/benchStats';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();
const SIZE = 64;
const TILES = 6;

/** Six tiles side by side, each its own material of three colors and two weights. */
function tiles() {
  const scene = new Scene();
  scene.background = new Color(0, 0, 0);
  const camera = new OrthographicCamera(0, TILES, 1, 0, -1, 1);
  const sets = Array.from({ length: TILES }, (_, k) => {
    const a = uniform(new Vector3(0.1 * k, 0, 0));
    const wa = uniform(1);
    const b = uniform(new Vector3(0, 0.5, 0));
    const c = uniform(new Vector3(0, 0, 0.1 * k));
    const wc = uniform(1);
    const m = new MeshBasicNodeMaterial();
    m.colorNode = vec3(a.mul(wa).add(b).add(c.mul(wc)));
    const mesh = new Mesh(new PlaneGeometry(1, 1), m);
    mesh.position.set(k + 0.5, 0.5, 0);
    scene.add(mesh);
    return { a, wa, b, c, wc };
  });
  return { scene, camera, sets };
}

/** Two frames, the second after several values of each tile changed; its picture and its writes. */
async function twoFrames(split: boolean) {
  const before = process.env.UNIFORM_WRITES;
  if (split) process.env.UNIFORM_WRITES = 'split';
  else delete process.env.UNIFORM_WRITES;
  const head = await headlessRenderer(gpu!.device, SIZE, SIZE);
  if (before === undefined) delete process.env.UNIFORM_WRITES;
  else process.env.UNIFORM_WRITES = before;
  const writes = countQueueWrites(head.renderer)!;
  const { scene, camera, sets } = tiles();
  head.renderer.render(scene, camera);
  await head.readRgb();
  // The first and the last of each tile's values change, and the ones between stay: two runs
  // that do not touch, so three writes them apart.
  sets.forEach((s, k) => {
    s.a.value.set(0.9 - 0.15 * k, 0.2, 0);
    s.c.value.set(0, 0.1, 0.1 + 0.15 * k);
    s.wc.value = 0.9;
  });
  writes.reset();
  head.renderer.render(scene, camera);
  const rgb = await head.readRgb();
  const count = writes.buffers;
  head.dispose();
  return { rgb, count };
}

describe.skipIf(!gpu)('an object’s uniforms in one write', () => {
  it('draws the picture three draws, with fewer writes', async () => {
    const split = await twoFrames(true);
    const once = await twoFrames(false);
    expect([...once.rgb]).toEqual([...split.rgb]);
    // The changed values show: the first tile is red with little blue, the last the other way.
    const at = (k: number) => {
      const x = Math.floor(((k + 0.5) * SIZE) / TILES);
      const i = (Math.floor(SIZE / 2) * SIZE + x) * 3;
      return [once.rgb[i]!, once.rgb[i + 2]!];
    };
    expect(at(0)[0]).toBeGreaterThan(at(0)[1]);
    expect(at(TILES - 1)[1]).toBeGreaterThan(at(TILES - 1)[0]);
    // Two runs a tile as three writes them, one write a tile here.
    expect(split.count).toBeGreaterThanOrEqual(2 * TILES);
    expect(once.count).toBeLessThanOrEqual(TILES + 2);
  });
});
