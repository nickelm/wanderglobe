/**
 * The light look at bindings on a GPU (WP-2.310): the pictures are three's, through a texture
 * that is written anew and a material given another texture.
 */
import { describe, expect, it } from 'vitest';
import {
  Color,
  DataTexture,
  Mesh,
  MeshBasicNodeMaterial,
  NearestFilter,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
} from 'three/webgpu';
import { texture, uniform, uv } from 'three/tsl';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();
const SIZE = 64;

function flat(r: number, g: number, b: number): DataTexture {
  const t = new DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, RGBAFormat);
  t.magFilter = t.minFilter = NearestFilter;
  t.needsUpdate = true;
  return t;
}

/** Four frames of two tiles: as made, a texture written anew, another texture, a uniform moved. */
async function frames(three: boolean): Promise<Uint8Array[]> {
  const before = process.env.BINDING_CHECKS;
  if (three) process.env.BINDING_CHECKS = 'three';
  else delete process.env.BINDING_CHECKS;
  const head = await headlessRenderer(gpu!.device, SIZE, SIZE);
  if (before === undefined) delete process.env.BINDING_CHECKS;
  else process.env.BINDING_CHECKS = before;
  const scene = new Scene();
  scene.background = new Color(0, 0, 0);
  const camera = new OrthographicCamera(0, 2, 1, 0, -1, 1);
  const red = flat(200, 0, 0);
  const green = flat(0, 200, 0);
  const blue = flat(0, 0, 200);
  const gain = uniform(1);
  const nodes = [red, green].map((t, k) => {
    const node = texture(t, uv());
    const m = new MeshBasicNodeMaterial();
    m.colorNode = node.rgb.mul(gain);
    const mesh = new Mesh(new PlaneGeometry(1, 1), m);
    mesh.position.set(k + 0.5, 0.5, 0);
    scene.add(mesh);
    return node;
  });
  const out: Uint8Array[] = [];
  const draw = async () => {
    head.renderer.render(scene, camera);
    // Twice: the second frame is the one in which nothing changed.
    head.renderer.render(scene, camera);
    out.push((await head.readRgb()).slice());
  };
  await draw();
  (red.image.data as Uint8Array).set([200, 200, 0, 255]);
  red.needsUpdate = true;
  await draw();
  nodes[1]!.value = blue;
  await draw();
  gain.value = 0.5;
  await draw();
  head.dispose();
  return out;
}

describe.skipIf(!gpu)('an object’s bindings looked at lightly', () => {
  it('draws what three draws as textures and uniforms change', async () => {
    const light = await frames(false);
    const three = await frames(true);
    const at = (rgb: Uint8Array, tile: number) => {
      const i = ((SIZE >> 1) * SIZE + (tile * SIZE) / 2 + (SIZE >> 2)) * 3;
      return [rgb[i]!, rgb[i + 1]!, rgb[i + 2]!].map((x) => (x > 60 ? 1 : 0));
    };
    for (let f = 0; f < 4; f++) expect([...light[f]!]).toEqual([...three[f]!]);
    expect([at(light[0]!, 0), at(light[0]!, 1)]).toEqual([
      [1, 0, 0],
      [0, 1, 0],
    ]);
    // The first texture written anew; then the second tile given another.
    expect(at(light[1]!, 0)).toEqual([1, 1, 0]);
    expect(at(light[2]!, 1)).toEqual([0, 0, 1]);
    expect(light[3]).not.toEqual(light[2]);
  });
});
