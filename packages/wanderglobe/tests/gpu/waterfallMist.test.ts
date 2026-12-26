/**
 * The waterfalls' mist on Dawn, at the sample's fall of 24 m: it draws in the pipeline's overlay and
 * without a pipeline, the same at the same moment, with no value that is not a number; the rainbow
 * stands in it with the sun behind the camera, red outside, and is absent with the sun ahead, under
 * cloud and at night, when the mist is dark; and the shader's bow is the CPU's.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DataUtils,
  MeshBasicNodeMaterial,
  NoToneMapping,
  PerspectiveCamera,
  QuadMesh,
  Scene,
} from 'three/webgpu';
import type { RenderTarget } from 'three/webgpu';
import { float, screenUV, uniform, vec3 } from 'three/tsl';
import { DEG, PLANET_RADIUS } from '../../src/core/units';
import { ClimateTexture } from '../../src/render/common/climateTexture';
import {
  leanPrivateVariables,
  PRIVATE_BYTES_MOST,
  variableBytes,
} from '../../src/render/common/shaderVariables';
import { PlanetLighting } from '../../src/render/world/lighting/planetLighting';
import { PostPipeline } from '../../src/render/world/post/postPipeline';
import { LandShading } from '../../src/render/world/terrain/landShading';
import { bowAngle, bowAt, bowNode } from '../../src/render/world/water/mist/rainbow';
import { attachWaterfallMist } from '../../src/render/world/water/mist/waterfallMist';
import type { WaterfallMist } from '../../src/render/world/water/mist/waterfallMist';
import { WeatherState } from '../../src/render/world/weather/weatherState';
import type { WorldScene } from '../../src/render/world/worldScene';
import { SAMPLE_RADIUS } from '../helpers/channels';
import { FOOT, point, sampleIndex } from '../mistSample';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';
import type { HeadlessRenderer } from './renderer';

const gpu = await testGpu();
const W = 192;
const H = 128;

describe.skipIf(!gpu)('the waterfalls’ mist (TSL on Dawn)', () => {
  let head: HeadlessRenderer;
  let pipeline: PostPipeline;
  let lighting: PlanetLighting;
  let layer: WaterfallMist;
  /** The sun's light past the clouds. */
  const open = uniform(1);
  const compiled: string[] = [];
  const scene = new Scene();
  const camera = new PerspectiveCamera(60, W / H, 0.5, 200_000);
  const [x, y] = FOOT.at;
  const up = point(x, y, 0).normalize();
  /** Downstream, which is north at the sample's fall, and east. */
  const north = point(x, y + 100, 0)
    .sub(point(x, y, 0))
    .normalize();
  const view = {} as { postEnabled: boolean } & Record<string, unknown>;

  beforeAll(async () => {
    const { device } = gpu!;
    const create = device.createShaderModule.bind(device);
    device.createShaderModule = (d) => {
      compiled.push(d.code);
      return create(d);
    };
    expect(SAMPLE_RADIUS).toBe(PLANET_RADIUS);
    head = await headlessRenderer(device, W, H);
    lighting = new PlanetLighting(PLANET_RADIUS);
    lighting.sunVisibility = () => open;
    scene.backgroundNode = vec3(0.05, 0.05, 0.05);
    pipeline = new PostPipeline(head.renderer);
    pipeline.bloom = pipeline.grading = pipeline.grain = pipeline.dither = false;
    pipeline.animateNoise = false;
    Object.assign(view, {
      scene,
      camera,
      lighting,
      pipeline,
      postEnabled: true,
      precipitation: null,
      volumetrics: { quality: 'medium' },
      climate: new ClimateTexture(),
      weatherState: new WeatherState(),
      terrain: {
        currentWorld: { rivers: sampleIndex(), radius: SAMPLE_RADIUS, reliefScale: 1 },
        exaggerationUniform: { value: 1 },
        land: new LandShading(),
      },
      terrainReady: true,
      useTiles: true,
      paused: false,
    });
    layer = attachWaterfallMist(view as unknown as WorldScene);
  }, 300_000);
  afterAll(() => {
    layer?.dispose();
    pipeline?.dispose();
    head?.dispose();
  });

  /**
   * The fall from `away` m downstream and `height` m over its foot, looking level at it; the sun
   * `sun` degrees up behind the camera, or ahead of it.
   */
  const draw = async (o: {
    away?: number;
    height?: number;
    sun?: number;
    ahead?: boolean;
    clock?: number;
    bow?: boolean;
    mist?: boolean;
  }): Promise<Uint8Array> => {
    const { away = 45, height = 4, sun = 30, ahead = false, clock = 20 } = o;
    const eye = point(x, y + away, FOOT.level + height);
    const to = up.clone().scale(Math.sin(sun * DEG));
    to.addScaled(north, (ahead ? -1 : 1) * Math.cos(sun * DEG));
    lighting.update(eye, to, up.clone().scale(-1));
    lighting.atmosphere.bakeSky(head.renderer);
    camera.up.set(up.x, up.y, up.z);
    camera.lookAt(-north.x, -north.y, -north.z);
    layer.clock = clock;
    layer.bow = o.bow === false ? 0 : 1;
    layer.update(eye, 0);
    if (o.mist === false) layer.group.visible = false;
    if (view.postEnabled) pipeline.render(scene, camera);
    else head.renderer.render(scene, camera);
    await gpu!.finish();
    return head.readRgb();
  };
  /** How much brighter `a` is than `b` in a channel, summed over the picture (levels per pixel). */
  const more = (a: Uint8Array, b: Uint8Array, c: number) => {
    let sum = 0;
    for (let q = c; q < a.length; q += 3) sum += a[q]! - b[q]!;
    return sum / (a.length / 3);
  };
  const apart = (a: Uint8Array, b: Uint8Array) => {
    let most = 0;
    for (let q = 0; q < a.length; q++) most = Math.max(most, Math.abs(a[q]! - b[q]!));
    return most;
  };

  it('draws at the foot, the same at the same moment, with a pipeline and without', async () => {
    for (const postEnabled of [true, false]) {
      view.postEnabled = postEnabled;
      const none = await draw({ mist: false });
      const a = await draw({});
      const b = await draw({});
      const later = await draw({ clock: 21 });
      expect(layer.stats).toMatchObject({ falls: 1, near: 1, drawn: 1 });
      expect(layer.stats.cards).toBeGreaterThan(10);
      expect(more(a, none, 1)).toBeGreaterThan(5);
      expect(apart(a, b)).toBe(0);
      expect(apart(a, later)).toBeGreaterThan(8);
    }
    view.postEnabled = true;
    expect(gpu!.errors).toEqual([]);
  }, 300_000);

  it('has a rainbow with the sun behind the camera, red outside, and none with it ahead', async () => {
    const plain = await draw({ bow: false });
    const bow = await draw({});
    // By the angle from the point opposite the sun: which color the bow adds most of.
    const right = [
      camera.matrixWorld.elements[0]!,
      camera.matrixWorld.elements[1]!,
      camera.matrixWorld.elements[2]!,
    ];
    const over = [
      camera.matrixWorld.elements[4]!,
      camera.matrixWorld.elements[5]!,
      camera.matrixWorld.elements[6]!,
    ];
    const tan = Math.tan(30 * DEG);
    const s = lighting.sunDirection.value;
    const sums = { red: [0, 0, 0], blue: [0, 0, 0], off: [0, 0, 0] };
    for (let r = 0; r < H; r++)
      for (let c = 0; c < W; c++) {
        const u = ((2 * (c + 0.5)) / W - 1) * tan * (W / H);
        const v = (1 - (2 * (r + 0.5)) / H) * tan;
        const d = [north.x, north.y, north.z].map((n, k) => -n + u * right[k]! + v * over[k]!);
        const l = Math.hypot(...d);
        const a = bowAngle([d[0]! / l, d[1]! / l, d[2]! / l], [s.x, s.y, s.z]);
        const to =
          a > 42.1 && a < 42.7
            ? sums.red
            : a > 40.1 && a < 40.7
              ? sums.blue
              : a > 44 && a < 48
                ? sums.off
                : null;
        if (to)
          for (let k = 0; k < 3; k++)
            to[k]! += bow[3 * (r * W + c) + k]! - plain[3 * (r * W + c) + k]!;
      }
    expect(sums.red[0]).toBeGreaterThan(2 * sums.red[2]!);
    expect(sums.red[0]).toBeGreaterThan(100);
    expect(sums.blue[2]).toBeGreaterThan(sums.blue[1]!);
    expect(sums.blue[2]).toBeGreaterThan(100);
    expect(sums.off).toEqual([0, 0, 0]);
    // The sun ahead: the point opposite it is behind the camera.
    expect(apart(await draw({ ahead: true }), await draw({ ahead: true, bow: false }))).toBe(0);
  }, 300_000);

  it('has no rainbow under cloud or at night, and at night the mist is dark', async () => {
    open.value = 0.2;
    expect(apart(await draw({}), await draw({ bow: false }))).toBe(0);
    open.value = 1;
    const night = { sun: -25 };
    const dark = await draw(night);
    expect(apart(dark, await draw({ ...night, bow: false }))).toBe(0);
    // Without a moon it is no brighter than the gray behind it.
    const none = await draw({ ...night, mist: false });
    for (const c of [0, 1, 2]) expect(more(dark, none, c)).toBeLessThan(0);
  }, 300_000);

  it('has no value that is not a number, from inside the mist or toward the point opposite the sun', async () => {
    // The least pixels covered: half a meter from the foot, looking at the curtain, every card is
    // behind the lens; at 3 km a pixel is 27 m wide, as wide as the fall.
    for (const { least, ...o } of [
      { away: 6, height: 5, sun: 1, least: 1000 },
      { away: 0.5, height: 1, sun: 30, least: 0 },
      { away: 45, height: 4, sun: 0, least: 1000 },
      { away: 3000, height: 200, sun: 40, least: 1 },
      { away: 30, height: 4, sun: -8, least: 1000 },
    ]) {
      await draw(o);
      const target = (pipeline as unknown as { overlayTarget: RenderTarget }).overlayTarget;
      const half = (await head.renderer.readRenderTargetPixelsAsync(
        target,
        0,
        0,
        W,
        H,
      )) as Uint16Array;
      let bad = 0;
      let covered = 0;
      for (let q = 0; q < half.length; q += 4) {
        const c = [0, 1, 2, 3].map((k) => DataUtils.fromHalfFloat(half[q + k]!));
        if (c.some((v) => !Number.isFinite(v) || v < 0)) bad++;
        if (c[3]! > 0) covered++;
        expect(c[3]).toBeLessThanOrEqual(1.001);
      }
      expect(bad, JSON.stringify(o)).toBe(0);
      expect(covered, JSON.stringify(o)).toBeGreaterThanOrEqual(least);
    }
    expect(gpu!.errors).toEqual([]);
  }, 300_000);

  it('works out the bow as the CPU does', async () => {
    const m = new MeshBasicNodeMaterial();
    m.colorNode = bowNode(screenUV.x.mul(20).add(37) as unknown as ReturnType<typeof float>);
    const quad = new QuadMesh(m);
    const { renderer } = head;
    const mapping = renderer.toneMapping;
    renderer.toneMapping = NoToneMapping;
    quad.render(renderer);
    renderer.toneMapping = mapping;
    const a = await head.readRgb();
    const encode = (v: number) =>
      255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.min(1, v) ** (1 / 2.4) - 0.055);
    for (let c = 0; c < W; c++) {
      const want = bowAt((20 * (c + 0.5)) / W + 37);
      for (let k = 0; k < 3; k++)
        expect(Math.abs(a[3 * c + k]! - encode(want[k]!))).toBeLessThan(2);
    }
    m.dispose();
  }, 300_000);

  it('keeps to one read of the brushwork and one of the depth, and to Safari’s limit', async () => {
    await draw({});
    const code = compiled.find((c) => c.includes('@fragment') && c.includes('vMistPaint'));
    expect(code).toBeDefined();
    const main = code!.slice(code!.indexOf('@fragment'));
    expect([...main.matchAll(/textureSample/g)]).toHaveLength(1);
    expect([...main.matchAll(/textureLoad/g)].length).toBeLessThanOrEqual(1);
    const bytes = variableBytes(leanPrivateVariables(code!));
    expect(Math.max(bytes.private, bytes.function)).toBeLessThan(PRIVATE_BYTES_MOST / 4);
  }, 300_000);
});
