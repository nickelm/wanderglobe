/**
 * Mist, spray and the rainbow at the world's waterfalls (docs/water/waterfall-mist.md): a layer of
 * its own behind a switch, as the water's surface is. In the app it comes with that surface
 * (`?waterMist=0` or `1` for itself), in the render preview with `WATER_MIST=1`. Nothing is made
 * and nothing is drawn unless `attachWaterfallMist` is called.
 *
 * Each frame the falls within their range are dealt their cards (`mistCards.ts`), the farthest
 * card first, into one buffer that one draw shows (`mistMaterial.ts`). The cards are drawn in the
 * post pipeline's overlay, over the scene and its clouds and under the rain and the snow; without
 * a pipeline they are drawn in the scene itself. With no fall in range nothing is drawn, and a
 * frame costs a comparison per fall once the camera has moved some way.
 */
import {
  BufferAttribute,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
} from 'three/webgpu';
import type { MeshBasicNodeMaterial } from 'three/webgpu';
import { Vec3d } from '../../../../core/vec3d';
import { earthElevation } from '../../../../world/climate';
import type { WaterFeature } from '../../../../world/water/features';
import { WaterIndex } from '../../../../world/water/waterIndex';
import { surfaceTemperature } from '../../../common/seasons';
import { dustExtinction } from '../../weather/weatherState';
import type { WorldScene } from '../../worldScene';
import { brushTexture } from '../surface/brushTexture';
import { forgetMesh } from '../../../common/dropMesh';
import { MIST_AMOUNTS } from './mistAmounts';
import { MIST_KINDS, mistCard, mistCardAt, mistCount } from './mistCards';
import { MIST_ATTRIBUTES, mistMaterial, mistUniforms } from './mistMaterial';
import type { MistFall } from './mistPlaces';
import { mistFall } from './mistPlaces';

export const MIST_LAYER = {
  /** The most cards drawn. */
  cards: 384,
  /** The most falls drawn, the nearest first. */
  falls: 8,
  /**
   * A cloud this many pixels high in a picture of 1080 lines has all its cards; a smaller one
   * fewer, down to this share.
   */
  fullPixels: 150,
  fewest: 0.4,
  /** The spray is gone where the cloud is this small, and whole from the second on (pixels). */
  sprayPixels: [14, 45] as [number, number],
  /** A fall's mist fades out over this last share of its range. */
  fade: 0.3,
  /** The list of falls near is made again when the camera has moved this far (m). */
  step: 60,
  /** No mist from a fall in ice: whole at the first day's temperature (°C), none at the second. */
  frost: [-5, -10] as [number, number],
  /** The share of the cards at a low quality, and at half the particles (`qualityGovernor.ts`). */
  low: 0.6,
};

export interface WaterfallMistStats {
  /** Falls in the world with a mist, those in range, and those drawn. */
  falls: number;
  near: number;
  drawn: number;
  cards: number;
  /** This thread's time in the last frame (ms). */
  ms: number;
}

type Scene = Pick<
  WorldScene,
  | 'scene'
  | 'terrain'
  | 'lighting'
  | 'climate'
  | 'camera'
  | 'weatherState'
  | 'pipeline'
  | 'postEnabled'
  | 'precipitation'
  | 'volumetrics'
  | 'terrainReady'
  | 'useTiles'
  | 'paused'
>;

/** The longest range of any fall (m). */
const LONGEST = MIST_AMOUNTS.range[1];

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** How much of a fall runs free of ice, 0 to 1, at a day's temperature (°C). */
export const running = (temperature: number): number =>
  1 - smooth(-MIST_LAYER.frost[0], -MIST_LAYER.frost[1], -temperature);

interface Near {
  fall: MistFall;
  /** 0 to 1: how much of it runs, and how near its range's end it lies. */
  strength: number;
  distance: number;
}

/** Numbers per card in each attribute. */
const WORDS = 4;

export class WaterfallMist {
  readonly group = new Group();
  readonly stats: WaterfallMistStats = { falls: 0, near: 0, drawn: 0, cards: 0, ms: 0 };
  /** The mist's clock (s): the same moment gives the same cards. */
  clock = 0;
  /** Scales the number of cards; each then takes more or less of the light. */
  density = 1;
  /** A wind (m/s, world axes) to use in place of the weather's, for previews and tests. */
  wind: Readonly<Vec3d> | null = null;

