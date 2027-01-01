/**
 * A stage for the settlement kit without a world (P-065): a grassy plain under the engine's own
 * sky, sun and object shadows, a small town laid out by hand, and a `GrownLayer` that draws it.
 * `tools/grownKit.preview.ts` renders it and `tests/gpu/kitScene.test.ts` measures it.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kitUrl } from '../src/render/common/kit/kitFiles';
import { parseKit } from '../src/render/common/kit/kitGlb';
import type { Kit } from '../src/render/common/kit/kitGlb';
import type { V3 } from '../src/world/settlements/grown/warp';
import type { KitManifest } from '../src/world/settlements/grown/kitManifest';
import { AgXToneMapping, BufferGeometry, Mesh, PerspectiveCamera, Scene } from 'three/webgpu';
import type { WebGPURenderer } from 'three/webgpu';
import { DEG, PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { CellWriter, hash01, planBasis } from '../src/render/common/kit/cellMesh';
import { SLOT_INDEX } from '../src/render/common/kit/kitGlb';
import { PlanMesh } from '../src/render/common/kit/paving';
import { ClimateTexture } from '../src/render/common/climateTexture';
import { EffectsSystem } from '../src/render/world/effects/effectsSystem';
import { GrownLayer } from '../src/render/world/city/grownLayer';
import { ALWAYS, shellMaterial } from '../src/render/world/city/kitMaterial';
import { setPacked, slotColors } from '../src/render/world/city/kitProps';
import { LanternLights } from '../src/render/world/city/lanternLights';
import { CarriedGlow, CarriedLight } from '../src/render/world/lighting/carriedLight';
import { ObjectShadow, setObjectShadows } from '../src/render/world/lighting/objectShadow';
import { PlanetLighting } from '../src/render/world/lighting/planetLighting';
import { PostPipeline } from '../src/render/world/post/postPipeline';
import { LandShading } from '../src/render/world/terrain/landShading';
import { MATERIAL } from '../src/workers/materialKit';
import { RockKind } from '../src/world/geology/rocks';
import { SettlementFrame } from '../src/world/settlements/frame';
import { composeHouse } from '../src/world/settlements/grown/compose';
import { PACKS } from '../src/world/settlements/grown/packs';
import type {
  GrownPlan,
  GrownStreet,
  House,
  HouseType,
  Prop,
  RetainingRun,
  StairFlight,
} from '../src/world/settlements/grown/types';
import { sampleHouse } from './grownHouseSamples';

/** The plain's height over the sphere (m), and a soft roll over it. */
export const PLAIN = 40;
export const roll = (x: number, y: number) => PLAIN + 0.5 * Math.sin(x / 23) * Math.cos(y / 31);

const TYPES: [HouseType, number][] = [
  ['cottage', 5],
  ['townhouse', 6],
  ['workshop', 2],
  ['shop', 3],
  ['farmhouse', 1],
  ['barn', 1],
];
const SIZE: Partial<Record<HouseType, [number, number, number]>> = {
  cottage: [4.4, 3, 1],
  townhouse: [4.2, 4, 2],
  workshop: [4.8, 3.4, 1],
  shop: [4, 3.8, 2],
  farmhouse: [6, 3.6, 1],
  barn: [6, 4, 1],
  inn: [8, 4.8, 2],
  smithy: [5, 3.6, 1],
  hall: [9, 5, 2],
};

/** A house's record with a plan's defaults. */
export function record(i: number, type: HouseType, x: number, y: number, angle: number): House {
  const [halfLength, halfWidth, stories] = SIZE[type] ?? [4.4, 3.2, 1];
  const floorZ = roll(x, y) + 0.45;
  return {
    id: `stage/building/${i}`,
    type,
    x,
    y,
    angle,
    halfLength,
    halfWidth,
    floorZ,
    lowZ: floorZ - 0.6,
    frontZ: floorZ - 0.45,
    lowSide: 'back',
    stories,
    wing: null,
    seed: Math.floor(hash01(i, 77) * 4294967296),
    era: 0,
    built: 900 + Math.floor(hash01(i, 5) * 300),
    state: 'sound',
    wealth: 0.25 + 0.7 * hash01(i, 6),
    trade: null,
    name: null,
    reason: null,
    quarter: 0,
    plot: i,
    partyLeft: false,
    partyRight: false,
  };
}

