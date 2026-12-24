/**
 * What three's renderer keeps for a mesh it has drawn: its record goes with `dropMesh`, and not
 * with the geometry alone, which is why the layers use it (a walk's grass carpet kept 0.5 MiB for
 * every 4 m). Should three let the record go by itself one day, the first expectation says so.
 */
import { describe, expect, it } from 'vitest';
import { Mesh, MeshBasicNodeMaterial, PerspectiveCamera, PlaneGeometry, Scene } from 'three/webgpu';
import { dropMesh } from '../../src/render/common/dropMesh';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();

describe.skipIf(!gpu)('a dropped mesh', () => {
  it('leaves nothing with the renderer, and the others still draw', async () => {
    const errors: string[] = [];
    gpu!.device.addEventListener('uncapturederror', (e) => errors.push(e.error.message));
    const head = await headlessRenderer(gpu!.device, 64, 64);
    const kept = (
      head.renderer as unknown as { _objects: { _renderObjects: Set<{ object: unknown }> } }
    )._objects._renderObjects;
    const holds = (m: Mesh) => [...kept].some((r) => r.object === m);
    const scene = new Scene();
    const camera = new PerspectiveCamera();
    const material = new MeshBasicNodeMaterial({ color: 0xffffff });
    const plane = () => {
      const m = new Mesh(new PlaneGeometry(50, 50), material);
      m.position.z = -5;
      scene.add(m);
      return m;
    };
    const stays = plane();
    const half = plane();
    const dropped = plane();
    head.renderer.render(scene, camera);
    expect([stays, half, dropped].map(holds)).toEqual([true, true, true]);

    scene.remove(half);
    half.geometry.dispose();
    expect(holds(half)).toBe(true);
    dropMesh(dropped);
    expect(holds(dropped)).toBe(false);
    expect(dropped.parent).toBeNull();

    head.renderer.render(scene, camera);
    await gpu!.finish();
    expect((await head.readRgb())[(32 * 64 + 32) * 3]).toBe(255);
    expect(errors).toEqual([]);
    head.dispose();
  }, 120_000);
});