  /** The rainbow's strength: 1 as painted, 0 none. */
  bow = 1;

  private readonly uniforms = mistUniforms();
  private readonly geometry = new InstancedBufferGeometry();
  private readonly attributes: InstancedBufferAttribute[];
  private readonly brush = brushTexture();
  /** The overlay's mesh, and the scene's own for a view without a pipeline. */
  private overlay: { mesh: Mesh; of: unknown } | null = null;
  private direct: Mesh | null = null;
  private places: readonly WaterFeature[] | null = null;
  private index: WaterIndex | null = null;
  private falls: (MistFall | null | undefined)[] = [];
  private lips: Float64Array = new Float64Array(0);
  private near: Near[] = [];
  private readonly listedAt = new Vec3d(Infinity, 0, 0);
  private last = Number.NaN;
  private warming = true;
  private readonly rel = new Vec3d();
  private readonly card = mistCard();
  /** The frame's cards before they are ordered: `WORDS` × 4 numbers each, and their distances. */
  private readonly cards = new Float32Array(MIST_LAYER.cards * WORDS * MIST_ATTRIBUTES.length);
  private readonly depth = new Float64Array(MIST_LAYER.cards);
  private readonly climate = new Float32Array(4);

  constructor(private readonly view: Scene) {
    const g = this.geometry;
    g.setAttribute(
      'position',
      new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3),
    );
    g.setIndex([0, 1, 2, 2, 1, 3]);
    g.instanceCount = 0;
    this.attributes = MIST_ATTRIBUTES.map((name) => {
      const a = new InstancedBufferAttribute(new Float32Array(MIST_LAYER.cards * WORDS), WORDS);
      a.setUsage(DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    });
    this.group.name = 'waterfall mist';
    this.group.visible = false;
  }

  /** Deals and places the cards for a frame seen from `eye` (m, planet-centered). */
  update(eye: Readonly<Vec3d>, now = performance.now()): void {
    const { view, stats } = this;
    if (!view.paused && Number.isFinite(this.last))
      this.clock += Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    stats.near = stats.drawn = stats.cards = stats.ms = 0;
    const world = view.terrain.currentWorld;
    const index = world?.rivers instanceof WaterIndex ? world.rivers : null;
    if (index !== this.index) this.setWorld(index);
    const shown =
      index !== null &&
      stats.falls > 0 &&
      view.terrainReady &&
      view.useTiles &&
      view.terrain.exaggerationUniform.value === 1;
    if (!shown || !world) {
      this.group.visible = false;
      return;
    }
    const t0 = performance.now();
    if (!(eye.distanceTo(this.listedAt) < MIST_LAYER.step)) this.list(eye, world.radius);
    const n = this.near.length > 0 ? this.deal(eye) : 0;
    this.show(n);
    stats.ms = performance.now() - t0;
  }

  private setWorld(index: WaterIndex | null): void {
    this.index = index;
    this.places = index ? index.places.filter((p) => p.kind === 'waterfall') : null;
    const places = this.places ?? [];
    this.lips = Float64Array.from(places.flatMap((p) => [p.x, p.y, p.z]));
    this.falls = new Array<MistFall | null | undefined>(places.length).fill(undefined);
    this.near = [];
    this.listedAt.set(Infinity, 0, 0);
    this.stats.falls = places.length;
  }

  /** Finds the falls whose mist may show from about `eye`. */
  private list(eye: Readonly<Vec3d>, radius: number): void {
    this.listedAt.copy(eye);
    this.near = [];
    const r = eye.length();
    const { step } = MIST_LAYER;
    for (let i = 0; i < this.falls.length; i++) {
      const x = this.lips[3 * i]! * r - eye.x;
      const y = this.lips[3 * i + 1]! * r - eye.y;
      const z = this.lips[3 * i + 2]! * r - eye.z;
      // No range is longer than the longest; beyond it a fall is not even looked up.
      if (x * x + y * y + z * z > (LONGEST + step) ** 2) continue;
      const place = this.places![i]!;
      const fall = (this.falls[i] ??= mistFall(place, this.index!.source, radius, i));
      if (!fall) continue;
      const distance = fall.foot.distanceTo(eye);
      if (distance > fall.size.range + step) continue;
      this.near.push({ fall, strength: 0, distance });
    }
  }

