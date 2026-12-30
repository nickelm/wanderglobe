/**
 * The proving ground's view (WP-2.143): the layout's meshes, the plain figure, a sun with
 * one shadow map, the sky's light, a sky dome and fog, drawn by three's WebGPU renderer (Rule 7)
 * with the camera at the origin (Rule 4).
 *
 * - **Placement.** Every mesh is built relative to the patch's anchor (`meshes.ts`); each frame
 *   the group is placed at the anchor less the eye, and the figure at its feet less the eye, both
 *   subtracted in float64 (`placeCameraRelative`). The sun's light and its shadow camera follow
 *   the figure, in the same eye-relative frame.
 * - **Light.** A directional sun, warm white, from the south-west at 50°, its shadow map
 *   covering 60 m round the figure; a hemisphere light from the midday sky (`#C9D8E3`) over the
 *   grass's bounce. Lambert shading on flat faces; AgX tone mapping, as the world view's.
 * - **Air.** A sky dome from the midday sky at the horizon to a deeper blue overhead, and fog of
 *   the horizon's color from 80 m to 600 m, so the patch's edge melts into it.
 * - **Night** (`night`, WP-2.161: the panel's toggle, for the rules that ask whether the sun is
 *   down). The same scene under a third of the exposure and a cold, weak sun for a moon: enough
 *   to tell it is night and to see by, no night sky.
 * - **Budgets** (a phone's): about 9,000 triangles drawn (the patch's grid is most of them), one
 *   shadow map of 2048² (1024² on a touch screen), the pixel ratio capped at 2.
 *
 * Not the world view's own lighting (`PlanetLighting`, the atmosphere, the painted ramp): the
 * page keeps to three's lights so it opens in a second and runs on a phone.
 */
import {
  AgXToneMapping,
  BackSide,
  BufferAttribute,
  CanvasTexture,
  Color,
  DirectionalLight,
  DoubleSide,
  Fog,
  Group,
  HemisphereLight,
  Matrix4,
  Mesh,
  MeshBasicNodeMaterial,
  MeshLambertNodeMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PointLight,
  Scene,
  SphereGeometry,
  Sprite,
  SpriteNodeMaterial,
  SRGBColorSpace,
  Vector3,
  WebGPURenderer,
} from 'three/webgpu';
import { DEG, Vec3d } from '@nickelm/wanderglobe/core';
import { localFrame } from '@nickelm/wanderglobe/edits';
import {
  CarriedGlow,
  CarriedLight,
  libraryModel,
  modelGeometry,
  placeCameraRelative,
} from '@nickelm/wanderglobe/render';
import type { ProvingGround, PoolPiece } from '../../game/proving';
import { labelSpot, PALETTE, provingGeometry, waterSurface } from './meshes';

/** The sun: azimuth clockwise from north and elevation (rad). */
const SUN_AZIMUTH = 220 * DEG;
const SUN_ELEVATION = 50 * DEG;
/** The shadow camera's half width round the figure (m). */
const SHADOW_HALF = 30;
const FOG_NEAR = 80;
const FOG_FAR = 600;
/** The sun by day, and what stands in for the moon: its color and strength, and the exposure. */
const DAY = { color: 0xfff1dc, light: 2.6, exposure: 1 };
/** The player's light at an exposure of 1 (candela; it falls with the distance, not its square). */
const LAMP = 4;
const NIGHT = { color: 0xa9bfe6, light: 1.5, exposure: 0.42 };
/** The page's two lights: the sun's color and strength, and the picture's exposure. */
export const PROVING_LIGHT = { day: DAY, night: NIGHT } as const;

export interface FigurePose {
  /** Unit direction under the feet and the feet's height above sea level (m). */
  spot: Readonly<Vec3d>;
  height: number;
  heading: number;
  /** Distance walked (m) and speed (m/s), for the stride's bob. */
  walked: number;
  speed: number;
  /** The body's lean about its feet (rad): forward positive, a wind-up leans it back (WP-2.126). */
  lean?: number;
}

/** Something drawn with the scene that places itself relative to the eye before each frame. */
export interface SceneExtra {
  place(eye: Readonly<Vec3d>): void;
}

