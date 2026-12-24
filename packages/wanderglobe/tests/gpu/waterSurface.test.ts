/**
 * The water's surface on Dawn: its material compiles in both stages with the scene's own light,
 * water and climate, and draws a mouth at high and at low tide without a validation error.
 */
import { describe, expect, it } from 'vitest';
import {
  BufferAttribute,
  BufferGeometry,
  Mesh,
  PerspectiveCamera,
  Scene,
  Vector3,
} from 'three/webgpu';
import { DEG, PLANET_RADIUS } from '../../src/core/units';
import type { Vec3d } from '../../src/core/vec3d';
import { placeCameraRelative } from '../../src/render/common/cameraRelative';
import { ClimateTexture } from '../../src/render/common/climateTexture';
import { PlanetLighting } from '../../src/render/world/lighting/planetLighting';
import { LandShading } from '../../src/render/world/terrain/landShading';
import { sheetMaterial } from '../../src/render/world/water/surface/sheetMaterial';
import { SHEET_ATTRIBUTES } from '../../src/render/world/water/surface/sheetMesh';
import type { SheetAttribute } from '../../src/render/world/water/surface/sheetMesh';
import { WaterShading } from '../../src/render/world/water/waterShading';
import { SAMPLE_RADIUS, samplePoint } from '../helpers/channels';
import { at, builtAt } from '../waterSheets';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();
const W = 128;
const H = 96;

describe.skipIf(!gpu)('the water’s surface (TSL on Dawn)', () => {
  it('draws a river’s mouth, its flats bare at low tide, without a validation error', async () => {
    expect(SAMPLE_RADIUS).toBe(PLANET_RADIUS);
    const head = await headlessRenderer(gpu!.device, W, H);
    const lighting = new PlanetLighting(PLANET_RADIUS);
    const spot = samplePoint(2650, -900);
    const up = spot.clone();
    const look = samplePoint(2650, 0).clone().sub(spot).normalize();
    const eye: Vec3d = spot
      .clone()
      .scale(PLANET_RADIUS + 90)
      .addScaled(look, -120);
    lighting.update(eye, up.clone().addScaled(look, 0.8).normalize());
    lighting.atmosphere.bakeSky(head.renderer);
    const look3 = sheetMaterial({
      lighting,
      water: new WaterShading(lighting),
      land: new LandShading(),
      climate: new ClimateTexture(),
    });
    const { sheet } = builtAt(at(2650, -900));
    const g = new BufferGeometry();
    for (const name of Object.keys(SHEET_ATTRIBUTES) as SheetAttribute[])
      g.setAttribute(name, new BufferAttribute(sheet!.attributes[name], SHEET_ATTRIBUTES[name]));
    g.setIndex(new BufferAttribute(sheet!.index, 1));
    const mesh = new Mesh(g, look3.material);
    mesh.frustumCulled = false;
    mesh.userData.dualS = new Vector3(sheet!.dualS.x, sheet!.dualS.y, sheet!.dualS.z);
    mesh.userData.dualT = new Vector3(sheet!.dualT.x, sheet!.dualT.y, sheet!.dualT.z);
    placeCameraRelative(mesh, sheet!.origin, eye);
    const scene = new Scene();
    scene.add(mesh);
    const camera = new PerspectiveCamera(50, W / H, 1, 5000);
    camera.up.set(up.x, up.y, up.z);
    const down = look.clone().addScaled(up, -Math.tan(35 * DEG));
    camera.lookAt(down.x, down.y, down.z);

    const draw = async (tide: number, clock: number): Promise<Uint8Array> => {
      look3.uniforms.tide.value = tide;
      look3.uniforms.clock.value = clock;
      head.renderer.render(scene, camera);
      await gpu!.finish();
      return head.readRgb();
    };
    const share = (a: Uint8Array, f: (r: number, g: number, b: number) => boolean) => {
      let n = 0;
      for (let q = 0; q < a.length; q += 3) if (f(a[q]!, a[q + 1]!, a[q + 2]!)) n++;
      return n / (a.length / 3);
    };
    const mean = await draw(0, 0);
    const high = await draw(1, 3);
    const low = await draw(-1, 3);
    expect(gpu!.errors).toEqual([]);
    // Water over a good part of the picture, more of it at high tide.
    const drawn = (a: Uint8Array) => share(a, (r, gr, b) => r + gr + b > 12);
    expect(drawn(mean)).toBeGreaterThan(0.2);
    expect(drawn(high)).toBeGreaterThan(drawn(mean));
    // Nothing burns out, and the flats laid bare are browner than the water over them was.
    expect(share(high, (r, gr, b) => Math.min(r, gr, b) > 250)).toBeLessThan(0.02);
    let bared = 0;
    for (let q = 0; q < low.length; q += 3)
      if (low[q]! - low[q + 2]! > mean[q]! - mean[q + 2]! + 8) bared++;
    expect(bared / (low.length / 3)).toBeGreaterThan(0.01);
    look3.dispose();
    head.dispose();
  }, 300_000);
});
