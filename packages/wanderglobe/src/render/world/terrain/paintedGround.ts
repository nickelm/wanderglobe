/**
 * The painted ground (WP-2.43b, P-033 option 4): the ground shader wears the painted kit
 * (`src/workers/paintKit.ts`) near the camera.
 *
 * - **Modulates, does not replace.** Each material's albedo varies round a mean of 1 and
 *   multiplies the ground's own color from `landShading.ts`, so the palette and the cover logic
 *   stay the source of color; its normal map tilts the smooth normal. Both fade out between
 *   `PAINT_RANGE[0]` and `PAINT_RANGE[1]` from the camera and where a pixel grows beyond
 *   `PAINT_PIXEL` on the ground, so from afar the ground is today's, and nothing shimmers.
 * - **Stable at planet scale.** A paint coordinate is the camera-relative position along the
 *   paint frame's axes plus the eye's own coordinates, kept modulo `PAINT_PERIOD` in float64 on
 *   the CPU (`PaintFrame`, D-244): both are small, so float32 keeps a fraction of a millimeter,
 *   and every tiling repeats with that period, so the wrap never shows
 *   (tests/paintedGround.test.ts).
 * - **Along the local up** (WP-2.44, D-244). The frame's third axis is the up at the camera,
 *   carried from frame to frame by parallel transport: gentle ground takes the planar projection
 *   along it, unstretched, and does not slide as the geomorph moves the ground up and down;
 *   steep ground takes the two whose weights (the smooth normal's components in the frame, to the
 *   fourth power) are largest, so cliffs do not stretch. The two blend by the paint's relief
 *   rather than by a cross-fade, which keeps the strokes crisp where they meet. On steep layered
 *   rock the beds follow the stratigraphic coordinate where the record names a domain (the
 *   projection's second coordinate is s, WP-2.74), so they dip with the beds, and the height
 *   elsewhere, so they lie level.
 * - **Blended by cover.** Each pixel paints its two strongest materials of WP-2.42c's cover
 *   weights (`PaintWeights`), blended by weight and relief.
 * - **No visible repeat.** Most materials blend a second tiling, turned by atan(1/2) and 1.79
 *   times as large, by relief: the two patterns interleave and repeat together only at
 *   `PAINT_PERIOD`.
 * - **Cost.** One uniform branch skips the whole when `strength` is 0 (the benchmark's
 *   `OFF=paint`) or the pixel is out of range; within range, 4 to 16 texture reads, by how many
 *   materials, projections and tilings the pixel takes.
 */
