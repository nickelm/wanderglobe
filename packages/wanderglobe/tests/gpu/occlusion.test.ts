/**
 * The occlusion near the eye (post/occlusion.ts, WP-2.258) on Dawn: a white floor with a white wall
 * across it, unlit, so that everything darker than white is the stage's doing.
 */
import { describe, expect, it } from 'vitest';
import {
  Mesh,
  MeshBasicNodeMaterial,
  NoToneMapping,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Vector3,
} from 'three/webgpu';
import { vec3 } from 'three/tsl';
import { PostPipeline } from '../../src/render/world/post/postPipeline';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();
const [W, H] = [192, 128];

/** A floor 1.7 m under the eye and a wall across it `away` m ahead, over the view's left half. */
function corner(away: number): { scene: Scene; camera: PerspectiveCamera } {
  const scene = new Scene();
  scene.backgroundNode = vec3(0.2, 0.2, 0.2);
  const white = new MeshBasicNodeMaterial();
  white.name = 'white';
  white.colorNode = vec3(0.2, 0.2, 0.2);
  const floor = new Mesh(new PlaneGeometry(4000, 4000), white);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -1.7;
  const wall = new Mesh(new PlaneGeometry(1000, 8), white);
  wall.position.set(-500, 2.3, -away);
  scene.add(floor, wall);
  const camera = new PerspectiveCamera(50, W / H, 0.3, 500_000);
  camera.updateProjectionMatrix();
  return { scene, camera };
}

describe.skipIf(!gpu)('the occlusion near the eye', () => {
  for (const samples of [0, 4])
    it(`darkens a corner and nothing else, ${samples} samples`, async () => {
      const head = await headlessRenderer(gpu!.device, W, H, samples);
      head.renderer.toneMapping = NoToneMapping;
      const pipeline = new PostPipeline(head.renderer);
      pipeline.bloom = pipeline.grading = pipeline.grain = pipeline.dither = false;
      const draw = async (away: number, range: number, idle = false): Promise<Uint8Array> => {
        const { scene, camera } = corner(away);
        pipeline.occlusion.range = range;
        pipeline.occlusion.idle = idle;
        const before = head.renderer.info.render.calls;
        pipeline.render(scene, camera);
        expect(head.renderer.info.render.calls - before).toBe(pipeline.stats.passes);
        await gpu!.finish();
        return head.readRgb();
      };
      const at = (p: Uint8Array, x: number, y: number) => p[(y * W + x) * 3]!;
      const plain = await draw(6, 0);
      const open = at(plain, 150, 100);
      // The floor meets the wall 1.7 m under the eye, 6 m off.
      const foot = Math.round(H / 2 + ((1.7 / 6) * (H / 2)) / Math.tan((25 * Math.PI) / 180));
      const shaded = await draw(6, 150);
      expect(pipeline.stats.passes).toBe(4);
      for (const y of [foot - 2, foot + 2]) {
        expect(at(shaded, 40, y)).toBeLessThan(0.93 * open);
        expect(at(shaded, 40, y)).toBeGreaterThan(0.4 * open);
      }
      // Darker toward the corner, on the wall and on the floor.
      expect(at(shaded, 40, foot - 2)).toBeLessThan(at(shaded, 40, foot - 14));
      expect(at(shaded, 40, foot + 2)).toBeLessThan(at(shaded, 40, foot + 14));
      // Along the corner it is even: the spiral's pattern does not show.
      const along = Array.from({ length: 24 }, (_, i) => at(shaded, 30 + i, foot + 3));
      expect(Math.max(...along) - Math.min(...along)).toBeLessThanOrEqual(5);
      // Open floor, the sky, and the floor beside the wall's edge far in front of it stay as they are.
      for (const [x, y] of [
        [150, 100],
        [120, 126],
        [150, 10],
        [180, 66],
      ] as const)
        expect(at(shaded, x, y), `${x},${y}`).toBe(at(plain, x, y));
      // Beyond its range, under an eye high up and at no range it changes nothing.
      expect(await draw(40, 20)).toEqual(await draw(40, 0));
      const high = await draw(6, 150, true);
      expect(pipeline.stats.passes).toBe(2);
      expect(high).toEqual(plain);
      expect(gpu!.errors).toEqual([]);
      pipeline.release();
      expect(await draw(6, 150)).toEqual(shaded);
      pipeline.dispose();
      head.dispose();
    }, 120_000);

  it('does not shimmer while the camera walks and turns', async () => {
    const head = await headlessRenderer(gpu!.device, W, H, 4);
    head.renderer.toneMapping = NoToneMapping;
    const pipeline = new PostPipeline(head.renderer);
    pipeline.bloom = pipeline.grading = pipeline.grain = pipeline.dither = false;
    pipeline.occlusion.range = 150;
    const spots = [
      [-1.5, -1.7, -5.7],
      [-1, -1.7, -5],
      [-2, -1.3, -6],
      [-0.5, -0.8, -6],
    ].map((p) => new Vector3(p[0], p[1], p[2]));
    // Steps under a pixel each: the pattern on the screen slides over the corner.
    const seen: number[][] = spots.map(() => []);
    for (let k = 0; k < 24; k++) {
      const { scene, camera } = corner(6);
      const walked = 0.013 * k;
      scene.position.z = walked;
      camera.rotation.y = 0.0021 * k;
      camera.updateMatrixWorld();
      pipeline.render(scene, camera);
      await gpu!.finish();
      const p = await head.readRgb();
      spots.forEach((spot, i) => {
        const at = spot
          .clone()
          .setZ(spot.z + walked)
          .project(camera);
        const x = Math.floor((at.x * 0.5 + 0.5) * W);
        const y = Math.floor((0.5 - at.y * 0.5) * H);
        seen[i]!.push(p[(y * W + x) * 3]!);
      });
    }
    // Eight-bit codes: from one frame to the next, and against the course of the whole walk.
    for (const s of seen) {
      const steps = s.slice(1).map((v, i) => Math.abs(v - s[i]!));
      expect(Math.max(...steps), s.join(' ')).toBeLessThanOrEqual(4);
      expect(Math.max(...s) - Math.min(...s), s.join(' ')).toBeLessThanOrEqual(8);
    }
    pipeline.dispose();
    head.dispose();
  }, 120_000);
});