interface Laid {
  houses: House[];
  props?: Prop[];
  streets?: { points: number[]; halfWidth: number; surface: GrownStreet['surface'] }[];
  walls?: RetainingRun[];
  stairs?: StairFlight[];
  square?: number[];
  lanterns?: number[];
  hearths?: number[];
}

/** A plan of what is given, everything the layer does not read left empty. */
export function planOfParts(p: Laid, pack = 'medieval-north'): GrownPlan {
  const streets = p.streets ?? [];
  return {
    key: 'stage',
    name: 'Stage',
    streets: streets.map((s) => ({ points: s.points })),
    buildings: [],
    grown: {
      pack,
      past: {
        founded: 700,
        presentYear: 1200,
        stone: RockKind.Granite,
        events: [],
      },
      streets: streets.map((s, i) => ({
        id: `stage/street/${i}`,
        role: 'street',
        name: '',
        reason: '',
        halfWidth: s.halfWidth,
        surface: s.surface,
        era: 0,
        z: s.points.filter((_, k) => k % 2 === 0).map((x, k) => roll(x, s.points[k * 2 + 1]!)),
      })),
      houses: p.houses,
      props: p.props ?? [],
      walls: p.walls ?? [],
      stairs: p.stairs ?? [],
      benches: [],
      plots: [],
      walk: {
        nodes: new Float32Array(),
        links: new Uint32Array(),
        areas: p.square ? [{ kind: 'square', outline: p.square, z: PLAIN }] : [],
      },
      hearths: p.hearths ?? [],
      lanterns: p.lanterns ?? [],
    },
  } as unknown as GrownPlan;
}

const prop = (
  part: string,
  x: number,
  y: number,
  angle: number,
  seed: number,
  scale = 1,
): Prop => ({
  part,
  x,
  y,
  z: roll(x, y),
  angle,
  stretch: 1,
  scale,
  grade: 0,
  seed,
  solid: false,
});

/**
 * A town of `rows` streets a block apart, cobbled, with houses along both sides and gardens
 * behind: about 2 × `rows` × length / 12 houses.
 */
export function stageTown(rows = 5, length = 190, fence = 'fence-wattle'): GrownPlan {
  const houses: House[] = [];
  const props: Prop[] = [];
  const streets: NonNullable<Laid['streets']> = [];
  const lanterns: number[] = [];
  const hearths: number[] = [];
  const depth = 38;
  for (let r = 0; r < rows; r++) {
    const y0 = (r - (rows - 1) / 2) * depth;
    const wind = (x: number) => y0 + 3 * Math.sin(x / 29 + r);
    const points: number[] = [];
    for (let x = -length / 2; x <= length / 2; x += 9) points.push(x, wind(x));
    streets.push({ points, halfWidth: r === (rows - 1) >> 1 ? 3 : 2.2, surface: 'cobble' });
    for (const side of [1, -1]) {
      let x = -length / 2 + 6;
      while (x < length / 2 - 6) {
        const i = houses.length;
        let pick = hash01(i, 1) * TYPES.reduce((n, t) => n + t[1], 0);
        const type = TYPES.find((t) => (pick -= t[1]) < 0)![0];
        const [hl, hw] = SIZE[type]!;
        x += hl;
        const y = wind(x) + side * (streets[r]!.halfWidth + 1.4 + hw);
        // The front (−v) looks at the street.
        const h = record(i, type, x, y, side > 0 ? 0 : Math.PI);
        houses.push(h);
        hearths.push(x + 1, y, h.floorZ + 8.5);
        if (i % 4 === 0) lanterns.push(x, y - side * (hw + 0.6), h.floorZ + 2.4);
        const back = y + side * (hw + 5);
        for (let k = 0; k < 4; k++)
          props.push(prop(fence, x - hl + 2 * k + 1, back, 0, i * 10 + k));
        if (i % 3 === 0)
          props.push(prop(i % 2 ? 'tree:oak' : 'tree:birch', x, back - side * 1.6, i, i, 0.5));
        if (i % 2 === 0) props.push(prop('barrel', x + hl - 0.6, y - side * (hw + 0.5), i, i + 7));
        x += hl + 0.8 + 1.6 * hash01(i, 2);
      }
    }
  }
  streets.push({
    points: [0, (-rows * depth) / 2, 1, 0, 0, (rows * depth) / 2],
    halfWidth: 2,
    surface: 'cobble',
  });
  return planOfParts({ houses, props, streets, lanterns, hearths });
}