import {
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  RGBAFormat,
  RGFormat,
  UnsignedByteType,
  Vector3,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  abs,
  dot,
  float,
  If,
  int,
  length,
  log2,
  max,
  mix,
  select,
  smoothstep,
  texture,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { Vec3d } from '../../../core/vec3d';
import { dropAfterUpload } from '../../common/textureUploads';
import {
  ALBEDO_MAX,
  PAINT_LAYER,
  PAINT_MATERIALS,
  PAINT_SIZE,
  paintKit,
  SLOPE_MAX,
} from '../../../workers/paintKit';
import type { PaintKit } from '../../../workers/paintKit';
import { STRATA_INTRUSION } from '../../../world/gpu/tileSynth';
import { workerFromBase } from '../../../core/assets';
import { GROUND_PROFILE } from '../../../profiles/ground';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;
type I = Node<'int'>;

/** Every paint coordinate repeats with this period (m) along each of the frame's axes. */
export const PAINT_PERIOD = 512;
/** The paint fades out between these distances from the camera (m). */
export const PAINT_RANGE = GROUND_PROFILE.layers.fineBands.range;
/** The rows' fade by a pixel's larger extent on the ground (m): full below, gone above. */
export const ROW_FADE = [0.35, 0.8] as const;
/** The paint fades out as a pixel's smaller extent on the ground grows between these sizes (m). */
export const PAINT_PIXEL = [0.3, 1.2] as const;
/** How far the detail noise moves sand's edges: aridity, coast distance (m) and height (m). */
export const SAND_WANDER = { aridity: 0.1, shore: 45, height: 2.5 } as const;
/** The second tiling: an integer turn (atan(1/2), √5 longer) over this many first tiles. */
export const SECOND_TILES = 4;
export const SECOND_TURN = [
  [2, 1],
  [-1, 2],
] as const;

/** Beyond this distance (m) from the last eye the frame starts afresh (a jump, not a walk). */
export const FRAME_RESET = 20_000;

const wrapPeriod = (x: number) => ((x % PAINT_PERIOD) + PAINT_PERIOD) % PAINT_PERIOD;

/**
 * The paint's frame (WP-2.44, D-244): three orthonormal axes, the third the local up at the
 * camera, and a point's paint coordinates along them, `(p − anchor) · axis + base`, in float64.
 * Each eye re-anchors the frame on the ground under it, turning it by the least rotation that
 * takes the old up to the new (parallel transport) and carrying the coordinates of that ground
 * point over from the old frame, so the paint under the camera does not move and the frame's up
 * stays the local up wherever the camera goes; `base` is kept modulo `PAINT_PERIOD`, which every
 * tiling divides, so the coordinates stay small and their wrap never shows. A point `h` meters
 * above or below the pivot creeps by `h` times the angle the camera travels (`d / R`): ground
 * 100 m above the walker's feet by 0.2 mm, a fortieth of the finest texel, as the walker goes
 * 1 m. A jump farther than `FRAME_RESET` starts afresh: east, north and up at the eye, with the
 * pivot's coordinates along them as the base, so a view rendered from a standing start is the
 * same every time.
 */
export class PaintFrame {
  readonly axes = [new Vec3d(1, 0, 0), new Vec3d(0, 1, 0), new Vec3d(0, 0, 1)] as const;
  /** The anchor's coordinates, modulo `PAINT_PERIOD`. */
  readonly base = [0, 0, 0];
  /** The pivot under the last eye, where the transport keeps the coordinates. */
  private anchor: Vec3d | null = null;
  private readonly up = new Vec3d();
  private readonly pivot = new Vec3d();
  private readonly k = new Vec3d();
  private readonly kx = new Vec3d();

  /**
   * Moves the frame to eye `eye` (planet-centered, m). `ground` is the distance (m) from the
   * planet's center of the ground under the eye: the transport keeps the coordinates there, so
   * the ground near the camera creeps only by its height over that ground (default: the eye).
   */
  update(eye: Readonly<Vec3d>, ground?: number): void {
    const [e1, e2, e3] = this.axes;
    const up = this.up.copy(eye).normalize();
    const pivot = this.pivot.copy(up).scale(ground ?? eye.length());
    if (!this.anchor || this.anchor.distanceTo(pivot) > FRAME_RESET) {
      this.anchor = new Vec3d().copy(pivot);
      e3.copy(up);
      // East, or toward +x near a pole.
      e1.set(0, 1, 0).cross(up);
      if (e1.length() < 1e-6) e1.set(1, 0, 0);
      e1.addScaled(up, -e1.dot(up)).normalize();
      e2.copy(up).cross(e1);
      for (let i = 0; i < 3; i++) this.base[i] = wrapPeriod(pivot.dot(this.axes[i]!));
      return;
    }
    // The new pivot's coordinates in the old frame.
    const d = this.k.copy(pivot).sub(this.anchor);
    for (let i = 0; i < 3; i++) this.base[i] = wrapPeriod(this.base[i]! + d.dot(this.axes[i]!));
    this.anchor.copy(pivot);
    // The least rotation from the old up to the new (Rodrigues, k = old × new unnormalized).
    const k = this.k.copy(e3).cross(up);
    const c = e3.dot(up);
    if (k.lengthSq() > 0 && c > -0.5) {
      const kv = k.dot(e1);
      const kx = this.kx.copy(k).cross(e1);
      e1.scale(c)
        .add(kx)
        .addScaled(k, kv / (1 + c));
    }
    // Orthonormal again, the up exact.
    e3.copy(up);
    e1.addScaled(up, -e1.dot(up)).normalize();
    e2.copy(up).cross(e1);
  }

  /** The paint coordinates (m) of point `p` (planet-centered, m), before the period's wrap. */
  coordinates(p: Readonly<Vec3d>): [number, number, number] {
    const d = new Vec3d().copy(p).sub(this.anchor ?? new Vec3d());
    return [0, 1, 2].map((i) => d.dot(this.axes[i]!) + this.base[i]!) as [number, number, number];
  }

  /**
   * The shader's origin for eye `eye`: the eye's coordinates modulo `PAINT_PERIOD` (m), which
   * the camera-relative position along the axes is added to.
   */
  origin(eye: Readonly<Vec3d>): [number, number, number] {
    return this.coordinates(eye).map(wrapPeriod) as [number, number, number];
  }
}

/**
 * A pixel's cover, for the materials' weights: what `LandShading.surface` and the terrain's
 * road coverage find.
 */
export interface PaintCover {
  snow: F;
  /** Snow or the ice sheet's bare ice. */
  snowy: F;
  rock: F;
  /**
   * Layered rock and its talus: bedded rock and stacked flows by the geological record (WP-2.74),
   * dry rock where the record knows none. Painted with the layered material, the rest granite.
   */
  dry: F;
  /**
   * The rock at the drawn surface (WP-2.74; `TerrainInputs.strata`): where its code names a
   * domain, the layered material's rows follow the beds (s) rather than the height.
   */
  strata?: Node<'vec2'>;
  canopy: F;
  farm: F;
  /** The field's crop: 0 wheat, 1 fallow, 2 green crop, 3 pasture. */
  crop: F;
  /** The ground's own (vertex) color, linear: green ground is grass, the rest bare. */
  base: V3;
  /** Aridity 0..1 (the landform's x). */
  aridity: F;
  /** Coast distance (m) and the ground's height (m): beaches. */
  shore: F;
  height: F;
  /** A road's coverage 0..1: dirt. */
  road: F;
  /** A road's grass verge or median 0..1: grass, whatever the ground beside. */
  verge: F;
  /** The land's detail noise −1..1: the sand's edges wander (WP-2.44, D-245). */
  detail: F;
  /** A planned town's ground of earth or grass 0..1 (WP-2.44), and the grass's share of it. */
  town: F;
  townGrass: F;
}

/** What `PaintedGround.sample` needs at a fragment. */
export interface PaintInputs {
  /** Camera-relative position (m) and its screen derivatives, taken outside any branch. */
  relative: V3;
  dx: V3;
  dy: V3;
  /** The ground's height (m) and its screen derivatives: the beds of layered rock. */
  height: F;
  heightDx: F;
  heightDy: F;
  /** The smooth normal and the radial up. */
  normal: V3;
  up: V3;
  /** Distance from the camera (m) and the pixel's smaller extent on the ground (m). */
  distance: F;
  pixel: F;
  /** The pixel's larger extent on the ground (m): rows fade before they alias. */
  pixelMax: F;
  /** Where the paint applies at all, 0..1 (dry land, not water, towns or faced banks). */
  mask: F;
  cover: PaintCover;
  /** The field's hash for its rows' heading, 0..1: rows run one of two ways. */
  heading: F;
  /**
   * Off the fragment stage (the grass carpet's roots in a compute pass, WP-2.49): the mip level
   * from `dx` and `dy` explicitly, since only fragments sample with gradients.
   */
  explicitLevel?: boolean;
}

/** What the paint gives a fragment. */
export interface PaintResult {
  /** The albedo multiplier (1 where nothing is painted). */
  albedo: V3;
  /** The relief's gradient (m per m, world space) for `bumpNormal`; 0 where nothing is painted. */
  gradient: V3;
}

const N = PAINT_MATERIALS.length;
/** Per layer: its tile's width (m) and whether it takes the second tiling. */
const PERIODS = PAINT_MATERIALS.map((m) => m.period);
const SECONDS = PAINT_MATERIALS.map((m) => m.second);

/** The materials' weights 0..1 at a fragment, in layer order. */
export function paintWeights(c: PaintCover): F[] {
  const one = float(1);
  const notSnowy = one.sub(c.snowy);
  const ice = max(c.snowy.sub(c.snow), 0);
  const rock = c.rock.mul(notSnowy);
  const canopy = c.canopy.mul(notSnowy).mul(one.sub(c.rock));
  const farm = c.farm.mul(notSnowy).mul(one.sub(c.rock)).mul(one.sub(c.canopy));
  const open = max(one.sub(c.snowy).sub(rock).sub(canopy).sub(farm), 0);
  // Green ground (the palette's grass and pasture) is grass; the rest bare: sand in deserts
  // and on beaches, else dirt.
  const green = max(c.base.y.sub(max(c.base.x, c.base.z)).mul(14).clamp(0, 1), c.verge);
  // The edges wander with the detail noise (cells of 16 to 256 m): tens of meters on a beach.
  const desert = smoothstep(0.45, 0.75, c.aridity.add(c.detail.mul(SAND_WANDER.aridity)));
  const beach = smoothstep(150, 40, c.shore.add(c.detail.mul(SAND_WANDER.shore))).mul(
    smoothstep(10, 3, c.height.add(c.detail.mul(SAND_WANDER.height))),
  );
  const sandy = max(desert, beach).mul(one.sub(green));
  const road = c.road.clamp(0, 1);
  const town = c.town.clamp(0, 1).mul(one.sub(road));
  const off = one.sub(road).sub(town).max(0);
  const isCrop = (k: number) => smoothstep(0.5, 0, abs(c.crop.sub(k)));
  const w: Record<string, F> = {
    grass: open
      .mul(one.sub(sandy))
      .mul(green)
      .add(farm.mul(isCrop(3)))
      .mul(off)
      .add(town.mul(c.townGrass)) as F,
    dirt: open
      .mul(one.sub(sandy))
      .mul(one.sub(green))
      .mul(off)
      .add(road)
      .add(town.mul(one.sub(c.townGrass))) as F,
    sand: open.mul(sandy).mul(off) as F,
    granite: rock.mul(one.sub(c.dry)).mul(off) as F,
    sandstone: rock.mul(c.dry).mul(off) as F,
    snow: c.snow.mul(off) as F,
    ice: ice.mul(off) as F,
    forest: canopy.mul(off) as F,
    crop: farm.mul(isCrop(2)).mul(off) as F,
    stubble: farm.mul(isCrop(0)).mul(off) as F,
    plowed: farm.mul(isCrop(1)).mul(off) as F,
  };
  return PAINT_MATERIALS.map((m) => w[m.name]!);
}

/** One sample of one layer at one projection: albedo and relief, and the gradient on (a, b). */
interface Sample {
  albedo: V4;
  gradient: V2;
}

function makeTexture(data: Uint8Array, size: number, layers: number, rg: boolean) {
  const t = new DataArrayTexture(data, size, size, layers);
  t.format = rg ? RGFormat : RGBAFormat;
  t.type = UnsignedByteType;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.wrapS = RepeatWrapping;
  t.wrapT = RepeatWrapping;
  t.generateMipmaps = true;
  t.anisotropy = 16;
  t.needsUpdate = true;
  return t;
}

/** The kit painted in process, shared by every renderer of the process. */
let inProcess: PaintKit | null = null;

export class PaintedGround {
  /** Strength 0..1 (0 off: the benchmark's `OFF=paint`). */
  readonly strength = uniform(1);
  /** The normal maps' share of the strength (1 as painted). */
  readonly relief = uniform(1);
  /** 1 once the kit is on the GPU. */
  readonly ready = uniform(0);
  /** The paint frame's axes in world space and the eye's coordinates along them (`PaintFrame`). */
  readonly frame = new PaintFrame();
  readonly axisA = uniform(new Vector3(1, 0, 0));
  readonly axisB = uniform(new Vector3(0, 1, 0));
  readonly axisUp = uniform(new Vector3(0, 0, 1));
  /** The eye's two coordinates across the up, and its height, modulo the period (m). */
  readonly origin = uniform(new Vector3());
  /** The eye's height (m) over the planet's radius, as the ground's height counts it. */
  readonly heightEye = uniform(0);
  readonly albedoTexture: DataArrayTexture;
  readonly slopeTexture: DataArrayTexture;
  /** The painting's time (ms) on the CPU, once painted. */
  paintMs = 0;
  private worker: Worker | null = null;

  constructor() {
    const layers = N;
    const n = PAINT_SIZE * PAINT_SIZE * layers;
    this.albedoTexture = makeTexture(new Uint8Array(n * 4), PAINT_SIZE, layers, false);
    this.slopeTexture = makeTexture(new Uint8Array(n * 2), PAINT_SIZE, layers, true);
    if (typeof Worker !== 'undefined' && typeof window !== 'undefined') {
      try {
        this.worker =
          workerFromBase('paint') ??
          new Worker(new URL('../../../workers/paint.worker.ts', import.meta.url), {
            type: 'module',
          });
        this.worker.onmessage = (e: MessageEvent<PaintKit>) => {
          this.accept(e.data);
          this.worker?.terminate();
          this.worker = null;
        };
        this.worker.postMessage({ size: PAINT_SIZE });
        return;
      } catch {
        this.worker = null;
      }
    }
    // In process (Node: tests and previews): about two seconds, once for every renderer.
    inProcess ??= paintKit(PAINT_SIZE);
    this.accept(inProcess);
  }

  private accept(kit: PaintKit): void {
    const set = (t: DataArrayTexture, data: Uint8Array) => {
      t.image = { data, width: kit.size, height: kit.size, depth: kit.layers };
      t.needsUpdate = true;
      dropAfterUpload(t);
    };
    set(this.albedoTexture, kit.albedo);
    set(this.slopeTexture, kit.slope);
    this.paintMs = kit.ms;
    this.ready.value = 1;
  }

  /** Moves the paint's frame to this frame's eye (the eye the terrain is placed from). */
  setEye(eye: Readonly<Vec3d>, radius: number, ground?: number): void {
    const f = this.frame;
    f.update(eye, ground);
    const o = f.origin(eye);
    const h = eye.length() - radius;
    this.heightEye.value = h;
    o[2] = ((h % PAINT_PERIOD) + PAINT_PERIOD) % PAINT_PERIOD;
    const [a, b, u] = f.axes;
    this.axisA.value.set(a.x, a.y, a.z);
    this.axisB.value.set(b.x, b.y, b.z);
    this.axisUp.value.set(u.x, u.y, u.z);
    this.origin.value.set(o[0], o[1], o[2]);
  }

  /** A world-space vector in the paint frame's coordinates. */
  private toFrame(v: V3): V3 {
    return vec3(dot(v, this.axisA), dot(v, this.axisB), dot(v, this.axisUp)) as V3;
  }

  /** The paint at a fragment (see the module comment). */
  sample(world: PaintInputs): PaintResult {
    const albedo = vec3(1).toVar();
    // Everything in the paint frame's coordinates (D-244): its third axis is the local up, so
    // gentle ground takes the planar projection along it and steep ground the other two.
    const i: PaintInputs = { ...world };
    const gradient = vec3(0).toVar();
    const fade = smoothstep(PAINT_RANGE[1], PAINT_RANGE[0], i.distance)
      .mul(smoothstep(PAINT_PIXEL[1], PAINT_PIXEL[0], i.pixel))
      .mul(i.mask)
      .mul(this.strength)
      .mul(this.ready)
      .toVar();
    If(fade.greaterThan(0.002), () => {
      i.relative = this.toFrame(world.relative);
      i.dx = vec3(this.toFrame(world.dx).xy, world.heightDx) as V3;
      i.dy = vec3(this.toFrame(world.dy).xy, world.heightDy) as V3;
      i.normal = this.toFrame(world.normal);
      i.up = this.toFrame(world.up);
      // The two strongest materials.
      const weights = paintWeights(i.cover);
      const w1 = float(-1).toVar();
      const l1 = int(0).toVar();
      const w2 = float(-1).toVar();
      const l2 = int(0).toVar();
      weights.forEach((w, k) => {
        const wv = w.toVar();
        If(wv.greaterThan(w1), () => {
          w2.assign(w1);
          l2.assign(l1);
          w1.assign(wv);
          l1.assign(int(k));
        }).ElseIf(wv.greaterThan(w2), () => {
          w2.assign(wv);
          l2.assign(int(k));
        });
      });
      // The two strongest projections: weights from the smooth normal.
      const n4 = abs(i.normal).pow(4).toVar();
      const total = n4.x.add(n4.y).add(n4.z);
      const px = n4.x.div(total);
      const py = n4.y.div(total);
      const pz = n4.z.div(total);
      const xMax = px.greaterThanEqual(max(py, pz));
      const yMax = py.greaterThan(pz);
      const a1 = select(xMax, int(0), select(yMax, int(1), int(2))).toVar();
      const p1 = select(xMax, px, select(yMax, py, pz)).toVar();
      // The runner-up among the other two.
      const a2 = select(
        a1.equal(0),
        select(py.greaterThan(pz), int(1), int(2)),
        select(
          a1.equal(1),
          select(px.greaterThan(pz), int(0), int(2)),
          select(px.greaterThan(py), int(0), int(1)),
        ),
      ).toVar();
      const p2 = select(a2.equal(0), px, select(a2.equal(1), py, pz)).toVar();
      // Across the up: the frame's coordinates; along it, the ground's height (not the frame's
      // third coordinate, which turns as the frame does), near the eye's for float32.
      const q = vec3(
        i.relative.xy.add(this.origin.xy),
        i.height.sub(this.heightEye).add(this.origin.z),
      ).toVar();
      // The layered material's rows along the beds where the record names a domain (WP-2.74):
      // s for the height, so on a dipping bed they dip with it.
      const strata = world.cover.strata;
      const bedded = strata
        ? strata.y.greaterThan(0.5).and(strata.y.lessThan(STRATA_INTRUSION - 0.5))
        : null;
      const qBeds = strata ? vec3(q.xy, strata.x).toVar() : null;
      const material = (layer: I) => {
        const out = { albedo: vec4(1, 1, 1, 0.5).toVar(), gradient: vec3(0).toVar() };
        // Rows and furrows (crop, stubble, plowed) fade where a pixel's long side spans a row,
        // so a field seen at a grazing angle does not stripe.
        const rows = select(
          layer.greaterThanEqual(PAINT_LAYER.crop),
          smoothstep(ROW_FADE[1], ROW_FADE[0], i.pixelMax),
          float(1),
        );
        const qq =
          bedded && qBeds
            ? (select(layer.equal(PAINT_LAYER.sandstone).and(bedded), qBeds, q) as V3)
            : (q as V3);
        const first = this.project(layer, a1, qq, i);
        out.albedo.assign(first.albedo);
        out.gradient.assign(first.gradient);
        If(p2.greaterThan(p1.mul(0.08)), () => {
          const second = this.project(layer, a2, qq, i);
          // By relief, tilted toward the stronger projection.
          const t = smoothstep(
            -0.12,
            0.12,
            second.albedo.w.sub(first.albedo.w).add(p2.sub(p1).mul(1.6)),
          );
          out.albedo.assign(mix(first.albedo, second.albedo, t));
          out.gradient.assign(mix(first.gradient, second.gradient, t));
        });
        out.albedo.assign(vec4(mix(vec3(1), out.albedo.xyz, rows), out.albedo.w));
        out.gradient.assign(out.gradient.mul(rows));
        return out;
      };
      const m1 = material(l1);
      const res = { albedo: m1.albedo.xyz.toVar(), gradient: m1.gradient.toVar() };
      If(w2.greaterThan(w1.mul(0.05)), () => {
        const m2 = material(l2);
        const t = smoothstep(
          -0.15,
          0.15,
          w2
            .sub(w1)
            .div(max(w1.add(w2), 1e-3))
            .add(m2.albedo.w.sub(m1.albedo.w).mul(0.5)),
        );
        res.albedo.assign(mix(m1.albedo.xyz, m2.albedo.xyz, t));
        res.gradient.assign(mix(m1.gradient, m2.gradient, t));
      });
      albedo.assign(mix(vec3(1), res.albedo, fade));
      // The gradient back in world space.
      const g = res.gradient.mul(fade.mul(this.relief));
      gradient.assign(this.axisA.mul(g.x).add(this.axisB.mul(g.y)).add(this.axisUp.mul(g.z)));
    });
    return { albedo: albedo as unknown as V3, gradient: gradient as unknown as V3 };
  }

  /**
   * One layer projected along frame axis `axis` (0 and 1 across the up, 2 the up): its albedo and relief, and its
   * gradient in world space, the two tilings blended by relief.
   */
  private project(layer: I, axis: I, q: V3, i: PaintInputs): { albedo: V4; gradient: V3 } {
    // The plane's axes, in a fixed order per projection.
    // Seen from the side (the first two axes), the plane's second coordinate is the ground's
    // height (`q.z`), so its rows lie level: layered rock's beds too.
    const a = select(axis.equal(0), vec3(0, 1, 0), vec3(1, 0, 0)) as V3;
    const b = select(axis.equal(2), vec3(0, 1, 0), vec3(0, 0, 1)) as V3;
    let uv = vec2(dot(q, a), dot(q, b)) as V2;
    let dx = vec2(dot(i.dx, a), dot(i.dx, b)) as V2;
    let dy = vec2(dot(i.dy, a), dot(i.dy, b)) as V2;
    // Crops' rows run one of two ways, by the field.
    const rows = layer.greaterThanEqual(PAINT_LAYER.crop).and(i.heading.greaterThan(0.5));
    uv = select(rows, uv.yx, uv) as V2;
    dx = select(rows, dx.yx, dx) as V2;
    dy = select(rows, dy.yx, dy) as V2;
    const aa = select(rows, b, a) as V3;
    const bb = select(rows, a, b) as V3;
    let period: F = float(PERIODS[0]!);
    let second: F = float(SECONDS[0] ? 1 : 0);
    for (let k = 1; k < N; k++) {
      period = select(layer.equal(k), float(PERIODS[k]!), period) as F;
      second = select(layer.equal(k), float(SECONDS[k] ? 1 : 0), second) as F;
    }
    const first = this.fetch(
      layer,
      uv.div(period) as V2,
      dx.div(period) as V2,
      dy.div(period) as V2,
      i.explicitLevel,
    );
    const out = { albedo: first.albedo.toVar(), gradient: first.gradient.toVar() };
    If(second.greaterThan(0.5), () => {
      // The second tiling, turned by the integer matrix and SECOND_TILES first tiles across.
      const [r0, r1] = SECOND_TURN;
      const turn = (v: V2) =>
        vec2(dot(v, vec2(r0[0], r0[1])), dot(v, vec2(r1[0], r1[1]))).div(
          period.mul(SECOND_TILES),
        ) as V2;
      const s = this.fetch(layer, turn(uv), turn(dx), turn(dy), i.explicitLevel);
      // Its gradient back on the plane: the turn's transpose over the tiles across.
      const g = vec2(r0[0], r0[1])
        .mul(s.gradient.x)
        .add(vec2(r1[0], r1[1]).mul(s.gradient.y))
        .div(SECOND_TILES) as V2;
      const t = smoothstep(-0.1, 0.1, s.albedo.w.sub(first.albedo.w));
      out.albedo.assign(mix(first.albedo, s.albedo, t));
      out.gradient.assign(mix(first.gradient, g, t));
    });
    return {
      albedo: out.albedo as unknown as V4,
      gradient: aa.mul(out.gradient.x).add(bb.mul(out.gradient.y)) as V3,
    };
  }

  /** The kit's two textures at layer `layer`, texture coordinates `t`, with their gradients. */
  private fetch(layer: I, t: V2, dx: V2, dy: V2, explicitLevel = false): Sample {
    const at = (map: DataArrayTexture) => {
      const n = texture(map, t).depth(layer);
      if (!explicitLevel) return n.grad(dx, dy) as unknown as V4;
      // The level a pixel of these gradients would take: texels across its larger side.
      const texels = max(length(dx), length(dy)).mul(PAINT_SIZE);
      return n.level(log2(max(texels, 1))) as unknown as V4;
    };
    const alb = at(this.albedoTexture);
    const slope = at(this.slopeTexture);
    return {
      albedo: vec4(alb.xyz.mul(ALBEDO_MAX), alb.w) as V4,
      gradient: slope.xy.mul(2).sub(1).mul(SLOPE_MAX) as V2,
    };
  }

  dispose(): void {
    this.worker?.terminate();
    this.albedoTexture.dispose();
    this.slopeTexture.dispose();
  }
}
