/**
 * What the entity layer draws, on Dawn (WP-2.120, P-051): a skinned mesh whose palette its owner
 * writes, against the same mesh unskinned. First on its own, under the real light and the
 * objects' shadow map: the same pixels in the bind pose, moved by the palette in the frame and
 * in the shadow pass, a shadow taken, the dissolve, and one upload a pose. Then in a `WorldScene`:
 * its shadow pass, its fog, and the reference walker through the layer.
 */
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  BoxGeometry,
  DoubleSide,
  InstancedMesh,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SkinnedMesh,
} from 'three/webgpu';
import type { Node, Object3D } from 'three/webgpu';
import { uniform, vec3 } from 'three/tsl';
import { CubeGrid } from '../../src/core/cubeGrid';
import { latLonToDirection } from '../../src/core/coords';
import { DEG, HOUR } from '../../src/core/units';
import { Vec3d } from '../../src/core/vec3d';
import { localFrame } from '../../src/world/edits/frame';
import { Walker, WalkerFigure } from '../../src/reference/walker';
import { WeatherFeed } from '../../src/render/weather/weatherFeed';
import { placeCameraRelative } from '../../src/render/common/cameraRelative';
import { EntityLayer, EntitySkeleton, entityMaterial } from '../../src/render/world/entities';
import { IndoorLight } from '../../src/render/world/infra/tunnelLayer';
import { ObjectShadow } from '../../src/render/world/lighting/objectShadow';
import { PlanetLighting } from '../../src/render/world/lighting/planetLighting';
import { WorldScene } from '../../src/render/world/worldScene';
import { columnGeometry, leanColumn } from './skinnedColumn';
import { RADIUS, syntheticConfig } from '../helpers/weatherWorld';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();
type V3 = Node<'vec3'>;

const W = 192;
const H = 128;
const BONES = 70;
const paint = vec3(0.5, 0.32, 0.2) as V3;

/** The largest difference of two frames' bytes, and how many pixels differ by over `over`. */
function compare(a: Uint8Array, b: Uint8Array, over = 1): { worst: number; pixels: number } {
  let worst = 0;
  let pixels = 0;
  for (let i = 0; i < a.length; i += 3) {
    const d = Math.max(
      Math.abs(a[i]! - b[i]!),
      Math.abs(a[i + 1]! - b[i + 1]!),
      Math.abs(a[i + 2]! - b[i + 2]!),
    );
    worst = Math.max(worst, d);
    if (d > over) pixels++;
  }
  return { worst, pixels };
}

/** A frame's mean color over a box of it (shares of the frame, 0..1). */
function mean(rgb: Uint8Array, x0: number, y0: number, x1: number, y1: number): number[] {
  const sum = [0, 0, 0];
  let n = 0;
  for (let y = Math.floor(y0 * H); y < y1 * H; y++)
    for (let x = Math.floor(x0 * W); x < x1 * W; x++, n++)
      for (let c = 0; c < 3; c++) sum[c]! += rgb[(y * W + x) * 3 + c]!;
  return sum.map((v) => v / n);
}
const apart = (a: number[], b: number[]) => Math.max(...a.map((x, c) => Math.abs(x - b[c]!)));