/** Where the middle of a pack's one street runs (y at x, m). */
const STREET_WIND = (x: number) => 1.6 * Math.sin(x / 31);

/**
 * One street of a pack's houses, every type of it once or more, at the sizes its rules ask for:
 * for a pack that no town uses yet. Homes and shops are repeated between the great houses.
 */
export function stageStreet(id: string, surface: GrownStreet['surface'] = 'dirt'): GrownPlan {
  const pack = PACKS[id]!;
  const rows: HouseType[][] = [
    'cottage townhouse shop farmhouse workshop townhouse inn cottage smithy storehouse barn'.split(
      ' ',
    ) as HouseType[],
    'shop townhouse farmhouse cottage guildhall shop townhouse shrine cottage hall mill shed gatehouse'.split(
      ' ',
    ) as HouseType[],
  ];
  const houses: House[] = [];
  const lanterns: number[] = [];
  const HALF = 2.6;
  const wind = STREET_WIND;
  // A house on posts keeps room for the stair before it, and has air between it and the next.
  // So does one whose entry stands out from under low eaves.
  const low = 'barge' in (Object.values(pack.roofs)[0] ?? {});
  const [back, gap] = pack.damp ? [2.7, 1.9] : low ? [1, 1.3] : [0.5, 0.5];
  rows.forEach((row, k) => {
    const side = k ? -1 : 1;
    let x = -86;
    for (const type of row.filter((t) => pack.houses[t])) {
      const i = houses.length;
      const h = sampleHouse(pack, type, 11 + i, { wealth: 0.2 + 0.75 * hash01(i, 3) });
      x += h.halfLength;
      const deep = pack.houses[type]!.entry ? 1.6 : 0;
      const y = wind(x) + side * (HALF + back + deep + h.halfWidth);
      const front = roll(x, y - side * h.halfWidth);
      const plinth = pack.houses[type]!.plinth;
      Object.assign(h, { id: `stage/building/${i}`, plot: i, x, y, angle: side > 0 ? 0 : Math.PI });
      Object.assign(h, { floorZ: front + plinth, frontZ: front });
      const corners = [-1, 1].flatMap((a) =>
        [-1, 1].map((b) => roll(x + a * h.halfLength, y + b * h.halfWidth)),
      );
      h.lowZ = Math.min(front, ...corners);
      houses.push(h);
      // Before the wall, or under the eave of a veranda.
      const off = pack.damp ? -0.9 : 0.4;
      if (i % 3 === 0) lanterns.push(x, y - side * (h.halfWidth + off), h.floorZ + 2.2);
      x += h.halfLength + gap + 0.9 * hash01(i, 2);
    }
  });
  // Behind the second row: two fallen houses, a poor one with an open court and three in one row.
  const apart = (type: HouseType, x: number, seed: number, o: Partial<House>) => {
    const i = houses.length;
    const h = sampleHouse(pack, type, seed, o);
    const y = BEHIND + h.halfWidth;
    const z = roll(x, BEHIND);
    const own = { id: `stage/building/${i}`, plot: i, x: x + h.halfLength, y, angle: 0 };
    const up = pack.damp ? pack.houses[type]!.plinth : 0.3;
    houses.push({ ...h, ...own, floorZ: z + up, frontZ: z, lowZ: Math.min(z, roll(x, y)) });
    return x + 2 * h.halfLength;
  };
  const yard: Prop[] = [];
  if (low) {
    // A farmstead by itself instead: its longhouse, a store house, a barn and a shed.
    const end = apart('farmhouse', 20, 6, { wealth: 0.6 });
    apart('storehouse', end + 7, 4, { wealth: 0.5 });
    apart('shed', end + 18, 5, { wealth: 0.4 });
    apart('barn', 5, 7, { wealth: 0.4 });
    const put = (part: string, x: number, y: number, angle = 0) =>
      yard.push(prop(part, x, y, angle, yard.length + 1));
    put('woodpile', end - 5, BEHIND - 0.9);
    put('haystack', 13, BEHIND - 5);
    put('trough', end + 3, BEHIND - 2, 0.3);
    for (let x = 4; x < end + 24; x += 2.4)
      if (Math.abs(x - end + 9) > 3) put('fence-rail', x, BEHIND - 13);
  } else {
    let next = apart('farmhouse', 20, 5, { state: 'ruined' }) + 4;
    next = apart('cottage', next, 3, { state: 'burnt' }) + 5;
    next = apart('farmhouse', next, 9, { wealth: 0.12 }) + 5;
    for (const [k, type] of (['townhouse', 'cottage', 'townhouse'] as const).entries())
      next = apart(type, next, 31 + k, { partyLeft: k > 0, partyRight: k < 2 });
  }
  // The layer hides a far cell that lies wholly before its band, and with it the shadows its shells
  // cast; a shed in each quarter, out of the pictures, keeps the cells wide enough.
  for (const [x, y] of [
    [250, 250],
    [250, -250],
    [-250, 250],
    [-250, -250],
  ] as const) {
    const i = houses.length;
    const h = sampleHouse(pack, 'shed', i);
    const z = roll(x, y);
    houses.push({ ...h, id: `stage/building/${i}`, plot: i, x, y, floorZ: z, lowZ: z, frontZ: z });
  }
  const points: number[] = [];
  for (let x = -96; x <= 96; x += 6) points.push(x, wind(x));
  if (pack.damp)
    return planOfParts(
      { houses, lanterns, props: trees(houses, 'palm-green', 'broadleaf'), streets: [] },
      id,
    );
  const hearths: number[] = [];
  if (low) {
    // None on the side the pictures look from.
    yard.push(...trees(houses, 'birch', 'fir', 80).filter((t) => t.y > 0 || t.x > 5));
    const manifest = readKit(id)?.manifest ?? null;
    for (const h of houses)
      for (const [x, y, z] of composeHouse(h, pack, manifest, RockKind.Granite).smokes)
        hearths.push(...planPoint(h, x, z), h.floorZ + y);
  }
  return planOfParts(
    { houses, lanterns, hearths, props: yard, streets: [{ points, halfWidth: HALF, surface }] },
    id,
  );
}

