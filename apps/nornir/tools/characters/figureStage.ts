/**
 * The stage of `figure.preview.ts` (P-051): the character assets loaded in process, a crowd of
 * dressed people, and the two hosts that draw them on Dawn, the engine's own `WorldScene` over
 * level ground and a plain scene with the proving ground's lights.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import {
  AgXToneMapping,
  Color,
  DirectionalLight,
  HemisphereLight,
  LinearSRGBColorSpace,
  Mesh,
  MeshLambertNodeMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  RenderTarget,
  Scene,
  UnsignedByteType,
  WebGPURenderer,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { vec3 } from 'three/tsl';
import { CubeGrid, DEG, HOUR, latLonToDirection, rng, Vec3d } from '@nickelm/wanderglobe/core';
import { localFrame } from '@nickelm/wanderglobe/edits';
import { entityMaterial, WeatherFeed, WorldScene } from '@nickelm/wanderglobe/render';
import { RADIUS, syntheticConfig } from '@nickelm/wanderglobe/testing/weatherWorld';
import type { CharacterAssets } from '../../src/app/character/assets';
import type { CharacterFigure } from '../../src/app/character/figure';
import type { Reader } from '../../src/app/character/store';
import { sceneSurface } from '../../src/app/character/material';
import type { CharacterSurface } from '../../src/app/character/material';
import { TEXTURE_SIZES } from '../../src/app/character/textures';
import { worldSurface } from '../../src/app/character/worldSurface';
import {
  defaultAppearance,
  randomAppearance,
  typicalLook,
} from '../../src/game/character/appearance';
import type { Appearance } from '../../src/game/character/appearance';
import type { CharacterManifest, SkinnedMesh, TextureSet } from '../../src/game/character/manifest';
import { PEOPLES } from '../../src/game/character/peoples';
import type { BodyFrame } from '../../src/game/character/peoples';
import type { FigureShape } from '../../src/game/character/shapes';
import { foeAppearance, foeKilt, foeKind, foeOutfit, foeShape } from '../../src/game/foes';
import type { FoeKindId } from '../../src/game/foes';
import {
  defaultStart,
  deriveStyle,
  emptyEquipment,
  generateOutfit,
  phonemeNameSource,
  setDrawn,
  startingEquipment,
} from '../../src/game/items';
import type {
  ArmorWeight,
  Equipment,
  OffHandClass,
  StartingDyes,
  WeaponClass,
} from '../../src/game/items';
import { loadForChecks, plainReader } from './checksLoad';

export const SEED = 1983;

const DRAFTS = join(import.meta.dirname, '../out/characters');

/** With DRAFT=1 what `beasts.preview.ts` or `troll.preview.ts` made last, in the place of the committed. */
async function readDrafted(path: string): Promise<ArrayBuffer> {
  if (path.startsWith('draft/'))
    return Uint8Array.from(await readFile(join(DRAFTS, path.slice(6)))).buffer;
  const file = await plainReader.read(path);
  if (path !== 'manifest.json') return file;
  const m = JSON.parse(new TextDecoder().decode(file)) as CharacterManifest;
  const made = JSON.parse(await readFile(join(DRAFTS, 'drafts.json'), 'utf8')) as {
    skinned: SkinnedMesh[];
    textures: TextureSet[];
  };
  const others = <T extends { id: string }>(all: readonly T[], drafts: readonly T[]) =>
    all.filter((x) => !drafts.some((d) => d.id === x.id));
  m.skinned = [
    ...others(m.skinned, made.skinned),
    ...made.skinned.map((d) => ({ ...d, file: `draft.${d.frame}` })),
  ];
  const files = made.skinned.map(({ frame }) => [`draft.${frame}`, `draft/draft-${frame}.glb`]);
  m.files = { ...m.files, ...Object.fromEntries(files) };
  m.textures = [
    ...others(m.textures, made.textures),
    ...made.textures.map((d) => ({
      ...d,
      mask: `draft/${d.mask}`,
      surface: `draft/${d.surface}`,
    })),
  ];
  return Uint8Array.from(new TextEncoder().encode(JSON.stringify(m))).buffer;
}

