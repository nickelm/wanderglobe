/**
 * The water's surface on Dawn: its material compiles in both stages with the scene's own light,
 * water and climate, and draws a mouth at high and at low tide without a validation error; the
 * foam lies at the tide's own edge; the strokes move with the river; no angle of view gives a
 * pixel that is not a number; and the shader keeps to its reads of the brushwork and to Safari's
 * limit on variables.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Vector3,
} from 'three/webgpu';
import { DEG, PLANET_RADIUS } from '../../src/core/units';
import type { TileKey } from '../../src/core/tiles';
import type { Vec3d } from '../../src/core/vec3d';
import { placeCameraRelative } from '../../src/render/common/cameraRelative';
import { ClimateTexture } from '../../src/render/common/climateTexture';
import {
  leanPrivateVariables,
  PRIVATE_BYTES_MOST,
  variableBytes,
} from '../../src/render/common/shaderVariables';
import { PlanetLighting } from '../../src/render/world/lighting/planetLighting';
import { LandShading } from '../../src/render/world/terrain/landShading';
import { sheetMaterial } from '../../src/render/world/water/surface/sheetMaterial';
import type { SheetMaterial } from '../../src/render/world/water/surface/sheetMaterial';
import { SHEET_ATTRIBUTES } from '../../src/render/world/water/surface/sheetMesh';
import type { SheetAttribute, SheetMesh } from '../../src/render/world/water/surface/sheetMesh';
import { WaterShading } from '../../src/render/world/water/waterShading';
import { SAMPLE_RADIUS, samplePoint } from '../helpers/channels';
import { at, builtAt, RANGE } from '../waterSheets';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';
import type { HeadlessRenderer } from './renderer';

const gpu = await testGpu();
const W = 128;
const H = 96;

describe.skipIf(!gpu)('the water’s surface (TSL on Dawn)', () => {
  let head: HeadlessRenderer;
  let lighting: PlanetLighting;
  let look: SheetMaterial;
  /** The shaders compiled so far. */
  const compiled: string[] = [];
  beforeAll(async () => {
    const { device } = gpu!;
    const create = device.createShaderModule.bind(device);
    device.createShaderModule = (d) => {
      compiled.push(d.code);
      return create(d);
    };
    expect(SAMPLE_RADIUS).toBe(PLANET_RADIUS);
    head = await headlessRenderer(gpu!.device, W, H);
    lighting = new PlanetLighting(PLANET_RADIUS);
    look = sheetMaterial({
      lighting,
      water: new WaterShading(lighting),
      land: new LandShading(),
      climate: new ClimateTexture(),
    });
  }, 300_000);
  afterAll(() => {
    look?.dispose();
    head?.dispose();
  });

  const meshOf = (sheet: SheetMesh, eye: Vec3d): Mesh => {
    const g = new BufferGeometry();
    for (const name of Object.keys(SHEET_ATTRIBUTES) as SheetAttribute[])
      g.setAttribute(name, new BufferAttribute(sheet.attributes[name], SHEET_ATTRIBUTES[name]));
    g.setIndex(new BufferAttribute(sheet.index, 1));
    const mesh = new Mesh(g, look.material);
    mesh.frustumCulled = false;
    mesh.userData.dualS = new Vector3(sheet.dualS.x, sheet.dualS.y, sheet.dualS.z);
    mesh.userData.dualT = new Vector3(sheet.dualT.x, sheet.dualT.y, sheet.dualT.z);
    mesh.userData.cell = sheet.cell;
    placeCameraRelative(mesh, sheet.origin, eye);
    return mesh;
  };
  /**
   * A picture of tiles from `height` m over the point (x, y) of the sample, north up in it: `down`
   * degrees under the horizon, `fov` degrees high; with `bottom`, over a level floor in magenta at
   * that height (m).
   */
  const view = (
    tiles: readonly TileKey[],
    [x, y]: [number, number],
    height: number,
    down: number,
    fov: number,
    bottom?: number,
  ) => {
    const up = samplePoint(x, y);
    const north = samplePoint(x, y + 1000)
      .clone()
      .sub(up);
    north.addScaled(up, -north.dot(up)).normalize();
    const eye = up.clone().scale(PLANET_RADIUS + height);
    lighting.update(eye, up.clone().addScaled(north, 0.8).normalize());
    lighting.atmosphere.bakeSky(head.renderer);
    const scene = new Scene();
    for (const k of tiles) scene.add(meshOf(builtAt(k).sheet!, eye));
    if (bottom !== undefined) {
      const plane = new Mesh(
        new PlaneGeometry(4 * height, 4 * height),
        new MeshBasicMaterial({ color: 0xff00ff, side: DoubleSide }),
      );
      plane.lookAt(up.x, up.y, up.z);
      placeCameraRelative(plane, up.clone().scale(PLANET_RADIUS + bottom), eye);
      scene.add(plane);
    }
    const camera = new PerspectiveCamera(fov, W / H, 1, 20000);
    const over = up.clone().scale(Math.cos(down * DEG));
    over.addScaled(north, Math.sin(down * DEG));
    camera.up.set(over.x, over.y, over.z);
    const to = north.clone().scale(Math.cos(down * DEG));
    to.addScaled(up, -Math.sin(down * DEG));
    camera.lookAt(to.x, to.y, to.z);
    return async (tide: number, clock: number): Promise<Uint8Array> => {
      look.uniforms.tide.value = tide;
      look.uniforms.clock.value = clock;
      head.renderer.render(scene, camera);
      await gpu!.finish();
      return head.readRgb();
    };
  };
  const share = (a: Uint8Array, f: (r: number, g: number, b: number) => boolean) => {
    let n = 0;
    for (let q = 0; q < a.length; q += 3) if (f(a[q]!, a[q + 1]!, a[q + 2]!)) n++;
    return n / (a.length / 3);
  };

  it('draws a river’s mouth, and leaves its flats at low tide, without a validation error', async () => {
    const draw = view([at(2650, -900)], [2650, -1020], 90, 35, 50);
    const mean = await draw(0, 0);
    const high = await draw(1, 3);
    const low = await draw(-1, 3);
    expect(gpu!.errors).toEqual([]);
    // Water over a good part of the picture, more of it at high tide.
    const drawn = (a: Uint8Array) => share(a, (r, gr, b) => r + gr + b > 12);
    expect(drawn(mean)).toBeGreaterThan(0.2);
    expect(drawn(high)).toBeGreaterThan(drawn(mean));
    // Nothing burns out, and at low tide the flats are left to the ground under the sheet.
    expect(share(high, (r, gr, b) => Math.min(r, gr, b) > 250)).toBeLessThan(0.02);
    expect(drawn(mean) - drawn(low)).toBeGreaterThan(0.01);
  }, 300_000);

  it('stands at the tide’s own level', async () => {
    // Out at sea, straight down on a floor 0.1 m under the water's level, then on one over it.
    const [x, y] = [3300, -2500];
    const floor = (a: Uint8Array) => share(a, (r, g, b) => Math.min(r, b) - g > 60);
    for (const tide of [-1, -0.5, 0, 1]) {
      const level = tide * 0.5 * RANGE;
      // The swell lifts the sheet by up to 0.4 m, and the pull toward the eye by 0.24 m.
      const under = await view([at(x, y)], [x, y], 60, 90, 20, level - 0.1)(tide, 0);
      const over = await view([at(x, y)], [x, y], 60, 90, 20, level + 0.8)(tide, 0);
      expect(floor(under), `under the water at tide ${tide}`).toBe(0);
      expect(floor(over), `over the water at tide ${tide}`).toBeGreaterThan(0.99);
    }
    expect(gpu!.errors).toEqual([]);
  }, 300_000);

  it('has its foam at the water’s edge at every tide, and none 30 m out', async () => {
    // The sample's beach, away from its river: 0.004 m/m, 0 at x = 2725 m.
    const y = -2500;
    for (const tide of [-1, 0, 1]) {
      const edge = 2725 - (tide * 0.5 * RANGE) / 0.004;
      // Straight down from 60 m: 0.63 m to the pixel, the sea to the east.
      const middle = edge + 15;
      const tiles = new Map<string, TileKey>();
      for (const dx of [-45, 0, 45])
        for (const dy of [-35, 0, 35]) {
          const k = at(middle + dx, y + dy, 12);
          if (builtAt(k).sheet) tiles.set(`${k.x}/${k.y}`, k);
        }
      const a = await view([...tiles.values()], [middle, y], 60, 90, 50)(tide, 4);
      // Foam is the one thing there that is bright in every color.
      const white = (from: number, to: number) => {
        const px = (m: number) => W / 2 + ((m - 15) / (2 * 60 * Math.tan(25 * DEG))) * H;
        let n = 0;
        let all = 0;
        for (let r = 0; r < H; r++)
          for (let c = Math.ceil(px(from)); c < px(to); c++) {
            const q = 3 * (r * W + c);
            all++;
            if (Math.min(a[q]!, a[q + 1]!, a[q + 2]!) > 150) n++;
          }
        return n / all;
      };
      expect(white(0, 4), `the edge at tide ${tide}`).toBeGreaterThan(0.25);
      expect(white(30, 45), `the water off it at tide ${tide}`).toBeLessThan(0.01);
    }
    expect(gpu!.errors).toEqual([]);
  }, 300_000);

  it('shows that foam white from low over the water', async () => {
    // From 5 m up, 12 m off the edge, along the shore: there the water is nearly all mirror.
    for (const tide of [-1, 0, 1]) {
      const x = 2725 - (tide * 0.5 * RANGE) / 0.004 + 12;
      const tiles = new Map<string, TileKey>();
      for (const dx of [-120, -60, 0, 60, 120])
        for (const dy of [0, 60, 120, 180, 240]) {
          const k = at(x + dx, -2500 + dy, 12);
          if (builtAt(k).sheet) tiles.set(`${k.x}/${k.y}`, k);
        }
      const a = await view([...tiles.values()], [x, -2500], 5, 12, 50)(tide, 4);
      const white = (r: number, g: number, b: number) =>
        Math.min(r, g, b) > 165 && Math.max(r, g, b) - Math.min(r, g, b) < 30;
      expect(share(a, white), `at tide ${tide}`).toBeGreaterThan(0.014);
    }
    expect(gpu!.errors).toEqual([]);
  }, 300_000);

  it('draws water straight below the camera without a pixel that is no number', async () => {
    // So narrow a view that line of sight and up are one direction but for float32's last bits.
    const picture = await view([at(3300, -2500)], [3300, -2500], 60, 90, 0.1)(0, 0);
    expect(share(picture, (r, g, b) => r + g + b < 12)).toBe(0);
  }, 300_000);

  it('moves the strokes with the river, and never shows the same ones at a place again', async () => {
    // Straight down on the sample's river, which runs east at 0.8 m/s: 0.29 m to the pixel.
    const draw = view([at(1200, -900)], [1200, -900], 30, 90, 50);
    const clocks = [10, 11, 109, 20, 31, 42, 53, 64, 75, 86];
    const all: Uint8Array[] = [];
    for (const clock of clocks) all.push(await draw(0, clock));
    // What stands still, the bed and the depth, is the mean over time.
    const moving = all.map((a) =>
      Array.from({ length: W * H }, (_, q) => {
        const mean = all.reduce((sum, p) => sum + p[3 * q + 1]!, 0) / all.length;
        return a[3 * q + 1]! - mean;
      }),
    );
    /** How alike two pictures are, the second taken `shift` pixels farther east, −1 to 1. */
    const alike = (a: number[], b: number[], shift: number) => {
      let [ab, aa, bb] = [0, 0, 0];
      for (let r = 0; r < H; r++)
        for (let c = 16; c < W - 16; c++) {
          const x = a[r * W + c]!;
          const y = b[r * W + c + shift]!;
          ab += x * y;
          aa += x * x;
          bb += y * y;
        }
      return ab / Math.sqrt(aa * bb);
    };
    const shifts = Array.from({ length: 25 }, (_, i) => i - 12);
    const fits = shifts.map((s) => alike(moving[0]!, moving[1]!, s));
    const best = shifts[fits.indexOf(Math.max(...fits))]!;
    const meters = (best * 2 * 30 * Math.tan(25 * DEG)) / H;
    expect(meters, 'the way in a second').toBeGreaterThan(0.5);
    expect(meters, 'the way in a second').toBeLessThan(1.4);
    // After whole cycles of the fine and the broad strokes, 99 s.
    expect(alike(moving[0]!, moving[2]!, 0)).toBeLessThan(0.5);
    expect(gpu!.errors).toEqual([]);
  }, 300_000);

  it('reads the brushwork 16 times at most, and each size of stroke only where it shows', async () => {
    await view([at(3300, -2500)], [3300, -2500], 60, 90, 50)(0, 0);
    const code = compiled.find((c) => c.includes('@fragment') && c.includes('vWaterInscatter'));
    expect(code).toBeDefined();
    const main = code!.slice(code!.indexOf('@fragment'));
    // Every read by how many branches it lies in. Those outside all take their own derivatives.
    const reads: { depth: number; branch: number; array: boolean }[] = [];
    const arrays = [...code!.matchAll(/var (\w+) : texture_2d_array/g)].map((m) => m[1]!);
    let depth = 0;
    let branch = 0;
    for (const m of main.matchAll(/[{}]|textureSample(?:Grad)?\( (\w+)/g))
      if (m[0] === '{') {
        if (++depth === 2) branch++;
      } else if (m[0] === '}') depth--;
      else {
        expect(m[0].startsWith('textureSampleGrad')).toBe(depth > 1);
        reads.push({ depth, branch, array: arrays.includes(m[1]!) });
      }
    expect(reads.length).toBeGreaterThan(8);
    expect(reads.length).toBeLessThanOrEqual(16);
    // Only the wind's two patches are read everywhere; each size of stroke is a branch of its own.
    expect(reads.filter((r) => r.depth === 1)).toHaveLength(2);
    const strokes = reads.filter((r) => r.array);
    expect(strokes).toHaveLength(12);
    expect(new Set(strokes.map((r) => r.branch)).size).toBe(3);
    const bytes = variableBytes(leanPrivateVariables(code!));
    expect(Math.max(bytes.private, bytes.function)).toBeLessThan(PRIVATE_BYTES_MOST / 4);
  }, 300_000);
});