/** The trees that stand round a village: behind its houses and between them. */
function trees(houses: readonly House[], most: string, some: string, count = 150): Prop[] {
  const out: Prop[] = [];
  for (let i = 0; i < count; i++) {
    const x = -115 + 230 * hash01(i, 101);
    const y = -62 + 124 * hash01(i, 103);
    const clear = houses.every(
      (h) => Math.abs(h.x - x) > h.halfLength + 2.2 || Math.abs(h.y - y) > h.halfWidth + 2.6,
    );
    if (!clear || Math.abs(y - STREET_WIND(x)) < 9) continue;
    const kind = `tree:${hash01(i, 107) < 0.62 ? most : some}`;
    out.push(prop(kind, x, y, i, i, 0.75 + 0.5 * hash01(i, 109)));
  }
  return out;
}

/** How far south of the first plan a second one lies (m): a whole wave of `roll`. */
export const BESIDE = -2 * Math.PI * 31;

/** Where the stage's further houses front the open ground behind its street (y, m). */
export const BEHIND = -78;

/** A point of a house's build frame on the plan. */
export function planPoint(h: House, x: number, z: number): [number, number] {
  const [c, s] = [Math.cos(h.angle), Math.sin(h.angle)];
  return [h.x + c * x + s * z, h.y + s * x - c * z];
}

/** The kit of a pack, or of its own name, and its manifest from the disk, or null without one. */
export function readKit(pack: string): { kit: Kit; manifest: KitManifest } | null {
  const id = PACKS[pack]?.kit ?? pack;
  const url = kitUrl(id);
  const json = join(import.meta.dirname, `../src/data/settlements/${id}.kit.json`);
  if (!url || !existsSync(fileURLToPath(url)) || !existsSync(json)) return null;
  const b = readFileSync(fileURLToPath(url));
  return {
    kit: parseKit(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer),
    manifest: JSON.parse(readFileSync(json, 'utf8')) as KitManifest,
  };
}