/** Decodes the pictures with sharp, in the worker's place. */
export const drawnReader: Reader = {
  read: process.env.DRAFT === '1' ? readDrafted : plainReader.read,
  decode: (file, size) =>
    sharp(Buffer.from(file)).resize(size, size).ensureAlpha().raw().toBuffer(),
};

/**
 * The assets with every clip there: a tool poses its figures at once. `surface` is another size
 * for the surfaces' array, to compare with the screen's own (px).
 */
export async function openAssets(
  size: 'full' | 'touch' = 'full',
  surface?: number,
): Promise<CharacterAssets> {
  const sizes = { ...TEXTURE_SIZES[size], ...(surface ? { surface } : {}) };
  return (await loadForChecks(drawnReader, sizes)).assets;
}

export interface Cast {
  people: string;
  frame: BodyFrame;
  weight?: ArmorWeight;
  weapon?: WeaponClass | 'none';
  /** Beside a one-handed weapon; drawn by lot where left out. */
  offHand?: OffHandClass | 'none';
  /** The weapon in the hand; at rest on the body by default. */
  drawn?: boolean;
  /** In underwear. */
  bare?: boolean;
  key?: string;
  /** What of its looks is not drawn but given. */
  look?: Partial<Appearance>;
  /** The shape it is in. */
  shape?: FigureShape;
  /** A foe of this kind, in its kind's looks and gear and, with `true`, in `shape` or its own. */
  foe?: { kind: FoeKindId; shaped?: boolean };
  /** The people's plain member in these starting clothes instead. */
  start?: { set: string; arms: string; dyes?: Partial<StartingDyes> };
}

/** Someone of a people in an outfit of its own, the same at every run. */
export function cast(
  assets: CharacterAssets,
  c: Cast,
  i: number,
): {
  appearance: Appearance;
  equipment: Equipment;
  shape?: FigureShape | null;
  kilt?: string | null;
} {
  const people = PEOPLES.find((p) => p.id === c.people)!;
  const key = c.key ?? `${c.people}/${c.frame}/${i}`;
  if (c.foe) {
    const kind = foeKind(c.foe.kind);
    const rolls = rng(SEED, `figure/foe/${key}`);
    const appearance = { ...foeAppearance(kind, people, rolls.fork('looks')), ...c.look };
    const shape = foeShape(kind, rolls.fork('shape'));
    const names = phonemeNameSource(SEED, 'figure');
    const outfit = rolls.fork('outfit');
    const gear = foeOutfit(kind, people, outfit, SEED, assets.catalog, names, shape);
    const equipment = setDrawn(gear, c.drawn ?? false);
    const kilt = foeKilt(kind, shape);
    return { appearance, equipment, shape: c.foe.shaped ? (c.shape ?? shape) : null, kilt };
  }
  const drawn = randomAppearance(rng(SEED, `figure/${key}`), people, {
    ...assets.available,
    bodies: [{ frame: c.frame }],
  });
  const some = { ...drawn, ...c.look };
  if (c.start) {
    const plain = defaultStart();
    const start = { ...plain, ...c.start, dyes: { ...plain.dyes, ...c.start.dyes } };
    const own = {
      ...defaultAppearance(people),
      ...typicalLook(people, c.frame),
      body: { frame: c.frame },
      ...c.look,
    };
    const gear = startingEquipment(start, people, assets.catalog);
    return { appearance: own, equipment: setDrawn(gear, c.drawn ?? false) };
  }
  if (c.bare) return { appearance: some, equipment: emptyEquipment() };
  const { equipment } = generateOutfit(
    {
      stream: rng(SEED, `figure/outfit/${key}`),
      level: 10 + Math.floor(((i * 17) % 40) / 2),
      style: deriveStyle(SEED, `figure/${key}`),
      weapon: c.weapon ?? 'none',
      ...(c.offHand ? { offHand: c.offHand } : {}),
      ...(c.weight ? { weight: c.weight } : {}),
      people,
    },
    assets.catalog,
    phonemeNameSource(SEED, 'figure'),
  );
  return { appearance: some, equipment: setDrawn(equipment, c.drawn ?? false) };
}