  /** Writes the frame's cards into the buffer, the farthest first; returns their number. */
  private deal(eye: Readonly<Vec3d>): number {
    const { view, stats, card, rel } = this;
    const state = view.weatherState;
    for (const f of this.near) {
      f.distance = f.fall.foot.distanceTo(eye);
      const { range } = f.fall.size;
      f.strength =
        (1 - smooth(1 - MIST_LAYER.fade, 1, f.distance / range)) *
        running(this.temperature(f.fall)) *
        this.underCloud(f.fall, eye);
    }
    this.near.sort((a, b) => a.distance - b.distance);
    stats.near = this.near.length;
    this.uniforms.murk.value = state.fog.value + dustExtinction(state.dust.value);
    this.uniforms.bow.value = this.bow;
    // Pixels per radian in a picture of 1080 lines.
    const sharp = 1080 / (2 * Math.tan((view.camera.fov * Math.PI) / 360));
    const quality =
      this.density *
      (view.volumetrics.quality === 'low' ? MIST_LAYER.low : 1) *
      (view.precipitation && view.precipitation.density < 1 ? MIST_LAYER.low : 1);
    const w = this.wind ?? state.wind.value;
    const most = MIST_LAYER.cards;
    const size = WORDS * MIST_ATTRIBUTES.length;
    let n = 0;
    for (const { fall, strength, distance } of this.near) {
      if (stats.drawn >= MIST_LAYER.falls || n >= most) break;
      if (!(strength > 0.004)) continue;
      stats.drawn++;
      const { foot, up, out, side } = fall;
      const wind = {
        out: w.x * out.x + w.y * out.y + w.z * out.z,
        side: w.x * side.x + w.y * side.y + w.z * side.z,
        up: 0,
      };
      const pixels = (fall.size.height * sharp) / Math.max(1, distance);
      const { fewest, fullPixels, sprayPixels } = MIST_LAYER;
      const detail = quality * Math.max(fewest, Math.min(1, pixels / fullPixels));
      const spray = smooth(sprayPixels[0], sprayPixels[1], pixels);
      for (const kind of MIST_KINDS) {
        if (kind === 'spray' && spray === 0) continue;
        const count = mistCount(fall, kind) * detail;
        for (let i = 0; i < count && n < most; i++) {
          mistCardAt(fall, kind, i, this.clock, wind, card, Math.min(1, detail));
          // The last card comes in as the others make room for it.
          const cover =
            card.cover * strength * Math.min(1, count - i) * (kind === 'spray' ? spray : 1);
          if (!(cover > 0.004)) continue;
          rel
            .subVectors(foot, eye)
            .addScaled(out, card.out)
            .addScaled(side, card.side)
            .addScaled(up, card.up);
          const o = n * size;
          const c = this.cards;
          c[o] = rel.x;
          c[o + 1] = rel.y;
          c[o + 2] = rel.z;
          c[o + 3] = card.radius;
          c[o + 4] = card.stretch;
          c[o + 5] = Math.cos(card.turn);
          c[o + 6] = Math.sin(card.turn);
          c[o + 7] = Math.min(0.95, cover);
          c[o + 8] = card.u;
          c[o + 9] = card.v;
          c[o + 10] = card.worn;
          c[o + 11] = card.bright;
          // Away from the cloud's middle, a little under its foot.
          const { height, reach } = fall.size;
          const a = (card.out - 0.3 * reach) / height;
          const b = card.side / (0.5 * fall.width + height);
          const d = card.up / height + 0.25;
          const l = Math.sqrt(a * a + b * b + d * d) || 1;
          c[o + 12] = (out.x * a + side.x * b + up.x * d) / l;
          c[o + 13] = (out.y * a + side.y * b + up.y * d) / l;
          c[o + 14] = (out.z * a + side.z * b + up.z * d) / l;
          c[o + 15] = card.up;
          this.depth[n++] = rel.lengthSq();
        }
      }
    }
    this.order(n, size);
    stats.cards = n;
    return n;
  }