/** The ground's normal in the plan's build frame (x, up, −y). */
function slopeOf(ground: (x: number, y: number) => number, x: number, y: number): V3 {
  const dx = (ground(x + 2, y) - ground(x - 2, y)) / 4;
  const dy = (ground(x, y + 2) - ground(x, y - 2)) / 4;
  const l = Math.sqrt(dx * dx + dy * dy + 1);
  return [-dx / l, 1 / l, dy / l];
}

/** The scene: sky, sun, plain, shadows and the layer under test. */
export class KitStage {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(50, 16 / 9, 0.1, 400_000);
  readonly lighting = new PlanetLighting();
  private readonly lanterns = new LanternLights();
  /** The light a player carries, off until raised, and its wisp. */
  readonly carried = new CarriedLight();
  private readonly glow = new CarriedGlow(this.carried);
  readonly shadow = new ObjectShadow(true);
  readonly land = new LandShading();
  readonly climate = new ClimateTexture();
  readonly layer: GrownLayer;
  readonly effects: EffectsSystem;
  readonly frame: SettlementFrame;
  readonly eye = new Vec3d();
  readonly forward = new Vec3d();
  readonly pipeline: PostPipeline | null;
  private readonly sun = new Vec3d();
  /** The eye's height over the ground (m). */
  private above = 0;
  private readonly plain: Mesh;
  private people: Mesh | null = null;
  private readonly at: Vec3d;
  /** The ground's height at the middle (m). */
  private readonly level: number;

  constructor(
    private readonly renderer: WebGPURenderer,
    post = true,
    /** The ground's height over the sphere (m) at (x, y). */
    private readonly ground: (x: number, y: number) => number = roll,
    /** What the plain is covered with: grass, bare earth, or grass with a trodden street in it. */
    private readonly cover: 'leaf' | 'earth' | 'damp' = 'leaf',
    /** Texels a side of the earthen surfaces' textures. */
    earthTexels = 512,
  ) {
    this.level = ground(0, 0);
    renderer.toneMapping = AgXToneMapping;
    const lat = 52 * DEG;
    this.frame = new SettlementFrame([0, Math.sin(lat), Math.cos(lat)], PLANET_RADIUS);
    this.lighting.localLight = (relative) => this.lanterns.at(relative);
    this.lighting.carried = this.carried;
    this.scene.add(this.glow.mesh);
    setObjectShadows(this.shadow, process.env.SHADOWS);
    this.lighting.objectShadow = (p, n, r, o) => this.shadow.visibility(p, n, r, o);
    this.scene.backgroundNode = this.lighting.atmosphere.skyNode();
    // The place has weather of its own only for the impostors: no snow on the stage.
    this.layer = new GrownLayer(
      this.lighting,
      { land: this.land, climate: this.climate },
      null,
      earthTexels,
    );
    this.layer.lanternLights = this.lanterns;
    this.effects = new EffectsSystem(this.lighting, PLANET_RADIUS);
    this.effects.groundAt = () => this.level;
    this.layer.effects = this.effects;
    this.scene.add(this.layer.group, this.effects.group);
    this.at = this.point(0, 0, this.level);
    this.plain = this.makePlain();
    this.scene.add(this.plain);
    this.pipeline = post ? new PostPipeline(renderer) : null;
    this.effects.overlay = this.pipeline;
    this.setSun(38, 200);
  }

  /** The planet-centered point at the plain's (x, y) and height `z` over the sphere (m). */
  point(x: number, y: number, z: number): Vec3d {
    const d = this.frame.toSphere(x, y);
    return new Vec3d(d[0], d[1], d[2]).scale(PLANET_RADIUS + z);
  }

  /** The frame of a second plan, `BESIDE` m off, on the same ground. */
  beside(): SettlementFrame {
    return new SettlementFrame(this.frame.toSphere(0, BESIDE), PLANET_RADIUS);
  }

