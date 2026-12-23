/**
 * The entity layer's bookkeeping (WP-2.120, P-051): places in float64 at the planet's radius,
 * culling by range, frustum and shadow, the model's frames, the light under the rock and the
 * palette's skeleton. What it draws is `tests/gpu/entityLayer.test.ts`'s.
 */
import { describe, expect, it } from 'vitest';
import { Group, Mesh, MeshBasicNodeMaterial, SkinnedMesh, Vector3 } from 'three/webgpu';
import { latLonToDirection } from '../src/core/coords';
import { DEG, PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { EntityLayer, EntitySkeleton } from '../src/render/world/entities';
import { staleness } from '../src/render/world/lighting/objectShadow';
import { localFrame } from '../src/world/edits/frame';
import { columnGeometry } from './gpu/skinnedColumn';

const R = PLANET_RADIUS;
const up = latLonToDirection(37 * DEG, 112 * DEG);
const { east, north } = localFrame(up);
const ground = up.clone().scale(R + 431.27);
const eye = ground.clone().addScaled(up, 1.7);
const at = (n: number, e = 0) => ground.clone().addScaled(north, n).addScaled(east, e);
const view = { eye, forward: north, up, fovY: 50 * DEG, aspect: 16 / 9 };
const box = () => new Mesh(columnGeometry(4), new MeshBasicNodeMaterial());

describe('the entity layer', () => {
  it('places entities within a hundredth of a millimeter at the planet radius', () => {
    const layer = new EntityLayer();
    const e = layer.add(box(), { radius: 1 });
    expect(e.visible).toBe(false);
    // Steps of 0.1 mm, a five-hundredth of a float32's step at the radius (3 cm).
    for (let k = 0; k < 50; k++) {
      const step = k * 1e-4;
      e.place(at(12 + step, -3), up, north);
      layer.update(eye, view);
      const p = layer.group.children[0]!.position;
      const got = new Vec3d(p.x, p.y, p.z);
      expect(got.dot(north)).toBeCloseTo(12 + step, 5);
      expect(got.dot(east)).toBeCloseTo(-3, 5);
      expect(got.dot(up)).toBeCloseTo(-1.7, 5);
      // As the GPU takes it.
      const f = new Float32Array([p.x, p.y, p.z]);
      expect(new Vec3d(f[0]!, f[1]!, f[2]!).distanceTo(got)).toBeLessThan(1e-5);
    }
    expect(e.visible).toBe(true);
    expect(e.distance).toBeCloseTo(Math.hypot(12.0049, 3, 0.7), 4);
    // It stays where it is while the camera moves on.
    const later = eye.clone().addScaled(north, 5);
    layer.update(later, { ...view, eye: later });
    const p = layer.group.children[0]!.position;
    expect(new Vec3d(p.x, p.y, p.z).dot(north)).toBeCloseTo(7.0049, 5);
  });

  it("turns the walker's frame and glTF's to the facing, whatever the slant of it", () => {
    const layer = new EntityLayer();
    for (const forward of ['x', 'z'] as const) {
      const e = layer.add(box(), { radius: 1, forward });
      e.place(at(5), up, north.clone().addScaled(up, 0.4));
      const q = layer.group.children.at(-1)!.quaternion;
      const axis = (x: number, y: number, z: number) => {
        const v = new Vector3(x, y, z).applyQuaternion(q);
        return new Vec3d(v.x, v.y, v.z);
      };
      expect(axis(0, 1, 0).dot(up)).toBeCloseTo(1, 9);
      const [front, right] =
        forward === 'x' ? [axis(1, 0, 0), axis(0, 0, 1)] : [axis(0, 0, 1), axis(-1, 0, 0)];
      expect(front.dot(north)).toBeCloseTo(1, 9);
      expect(right.dot(east)).toBeCloseTo(1, 9);
      // Facing straight up keeps the heading it had.
      const before = q.clone();
      e.place(at(5), up, up);
      expect(q.angleTo(before)).toBe(0);
    }
  });

  it('stands upright on its first place even facing along up, and turns with a new up', () => {
    const layer = new EntityLayer();
    const e = layer.add(box(), { radius: 1 });
    const upright = (u: Vec3d) => {
      const v = new Vector3(0, 1, 0).applyQuaternion(layer.group.children[0]!.quaternion);
      return new Vec3d(v.x, v.y, v.z).dot(u);
    };
    e.place(at(5), up, up);
    expect(upright(up)).toBeCloseTo(1, 9);
    // A quarter of the globe on, still without a heading of its own.
    e.place(east.clone().scale(R), east, east);
    expect(upright(east)).toBeCloseTo(1, 9);
  });

  it('leaves no light of the layer on an object it gives back', () => {
    const layer = new EntityLayer();
    const body = box();
    const e = layer.add(body, { radius: 1, indoor: true });
    e.light!.shelter.value = 1;
    e.remove();
    expect(body.userData.entityLight).toBeUndefined();
    // Taken out after another entity took the object over: the new light stays.
    const first = layer.add(body, { radius: 1, indoor: true });
    const second = layer.add(body, { radius: 1, indoor: true });
    first.remove();
    expect(body.userData.entityLight).toBe(second.light);
    const third = layer.add(body, { radius: 1 });
    expect(third.light).toBeNull();
    expect(body.userData.entityLight).toBeUndefined();
  });

  it('culls by range and by the sphere, and counts', () => {
    const layer = new EntityLayer();
    const make = (n: number, e: number, range?: number) => {
      const x = layer.add(box(), { radius: 1, range });
      x.place(at(n, e), up, north);
      return x;
    };
    const near = make(20, 0, 50);
    const far = make(60, 0, 50);
    const edge = make(50.9, 0, 50);
    const behind = make(-10, 0);
    const beside = make(5, 30);
    layer.add(box(), { radius: 1 });
    layer.update(eye, view);
    expect([near, far, edge, behind, beside].map((x) => x.visible)).toEqual([
      true,
      false,
      true,
      false,
      false,
    ]);
    expect(far.distance).toBeCloseTo(60, 1);
    // The one never placed is neither.
    expect(layer.stats).toEqual({ drawn: 2, culled: 3 });
    expect(layer.size).toBe(6);
    layer.update(eye, null);
    expect(layer.stats).toEqual({ drawn: 4, culled: 1 });
    near.remove();
    near.remove();
    expect(near.visible).toBe(false);
    expect(layer.size).toBe(5);
    expect(layer.group.children.length).toBe(5);
    layer.dispose();
    expect(layer.group.children.length).toBe(0);
  });

  it('keeps a caster out of view while its shadow may fall in it', () => {
    const layer = new EntityLayer();
    // Behind the camera, the sun behind it too and low: the shadow falls ahead.
    const e = layer.add(box(), { radius: 1 });
    e.place(at(-4), up, north);
    const sun = (elevation: number) =>
      north.clone().scale(-Math.cos(elevation)).addScaled(up, Math.sin(elevation));
    const seen = (s: Vec3d | null) => {
      layer.update(eye, view, s);
      return e.visible;
    };
    expect(seen(sun(10 * DEG))).toBe(true);
    expect(seen(sun(80 * DEG))).toBe(false);
    expect(seen(sun(-5 * DEG))).toBe(false);
    expect(seen(null)).toBe(false);
    e.castShadows = false;
    expect(seen(sun(10 * DEG))).toBe(false);
    // Too far for the shadow map.
    e.castShadows = true;
    e.place(at(-400), up, north);
    expect(seen(sun(10 * DEG))).toBe(false);
  });

  it('marks its meshes as casters and hands each drawn entity its light', () => {
    const layer = new EntityLayer();
    const figure = new Group();
    const body = box();
    figure.add(body);
    const e = layer.add(figure, { radius: 1, indoor: true });
    expect([body.castShadow, body.userData.shadowCaster, body.frustumCulled]).toEqual([
      true,
      'entities',
      false,
    ]);
    const held = box();
    figure.add(held);
    e.refresh();
    expect(held.userData.entityLight).toBe(e.light);
    e.castShadows = false;
    expect([body.castShadow, held.castShadow]).toEqual([false, false]);
    e.place(at(5), up, north);
    layer.update(eye, view);
    let n = 0;
    layer.eachLight((l) => {
      n++;
      expect(l.active).toBe(true);
      expect(l.at.distanceTo(at(5).addScaled(up, 1.1))).toBeLessThan(1e-9);
    });
    expect(n).toBe(1);
    e.place(at(-5), up, north);
    layer.update(eye, view);
    layer.eachLight(() => n++);
    expect(n).toBe(1);
    expect(e.light!.active).toBe(false);
    // The frame's place is all the shadow pass needs: only matrices are composed there.
    e.place(at(6), up, north);
    layer.update(eye, view);
    layer.group.updateMatrixWorld();
    expect(staleness(held, layer.group)).toBe(0);
  });
});

describe('the entity skeleton', () => {
  it("holds its owner's palette through every call three makes", () => {
    const s = new EntitySkeleton(70);
    const mesh = new SkinnedMesh(columnGeometry(70), new MeshBasicNodeMaterial());
    s.bindTo(mesh);
    expect(s.palette.length).toBe(70 * 16);
    expect(s.palette[69 * 16]).toBe(1);
    s.palette.fill(7);
    const version = s.boneTexture!.version;
    s.update();
    s.computeBoneTexture();
    s.calculateInverses();
    mesh.updateMatrixWorld(true);
    expect(s.palette.every((x) => x === 7)).toBe(true);
    expect(s.boneTexture!.version).toBe(version);
    s.commit();
    expect(s.boneTexture!.version).toBe(version + 1);
    // The texture reads the palette itself, four texels a matrix, whole matrices to a row.
    const { data, width } = s.boneTexture!.image as { data: Float32Array; width: number };
    expect(data.buffer).toBe(s.palette.buffer);
    expect(width % 4).toBe(0);
    // Posed in the model's frame: the mesh's own place stays out of it.
    expect(mesh.bindMatrixInverse.elements[0]).toBe(1);
    const twin = s.clone();
    expect(twin.palette[5]).toBe(7);
    twin.pose();
    expect(s.palette[5]).toBe(7);
    expect(() => new EntitySkeleton(2000)).toThrow(RangeError);
  });
});