// ---- The renderer ----

export interface Stage {
  readonly renderer: WebGPURenderer;
  readonly errors: string[];
  readonly width: number;
  readonly height: number;
  save(path: string): Promise<void>;
  finish(): Promise<void>;
}

/** Three's renderer on Dawn, drawing to a target it takes for the screen. */
export async function openStage(width: number, height: number): Promise<Stage | null> {
  const { create, globals } = await import('webgpu');
  Object.assign(globalThis, globals);
  const gpu = create([]);
  // Kept from the collector: Dawn goes down with it.
  (globalThis as unknown as { stageGpu: unknown }).stageGpu = gpu;
  const adapter = await gpu.requestAdapter();
  if (!adapter) return null;
  const { maxStorageBufferBindingSize, maxBufferSize } = adapter.limits;
  const device = await adapter.requestDevice({
    requiredLimits: { maxStorageBufferBindingSize, maxBufferSize },
  });
  const errors: string[] = [];
  device.addEventListener('uncapturederror', (e) => {
    errors.push((e as GPUUncapturedErrorEvent).error.message);
  });
  const canvas = {
    width,
    height,
    clientWidth: width,
    clientHeight: height,
    style: {},
    addEventListener() {},
    removeEventListener() {},
  };
  const renderer = new WebGPURenderer({
    device,
    canvas: canvas as unknown as HTMLCanvasElement,
    antialias: false,
    samples: 4,
    reversedDepthBuffer: true,
  });
  await renderer.init();
  (renderer as unknown as { _animation: { setContext(c: unknown): void } })._animation.setContext({
    requestAnimationFrame: () => 0,
    cancelAnimationFrame() {},
  });
  const target = new RenderTarget(width, height, { type: UnsignedByteType, depthBuffer: true });
  target.texture.colorSpace = LinearSRGBColorSpace;
  renderer.setOutputRenderTarget(target);
  renderer.setRenderTarget(target);
  return {
    renderer,
    errors,
    width,
    height,
    async save(path) {
      const data = (await renderer.readRenderTargetPixelsAsync(
        target,
        0,
        0,
        width,
        height,
      )) as Uint8Array;
      await sharp(data, { raw: { width, height, channels: 4 } })
        .removeAlpha()
        .png()
        .toFile(path);
    },
    // The next frame's number, which the page's animation loop counts: without it three keeps the
    // first frame's shadow map.
    async finish() {
      await device.queue.onSubmittedWorkDone();
      (
        renderer as unknown as { _nodes: { nodeFrame: { update(): void } } }
      )._nodes.nodeFrame.update();
    },
  };
}

// ---- The hosts ----

export interface View {
  /** Where the eye is and looks, in meters from the middle of the ground: east, up, north. */
  eye: readonly [number, number, number];
  at: readonly [number, number, number];
  /** Vertical (degrees). */
  fov: number;
  /** The sun's height and its side, degrees clockwise from north. */
  sun: readonly [number, number];
}

export interface Host {
  readonly surface: CharacterSurface;
  /** Stands a figure east and north of the middle, facing a compass direction (degrees). */
  stand(f: CharacterFigure, east: number, north: number, facing: number): void;
  draw(view: View, frames?: number): Promise<void>;
}

const GROUND = [0.105, 0.125, 0.045] as const;