describe.skipIf(!gpu)('the entity layer on Dawn', () => {
  const heads: { dispose(): void }[] = [];
  afterAll(() => heads.forEach((h) => h.dispose()));

  it('lights, moves and shadows a skinned mesh as an unskinned one', async () => {
    const head = await headlessRenderer(gpu!.device, W, H);
    heads.push(head);
    const errors = gpu!.errors.length;
    const lighting = new PlanetLighting(RADIUS);
    const shadow = new ObjectShadow(true, 1024, 20);
    lighting.objectShadow = (p, n, r, o) => shadow.visibility(p, n, r, o);

    const up = latLonToDirection(20 * DEG, 30 * DEG);
    const { east, north } = localFrame(up);
    const foot = up.clone().scale(RADIUS);
    const at = (n: number, e = 0) => foot.clone().addScaled(north, n).addScaled(east, e);
    const eye = foot.clone().addScaled(up, 1.6);
    // The sun behind the camera's left shoulder, 35° up: the shadow falls ahead, to the right.
    const sun = new Vec3d()
      .addScaled(up, Math.sin(35 * DEG))
      .addScaled(north, -Math.cos(35 * DEG) * Math.cos(60 * DEG))
      .addScaled(east, -Math.cos(35 * DEG) * Math.sin(60 * DEG));
    lighting.update(eye, sun);

    const scene = new Scene();
    const layer = new EntityLayer();
    scene.add(layer.group);
    const camera = new PerspectiveCamera(50, W / H, 0.1, 100);
    camera.up.set(up.x, up.y, up.z);
    camera.lookAt(north.x, north.y, north.z);
    camera.updateMatrixWorld();

    const opacity = uniform(1);
    const geometry = columnGeometry(BONES);
    const material = entityMaterial(lighting, { albedo: paint, opacity });
    const skeleton = new EntitySkeleton(BONES);
    const stand = (o: Object3D, n: number, e = 0, indoor: boolean | IndoorLight = false) => {
      const entity = layer.add(o, { radius: 1.5, height: 1, indoor });
      entity.place(at(n, e), up, north);
      return entity;
    };
    const skinnedMesh = new SkinnedMesh(geometry, material);
    skeleton.bindTo(skinnedMesh);
    const skinned = stand(skinnedMesh, 5);
    const rigid = stand(new Mesh(geometry, material), 5);
    // The ground, and a block between the sun and the column (off to begin with).
    const ground = stand(new Mesh(new PlaneGeometry(30, 30).rotateX(-Math.PI / 2), material), 5);
    ground.castShadows = false;
    const block = stand(new Mesh(new BoxGeometry(3, 0.3, 3), material), 3.6, -2.4);
    block.object.position.y = 3;
    block.object.visible = false;

    const uploads = vi.spyOn(gpu!.device.queue, 'writeTexture');
    const paletteUploads = () =>
      uploads.mock.calls.filter(
        ([, data]) => (data as Float32Array).buffer === skeleton.palette.buffer,
      ).length;
    const draw = async () => {
      layer.update(eye, { eye, forward: north, up, fovY: 50 * DEG, aspect: W / H }, sun);
      shadow.update(head.renderer, scene, [layer.group], {
        eye,
        sun,
        forward: north,
        groundAt: () => 0,
        radius: RADIUS,
      });
      head.renderer.render(scene, camera);
      await gpu!.finish();
      expect(gpu!.errors.slice(errors)).toEqual([]);
      return head.readRgb();
    };
    const only = (shown: Object3D) => {
      skinnedMesh.visible = shown === skinnedMesh;
      rigid.object.visible = shown === rigid.object;
    };

    // The bind pose: the unskinned mesh's light, shadow and place, to the byte.
    only(rigid.object);
    const still = await draw();
    only(skinnedMesh);
    const bound = await draw();
    expect(compare(bound, still).worst).toBeLessThanOrEqual(1);

    // Leaned by its palette: the column moves, and its shadow with it.
    leanColumn(skeleton, 1.2);
    const leaned = await draw();
    expect(compare(leaned, bound, 8).pixels).toBeGreaterThan(300);
    skinned.castShadows = false;
    const alone = await draw();
    skinned.castShadows = true;
    // What the shadow darkens is ground alone; upright and leaned it lies differently.
    expect(compare(leaned, alone, 8).pixels).toBeGreaterThan(100);
    skeleton.pose();
    skinned.castShadows = false;
    const upright = await draw();
    skinned.castShadows = true;
    const shade = (a: Uint8Array, b: Uint8Array) =>
      Uint8Array.from(a, (x, i) => (Math.abs(x - b[i]!) > 8 ? 255 : 0));
    expect(compare(shade(leaned, alone), shade(bound, upright)).pixels).toBeGreaterThan(100);

    // Posed, it is lit by its posed normals: turned by its palette alone, it is the unskinned
    // mesh with the turn in its vertices.
    const turn = new Matrix4().makeRotationY(0.6).setPosition(0.3, 0, 0.2);
    for (let b = 0; b < BONES; b++) turn.toArray(skeleton.palette, b * 16);
    skeleton.commit();
    const posed = await draw();
    expect(compare(posed, bound, 8).pixels).toBeGreaterThan(100);
    const baked = stand(new Mesh(geometry.clone().applyMatrix4(turn), material), 5);
    skinnedMesh.visible = false;
    expect(compare(await draw(), posed).pixels).toBeLessThanOrEqual(5);
    baked.remove();
    skeleton.pose();

    // Two entities, one geometry and one material, each in its own skeleton's pose, in the
    // frame and in the shadow pass.
    const other = new EntitySkeleton(BONES);
    const second = new SkinnedMesh(geometry, material);
    other.bindTo(second);
    leanColumn(other, 0.9);
    skinned.place(at(5, -1.4), up, north);
    const secondEntity = stand(second, 5, 0.6);
    skinnedMesh.visible = true;
    const both = await draw();
    const upright2 = stand(new Mesh(geometry, material), 5, -1.4);
    const bent = geometry.clone();
    const [place, bone, weight] = ['position', 'skinIndex', 'skinWeight'].map((k) =>
      bent.getAttribute(k),
    );
    for (let i = 0; i < place!.count; i++) {
      const by = bone!.getX(i) * weight!.getX(i) + bone!.getY(i) * weight!.getY(i);
      place!.setZ(i, place!.getZ(i) + (0.9 * by) / (BONES - 1));
    }
    const leaned2 = stand(new Mesh(bent, material), 5, 0.6);
    skinnedMesh.visible = second.visible = false;
    expect(compare(await draw(), both).pixels).toBeLessThanOrEqual(5);
    for (const e of [secondEntity, upright2, leaned2]) e.remove();
    skinned.place(at(5), up, north);
    other.dispose();

    // The block's shadow falls on both alike.
    only(skinnedMesh);
    block.object.visible = true;
    const shaded = await draw();
    const middle = (rgb: Uint8Array) => mean(rgb, 0.48, 0.45, 0.52, 0.7)[0]!;
    expect(middle(shaded)).toBeLessThan(0.75 * middle(bound));
    only(rigid.object);
    expect(compare(await draw(), shaded).worst).toBeLessThanOrEqual(1);
    block.object.visible = false;

    // Two meshes on one skeleton, in two passes each: one upload a pose, none while it holds.
    only(skinnedMesh);
    const held = new SkinnedMesh(new BoxGeometry(0.1, 0.1, 1), material);
    const n = held.geometry.getAttribute('position').count;
    held.geometry.setAttribute('skinIndex', geometry.getAttribute('skinIndex').clone());
    held.geometry.setAttribute('skinWeight', geometry.getAttribute('skinWeight').clone());
    expect(geometry.getAttribute('position').count).toBeGreaterThanOrEqual(n);
    skeleton.bindTo(held);
    skinnedMesh.add(held);
    skinned.refresh();
    await draw();
    const before = paletteUploads();
    expect(before).toBeGreaterThan(0);
    leanColumn(skeleton, 0.5);
    await draw();
    expect(paletteUploads() - before).toBe(1);
    await draw();
    expect(paletteUploads() - before).toBe(1);
    skinnedMesh.remove(held);
    skeleton.pose();
    uploads.mockRestore();

    // The dissolve: half the column's pixels, then none. The ground is the layer's own
    // material here, so it goes with it.
    opacity.value = 0.5;
    const half = await draw();
    opacity.value = 0;
    const none = await draw();
    const gone = compare(bound, none, 8).pixels;
    const partly = compare(half, none, 8).pixels;
    expect(partly / gone).toBeGreaterThan(0.4);
    expect(partly / gone).toBeLessThan(0.6);
    opacity.value = 1;

    // One material for every entity under the rock: each takes its own light, as a material
    // that holds that light does.
    const lights = [new IndoorLight(), new IndoorLight()];
    for (const [k, l] of lights.entries()) {
      l.shelter.value = 1;
      l.torches.value.set(0.9 - 0.8 * k, 0.4, 0.1 + 0.8 * k);
    }
    const sharedMaterial = entityMaterial(lighting, { albedo: paint, indoor: 'entity' });
    skinnedMesh.visible = rigid.object.visible = false;
    const pair = lights.map((l, k) => stand(new Mesh(geometry, sharedMaterial), 5, 2 * k - 1, l));
    const together = await draw();
    pair.forEach((e, k) => {
      (e.object as Mesh).material = entityMaterial(lighting, { albedo: paint, indoor: lights[k]! });
    });
    expect(compare(await draw(), together).worst).toBeLessThanOrEqual(1);
    lights[1]!.torches.value.copy(lights[0]!.torches.value);
    expect(compare(await draw(), together, 20).pixels).toBeGreaterThan(100);
    for (const e of pair) e.remove();

    // Instanced: one instance in the entity's place is the mesh itself.
    const many = new InstancedMesh(geometry, material, 1);
    many.setMatrixAt(0, new Matrix4());
    stand(many, 5);
    expect(compare(await draw(), still).worst).toBeLessThanOrEqual(1);

    lighting.atmosphere.dispose();
    shadow.dispose();
    layer.dispose();
  }, 120_000);

  it('casts and fades in the world view, and draws the walker as before', async () => {
    const head = await headlessRenderer(gpu!.device, W, H);
    heads.push(head);
    const errors = gpu!.errors.length;
    const scene = new WorldScene(head.renderer, {
      radius: RADIUS,
      grid: new CubeGrid(16),
      input: false,
    });
    scene.resize(W, H);
    const config = syntheticConfig();
    scene.planetOrbit = config.orbit;
    scene.calendar = config.calendar;
    scene.weather.setGround(config.climate.ground.slice());
    scene.gameTime = scene.clouds.time.value = 100.25 * HOUR;
    // The terrain has no world here, but the scene draws as over one, on level ground at the
    // sea's height: the tunnels, the layers and the objects' shadow pass all run.
    scene.terrainReady = true;
    scene.terrain.displayHeightAt = () => 0;
    scene.terrain.drawnSurfaceAt = () => 0;
    const weather = new WeatherFeed(scene.weather, 'clear');
    weather.setWorld(config);

    const up = latLonToDirection(20 * DEG, 30 * DEG);
    const { east, north } = localFrame(up);
    const foot = up.clone().scale(RADIUS);
    const at = (n: number, e = 0) => foot.clone().addScaled(north, n).addScaled(east, e);
    scene.sun
      .set(0, 0, 0)
      .addScaled(up, Math.sin(40 * DEG))
      .addScaled(north, -Math.cos(40 * DEG) * Math.cos(50 * DEG))
      .addScaled(east, -Math.cos(40 * DEG) * Math.sin(50 * DEG));
    scene.cameraMode = 'observer';
    scene.observer.place(up, 0, 0, 2);
    const material = entityMaterial(scene.lighting, { albedo: paint, side: DoubleSide });
    const ground = new Mesh(new PlaneGeometry(400, 400).rotateX(-Math.PI / 2), material);
    const floor = scene.entities.add(ground, { radius: 300, castShadows: false });
    floor.place(at(0), up, north);

    let placeActors: (eye: Readonly<Vec3d>) => void = () => {};
    scene.beforeDraw = (eye) => placeActors(eye);
    const draw = async () => {
      scene.weatherView = weather.update(scene.gameTime, Infinity);
      scene.render(0);
      await gpu!.finish();
      expect(gpu!.errors.slice(errors)).toEqual([]);
      return head.readRgb();
    };
    if (scene.pipeline) scene.pipeline.animateNoise = false;
    // The first frames compile and settle.
    await draw();
    await draw();

    // The reference walker: placed by itself among the actors, then by the layer.
    const walker = new Walker(RADIUS);
    walker.groundAt = () => 0;
    walker.setPlace(at(6, 0.4), 2.2);
    walker.update(0, scene.chase.target);
    const own = new WalkerFigure(scene.lighting, scene.actorLight);
    scene.actors.add(own.group);
    placeActors = (eye) => own.place(walker, eye);
    const alone = await draw();
    expect(scene.objectShadows.stats.draws).toBe(1);
    own.group.visible = false;
    const bare = await draw();
    expect(compare(alone, bare, 8).pixels).toBeGreaterThan(200);
    const layered = new WalkerFigure(scene.lighting, scene.actorLight, scene.entities);
    placeActors = (eye) => layered.place(walker, eye);
    const through = await draw();
    expect(scene.objectShadows.stats.draws).toBe(1);
    expect(compare(through, alone).worst).toBe(0);
    layered.entity!.remove();

    // Two columns 50 m off, one skinned in the layer, one static among the actors.
    const tall = columnGeometry(BONES).scale(6, 6, 6);
    const skeleton = new EntitySkeleton(BONES);
    const moving = new SkinnedMesh(tall, material);
    skeleton.bindTo(moving);
    const entity = scene.entities.add(moving, { radius: 8, height: 6 });
    entity.place(at(50, -4), up, north);
    const fixed = new Mesh(tall, material);
    fixed.frustumCulled = false;
    fixed.quaternion.copy(scene.entities.group.children.at(-1)!.quaternion);
    scene.actors.add(fixed);
    placeActors = (eye) => placeCameraRelative(fixed, at(50, 4), eye);
    // Each column's middle, by the view it is drawn in: 4 m aside at 50 m, 2 to 8 m up.
    const aspect = W / H;
    const x = (4 / 50 / Math.tan((scene.camera.fov * DEG) / 2) / aspect) * 0.5;
    const columns = (rgb: Uint8Array) => {
      const [moved, stood, air] = [0.5 - x, 0.5 + x, 0.5].map((c) =>
        mean(rgb, c - 0.012, 0.36, c + 0.012, 0.44),
      );
      return { moved: moved!, stood: stood!, air: air! };
    };
    const clear = columns(await draw());
    weather.preset = 'fog';
    scene.resetAtmosphere();
    await draw();
    const fog = columns(await draw());
    expect(apart(clear.moved, clear.stood)).toBeLessThan(4);
    expect(apart(fog.moved, fog.stood)).toBeLessThan(4);
    // The fog takes most of what tells either column from the air behind it.
    expect(apart(clear.moved, clear.air)).toBeGreaterThan(30);
    expect(apart(fog.moved, fog.air)).toBeLessThan(0.4 * apart(clear.moved, clear.air));
    expect(scene.entities.stats).toEqual({ drawn: 2, culled: 0 });
    scene.dispose();
  }, 180_000);
});