  /** The sun at an elevation and a compass azimuth (degrees). */
  setSun(elevation: number, azimuth: number): void {
    const { east, north, cx, cy, cz } = this.frame;
    const e = Math.cos(elevation * DEG) * Math.sin(azimuth * DEG);
    const n = Math.cos(elevation * DEG) * Math.cos(azimuth * DEG);
    const u = Math.sin(elevation * DEG);
    this.sun.set(
      east[0] * e + north[0] * n + cx * u,
      east[1] * e + north[1] * n + cy * u,
      east[2] * e + north[2] * n + cz * u,
    );
  }

  /** Stands the eye at (x, y), `up` m over the plain, looking at another such point. */
  look(from: [number, number, number], to: [number, number, number], fov = 50): void {
    this.above = from[2];
    this.eye.copy(this.point(from[0], from[1], this.ground(from[0], from[1]) + from[2]));
    const f = this.point(to[0], to[1], this.ground(to[0], to[1]) + to[2])
      .sub(this.eye)
      .normalize();
    this.forward.copy(f);
    const up = this.eye.clone().normalize();
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(0, 0, 0);
    this.camera.up.set(up.x, up.y, up.z);
    this.camera.lookAt(f.x, f.y, f.z);
    this.camera.updateMatrixWorld();
  }

  /** Lets the layer build until nothing is pending; its frames. */
  settle(most = 4000): number {
    this.layer.buildBudgetMs = 500;
    for (let k = 1; k <= most; k++) {
      this.updateLayer();
      if (this.layer.stats.pending === 0) return k;
    }
    throw new Error(`stage: ${this.layer.stats.pending} still pending`);
  }

  updateLayer(): void {
    const up = this.eye.clone().normalize();
    const { fov, aspect } = this.camera;
    this.layer.update(this.eye, this.above, {
      eye: this.eye,
      forward: this.forward,
      up,
      fovY: fov * DEG,
      aspect,
    });
  }

  /** What the renderer drew in the last `draw`: the plain and the sky among it. */
  readonly counted = { draws: 0, triangles: 0, shadowDraws: 0, shadowTriangles: 0 };

  /** Draws a frame, `dt` s after the last. */
  draw(dt = 1 / 30): void {
    this.step(dt);
    const { info } = this.renderer;
    info.autoReset = false;
    info.reset();
    this.shadow.update(this.renderer, this.scene, [this.layer.group], {
      eye: this.eye,
      sun: this.sun,
      forward: this.forward,
      groundAt: () => this.level,
      radius: PLANET_RADIUS,
    });
    this.counted.shadowDraws = info.render.drawCalls;
    this.counted.shadowTriangles = info.render.triangles;
    if (this.pipeline) {
      this.pipeline.sunElevation.value = this.lighting.sunElevation;
      this.pipeline.render(this.scene, this.camera);
    } else this.renderer.render(this.scene, this.camera);
    this.counted.draws = info.render.drawCalls;
    this.counted.triangles = info.render.triangles;
  }

  /** Advances the light, the layer and the smoke without drawing. */
  step(dt: number): void {
    const { lighting } = this;
    lighting.update(this.eye, this.sun);
    this.carried.update(this.eye);
    this.glow.update(this.eye);
    lighting.atmosphere.sky.setCelestial(lighting.sunElevation, lighting.night, 0.5, 0, 7.3);
    lighting.atmosphere.bakeSky(this.renderer);
    this.updateLayer();
    this.plain.position.set(this.at.x - this.eye.x, this.at.y - this.eye.y, this.at.z - this.eye.z);
    this.people?.position.copy(this.plain.position);
    const height = (this.renderer.domElement as { height?: number }).height ?? 540;
    this.effects.update(this.renderer, {
      eye: this.eye,
      dt,
      wind: new Vec3d(this.frame.east[0], this.frame.east[1], this.frame.east[2]).scale(1.5),
      pixelAngle: (this.camera.fov * DEG) / height,
    });
  }