/** The engine's world view over level ground: its light, shadows, air and tone mapping. */
export function worldHost(stage: Stage, assets: CharacterAssets): Host {
  const scene = new WorldScene(stage.renderer, {
    radius: RADIUS,
    grid: new CubeGrid(16),
    input: false,
  });
  scene.resize(stage.width, stage.height);
  const config = syntheticConfig();
  scene.planetOrbit = config.orbit;
  scene.calendar = config.calendar;
  scene.weather.setGround(config.climate.ground.slice());
  scene.gameTime = scene.clouds.time.value = 100.25 * HOUR;
  scene.terrainReady = true;
  scene.terrain.displayHeightAt = () => 0;
  scene.terrain.drawnSurfaceAt = () => 0;
  const weather = new WeatherFeed(scene.weather, 'clear');
  weather.setWorld(config);
  if (scene.pipeline) scene.pipeline.animateNoise = false;
  const up = latLonToDirection(20 * DEG, 30 * DEG);
  const { east, north } = localFrame(up);
  const foot = up.clone().scale(RADIUS);
  const at = (e: number, u: number, n: number) =>
    foot.clone().addScaled(east, e).addScaled(up, u).addScaled(north, n);
  scene.cameraMode = 'observer';
  const floor = new Mesh(
    new PlaneGeometry(400, 400).rotateX(-Math.PI / 2),
    entityMaterial(scene.lighting, { albedo: vec3(...GROUND) as Node<'vec3'> }),
  );
  scene.entities.add(floor, { radius: 300, castShadows: false }).place(at(0, 0, 0), up, north);
  const surface = worldSurface(assets, scene.lighting, stage.renderer);
  return {
    surface,
    stand(f, e, n, facing) {
      if (!f.entity) f.addTo(scene.entities);
      const a = facing * DEG;
      const ahead = new Vec3d().addScaled(north, Math.cos(a)).addScaled(east, Math.sin(a));
      f.place(at(e, 0, n), up, ahead);
    },
    async draw(view, frames = 1) {
      const [elevation, azimuth] = view.sun.map((d) => d * DEG);
      scene.sun
        .set(0, 0, 0)
        .addScaled(up, Math.sin(elevation))
        .addScaled(north, Math.cos(elevation) * Math.cos(azimuth))
        .addScaled(east, Math.cos(elevation) * Math.sin(azimuth));
      const eye = at(...view.eye);
      const ahead = at(...view.at)
        .sub(eye)
        .normalize();
      scene.observer.placeAt(eye, ahead, view.fov * DEG);
      for (let i = 0; i < frames; i++) {
        scene.weatherView = weather.update(scene.gameTime, Infinity);
        scene.render(0);
        await stage.finish();
      }
    },
  };
}

/** A plain scene with the proving ground's lights. */
export function plainHost(stage: Stage, assets: CharacterAssets): Host {
  const scene = new Scene();
  scene.background = new Color('#8fa9bd');
  const sun = new DirectionalLight(0xfff1dc, 2.6);
  scene.add(sun, sun.target, new HemisphereLight(0xc9d8e3, 0x5d6b3a, 1.1));
  const floor = new Mesh(
    new PlaneGeometry(400, 400).rotateX(-Math.PI / 2),
    new MeshLambertNodeMaterial({ color: new Color().setRGB(...GROUND) }),
  );
  floor.receiveShadow = true;
  scene.add(floor);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 80 });
  sun.shadow.normalBias = 0.02;
  stage.renderer.shadowMap.enabled = true;
  const camera = new PerspectiveCamera(40, stage.width / stage.height, 0.1, 500);
  const surface = sceneSurface(assets, sun, stage.renderer);
  return {
    surface,
    stand(f, e, n, facing) {
      scene.add(f.object);
      f.object.position.set(e, 0, -n);
      f.object.rotation.y = Math.PI - facing * DEG;
    },
    async draw(view) {
      stage.renderer.toneMapping = AgXToneMapping;
      const [elevation, azimuth] = view.sun.map((d) => d * DEG);
      sun.position
        .set(
          Math.cos(elevation) * Math.sin(azimuth),
          Math.sin(elevation),
          -Math.cos(elevation) * Math.cos(azimuth),
        )
        .multiplyScalar(40);
      camera.position.set(view.eye[0], view.eye[1], -view.eye[2]);
      camera.fov = view.fov;
      camera.lookAt(view.at[0], view.at[1], -view.at[2]);
      camera.updateProjectionMatrix();
      stage.renderer.render(scene, camera);
      await stage.finish();
    },
  };
}
