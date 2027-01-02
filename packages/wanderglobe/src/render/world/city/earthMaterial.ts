/**
 * The surface of earthen houses (P-069, WP-2.209): hand-laid plaster, mud brick, trodden earth and
 * weathered wood, from the baked earth kit (`src/workers/earthKit.ts`) and from what the geometry
 * knows of the weather on it (`weathering.ts` in the world's settlements).
 *
 * - **Where.** The kit is read on the house frame's own planes, in meters: on the plane a face lies
 *   nearest to, two of them round a soft corner. So nothing repeats by the bay, and a wall, its
 *   corner, its parapet and the next wall are one surface.
 * - **Plaster**: trowel sweeps, straw and grit at two scales; patches of later plaster with clear
 *   edges; hairline cracks and wider ones; and, where the share `bare` allows it, bricks behind a
 *   ragged edge. Rain runs down from poles, spouts and sills; dust and splash bleach the foot and
 *   damp darkens it in places; hands darken a doorway; edges wear pale.
 * - **Tops** are trodden earth under dust.
 * - **Wood**: grain, splits and knots along the part's own coordinates; paint chips and fades.
 * - **Distance.** Every pattern comes from a texture with mipmaps, read with the pixel's own
 *   gradients (anisotropic), and every edge drawn from one is at least a pixel wide, so nothing
 *   shimmers. All tones have a mean near 1: the pack's palette stays what one sees from afar.
 * - **Light version** (`setEarthDetail`): half the texels, no relief and no second scale, for a
 *   device whose profile asks for it (`MemoryBudget.earthTexels`).
 *
 * It takes the place of the material's tone and moss in `shadeBuilt` (kitMaterial.ts); houses of
 * other packs do not read it, and it is made only when a massive pack's plan is drawn.
 */