  /** The plain: a grid of grass, 4 m near the middle and coarser outward. */
  private makePlain(): Mesh {
    const spot = { x: 0, y: 0, half: 3000, z: this.level, frame: this.frame };
    const out = new PlanMesh(spot);
    const line: number[] = [];
    const fine = this.cover === 'damp' ? 1.5 : 4;
    for (let v = 0; v <= 3000; v += v < 100.5 ? fine : v < 240 ? 4 : v < 480 ? 16 : 180)
      line.push(v);
    const cuts = [
      ...line
        .slice(1)
        .reverse()
        .map((v) => -v),
      ...line,
    ];
    const n = cuts.length;
    for (const y of cuts)
      for (const x of cuts)
        out.vertex(
          out.at(x, y, this.ground(x, y)),
          slopeOf(this.ground, x, y),
          x,
          y,
          SLOT_INDEX[this.cover === 'damp' ? this.trodden(x, y) : this.cover],
          1,
        );
    for (let j = 0; j + 1 < n; j++)
      for (let i = 0; i + 1 < n; i++) {
        const a = j * n + i;
        out.triangle(a, a + 1, a + n + 1);
        out.triangle(a, a + n + 1, a + n);
      }
    const damp = this.cover === 'damp';
    const colors = slotColors(
      damp ? { leaf: '#5E7038', earth: '#7D6647' } : { leaf: '#6F7C45', earth: '#A48A60' },
    );
    return this.meshOf(out, colors);
  }

  /** Whether feet keep the grass away: on the street, and in patches before the houses. */
  private trodden(x: number, y: number): 'leaf' | 'earth' {
    const off = Math.abs(y - STREET_WIND(x));
    const patch = 0.5 + 0.5 * Math.sin(x / 5.3) * Math.sin(y / 3.1 + x / 11);
    return Math.abs(x) < 100 && off < 4 + 9 * patch ? 'earth' : 'leaf';
  }

  /** People of 1.8 m, for scale, at (x, y, z) triples of the plan. */
  addPeople(at: number[]): void {
    const out = new PlanMesh({ x: 0, y: 0, half: 3000, z: this.level, frame: this.frame });
    const N = 10;
    const form: [number, number, number][] = [
      [0, 0.2, 0],
      [0.9, 0.15, 0],
      [1.42, 0.23, 0],
      [1.5, 0.07, 0],
      [1.56, 0.07, 1],
      [1.62, 0.115, 1],
      [1.72, 0.115, 1],
      [1.8, 0.0, 1],
    ];
    for (let k = 0; k < at.length; k += 3) {
      let prev: number[] = [];
      for (const [up, r, head] of form) {
        const ring = Array.from({ length: N + 1 }, (_, i) => {
          const a = (2 * Math.PI * i) / N;
          const [c, s] = [Math.cos(a), Math.sin(a)];
          const p = out.at(at[k]! + r * c, at[k + 1]! + r * s * 0.75, at[k + 2]! + up);
          return out.vertex(p, [c, 0, -s], a, up, head ? SLOT_INDEX.post : SLOT_INDEX.cloth);
        });
        for (let i = 0; i < N && prev.length; i++) {
          out.triangle(prev[i]!, prev[i + 1]!, ring[i + 1]!);
          out.triangle(prev[i]!, ring[i + 1]!, ring[i]!);
        }
        prev = ring;
      }
    }
    this.people = this.meshOf(out, slotColors({ cloth: '#55636F', post: '#6A4B36' }));
    this.scene.add(this.people);
  }

  private meshOf(out: PlanMesh, colors: ReturnType<typeof slotColors>): Mesh {
    const w = new CellWriter();
    const o = this.at;
    w.add(out.finish(), planBasis(this.frame, 0, 0, this.level, 0, [o.x, o.y, o.z]), {
      colors,
      lit: 0,
      seed: 1,
      material: MATERIAL.none,
    });
    const g = new BufferGeometry();
    const p = w.finish();
    setPacked(g, {
      attributes: [
        { name: 'position', array: p.position },
        { name: 'kitNormal', array: p.kitNormal },
        { name: 'kitColor', array: p.kitColor },
        { name: 'kitUv', array: p.kitUv },
        { name: 'kitId', array: p.kitId },
      ],
      index: p.index,
    });
    const mesh = new Mesh(g, shellMaterial(this.lighting, null));
    mesh.frustumCulled = false;
    mesh.userData.kit = { band: ALWAYS(), level: 0 };
    return mesh;
  }

  dispose(): void {
    this.layer.dispose();
    this.effects.dispose();
    this.shadow.dispose();
    this.lighting.atmosphere.dispose();
  }
}