  /** Copies the cards into the draw's buffers, the farthest first. */
  private order(n: number, size: number): void {
    const turn = Array.from({ length: n }, (_, i) => i);
    turn.sort((a, b) => this.depth[b]! - this.depth[a]!);
    this.attributes.forEach((attribute, k) => {
      const to = attribute.array as Float32Array;
      turn.forEach((from, i) => {
        const o = from * size + k * WORDS;
        for (let q = 0; q < WORDS; q++) to[i * WORDS + q] = this.cards[o + q]!;
      });
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, n * WORDS);
      attribute.needsUpdate = n > 0;
    });
  }

  /** The day's temperature at a fall (°C). */
  private temperature(fall: MistFall): number {
    const { view } = this;
    const { land } = view.terrain;
    const c = view.climate.sampleAt(fall.up, this.climate);
    const { radius, reliefScale } = view.terrain.currentWorld!;
    const height = earthElevation(fall.foot.length() - radius, c[3]!, reliefScale);
    const phase = land.seasonPhase.value;
    return (
      surfaceTemperature(c[0]!, c[1]!, height, fall.up.y, phase) + land.temperatureOffset.value
    );
  }

  /**
   * The overlay lies over the clouds as well: from above their base a fall under them is hidden
   * as far as they close the sky.
   */
  private underCloud(fall: MistFall, eye: Readonly<Vec3d>): number {
    const local = this.view.weatherState.local;
    if (!local || !Number.isFinite(local.cloudBase)) return 1;
    const over = eye.length() - fall.foot.length() - local.cloudBase;
    return 1 - Math.min(1, Math.max(0, local.cloudCover)) * smooth(-50, 300, over);
  }

  /** Puts `n` cards where this view draws them. */
  private show(n: number): void {
    const { view, group } = this;
    const pipeline = view.postEnabled ? view.pipeline : null;
    // The first frame draws one card of no cover, so that the shaders are compiled before a fall
    // comes into view.
    const warm = this.warming && n === 0;
    this.warming = false;
    if (n === 0 && !warm) {
      group.visible = false;
      return;
    }
    if (warm) for (const a of this.attributes) (a.array as Float32Array).fill(0, 0, WORDS);
    if (pipeline && this.overlay?.of !== pipeline) {
      this.drop(this.overlay?.mesh ?? null);
      const mesh = this.meshOf(
        mistMaterial(view.lighting, this.brush, this.uniforms, pipeline.sceneDistance),
      );
      this.overlay = { mesh, of: pipeline };
    }
    if (!pipeline)
      this.direct ??= this.meshOf(mistMaterial(view.lighting, this.brush, this.uniforms, null));
    const parent = pipeline ? pipeline.overlay : view.scene;
    if (group.parent !== parent) parent.add(group);
    if (this.overlay) this.overlay.mesh.visible = pipeline !== null;
    if (this.direct) this.direct.visible = pipeline === null;
    this.geometry.instanceCount = Math.max(1, n);
    group.visible = true;
  }

  private meshOf(material: MeshBasicNodeMaterial): Mesh {
    const mesh = new Mesh(this.geometry, material);
    mesh.name = material.name;
    mesh.frustumCulled = false;
    // Under the rain and the snow, over the scene's own water.
    mesh.renderOrder = material.depthTest ? 1 : -1;
    this.group.add(mesh);
    return mesh;
  }

  private drop(mesh: Mesh | null): void {
    if (!mesh) return;
    mesh.removeFromParent();
    forgetMesh(mesh);
    (mesh.material as MeshBasicNodeMaterial).dispose();
  }

  dispose(): void {
    this.group.removeFromParent();
    this.drop(this.overlay?.mesh ?? null);
    this.drop(this.direct);
    this.overlay = this.direct = null;
    this.geometry.dispose();
    this.brush.dispose();
  }
}

/**
 * Puts the mist at `view`'s waterfalls (the flag is the caller's). Call `update` each frame before
 * the draw (`WorldScene.beforeDraw`) and `dispose` before the scene's.
 */
export function attachWaterfallMist(view: WorldScene): WaterfallMist {
  return new WaterfallMist(view);
}