import {
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  RGBAFormat,
  UnsignedByteType,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  abs,
  clamp,
  cross,
  dFdx,
  dFdy,
  dot,
  float,
  fract,
  If,
  int,
  length,
  max,
  mix,
  normalize,
  positionWorld,
  select,
  sign,
  smoothstep,
  step,
  texture,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { workerFromBase } from '../../../core/assets';
import { dampKit } from '../../../workers/dampKit';
import { EARTH_KIT, EARTH_LAYER, earthKit } from '../../../workers/earthKit';
import type { EarthKit } from '../../../workers/earthKit';
import { MATERIAL } from '../../../workers/materialKit';
import { RUN } from '../../../world/settlements/grown/weathering';
import { materialTone, OBJECT_PAINT } from '../../common/models/materialPaint';
import { pixelFootprint } from '../forest/forestPaint';
import { EARTH_GREEN, PLAIN_DUST } from './dustTone';
import { sceneUniform } from '../../common/sceneUniforms';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

/** Tuning of the look: shares and strengths, colors in linear light. */
export const EARTH_LOOK = {
  /** Dust as it lies and as it films a wall's foot, where a settlement's own is not known. */
  dust: PLAIN_DUST,
  /** Bare wood under old paint, gray from the sun. */
  wood: [0.27, 0.2, 0.135] as const,
  /** How far the relief leans a face's light. */
  relief: 1.15,
  /** Bare brick against the plaster over it. */
  brick: [0.93, 0.86, 0.8] as const,
} as const;

/** How much larger the plaster is read a second time. */
const BROAD = 3.7;
/** Texels of that reading to a meter, at the full size. */
const broadTexels = float(512 / (EARTH_KIT.meters[EARTH_LAYER.plaster] * BROAD));
/** 1 with the relief and the second scale, 0 the light version. */
export const FULL = sceneUniform(1);
let wantedSize = 512;

/** The baked surface kits by name, each made when a pack that wears it is first drawn. */
const SKINS = {
  earth: { name: 'earthen surfaces', bake: earthKit },
  damp: { name: 'damp surfaces', bake: dampKit },
} as const;
export type SkinName = keyof typeof SKINS;
interface SkinTexture {
  texture: DataArrayTexture;
  /** 1 once it is baked. */
  ready: ReturnType<typeof uniform<'float', number>>;
}
const made = new Map<SkinName, SkinTexture>();

/**
 * The kit's texels a side, 512 or fewer; under 512 the light version. Takes effect where no
 * earthen house has been drawn yet (the texture is made once); the light version at once.
 */
export function setEarthDetail(texels: number): void {
  wantedSize = Math.min(512, texels);
  FULL.value = texels < 512 ? 0 : 1;
}

function accept({ texture: t, ready }: SkinTexture, k: EarthKit): void {
  t.image = { data: k.data, width: k.size, height: k.size, depth: k.layers };
  t.needsUpdate = true;
  ready.value = 1;
}

/** A kit's texture array, made on the first call: baked in a worker, in process in Node. */
export function skinTexture(name: SkinName): SkinTexture {
  const was = made.get(name);
  if (was) return was;
  const n = wantedSize;
  const t = new DataArrayTexture(
    new Uint8Array(n * n * EARTH_KIT.layers * 4),
    n,
    n,
    EARTH_KIT.layers,
  );
  t.name = SKINS[name].name;
  t.format = RGBAFormat;
  t.type = UnsignedByteType;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.wrapS = RepeatWrapping;
  t.wrapT = RepeatWrapping;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  const out: SkinTexture = { texture: t, ready: uniform(0) };
  made.set(name, out);
  if (typeof Worker !== 'undefined' && typeof window !== 'undefined') {
    try {
      const worker =
        workerFromBase('materialKit') ??
        new Worker(new URL('../../../workers/materialKit.worker.ts', import.meta.url), {
          type: 'module',
        });
      worker.onmessage = (e: MessageEvent<EarthKit>) => {
        accept(out, e.data);
        worker.terminate();
      };
      worker.postMessage({ [name]: n });
      return out;
    } catch {
      // Baked in process below.
    }
  }
  accept(out, SKINS[name].bake(n));
  return out;
}

/** What the shading of an earthen surface starts from. */
export interface EarthSurface {
  /** The part's own color, its normal in the planet's axes and its texture coordinates (m). */
  color: V3;
  normal: V3;
  uv: V2;
  /** Material, the house's hash, soot; for mud the share of bare brick, for wood 1 under paint. */
  id: V4;
  /** The point in the house's frame (m) and its height over the floor before it. */
  place: V3;
  over: F;
  /** x and z of the normal in the house's frame. */
  side: V2;
  /** How far it looks up, −1..1. */
  facing: F;
  /** 0 well kept, 1 given up. */
  neglect: F;
  /** Under 0 a worn edge, over 0 what hands leave. */
  stain: F;
  /** Where rain runs from (`RUN` in weathering.ts). */
  run: V2;
  /** The settlement's dust (dustTone.ts), linear. */
  dust: V3;
}

/** More of the splash's spatters low on a wall, `h` m over the floor. */
const splashRise = (h: F): F => smoothstep(0.45, 0.05, h).mul(0.35) as F;

/** An earthen surface as it is lit. */
export interface EarthLook {
  albedo: V3;
  /** The normal with the relief on it. */
  normal: V3;
  /** 0..1: how far the point is the ground's own dust, which takes the ground's light and shadow. */
  soil: F;
  /** 0..1: how far its light leans to level ground's. */
  level: F;
}

/** The surface's color, normal and share of ground. Call it in uniform control flow. */
export function earthSurface(s: EarthSurface): EarthLook {
  const { texture: tex, ready } = skinTexture('earth');
  const [dx, dy] = [dFdx(s.place).toVar(), dFdy(s.place).toVar()];
  const [ux, uy] = [dFdx(s.uv).toVar(), dFdy(s.uv).toVar()];
  const [px, py] = [dFdx(positionWorld).toVar(), dFdy(positionWorld).toVar()];
  const plainTone = materialTone(s.id.x.mul(255) as F, s.uv).toVar();
  const footprint = pixelFootprint(length(positionWorld) as F).toVar();
  const read = (layer: number, q: V2, gx: V2, gy: V2) => {
    const m = EARTH_KIT.meters[layer]!;
    return texture(tex, q.div(m)).depth(int(layer)).grad(gx.div(m), gy.div(m)) as unknown as V4;
  };
  const slopeOf = (t: V4) => t.yz.sub(0.5).mul(2 * EARTH_KIT.slope) as V2;
  const material = s.id.x.mul(255);
  const is = (k: number) => abs(material.sub(k)).lessThan(0.5);
  const albedo = s.color.mul(plainTone).toVar();
  // The relief's rise from pixel to pixel across and down the screen (m).
  const rise = vec2(0).toVar();
  const isEarth = is(MATERIAL.earth);
  // Trodden earth low in the house's frame: a court's floor, and the drifts against the walls.
  const low = select(isEarth, smoothstep(1.6, 0.9, s.place.y), float(0)).toVar();
  const isTop = max(smoothstep(0.55, 0.8, abs(s.facing)), low.mul(step(0, s.facing))).toVar();
  const soil = low.toVar();
  const level = low.mul(0.7).toVar();
  // Dust lies on what looks up, not on the underside of an arch.
  const lying = isTop.mul(step(0, s.facing)).toVar();
  const dust = s.dust;
  const neglect = clamp(s.neglect, 0, 1).toVar();
  const over = s.over.toVar();

  If(is(MATERIAL.plaster).or(isEarth), () => {
    const mud = select(is(MATERIAL.plaster), float(1), float(0)).toVar();
    const tone = float(0).toVar();
    const hair = float(0).toVar();
    const large = vec4(0).toVar();
    const brick = float(0).toVar();
    const rim = float(0).toVar();
    const offset = vec2(s.id.y.mul(137), s.id.y.mul(61));
    const a = abs(s.side);
    const turn = smoothstep(0.45, 0.55, a.x.div(max(a.x.add(a.y), 1e-3)));
    const edge = footprint.mul(0.35).add(0.012).toVar();
    const plane = (w: F, pick: (v: V3) => V2, top: boolean) =>
      If(w.greaterThan(0.02), () => {
        const q = pick(s.place).add(offset).toVar() as unknown as V2;
        const [gx, gy] = [pick(dx as unknown as V3), pick(dy as unknown as V3)];
        const m = read(EARTH_LAYER.macro, q, gx, gy).toVar();
        const f = read(top ? EARTH_LAYER.earth : EARTH_LAYER.plaster, q, gx, gy).toVar();
        const t = f.x.mul(2).toVar();
        const slope = slopeOf(f as unknown as V4).toVar();
        If(FULL.greaterThan(0.5), () => {
          // The same hand's work at arm's length: broad sweeps and hollows.
          const m = EARTH_KIT.meters[EARTH_LAYER.plaster] * BROAD;
          // Blurred to what a hand's breadth would show: no straw as long as an arm.
          const blur = max(broadTexels.mul(footprint).log2(), 3.2);
          const g = (
            texture(tex, q.add(vec2(3.7, 1.9)).div(m))
              .depth(int(EARTH_LAYER.plaster))
              .level(blur) as unknown as V4
          ).toVar();
          t.mulAssign(g.x.mul(2).sub(1).mul(1.8).add(1));
          slope.addAssign(slopeOf(g).mul(0.9));
        });
        if (!top) {
          // Bricks look out where the share of bare wall outweighs the ragged noise.
          const share = s.id.w.mul(m.x.mul(1.1).add(0.45)).mul(1.06).sub(0.04);
          const open = share.sub(m.y).toVar();
          const b = smoothstep(edge.negate(), edge, open).mul(mud).toVar();
          If(b.greaterThan(0.004), () => {
            const k = read(EARTH_LAYER.brick, q, gx, gy).toVar();
            t.assign(mix(t, k.x.mul(2), b));
            slope.assign(mix(slope, slopeOf(k as unknown as V4), b));
            f.w.assign(f.w.mul(b.oneMinus()));
          });
          brick.addAssign(b.mul(w));
          // The plaster's broken edge: its shadow on the bricks, its lip in the light.
          const wide = edge.mul(1.4).add(0.03);
          rim.addAssign(
            smoothstep(wide, 0, abs(open.sub(wide)))
              .mul(-0.34)
              .add(smoothstep(wide, 0, abs(open.add(wide))).mul(0.12))
              .mul(mud)
              .mul(smoothstep(0.0, 0.08, s.id.w))
              .mul(w),
          );
        }
        tone.addAssign(t.mul(w));
        hair.addAssign(f.w.mul(w).mul(top ? 0 : 1));
        large.addAssign(m.mul(w));
        rise.addAssign(vec2(dot(slope, gx), dot(slope, gy)).mul(w));
      });
    plane(isTop as unknown as F, (v) => vec2(v.x, v.z) as V2, true);
    const wall = isTop.oneMinus();
    plane(wall.mul(turn) as F, (v) => vec2(v.z, v.y) as V2, false);
    plane(wall.mul(turn.oneMinus()) as F, (v) => vec2(v.x, v.y) as V2, false);

    const whole = brick.oneMinus().toVar();
    const strength = neglect.mul(0.6).add(0.4).mul(mud);
    // Later plaster: patches lighter and redder, or grayer and darker, with an edge one can see.
    const cloud = large.x.add(large.y.sub(0.5).mul(0.2));
    const fresh = smoothstep(edge.negate(), edge, cloud.sub(0.66)).mul(whole).mul(strength);
    const old = smoothstep(edge.negate(), edge, float(0.32).sub(cloud)).mul(whole).mul(strength);
    const lip = smoothstep(edge.mul(2).add(0.012), 0, abs(cloud.sub(0.66)))
      .mul(strength)
      .mul(whole);
    // A court's floor and the drifts are the ground's own dust; a roof keeps the clay's color.
    const onFloor = low;
    const clay = mix(
      s.color,
      dust.mul(clamp(s.color.y.div(EARTH_GREEN), 0.6, 1.25)),
      onFloor,
    ).toVar();
    const c = clay.mul(tone).toVar();
    c.mulAssign(mix(vec3(1), vec3(1.27, 1.21, 1.13), fresh));
    c.mulAssign(mix(vec3(1), vec3(0.72, 0.75, 0.81), old));
    c.mulAssign(lip.mul(-0.2).add(1));
    c.mulAssign(large.x.sub(0.5).mul(0.24).add(1));
    c.mulAssign(mix(vec3(1), vec3(...EARTH_LOOK.brick), brick));
    c.mulAssign(rim.add(1));
    // Cracks: hairlines everywhere, wide ones where nobody mends.
    const crack = hair.mul(neglect.mul(0.45).add(0.3)).add(
      large.w
        .mul(smoothstep(0.15, 0.7, neglect))
        .mul(whole)
        .mul(0.75),
    );
    c.mulAssign(clamp(crack, 0, 0.8).mul(mud).oneMinus());
    // Rain: faint runs over the whole wall, dark ones under what sheds water.
    const runs = large.z;
    const onWall = isTop.oneMinus().mul(mud);
    c.mulAssign(runs.sub(0.5).mul(neglect.mul(0.3).add(0.14)).mul(onWall).add(1));
    const u = s.run.x;
    const below = s.run.y;
    const ragged = large.y.sub(0.5);
    const kind = smoothstep(RUN.poles - 1, RUN.poles, u);
    const sill = step(RUN.sill - 6, u);
    const pole = abs(fract(u.add(0.5)).sub(0.5)).mul(RUN.pitch);
    const lone = abs(u);
    const side = abs(abs(u.sub(RUN.sill)).sub(1)).mul(0.36);
    const from = mix(mix(lone, pole, step(0.5, kind)), side, sill).add(ragged.mul(0.05));
    const long = mix(mix(float(2.7), float(0.95), step(0.5, kind)), float(0.95), sill).mul(
      runs.mul(0.7).add(0.55),
    );
    const width = mix(mix(float(0.24), float(0.12), step(0.5, kind)), float(0.13), sill);
    const wet = smoothstep(width, width.mul(0.15), from)
      .mul(smoothstep(-0.02, 0.06, below))
      .mul(smoothstep(long, long.mul(0.1), below))
      .mul(runs.mul(0.6).add(0.4))
      .mul(neglect.mul(0.4).add(0.5))
      .mul(onWall);
    c.mulAssign(mix(vec3(1), vec3(0.46, 0.45, 0.47), wet));
    // The foot: splash and dust pale over it, damp dark under that where the ground holds water.
    const h = over.add(ragged.mul(0.42));
    // Dust takes some of the clay's own color, and lies in spatters, not in a haze.
    const film = mix(dust, clay.mul(1.25), onFloor.oneMinus().mul(0.3)).toVar();
    const splash = smoothstep(0.85, 0.1, h)
      .mul(smoothstep(0.15, 0.75, runs.mul(0.5).add(large.y.mul(0.6)).add(splashRise(h))))
      .mul(onWall)
      .mul(0.62);
    c.assign(mix(c, film.mul(tone.mul(0.6).add(0.4)), splash));
    // Where the wall meets the ground, the ground's dust lies against it, over a ragged edge.
    const laid = smoothstep(0.26, 0.03, over.add(ragged.mul(0.24)))
      .mul(onWall)
      .mul(0.85);
    c.assign(mix(c, dust.mul(tone.mul(0.4).add(0.6)), laid));
    soil.assign(max(low, max(laid, splash.mul(0.6))));
    level.assign(mix(level, float(1), step(0.001, laid)));
    const damp = smoothstep(0.34, 0.12, h.add(0.05))
      .mul(smoothstep(0.52, 0.72, large.x))
      .mul(onWall)
      .mul(laid.oneMinus())
      .mul(0.42);
    c.mulAssign(mix(vec3(1), vec3(0.6, 0.6, 0.64), damp.mul(2)));
    // What lies: drifts on tops, a film on ledges.
    const lies = lying.mul(
      smoothstep(0.25, 0.85, large.x.add(ragged.mul(0.4)))
        .mul(0.4)
        .add(0.2),
    );
    c.assign(mix(c, film.mul(tone.mul(0.7).add(0.3)), lies.mul(mud.mul(0.3).add(0.7))));
    // Hands and shoulders by a door; edges worn to pale clay; dust blown into a floor's corners.
    const hands = clamp(s.stain, 0, 1).mul(ragged.mul(0.9).add(0.8)).mul(onWall);
    c.mulAssign(mix(vec3(1), vec3(0.6, 0.55, 0.5), clamp(hands, 0, 1).mul(0.75)));
    const worn = clamp(s.stain.negate().add(ragged.mul(0.5).mul(sign(s.stain).abs())), 0, 1)
      .mul(step(s.stain, 0))
      .toVar();
    c.assign(mix(c, c.mul(0.6).add(dust.mul(0.62)), worn.mul(0.62)));
    albedo.assign(c);
  })
    .ElseIf(is(MATERIAL.timber), () => {
      const q = s.uv.add(vec2(s.id.y.mul(97), s.id.y.mul(53)));
      const t = read(EARTH_LAYER.wood, q as V2, ux as unknown as V2, uy as unknown as V2).toVar();
      const grain = t.x.mul(2);
      const slope = slopeOf(t as unknown as V4);
      rise.assign(vec2(dot(slope, ux), dot(slope, uy)));
      const value = dot(s.color, vec3(0.2126, 0.7152, 0.0722));
      // The sun grays timber and takes the color out of paint.
      const gray = mix(s.color, value.add(0.045).mul(vec3(1.16, 1.08, 0.96)), 0.42)
        .add(vec3(...EARTH_LOOK.wood).mul(smoothstep(1.02, 1.32, grain).mul(0.3)))
        .mul(grain.sub(1).mul(0.6).add(1));
      const pale = mix(
        s.color,
        value.add(0.05).mul(vec3(1.12, 1.05, 0.95)),
        neglect.mul(0.3).add(0.16),
      );
      // Paint chips along the grain, most at the foot and where hands and feet meet it.
      const hold = float(0.97)
        .sub(neglect.mul(0.4))
        .sub(smoothstep(0.6, 0.05, over).mul(0.22));
      const w = footprint.mul(3).add(0.05);
      const off = smoothstep(hold.sub(w), hold.add(w), t.w);
      const chip = smoothstep(w.mul(1.6), 0, abs(t.w.sub(hold))).mul(0.25);
      const painted = mix(
        pale.mul(grain.mul(0.45).add(0.55)),
        vec3(...EARTH_LOOK.wood).mul(grain),
        off,
      ).mul(chip.oneMinus());
      const c = mix(gray.mul(grain), painted, step(0.5, s.id.w)).toVar();
      const film = smoothstep(0.55, 0.0, over).mul(0.42).add(lying.mul(0.3));
      c.assign(mix(c, dust.mul(0.85).mul(grain.mul(0.4).add(0.6)), clamp(film, 0, 0.6)));
      albedo.assign(c);
    })
    .Else(() => {
      // Cloth, reeds, iron, jars: their own tone under a film of dust.
      const film = lying.mul(0.26).add(smoothstep(0.4, 0.0, over).mul(0.25));
      albedo.assign(mix(albedo, dust, film.mul(step(s.id.x.mul(255), 254.5).mul(0.5).add(0.5))));
    });

  const on = ready.mul(OBJECT_PAINT.built) as F;
  return {
    albedo: mix(s.color, albedo, on) as V3,
    normal: reliefOn(s.normal, rise as unknown as V2, px as unknown as V3, py as unknown as V3, on),
    soil: soil.mul(on),
    level: level.mul(on),
  };
}

/** The relief as a lean of the normal, from how fast it rises over the pixel (surface gradient). */
export function reliefOn(n: V3, rise: V2, px: V3, py: V3, on: F): V3 {
  const [r1, r2] = [cross(py, n), cross(n, px)];
  const det = dot(px, r1).toVar();
  const lean = r1
    .mul(rise.x)
    .add(r2.mul(rise.y))
    .div(select(abs(det).lessThan(1e-12), float(1), det));
  const steep = max(length(lean), 1e-6);
  const most = lean.mul(clamp(steep, 0, 0.8).div(steep)).mul(EARTH_LOOK.relief);
  return normalize(n.sub(most.mul(on).mul(FULL))) as V3;
}
