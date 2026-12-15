/**
 * The art loop's depth and sky capture (WP-2.110a, P-046, Section 1): the whole chain on Dawn
 * — the override material's packed codes into the frame's bytes with the renderer's output
 * transform held out (the world view's own tone curve, AgX, on the renderer to prove it), the
 * white clear as the sky's sentinel — beside the pure helpers' round trip on the CPU.
 */
import { describe, expect, it } from 'vitest';
import {
  AgXToneMapping,
  Mesh,
  MeshBasicNodeMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
} from 'three/webgpu';
import {
  DEPTH_FAR,
  codeBytes,
  codeForMeters,
  depthCode,
  depthMeters,
  makeDepthPass,
  skyMask,
} from '../../tools/artloop/depth';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();
const W = 256;
const H = 128;
const CENTER = (H / 2) * W + W / 2;
const CORNER = 0;

describe('the depth packing helpers', () => {
  it('round-trips meters, codes and bytes exactly', () => {
    for (const meters of [0, 2, 47, 500, 5000, 50000, 400000, DEPTH_FAR]) {
      const code = codeForMeters(meters);
      const bytes = codeBytes(code);
      const rgb = new Uint8Array([bytes[0]!, bytes[1]!, bytes[2]!]);
      expect(depthCode(rgb, 0)).toBe(code);
      // The decoded depth sits within the packing's step (a quarter meter) of the true one.
      const back = depthMeters(rgb, 1, 1)[0]!;
      expect(Math.abs(back - meters)).toBeLessThan(0.3);
    }
  });
});

describe.skipIf(!gpu)('the art loop depth and sky capture', () => {
  it('packs the view depth of a plane at known distances, the output transform out of the way', async () => {
    const head = await headlessRenderer(gpu!.device, W, H);
    // The world view's own curve (worldScene.ts): r187 composes it after the materials, so
    // if the pass did not hold it out, the codes' bytes would move far off the expected ones.
    head.renderer.toneMapping = AgXToneMapping;
    const space0 = head.renderer.outputColorSpace;
    const scene = new Scene();
    const camera = new PerspectiveCamera(60, W / H, 1, 500000);
    // One big plane, slid along the view axis: its center sits in the frame's center at any
    // distance, and at the far one it no longer reaches the corners.
    const plane = new Mesh(new PlaneGeometry(400000, 200000), new MeshBasicNodeMaterial());
    scene.add(plane);
    const pass = makeDepthPass(
      head.renderer,
      scene,
      camera,
      () => head.readRgb(),
      () => gpu!.finish(),
    );
    const bytesAt = (rgb: Uint8Array, i: number) =>
      [rgb[i * 3]!, rgb[i * 3 + 1]!, rgb[i * 3 + 2]!];
    try {
      for (const meters of [2, 47, 500, 5000, 50000, 400000]) {
        plane.position.z = -meters;
        plane.updateMatrixWorld();
        const { depth, sky } = await pass.capture();
        const [r, g, b] = codeBytes(codeForMeters(meters));
        // The exact bytes, and the mask calling it ground.
        expect(bytesAt(depth, CENTER)).toEqual([r, g, b]);
        expect(skyMask(sky, W, H)[CENTER]!).toBe(0);
        const back = depthMeters(depth, W, H)[CENTER]!;
        expect(Math.abs(back - meters)).toBeLessThan(0.3);
      }
      // Near: the plane fills the frame — every pixel ground.
      plane.position.z = -2;
      plane.updateMatrixWorld();
      const near = await pass.capture();
      expect(skyMask(near.sky, W, H).every((v) => v === 0)).toBe(true);
      // Far: the corners past the plane are clear — sky, at DEPTH_FAR.
      plane.position.z = -400000;
      plane.updateMatrixWorld();
      const far = await pass.capture();
      expect(skyMask(far.sky, W, H)[CORNER]!).toBe(255);
      expect(skyMask(far.sky, W, H)[CENTER]!).toBe(0);
      expect(depthMeters(far.depth, W, H)[CORNER]!).toBe(DEPTH_FAR);
      // No geometry at all: the whole frame is the white sentinel.
      plane.visible = false;
      const empty = await pass.capture();
      plane.visible = true;
      expect(skyMask(empty.sky, W, H).every((v) => v === 255)).toBe(true);
      // The pass leaves the scene and the renderer as it found them, so the still's path is
      // untouched.
      expect(scene.overrideMaterial).toBeNull();
      expect(head.renderer.toneMapping).toBe(AgXToneMapping);
      expect(head.renderer.outputColorSpace).toBe(space0);
      expect(gpu!.errors).toEqual([]);
    } finally {
      head.dispose();
    }
  }, 240_000);
});