export class ProvingScene {
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  /** Triangles in the scene's meshes (the figure's and the dome's included). */
  readonly triangles: number;
  private readonly world = new Group();
  /** The plain figure, until the player's character is there (`hero.ts`). */
  readonly figure = new Group();
  /** The figure's body under its root, turned about the feet to lean it. */
  private readonly figureLean = new Group();
  /** Drawn with the scene: placed relative to the eye each frame (the training dummies). */
  readonly extras: SceneExtra[] = [];
  private readonly sky: Mesh;
  readonly sun = new DirectionalLight(DAY.color, DAY.light);
  private dark = false;
  /** The player's light (T), here a light of three's own, and the wisp it is seen by. */
  readonly carried = new CarriedLight();
  private readonly glow = new CarriedGlow(this.carried);
  private readonly lamp = new PointLight(this.carried.color, 0, this.carried.end, 1);
  private readonly sunDir = new Vec3d();
  private readonly feet = new Vec3d();
  private readonly tmp = new Vec3d();
  private readonly basis = new Matrix4();
  private readonly fwd = new Vector3();
  private readonly up = new Vector3();
  private readonly right = new Vector3();

  constructor(
    readonly renderer: WebGPURenderer,
    readonly ground: ProvingGround,
    shadowSize: number,
  ) {
    renderer.toneMapping = AgXToneMapping;
    renderer.toneMappingExposure = 1;
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;

    this.camera = new PerspectiveCamera(50, 1, 0.1, 3000);
    const horizon = new Color(PALETTE.sky);
    this.scene.background = horizon;
    this.scene.fog = new Fog(horizon, FOG_NEAR, FOG_FAR);

    // The ground and its pieces, one mesh, and the pools' water over them.
    const geometry = provingGeometry(ground);
    const solid = new Mesh(geometry, new MeshLambertNodeMaterial({ vertexColors: true }));
    solid.castShadow = solid.receiveShadow = true;
    this.world.add(solid);
    let triangles = geometry.getAttribute('position').count / 3;
    for (const p of ground.layout.pieces.filter((q): q is PoolPiece => q.kind === 'pool')) {
      const g = waterSurface(ground, p);
      const water = new Mesh(
        g,
        new MeshLambertNodeMaterial({
          vertexColors: true,
          transparent: true,
          opacity: 0.72,
          depthWrite: false,
        }),
      );
      water.receiveShadow = true;
      water.renderOrder = 1;
      this.world.add(water);
      triangles += g.getAttribute('position').count / 3;
    }
    this.labels();
    this.scene.add(this.world);

    // The reference figure: the engine's `figure-walker` model, its colors lit by the sun.
    const model = modelGeometry(libraryModel('figure-walker'));
    const body = new Mesh(
      model,
      new MeshLambertNodeMaterial({ vertexColors: true, side: DoubleSide }),
    );
    body.castShadow = true;
    body.frustumCulled = false;
    this.figureLean.add(body);
    this.figure.add(this.figureLean);
    this.scene.add(this.figure);
    triangles += model.getAttribute('position').count / 3;

    // The sky dome round the eye: the horizon's color to a deeper blue overhead.
    const dome = new SphereGeometry(2000, 24, 12);
    const pos = dome.getAttribute('position');
    const colors = new Float32Array(pos.count * 3);
    const zenith = new Color(PALETTE.zenith);
    const c = new Color();
    const o = ground.origin;
    for (let i = 0; i < pos.count; i++) {
      const v = new Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize();
      const up = Math.max(0, v.x * o.x + v.y * o.y + v.z * o.z);
      c.copy(horizon).lerp(zenith, Math.pow(up, 0.6));
      colors.set([c.r, c.g, c.b], i * 3);
    }
    dome.setAttribute('color', new BufferAttribute(colors, 3));
    this.sky = new Mesh(
      dome,
      new MeshBasicNodeMaterial({
        vertexColors: true,
        side: BackSide,
        fog: false,
        depthWrite: false,
      }),
    );
    this.sky.renderOrder = -1;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
    triangles += (dome.index ? dome.index.count : pos.count) / 3;
    this.triangles = triangles;

    // The sun, from the south-west, and the sky's light.
    const { east, north } = localFrame(o);
    this.sunDir
      .copy(o)
      .scale(Math.sin(SUN_ELEVATION))
      .addScaled(north, Math.cos(SUN_ELEVATION) * Math.cos(SUN_AZIMUTH))
      .addScaled(east, Math.cos(SUN_ELEVATION) * Math.sin(SUN_AZIMUTH));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(shadowSize, shadowSize);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -SHADOW_HALF;
    sc.right = sc.top = SHADOW_HALF;
    sc.near = 1;
    sc.far = 400;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target);
    const hemi = new HemisphereLight(PALETTE.sky, PALETTE.grassDark, 1.1);
    hemi.position.set(o.x, o.y, o.z);
    this.scene.add(hemi);
    this.scene.add(this.lamp, this.glow.mesh);
  }

  /** Whether the scene is lit as at night. */
  get night(): boolean {
    return this.dark;
  }

  set night(on: boolean) {
    this.dark = on;
    const sky = on ? NIGHT : DAY;
    this.sun.color.setHex(sky.color);
    this.sun.intensity = sky.light;
    this.renderer.toneMappingExposure = sky.exposure;
  }

  /** The pieces' labels: small dark panels with white text, facing the camera. */
  private labels(): void {
    for (const p of this.ground.layout.pieces) {
      if (!p.label) continue;
      const at = labelSpot(p as unknown as { kind: string } & Record<string, unknown>);
      if (!at) continue;
      const canvas = document.createElement('canvas');
      const font = 44;
      const ctx = canvas.getContext('2d')!;
      ctx.font = `600 ${font}px ui-monospace, Consolas, monospace`;
      const w = Math.ceil(ctx.measureText(p.label).width) + 28;
      canvas.width = w;
      canvas.height = font + 22;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.62)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.font = `600 ${font}px ui-monospace, Consolas, monospace`;
      ctx.fillStyle = '#f2f2f2';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.label, 14, canvas.height / 2 + 2);
      const texture = new CanvasTexture(canvas);
      texture.colorSpace = SRGBColorSpace;
      const sprite = new Sprite(
        new SpriteNodeMaterial({ map: texture, fog: false, transparent: true, depthWrite: false }),
      );
      const h = 0.55;
      sprite.scale.set((h * canvas.width) / canvas.height, h, 1);
      const pt = this.ground.point(at[0], at[1], at[2], this.tmp).sub(this.ground.anchor);
      sprite.position.set(pt.x, pt.y, pt.z);
      sprite.renderOrder = 2;
      this.world.add(sprite);
    }
  }

  /** Sizes the drawing to the window, the pixel ratio capped at 2. */
  resize(width: number, height: number): void {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  /** Draws a frame from `eye` (planet-centered, m) along `forward` with `up`, the figure at `pose`. */
  draw(
    eye: Readonly<Vec3d>,
    forward: Readonly<Vec3d>,
    up: Readonly<Vec3d>,
    fov: number,
    pose: FigurePose,
  ): void {
    const cam = this.camera;
    cam.fov = fov / DEG;
    cam.updateProjectionMatrix();
    cam.position.set(0, 0, 0);
    cam.up.set(up.x, up.y, up.z);
    cam.lookAt(forward.x, forward.y, forward.z);

    placeCameraRelative(this.world, this.ground.anchor, eye);

    // The figure at its feet, a small bob on the stride, facing its heading.
    this.feet.copy(pose.spot).scale(this.ground.radius + pose.height);
    if (pose.speed > 0.05)
      this.feet.addScaled(pose.spot, 0.03 * Math.abs(Math.sin(pose.walked * 4)));
    placeCameraRelative(this.figure, this.feet, eye);
    const { east, north } = localFrame(pose.spot);
    this.tmp
      .set(0, 0, 0)
      .addScaled(north, Math.cos(pose.heading))
      .addScaled(east, Math.sin(pose.heading));
    this.fwd.set(this.tmp.x, this.tmp.y, this.tmp.z);
    this.up.set(pose.spot.x, pose.spot.y, pose.spot.z);
    // The model frame: +x forward, +y up, +z to the right.
    this.right.copy(this.fwd).cross(this.up);
    this.basis.makeBasis(this.fwd, this.up, this.right);
    this.figure.quaternion.setFromRotationMatrix(this.basis);
    // Leaning forward turns the head toward +x: about +z, negative.
    this.figureLean.rotation.z = -(pose.lean ?? 0);
    for (const x of this.extras) x.place(eye);

    const open = this.renderer.toneMappingExposure;
    placeCameraRelative(this.lamp, this.carried.at, eye);
    this.lamp.intensity = (LAMP * this.carried.level) / open;
    this.glow.update(eye, open);

    // The sun's light and shadow camera over the figure.
    const t = this.figure.position;
    this.sun.target.position.copy(t);
    this.sun.position.set(
      t.x + this.sunDir.x * 200,
      t.y + this.sunDir.y * 200,
      t.z + this.sunDir.z * 200,
    );
    this.sun.target.updateMatrixWorld();
    this.renderer.render(this.scene, cam);
  }
}
