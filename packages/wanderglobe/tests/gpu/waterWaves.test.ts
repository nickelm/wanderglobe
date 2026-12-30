/**
 * Breaking waves, ripples, rain's rings and the mirror on Dawn: the shader's rows are the CPU's;
 * rows of foam roll in on an open coast, toward the shore, and none in a sheltered bay; the wind
 * and the rain roughen the water; the same clock gives the same picture; and quiet water shows the
 * bank behind it through the pipeline's overlay.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshBasicNodeMaterial,
  NoToneMapping,
  PerspectiveCamera,
  QuadMesh,
  Scene,
  Vector3,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { float, floor, fract, Fn, screenUV, vec2, vec3 } from 'three/tsl';
import { DEG, PLANET_RADIUS } from '../../src/core/units';
import type { Vec3d } from '../../src/core/vec3d';
import { placeCameraRelative } from '../../src/render/common/cameraRelative';
import { ClimateTexture } from '../../src/render/common/climateTexture';
import {
  leanPrivateVariables,
  PRIVATE_BYTES_MOST,
  variableBytes,
} from '../../src/render/common/shaderVariables';
import { PlanetLighting } from '../../src/render/world/lighting/planetLighting';
import { PostPipeline } from '../../src/render/world/post/postPipeline';
import { LandShading } from '../../src/render/world/terrain/landShading';
import {
  rowBendsNode,
  rowPhase,
  rowPhaseNode,
  rowShape,
  rowShapeNode,
  rowStrength,
  rowStrengthNode,
  runUpShape,
  runUpShapeNode,
} from '../../src/render/world/water/surface/breakers';
import {
  SWELL_HEIGHT,
  swellAt,
  swellAtNode,
  swellShare,
  swellShareNode,
  swellSlopeNode,
  swellStrength,
  swellStrengthNode,
} from '../../src/render/world/water/surface/swell';
import { mirrorMaterial, mirrorUniforms } from '../../src/render/world/water/surface/mirror';
import { sheetMaterial } from '../../src/render/world/water/surface/sheetMaterial';
import type { SheetMaterial } from '../../src/render/world/water/surface/sheetMaterial';
import { SHEET_ATTRIBUTES } from '../../src/render/world/water/surface/sheetMesh';
import type { SheetAttribute, SheetMesh } from '../../src/render/world/water/surface/sheetMesh';
import { WaterShading } from '../../src/render/world/water/waterShading';
import { samplePoint } from '../helpers/channels';
import { at, buildOnCoast } from '../waterSheets';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';
import type { HeadlessRenderer } from './renderer';

type F = Node<'float'>;
const gpu = await testGpu();
const W = 128;
const H = 96;
/** The sample's beach, away from its river: it falls to the east by 0.004 m/m from x = 2725 m. */
const [SHORE, SOUTH] = [2725, -2500];

describe.skipIf(!gpu)('waves, ripples and the mirror (TSL on Dawn)', () => {
  let head: HeadlessRenderer;
  let pipeline: PostPipeline;
  let lighting: PlanetLighting;
  let look: SheetMaterial;
  let mirror: MeshBasicNodeMaterial;
  const compiled: string[] = [];
  beforeAll(async () => {
    const { device } = gpu!;
    const create = device.createShaderModule.bind(device);
    device.createShaderModule = (d) => {
      compiled.push(d.code);
      return create(d);
    };
    head = await headlessRenderer(device, W, H);
    lighting = new PlanetLighting(PLANET_RADIUS);
    look = sheetMaterial({
      lighting,
      water: new WaterShading(lighting),
      land: new LandShading(),
      climate: new ClimateTexture(),
    });
    pipeline = new PostPipeline(head.renderer);
    pipeline.bloom = pipeline.grading = pipeline.grain = pipeline.dither = false;
    pipeline.animateNoise = false;
    const { rain, clock } = look.uniforms as unknown as { rain: F; clock: F };
    mirror = mirrorMaterial(look.shared, rain, clock, mirrorUniforms(), pipeline);
  }, 300_000);
  afterAll(() => {
    look?.dispose();
    mirror?.dispose();
    pipeline?.dispose();
    head?.dispose();
  });

  const sheets = new Map<string, SheetMesh | null>();
  const sheetAt = (x: number, y: number, strength: number) => {
    const k = at(x, y, 12);
    const id = `${k.x}/${k.y}/${strength}`;
    if (!sheets.has(id)) sheets.set(id, buildOnCoast(k, strength));
    return [id, sheets.get(id)!] as const;
  };
  const meshOf = (sheet: SheetMesh, eye: Vec3d, material: MeshBasicNodeMaterial): Mesh => {
    const g = new BufferGeometry();
    for (const name of Object.keys(SHEET_ATTRIBUTES) as SheetAttribute[])
      g.setAttribute(name, new BufferAttribute(sheet.attributes[name], SHEET_ATTRIBUTES[name]));
    g.setIndex(new BufferAttribute(sheet.index, 1));
    const mesh = new Mesh(g, material);
    mesh.frustumCulled = false;
    mesh.userData.dualS = new Vector3(sheet.dualS.x, sheet.dualS.y, sheet.dualS.z);
    mesh.userData.dualT = new Vector3(sheet.dualT.x, sheet.dualT.y, sheet.dualT.z);
    mesh.userData.cell = sheet.cell;
    placeCameraRelative(mesh, sheet.origin, eye);
    return mesh;
  };
  interface Weather {
    clock?: number;
    wind?: number;
    rain?: number;
    tide?: number;
  }
  const weather = ({ clock = 0, wind = 0, rain = 0, tide = 0 }: Weather) => {
    const u = look.uniforms;
    u.tide.value = tide;
    u.clock.value = clock;
    u.wind.value.set(0, wind, 0);
    u.windSpeed.value = u.swellWind.value = wind;
    u.rain.value = rain;
  };
  const frame = (x: number, y: number, height: number, down: number, fov: number) => {
    const up = samplePoint(x, y);
    const north = samplePoint(x, y + 1000)
      .clone()
      .sub(up);
    north.addScaled(up, -north.dot(up)).normalize();
    const eye = up.clone().scale(PLANET_RADIUS + height);
    lighting.update(eye, up.clone().addScaled(north, 0.8).normalize());
    lighting.atmosphere.bakeSky(head.renderer);
    const camera = new PerspectiveCamera(fov, W / H, 0.5, 20000);
    const over = up.clone().scale(Math.cos(down * DEG));
    over.addScaled(north, Math.sin(down * DEG));
    camera.up.set(over.x, over.y, over.z);
    const to = north.clone().scale(Math.cos(down * DEG));
    to.addScaled(up, -Math.sin(down * DEG));
    camera.lookAt(to.x, to.y, to.z);
    return { up, north, eye, camera };
  };
  /** Straight down on the beach's water, the sea to the east, 0.58 m to the pixel at 60 m. */
  const above = (middle: number, strength: number) => {
    const { eye, camera } = frame(middle, SOUTH, 60, 90, 50);
    const scene = new Scene();
    const seen = new Set<string>();
    for (const dx of [-45, 0, 45])
      for (const dy of [-35, 0, 35]) {
        const [id, sheet] = sheetAt(middle + dx, SOUTH + dy, strength);
        if (sheet && !seen.has(id)) scene.add(meshOf(sheet, eye, look.material));
        seen.add(id);
      }
    return async (o: Weather): Promise<Uint8Array> => {
      weather(o);
      head.renderer.render(scene, camera);
      await gpu!.finish();
      return head.readRgb();
    };
  };
  const PIXEL = (2 * 60 * Math.tan(25 * DEG)) / H;
  /** The share of white in each column. */
  const columns = (a: Uint8Array) =>
    Array.from({ length: W }, (_, c) => {
      let n = 0;
      for (let r = 0; r < H; r++) {
        const q = 3 * (r * W + c);
        if (Math.min(a[q]!, a[q + 1]!, a[q + 2]!) > 140) n++;
      }
      return n / H;
    });
  const mean = (a: readonly number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  /** How much neighboring pixels differ. */
  const rough = (a: Uint8Array) => {
    let sum = 0;
    for (let q = 0; q < a.length - 3; q += 3) sum += Math.abs(a[q + 1]! - a[q + 4]!);
    return sum / (a.length / 3);
  };

  it('works out the rows as the CPU does', async () => {
    const m = new MeshBasicNodeMaterial();
    const x = screenUV.x.mul(100) as unknown as F;
    const st = vec2(120, 340) as unknown as Node<'vec2'>;
    m.colorNode = Fn(() => {
      const p = rowPhaseNode(x, rowBendsNode(st), float(17) as F).toVar();
      const u = fract(p).toVar() as F;
      return vec3(
        rowShapeNode(u, float(0.3) as F).shape,
        rowStrengthNode(floor(p) as F, st),
        runUpShapeNode(u),
      );
    })();
    const quad = new QuadMesh(m);
    const { renderer } = head;
    const mapping = renderer.toneMapping;
    renderer.toneMapping = NoToneMapping;
    quad.render(renderer);
    renderer.toneMapping = mapping;
    const a = await head.readRgb();
    const encode = (v: number) =>
      255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
    for (let c = 0; c < W; c++) {
      const p = rowPhase((100 * (c + 0.5)) / W, 120, 340, 17);
      const n = Math.floor(p);
      // The two may put a row's end on different sides of a pixel.
      if (p - n < 1e-3 || p - n > 1 - 1e-3) continue;
      const want = [rowShape(p - n, 0.3), rowStrength(n, 120, 340), runUpShape(p - n)];
      want.forEach((v, k) =>
        expect(Math.abs(a[3 * c + k]! - encode(v)), `${c} ${k}`).toBeLessThan(3),
      );
    }
    m.dispose();
  }, 300_000);

  it('works out the swell as the CPU does', async () => {
    const m = new MeshBasicNodeMaterial();
    const x = screenUV.x.mul(300) as unknown as F;
    const top = screenUV.y.lessThan(0.5);
    const st = vec2(x.add(400), 900) as unknown as Node<'vec2'>;
    m.colorNode = Fn(() =>
      top.select(
        vec3(
          swellAtNode(st, float(23) as F, x.mul(3) as F).div(2 * SWELL_HEIGHT),
          swellStrengthNode(x.div(100) as F, x.div(15) as F).div(3),
          swellShareNode(x.div(25) as F, x as F),
        ),
        vec3(
          swellSlopeNode(st, float(23) as F, float(0.01) as F)
            .xy.mul(2.5)
            .add(0.5),
          0,
        ),
      ),
    )();
    const quad = new QuadMesh(m);
    const { renderer } = head;
    const mapping = renderer.toneMapping;
    renderer.toneMapping = NoToneMapping;
    quad.render(renderer);
    renderer.toneMapping = mapping;
    const a = await head.readRgb();
    const encode = (v: number) =>
      255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
    for (let c = 0; c < W; c++) {
      const e = (300 * (c + 0.5)) / W;
      const at = (ds: number, dt: number) => swellAt(400 + e + ds, 900 + dt, 23);
      const low = 3 * ((H - 2) * W + c);
      const want = [
        [a[3 * c]!, swellAt(400 + e, 900, 23, 3 * e) / (2 * SWELL_HEIGHT)],
        [a[3 * c + 1]!, swellStrength(e / 100, e / 15) / 3],
        [a[3 * c + 2]!, swellShare(e / 25, e)],
        [a[low]!, (at(0.5, 0) - at(-0.5, 0)) * 2.5 + 0.5],
        [a[low + 1]!, (at(0, 0.5) - at(0, -0.5)) * 2.5 + 0.5],
      ] as const;
      want.forEach(([got, v], k) => expect(Math.abs(got - encode(v)), `${c} ${k}`).toBeLessThan(3));
    }
    m.dispose();
  }, 300_000);

  it('rolls rows of foam in on an open coast, and hardly any in a bay', async () => {
    const middle = SHORE + 30;
    const open = above(middle, 4);
    const bay = above(middle, 0.1);
    // From 8 m off the shore outward.
    const off = (a: Uint8Array) => mean(columns(a).slice(Math.ceil(W / 2 - 22 / PIXEL)));
    const clocks = [4, 5.5, 7, 8.5];
    let [most, faint] = [0, 0];
    for (const clock of clocks) {
      most += off(await open({ clock, wind: 6 })) / clocks.length;
      faint += off(await bay({ clock, wind: 6 })) / clocks.length;
    }
    expect(most).toBeGreaterThan(0.03);
    expect(most).toBeLessThan(0.5);
    expect(faint).toBeLessThan(0.1 * most);
    expect(gpu!.errors).toEqual([]);
  }, 300_000);

  it('moves them toward the shore, and draws a moment the same again', async () => {
    const draw = above(SHORE + 30, 4);
    const a = await draw({ clock: 5, wind: 6 });
    const b = await draw({ clock: 5.8, wind: 6 });
    expect(await draw({ clock: 5, wind: 6 })).toEqual(a);
    const [ca, cb] = [columns(a), columns(b)];
    const from = Math.ceil(W / 2 - 22 / PIXEL);
    const fit = (shift: number) => {
      let sum = 0;
      for (let c = from + 8; c < W - 8; c++) sum += (ca[c]! - cb[c + shift]!) ** 2;
      return sum;
    };
    const shifts = Array.from({ length: 17 }, (_, i) => i - 8);
    const best = shifts.reduce((s, t) => (fit(t) < fit(s) ? t : s));
    // West is toward the shore: 1.0 to 2.5 m/s at this depth.
    expect(best * PIXEL).toBeLessThan(-0.5);
    expect(best * PIXEL).toBeGreaterThan(-3);
  }, 300_000);

  it('roughens the water with the wind and with rain', async () => {
    // From 3 m over the open sea, looking out over it at the sky it mirrors.
    const [x, y] = [3300, SOUTH];
    const { eye, camera } = frame(x, y, 3, 14, 20);
    const scene = new Scene();
    scene.add(meshOf(sheetAt(x, y, 0)[1]!, eye, look.material));
    const [id, next] = sheetAt(x, y + 100, 0);
    if (next && id !== sheetAt(x, y, 0)[0]) scene.add(meshOf(next, eye, look.material));
    const draw = async (o: Weather) => {
      weather(o);
      head.renderer.render(scene, camera);
      await gpu!.finish();
      return head.readRgb();
    };
    const calm = rough(await draw({ clock: 6 }));
    expect(rough(await draw({ clock: 6, wind: 11 }))).toBeGreaterThan(1.3 * calm);
    expect(rough(await draw({ clock: 6, rain: 1 }))).toBeGreaterThan(1.3 * calm);
    expect(gpu!.errors).toEqual([]);
  }, 300_000);

  it('mirrors what stands behind quiet water, less in wind', async () => {
    // From 2 m over the sea a wall in magenta 60 m to the north, 8 m high.
    const [x, y] = [3300, SOUTH];
    const { up, north, eye, camera } = frame(x, y, 2, 8, 50);
    const scene = new Scene();
    scene.backgroundNode = vec3(0.2, 0.3, 0.4);
    const seen = new Set<string>();
    for (const dx of [-60, 0, 60])
      for (const dy of [0, 60, 120]) {
        const [id, sheet] = sheetAt(x + dx, y + dy, 0);
        if (sheet && !seen.has(id)) {
          scene.add(meshOf(sheet, eye, look.material));
          pipeline.overlay.add(meshOf(sheet, eye, mirror));
        }
        seen.add(id);
      }
    const wall = new Mesh(new BoxGeometry(60, 10, 2), new MeshBasicMaterial({ color: 0xff00ff }));
    const foot = up
      .clone()
      .scale(PLANET_RADIUS + 3)
      .addScaled(north, 60);
    placeCameraRelative(wall, foot, eye);
    wall.up.set(up.x, up.y, up.z);
    wall.lookAt(wall.position.clone().add(new Vector3(north.x, north.y, north.z)));
    scene.add(wall);
    /** Magenta under the wall's foot, where the water before it lies: 2° to 10° under the horizon. */
    const shown = async (o: Weather & { off?: boolean }) => {
      weather(o);
      for (const m of pipeline.overlay.children) m.visible = !o.off;
      pipeline.render(scene, camera);
      await gpu!.finish();
      const a = await head.readRgb();
      let sum = 0;
      for (let q = 3 * W * Math.round(H * 0.42); q < a.length; q += 3)
        sum += Math.max(0, Math.min(a[q]!, a[q + 2]!) - a[q + 1]!);
      return sum / (W * H * 0.58);
    };
    const none = await shown({ off: true });
    const calm = await shown({});
    const windy = await shown({ wind: 12 });
    pipeline.overlay.clear();
    expect(calm - none).toBeGreaterThan(3);
    expect(windy - none).toBeLessThan(0.5 * (calm - none));
    expect(gpu!.errors).toEqual([]);
  }, 300_000);

  it('keeps the mirror to two reads of the brushwork, and to Safari’s limit', () => {
    const code = compiled.find((c) => c.includes('@fragment') && c.includes('vMirrorPlace'));
    expect(code).toBeDefined();
    const main = code!.slice(code!.indexOf('@fragment'));
    expect([...main.matchAll(/textureSample/g)]).toHaveLength(2);
    // The mirrored way: 18 steps in one loop, 4 halvings in another, and what was met.
    expect([...main.matchAll(/textureLoad/g)].length).toBeLessThanOrEqual(9);
    const bytes = variableBytes(leanPrivateVariables(code!));
    expect(Math.max(bytes.private, bytes.function)).toBeLessThan(PRIVATE_BYTES_MOST / 4);
  });
});
