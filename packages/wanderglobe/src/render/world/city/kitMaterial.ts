/**
 * The materials of the grown settlements (P-065): one for the merged shells of a cell's houses
 * and one for instanced parts and trees. Both read the same packed vertex (28 bytes in five
 * buffers, within WebGPU's eight) and share one shading, so a part looks the same whether it was
 * merged or not.
 *
 * - **Vertex.** `position` (m, about the cell's origin, or the part frame), `kitNormal` (its w
 *   marks a pane: 0 none, about 0.5 a window, 1 a lantern; under 0 what is inside, `PANE`), `kitColor` (the square root of the
 *   linear color, 8 bits; w the tint group of an instanced part), `kitUv` (m across the face and
 *   up it, over `UV_SPAN`) and `kitId` (painted material, the pane's share of the lighting level at
 *   which it lights, soot, moss; bytes over 255).
 * - **Color.** The tinted color times the painted material's tone (`materialTone`), darkened by
 *   soot, greened by moss where water stays, wet in rain and white on faces that look up where
 *   the ground is white (`KitWeather`).
 * - **Inside** a house (`kitNormal`'s w under 0) neither rain nor snow lies, whatever the room's
 *   light (roomLight.ts); embers, candles and lanterns there burn day and night, and a window seen
 *   from the room shows the bright day, or, with the eye in the room, the world itself.
 * - **Panes** are warm by day: oiled hide in amber, with a little light from the room. After dusk
 *   those whose share lies under the settlement's lighting level glow.
 * - **Light.** The buildings' ramp (`RAMP.ground`), and the lit ground's light thrown back up on
 *   walls and eaves, so that the side turned from the sun keeps its color.
 * - **Bands.** Every mesh carries the distances over which it fades in and out
 *   (`KitMeshState.band`); two levels that share a stretch of distance draw complementary pixels
 *   of one screen-space dither.
 * - **Shadow.** `castShadowPositionNode` moves vertices only: no air, no bands, so a level casts
 *   for the nearer level that stands in for it (grownLayer.ts).
 */
import { DoubleSide, MeshBasicNodeMaterial, Vector3, Vector4 } from 'three/webgpu';
import type { Node, Object3D } from 'three/webgpu';
import {
  abs,
  attribute,
  clamp,
  cos,
  cross,
  Discard,
  dot,
  float,
  floor,
  Fn,
  fract,
  If,
  int,
  length,
  max,
  mix,
  modelWorldMatrix,
  mod,
  normalize,
  positionWorld,
  select,
  sin,
  smoothstep,
  step,
  uniform,
  varying,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { ClimateTexture } from '../../common/climateTexture';
import { UV_SPAN } from '../../common/kit/cellMesh';
import { MATERIAL_LOOK } from '../../../workers/materialKit';
import { materialTone } from '../../common/models/materialPaint';
import { canopyLight } from '../forest/canopyPaint';
import { foliage } from '../forest/foliage';
import { leafTone, leanedNormal, pixelFootprint } from '../forest/forestPaint';
import { screenDither } from '../forest/impostorMaterial';
import { nightFactor } from '../infra/roadShading';
import { CROWN_RECEIVE } from '../lighting/objectShadow';
import { RAMP } from '../lighting/planetLighting';
import type { LightAt, PlanetLighting } from '../lighting/planetLighting';
import type { LandShading } from '../terrain/landShading';
import { PLAIN_DUST } from './dustTone';
import { dampSurface } from './dampMaterial';
import { earthSurface } from './earthMaterial';
import type { EarthSurface, SkinName } from './earthMaterial';
import type { RoomLight } from './roomLight';
import { sceneArray } from '../../common/sceneUniforms';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

/** Tuning of the look (linear colors, shares and strengths). */
export const KIT_LOOK = {
  /** A window's light after dusk, and the day's light from the room behind it. */
  glow: [1, 0.4, 0.1] as const,
  window: 0.7,
  lantern: 2,
  /** A pale lamp's strength beside a warm one's. */
  pale: 0.8,
  /** A flame's light in a room, day and night, and the day in a window seen from there. */
  flame: 0.8,
  /** What is lit so, and the leading of a pane seen from the room (linear). */
  fire: [0.95, 0.24, 0.015] as const,
  lead: [0.02, 0.018, 0.016] as const,
  day: 4,
  /** The day's and the night's color in such a pane: old glass is yellow, whatever the sky. */
  noon: [1, 0.76, 0.4] as const,
  midnight: [0.1, 0.13, 0.2] as const,
  room: 0.16,
  /** The unlit panes' own light at night: dark, but not a hole. */
  ember: 0.012,
  /** What is left of an unlit pane's own color at night: a dark opening in a pale wall. */
  dark: 0.35,
  soot: [0.018, 0.015, 0.013] as const,
  moss: [0.1, 0.14, 0.045] as const,
  /** The ground's albedo that throws light back up, and how much of it reaches a wall. */
  bounceAlbedo: [0.2, 0.18, 0.13] as const,
  bounce: 0.75,
  /** The least share of the sun's light on a face turned from it, as the forest's trunks have. */
  fill: 0.2,
} as const;

/** Snow, rain and the season at a place, from the terrain's own rules (`landWeather`). */
export interface KitWeather {
  /** Snow lying on level surfaces, 0..1, at unit `up` and `height` (m over the sphere). */
  snow(up: V3, height: F): F;
  snowColor: V3;
  wet(albedo: V3): V3;
  /** The temperature (°C) that turns a planted tree's leaves. */
  leaves(up: V3, height: F): F;
}

/** The weather the terrain shows: the same snow line, wetness and season. */
export function landWeather(land: LandShading, climate: ClimateTexture): KitWeather {
  const temperature = (up: V3, height: F) =>
    land.surfaceTemperature(climate.sample(up), height, up);
  return {
    snow: (up, height) =>
      land.snowCover(
        temperature(up, height).add(land.snowLineShift({ up })) as F,
        float(0) as F,
        climate.sample(up).z as F,
      ),
    snowColor: land.snowColor as unknown as V3,
    wet: (albedo) => land.wet(albedo),
    leaves: (up, height) => land.plantedTemperature(climate.sample(up), height, up),
  };
}

/** What a mesh of these materials carries in `userData.kit`. */
export interface KitMeshState {
  /** Fades in from x to y and out from z to w (m from the eye). */
  band: Vector4;
  /** The settlement's lighting level, 0..1 (shells; instances have it in their slot). */
  level: number;
  /** An earthen settlement's dust (dustTone.ts), linear. */
  dust?: Vector3;
}

/** A band that draws at every distance. */
export const ALWAYS = () => new Vector4(-2, -1, 1e8, 2e8);

const OPEN = ALWAYS();
const NO_DUST = new Vector3(...PLAIN_DUST);
const stateOf = (o: Object3D | null): KitMeshState | undefined =>
  (o?.userData as { kit?: KitMeshState } | undefined)?.kit;

/** The band of the mesh being drawn. */
function bandUniform(): V4 {
  return uniform(OPEN.clone()).onObjectUpdate(
    ({ object }) => stateOf(object as Object3D | null)?.band ?? OPEN,
  ) as unknown as V4;
}

/** Drops the pixels of a fragment at `dist` that another level draws. */
function applyBand(band: V4, dist: F): void {
  const n = screenDither(0).toVar();
  const enter = smoothstep(band.x, band.y, dist);
  const leave = smoothstep(band.z, band.w, dist);
  If(n.greaterThanEqual(enter).or(n.lessThan(leave)), () => {
    Discard();
  });
}

/** A smooth blotch, −1..1, over a face's coordinates (m), its own in each house. */
function blotch(uv: V2, seed: F): F {
  const a = uv.x.mul(1.7).add(seed.mul(41));
  const b = uv.y.mul(1.9).add(seed.mul(17));
  return sin(a.add(sin(b.mul(1.3)).mul(1.6)))
    .mul(sin(b.add(sin(a.mul(0.7)).mul(1.8))))
    .add(sin(a.mul(3.1).add(b.mul(2.3))).mul(0.35))
    .div(1.35) as F;
}

/** What both materials hand to the shading. */
interface Surface {
  color: V3;
  normal: V3;
  uv: V2;
  /** Material, the pane's lighting share, soot, moss. */
  id: V4;
  pane: F;
  /** The leading of a pane seen from the room (`RoomLight.leading`). */
  lead?: { bar: F; tone: F };
  snow: F;
  /** The settlement's lighting level. */
  level: F;
  inscatter: V3;
  transmittance: V3;
}

/** 1 on a pane, inside or out, else 0. */
const paneOf = (pane: F): F => step(0.4, abs(pane)) as F;
/** 1 on what lies inside a house, where neither rain nor snow falls. */
const insideOf = (pane: F): F => step(pane, -0.12) as F;

/** 1 on a window seen from the room. */
const withinOf = (pane: F): F => step(0.4, pane.negate()).mul(step(-0.75, pane)) as F;

/** The lit surface of a built part. Call it in the fragment stage, in uniform control flow. */
function shadeBuilt(
  L: PlanetLighting,
  weather: KitWeather | null,
  s: Surface,
  room: RoomLight | null,
): V3 {
  const relative = positionWorld as unknown as V3;
  const at = L.at(relative, s.normal);
  const up = at.up;
  const facing = dot(s.normal, up).toVar();
  const isPane = paneOf(s.pane).toVar();
  const seed = s.id.y;
  const spots = blotch(s.uv, seed).toVar();
  const tone = materialTone(s.id.x.mul(255) as F, s.uv);
  let albedo = s.color.mul(tone) as V3;
  // Moss creeps over what looks up and over the foot of stone, in patches.
  const mossy = s.id.w
    .mul(smoothstep(-0.15, 0.75, facing).mul(0.75).add(0.25))
    .mul(smoothstep(float(0.75).sub(s.id.w.mul(1.1)), 1.0, spots.mul(0.5).add(0.5)));
  albedo = mix(albedo, vec3(...KIT_LOOK.moss).mul(tone), clamp(mossy, 0, 0.9)) as V3;
  const sooty = s.id.z.mul(smoothstep(-0.9, 0.5, spots.add(s.id.z.mul(1.4)).sub(0.7)));
  albedo = mix(albedo, vec3(...KIT_LOOK.soot).add(albedo.mul(0.06)), clamp(sooty, 0, 0.97)) as V3;
  return lightBuilt(L, weather, s, { at, up, facing, isPane, spots, albedo }, room);
}

/** A built surface's color, and what was worked out on the way to it. */
interface Painted {
  at: LightAt;
  up: V3;
  facing: F;
  isPane: F;
  spots: F;
  albedo: V3;
  /** The share of it that is ground, and the normal the light falls on there; none where absent. */
  soil?: { share: F; normal: V3 };
}

/** The light the ground below throws back up on a wall, more on eaves than on walls, and more where the `land` is bright. */
export function bounceOn(
  L: PlanetLighting,
  albedo: V3,
  facing: F,
  up: V3,
  relative: V3,
  at: LightAt,
  land?: V3,
): V3 {
  const least = vec3(...KIT_LOOK.bounceAlbedo) as V3;
  const tone = land ? (max(land, least) as V3) : least;
  const ground = L.shadeDiffuse(tone, up, relative, at, RAMP.ground);
  return albedo.mul(ground).mul(float(0.5).sub(facing.mul(0.5)).mul(KIT_LOOK.bounce)) as V3;
}

/** Dark timber turned from the sun stays timber: light from the walls across the street. */
export function fillOn(L: PlanetLighting, albedo: V3, facing: F, normal: V3, at: LightAt): V3 {
  const least = facing.mul(0.225).add(0.775).mul(KIT_LOOK.fill);
  return albedo.mul(at.sunlight).mul(max(least.sub(max(dot(normal, L.sunDirection), 0)), 0)) as V3;
}

/** Rain and snow on a built surface, the light on it, its panes' own, and the air before it. */
function lightBuilt(
  L: PlanetLighting,
  weather: KitWeather | null,
  s: Surface,
  { at, up, facing, isPane, spots, albedo: painted, soil }: Painted,
  room: RoomLight | null,
): V3 {
  const relative = positionWorld as unknown as V3;
  let albedo = painted;
  const roofed = insideOf(s.pane).toVar();
  const open = roofed.oneMinus();
  if (weather) {
    albedo = mix(albedo, weather.wet(albedo), open) as V3;
    const lies = s.snow.mul(smoothstep(0.28, 0.55, facing.add(spots.mul(0.06)))).mul(open);
    albedo = mix(albedo, weather.snowColor, lies.mul(0.95).mul(float(1).sub(isPane))) as V3;
  }
  // The room's own light by day; at night the lit panes, and a trace in the others.
  const night = nightFactor(up, L.sunDirection as unknown as V3);
  const lantern = step(0.75, s.pane);
  const lit = step(s.id.y, s.level.mul(0.999)).mul(step(0.001, s.level));
  const share = float(1).sub(s.id.z);
  const strength = mix(float(KIT_LOOK.window), float(KIT_LOOK.lantern), lantern);
  const after = night.mul(mix(float(KIT_LOOK.ember), strength, lit));
  // Brighter in the pane's middle, where the hearth shows through.
  // In a room a flame burns at every hour, and a window lets the day in, not the hearth out.
  const flame = step(s.pane, -0.75);
  // A pale lamp's pane is blue enough to tell it from horn and glass, and burns in its own color.
  const pale = lantern.mul(smoothstep(0.3, 0.5, s.color.z));
  const glow = mix(
    mix(
      vec3(...KIT_LOOK.glow).mul(s.color.mul(0.6).add(0.4)),
      s.color.mul(KIT_LOOK.pale),
      pale,
    ).mul(after.mul(open)),
    vec3(...KIT_LOOK.fire).mul(KIT_LOOK.flame),
    flame,
  )
    .mul(share)
    .mul(isPane);
  // Seen from the room a pane is the day outside, in dark leading.
  const lead = (s.lead?.bar ?? float(0)).mul(withinOf(s.pane)).toVar();
  albedo = mix(albedo, vec3(...KIT_LOOK.lead), lead) as V3;
  const day = roofed.mul(flame.oneMinus());
  const within = mix(vec3(...KIT_LOOK.noon), vec3(...KIT_LOOK.midnight), night)
    .mul(dot(at.sky, vec3(0.3, 0.5, 0.2)))
    .mul(KIT_LOOK.day)
    .mul(s.lead?.tone ?? float(1));
  const behind = mix(s.color.mul(at.sky).mul(KIT_LOOK.room), within, day)
    .mul(isPane)
    .mul(flame.oneMinus())
    .mul(lead.oneMinus())
    .mul(share);
  const bounce = bounceOn(L, albedo, facing, up, relative, at);
  albedo = albedo.mul(mix(float(1), float(KIT_LOOK.dark), night.mul(isPane))) as V3;
  const lightOn = L.shadeDiffuse(albedo, s.normal, relative, at, RAMP.ground);
  const fill = fillOn(L, albedo, facing, s.normal, at);
  let outside = lightOn.add(fill).add(bounce) as V3;
  if (soil) {
    const mixed = outside.toVar();
    // Dust on the ground and against a wall's foot takes light and shadow as the ground does:
    // lit as the wall it glowed under a low sun beside dark ground.
    If(soil.share.greaterThan(0.01), () => {
      const level = L.at(relative, up);
      const lit = L.shadeDiffuse(albedo, soil.normal, relative, level, RAMP.ground);
      mixed.assign(mix(mixed, lit, soil.share));
    });
    outside = mixed as unknown as V3;
  }
  const inside = room?.shade(relative, s.normal, roofed as unknown as F);
  let taken = outside;
  if (inside) {
    taken = outside.mul(inside.outdoors).add(albedo.mul(inside.warm)) as V3;
    // The roof keeps the outdoors' light out, not what is carried in.
    const carried = L.carriedDiffuse(albedo, s.normal, at);
    if (carried) taken = taken.add(carried.mul(inside.outdoors.oneMinus())) as V3;
  }
  return L.applyAerial(taken.add(glow).add(behind) as V3, s.inscatter, s.transmittance);
}

/** The lit surface of a house whose pack has a skin of its own. As `shadeBuilt`. */
function shadeEarthen(
  L: PlanetLighting,
  weather: KitWeather | null,
  s: Surface,
  e: Omit<EarthSurface, 'color' | 'normal' | 'uv' | 'id' | 'facing'>,
  room: RoomLight | null,
  skin: SkinName,
): V3 {
  const relative = positionWorld as unknown as V3;
  const up = normalize(L.planetPosition(relative)) as V3;
  const facing = dot(s.normal, up).toVar();
  const isPane = paneOf(s.pane).toVar();
  const spots = blotch(s.uv, s.id.y).toVar();
  const surface = skin === 'damp' ? dampSurface : earthSurface;
  const worn = surface({ color: s.color, normal: s.normal, uv: s.uv, id: s.id, facing, ...e });
  const sooty = s.id.z.mul(smoothstep(-0.9, 0.5, spots.add(s.id.z.mul(1.4)).sub(0.7)));
  const albedo = mix(
    worn.albedo,
    vec3(...KIT_LOOK.soot).add(worn.albedo.mul(0.06)),
    clamp(sooty, 0, 0.97),
  ) as V3;
  // The shadow is taken by the wall's own face, the light by the relief on it.
  const at = L.at(relative, s.normal);
  const lit = { ...s, normal: worn.normal };
  const soil = { share: worn.soil, normal: normalize(mix(worn.normal, up, worn.level)) as V3 };
  return lightBuilt(L, weather, lit, { at, up, facing, isPane, spots, albedo, soil }, room);
}

/**
 * Leaves out the stones that paving has lost along its border (WP-2.270): whole setts, more of them
 * toward the edge and toward a paved street's end, by a line that wanders. From farther off, where a
 * sett is under a pixel, the line alone.
 */
function frayed(whole: F, uv: V2, distance: F): void {
  const [u, v] = [uv.x as F, uv.y as F];
  const { course, width } = MATERIAL_LOOK.sett;
  const row = floor(v.div(course)).toVar();
  const column = floor(u.add(mod(row, 2).mul(width / 2)).div(width));
  const own = fract(sin(row.mul(12.9898).add(column.mul(78.233))).mul(43758.5453));
  // Waves of 8, 3 and 2 m along, which a tile of 48 m holds whole.
  const wander = sin(v.mul((2 * Math.PI) / 8).add(sin(v.mul((2 * Math.PI) / 3).add(u)).mul(1.4)))
    .add(sin(v.mul(Math.PI).add(u.mul(1.7))).mul(0.5))
    .mul(0.09);
  const keep = smoothstep(0.02, 0.5, whole.add(wander));
  const far = smoothstep(14, 45, distance);
  Discard(whole.lessThan(0.85).and(keep.lessThan(mix(own.mul(0.94).add(0.03), float(0.5), far))));
}

const SHELL_NAME = { earth: 'kitEarthShell', damp: 'kitDampShell' } as const;
const PART_NAME = { earth: 'kitEarthPart', damp: 'kitDampPart' } as const;

/** Per-vertex snow and the air between a vertex and the eye, into varyings. */
function vertexAir(L: PlanetLighting, weather: KitWeather | null, prefix: string) {
  const inscatter = varyingProperty('vec3', `v${prefix}Inscatter`);
  const transmittance = varyingProperty('vec3', `v${prefix}Transmittance`);
  const snow = varyingProperty('float', `v${prefix}Snow`);
  return {
    inscatter: inscatter as V3,
    transmittance: transmittance as V3,
    snow: snow as F,
    assign(relative: V3) {
      const ap = L.atmosphere.aerialPerspective(relative, 6, true);
      inscatter.assign(ap.inscatter);
      transmittance.assign(ap.transmittance);
      const p = L.planetPosition(relative);
      const r = length(p);
      snow.assign(weather ? weather.snow(p.div(r) as V3, r.sub(L.radius) as F) : float(0));
    },
  };
}

/**
 * The merged shells' material. With `ground`, for paving and steps on the terrain: drawn a little
 * toward the eye, and lifted with distance, where the terrain's mesh is coarser than the ground
 * the paving was laid on.
 */
export function shellMaterial(
  L: PlanetLighting,
  weather: KitWeather | null,
  ground = false,
  room: RoomLight | null = null,
  earthen: SkinName | null = null,
): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial({ side: DoubleSide });
  m.name = ground ? 'kitGround' : earthen ? SHELL_NAME[earthen] : 'kitShell';
  if (ground) {
    m.polygonOffset = true;
    m.polygonOffsetFactor = -2;
    m.polygonOffsetUnits = -4;
  }
  const band = bandUniform();
  const level = uniform(1).onObjectUpdate(
    ({ object }) => stateOf(object as Object3D | null)?.level ?? 1,
  );
  const dust =
    earthen &&
    (uniform(new Vector3(...PLAIN_DUST)).onObjectUpdate(
      ({ object }) => stateOf(object as Object3D | null)?.dust ?? NO_DUST,
    ) as unknown as V3);
  const air = vertexAir(L, weather, ground ? 'KitGround' : earthen ? 'KitEarth' : 'KitShell');
  const local = attribute('position', 'vec3') as V3;
  m.positionNode = Fn(() => {
    const relative = modelWorldMatrix.mul(vec4(local, 1)).xyz as V3;
    air.assign(relative);
    if (!ground) return local;
    const up = normalize(L.planetPosition(relative));
    return local.add(up.mul(clamp(length(relative).sub(30).mul(0.0012), 0, 0.25)));
  })();
  m.castShadowPositionNode = local;
  const packed = attribute('kitNormal', 'vec4') as V4;
  const vNormal = varying(packed, 'vKitNormal') as V4;
  const raw = attribute('kitColor', 'vec4') as V4;
  const vColor = varying(raw.xyz.mul(raw.xyz), 'vKitColor') as V3;
  const vUv = varying(attribute('kitUv', 'vec2').mul(UV_SPAN), 'vKitUv') as V2;
  const vId = varying(attribute('kitId', 'vec4'), 'vKitId') as V4;
  const vEarth =
    earthen && (varying(attribute('kitEarth', 'vec4').mul(UV_SPAN), 'vKitEarth') as V4);
  const vWear = earthen && (varying(attribute('kitWear', 'vec4'), 'vKitWear') as V4);
  const vWhole = ground ? (varying(raw.w, 'vKitWhole') as F) : null;
  m.colorNode = Fn(() => {
    applyBand(band, length(positionWorld) as F);
    if (vWhole) frayed(vWhole, vUv, length(positionWorld) as F);
    const s: Surface = {
      color: vColor,
      normal: normalize(vNormal.xyz) as V3,
      uv: vUv,
      id: vId,
      pane: vNormal.w as F,
      ...(room ? { lead: room.leading(vUv) } : {}),
      snow: air.snow,
      level: level as unknown as F,
      inscatter: air.inscatter,
      transmittance: air.transmittance,
    };
    if (vEarth && vWear && dust) {
      const e = {
        dust,
        place: vEarth.xyz as V3,
        over: vEarth.w as F,
        side: vWear.xy as V2,
        neglect: vWear.z as F,
        stain: vWear.w as F,
        run: vUv,
      };
      return shadeEarthen(L, weather, s, e, room, earthen!);
    }
    return shadeBuilt(L, weather, s, room);
  })();
  return m;
}

// ---- Instances ---------------------------------------------------------------------------------

/** Slots of an instanced material's offsets: cells that hold instances at a time. */
export const KIT_SLOT_COUNT = 384;

/**
 * An instance's floats: position about its cell's origin (3), slot; rotation from the part frame
 * to the planet's axes (quaternion, 4); scale (3), rise over run along the part's x; the three
 * tint groups and the state, each three bytes in a float; the distance it is drawn to, how deep
 * its foot goes under its own height, the share of its panes that light, and how late they burn.
 */
export const KIT_INSTANCE = {
  stride: 20,
  slotAt: 3,
  fields: [
    { name: 'iAt', size: 4, at: 0 },
    { name: 'iTurn', size: 4, at: 4 },
    { name: 'iSize', size: 4, at: 8 },
    { name: 'iTint', size: 4, at: 12 },
    { name: 'iMore', size: 4, at: 16 },
  ],
} as const;

/** The largest color an instanced part's vertex holds: wear may lighten a tint a little. */
export const PART_COLOR_MAX = 1.6;

/** Three bytes as one float, exact. */
export function pack3(a: number, b: number, c: number): number {
  const q = (v: number) => Math.min(255, Math.max(0, Math.round(v * 255)));
  return q(a) * 65536 + q(b) * 256 + q(c);
}
/** A linear color as `pack3` of its square roots, as the vertex colors are kept. */
export function packColor(c: readonly number[]): number {
  return pack3(Math.sqrt(c[0]!), Math.sqrt(c[1]!), Math.sqrt(c[2]!));
}
const unpack3 = (v: F): V3 =>
  vec3(floor(v.div(65536)), mod(floor(v.div(256)), 256), mod(v, 256)).div(255) as V3;
const unpackColor = (v: F): V3 => {
  const c = unpack3(v);
  return c.mul(c) as V3;
};

const turned = (q: V4, v: V3): V3 =>
  v.add(cross(q.xyz, cross(q.xyz, v).add(v.mul(q.w))).mul(2)) as V3;

/** The offsets of the instanced materials' cells from the eye, and their lighting (w; under 0 hidden). */
export class KitSlots {
  readonly values = Array.from({ length: KIT_SLOT_COUNT }, () => new Vector4(0, 0, 0, -1));
  readonly node = sceneArray(this.values, 'vec4');
  /** The dust of each cell's settlement, read by the earthen parts alone. */
  readonly dust = Array.from({ length: KIT_SLOT_COUNT }, () => new Vector4(...PLAIN_DUST, 0));
  readonly dustNode = sceneArray(this.dust, 'vec4');
  /** The wheels' clock (s, `SPIN_ROUND`). */
  readonly clock = uniform(0);
  private readonly free = Array.from({ length: KIT_SLOT_COUNT }, (_, i) => KIT_SLOT_COUNT - 1 - i);

  /** A slot, hidden until its offset is set, or −1 when none is left. */
  take(): number {
    const s = this.free.pop() ?? -1;
    if (s >= 0) this.values[s]!.set(0, 0, 0, -1);
    return s;
  }

  give(slot: number): void {
    if (slot < 0) return;
    this.values[slot]!.set(0, 0, 0, -1);
    this.free.push(slot);
  }

  get used(): number {
    return KIT_SLOT_COUNT - this.free.length;
  }
}

/**
 * A mill's wheel turns in the vertex shader (WP-2.304). Its speed stands where other instances have
 * their grade, in whole steps of `SPIN.step` (rad/s) round `SPIN.mark`, which no grade comes near:
 * so its clock, `KitSlots.clock`, can start again every `SPIN_ROUND` seconds without a jump.
 */
const SPIN = { mark: 1000, step: 1 / 32 };
export const SPIN_ROUND = (2 * Math.PI) / SPIN.step;
/** A part's speed about its own z (rad/s) as its instance's `grade`. */
export const turning = (spin: number): number => SPIN.mark + Math.round(spin / SPIN.step);

/** The instance transform, shared by the drawn and the shadow's vertex. */
function instanceNodes(slots: KitSlots) {
  const iAt = attribute('iAt', 'vec4') as V4;
  const q = attribute('iTurn', 'vec4') as V4;
  const size = attribute('iSize', 'vec4') as V4;
  const more = attribute('iMore', 'vec4') as V4;
  const slot = slots.node.element(int(max(iAt.w, 0))) as unknown as V4;
  const still = attribute('position', 'vec3') as V3;
  const wheel = size.w.greaterThan(SPIN.mark / 2);
  const grade = select(wheel, float(0), size.w) as unknown as F;
  const angle = size.w.sub(SPIN.mark).mul(SPIN.step).mul(slots.clock);
  /** A vector of the part's own frame, turned about its z as far as a wheel has gone. */
  const spun = (v: V3): V3 =>
    select(
      wheel,
      vec3(
        v.x.mul(cos(angle)).sub(v.y.mul(sin(angle))),
        v.x.mul(sin(angle)).add(v.y.mul(cos(angle))),
        v.z,
      ),
      v,
    ) as unknown as V3;
  const local = spun(still);
  const center = slot.xyz.add(iAt.xyz) as V3;
  const place = (): V3 => {
    const p = local.mul(size.xyz);
    // Along the part's x the ground rises: the part is sheared up it, its foot sunk under it.
    const sunk = select(local.y.lessThan(0.05), more.y, float(0));
    const sheared = vec3(p.x, p.y.add(p.x.mul(grade)).sub(sunk), p.z);
    return center.add(turned(q, sheared as V3)) as V3;
  };
  // Zeroed instances have no size; hidden cells a negative level; far ones lie past their reach.
  const shown = (reach: F): Node<'bool'> =>
    abs(size.x)
      .greaterThan(0)
      .and(slot.w.greaterThanEqual(0))
      .and(length(center).lessThan(reach)) as unknown as Node<'bool'>;
  return { iAt, q, size, more, slot, still, grade, spun, center, place, shown };
}

export type InstanceFamily = 'built' | 'tree';

/** The instanced parts' material, or, as `tree`, the trees', hedges' and plants'. */
export function instanceMaterial(
  L: PlanetLighting,
  weather: KitWeather | null,
  slots: KitSlots,
  family: InstanceFamily = 'built',
  room: RoomLight | null = null,
  earthen: SkinName | null = null,
): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial({ side: DoubleSide });
  m.name = family === 'tree' ? 'kitTree' : earthen ? PART_NAME[earthen] : 'kitPart';
  const band = bandUniform();
  const air = vertexAir(
    L,
    weather,
    family === 'tree' ? 'KitTree' : earthen ? 'KitEarthPart' : 'KitPart',
  );
  const I = instanceNodes(slots);
  const tint = attribute('iTint', 'vec4') as V4;
  m.positionNode = Fn(() => {
    const p = I.place().toVar();
    air.assign(p as V3);
    return select(I.shown(I.more.x as F), p, I.center);
  })();
  // Shadows reach 120 m; the band is the drawn frame's alone.
  m.castShadowPositionNode = Fn(() =>
    select(I.shown(I.more.x as F), I.place(), I.center),
  )() as unknown as Node;
  const packed = attribute('kitNormal', 'vec4') as V4;
  // A normal goes by the inverse of the scale and of the shear.
  const n0 = I.spun(packed.xyz as V3).div(select(I.size.x.equal(0), vec3(1), I.size.xyz));
  const sheared = vec3(n0.x.sub(n0.y.mul(I.grade)), n0.y, n0.z) as V3;
  const vNormal = varying(
    vec4(turned(I.q, normalize(sheared) as V3), packed.w),
    'vPartNormal',
  ) as V4;
  const raw = attribute('kitColor', 'vec4') as V4;
  const group = raw.w.mul(3);
  const own = select(
    group.lessThan(0.5),
    vec3(1),
    select(
      group.lessThan(1.5),
      unpackColor(tint.x as F),
      select(group.lessThan(2.5), unpackColor(tint.y as F), unpackColor(tint.z as F)),
    ),
  );
  const vColor = varying(raw.xyz.mul(raw.xyz).mul(PART_COLOR_MAX).mul(own), 'vPartColor') as V3;
  const state = unpack3(tint.w as F);
  const id0 = attribute('kitId', 'vec4') as V4;
  // The level at which the pane lights (`paneThreshold`): its own hash over the share of panes
  // that do, less in a house that stays up late.
  const least = state.x.div(max(I.more.z, 0.004)) as F;
  const threshold = select(least.lessThan(1), least.mul(I.more.w), float(1));
  const lantern = packed.w.greaterThan(0.75);
  const vId = varying(
    vec4(id0.x, select(lantern, float(0), threshold), state.y, state.z),
    'vPartId',
  ) as V4;
  const vUv = varying(attribute('kitUv', 'vec2').mul(UV_SPAN), 'vPartUv') as V2;
  const vLocal = varying(vec4(I.still.mul(I.size.xyz), I.slot.w), 'vPartLocal') as V4;
  const vSeed = varying(vec2(state.x, 0), 'vPartSeed') as V2;
  const vOwn = earthen && (varying(normalize(sheared), 'vPartOwn') as V3);
  const vDust =
    earthen &&
    (varying(
      (slots.dustNode.element(int(max(I.iAt.w, 0))) as unknown as V4).xyz,
      'vPartDust',
    ) as unknown as V3);
  m.colorNode = Fn(() => {
    applyBand(band, length(positionWorld) as F);
    const normal = normalize(vNormal.xyz) as V3;
    if (family === 'tree') {
      const seed = vSeed.x as F;
      const crown = clamp(vColor.y.sub(vColor.x).mul(20), 0, 1).toVar() as unknown as F;
      const footprint = pixelFootprint(length(positionWorld) as F);
      const leaf = leafTone(vLocal.xyz as V3, footprint, seed.mul(6.28) as F);
      const relative = positionWorld as unknown as V3;
      const up = normalize(L.planetPosition(relative)) as V3;
      let albedo = vColor.mul(mix(float(1), leaf.tone, crown)) as V3;
      if (weather) {
        const p = L.planetPosition(relative);
        const t = weather.leaves(up, length(p).sub(L.radius) as F);
        const value = clamp(dot(vColor, vec3(0.2126, 0.7152, 0.0722)).div(0.09), 0.35, 1.8);
        albedo = mix(
          albedo,
          foliage(albedo, t, seed.mul(0.9) as F, value as F),
          crown.mul(vId.z.greaterThan(0.5).select(float(0), float(1))),
        ) as V3;
        albedo = weather.wet(albedo);
        const lies = air.snow.mul(smoothstep(0.05, 0.4, dot(normal, up)));
        albedo = mix(albedo, weather.snowColor, lies.mul(crown).mul(0.95)) as V3;
      }
      // The leaf clusters' domes, in the planet's axes: a tree's lean reads the same from any side.
      const n = leanedNormal(
        normal,
        leaf.lean.mul(crown) as V3,
        vec3(1, 0, 0) as V3,
        vec3(0, 1, 0) as V3,
        vec3(0, 0, 1) as V3,
      );
      const at = L.at(relative, n, mix(float(1), CROWN_RECEIVE, crown) as F);
      const lit = canopyLight(
        L,
        albedo,
        n,
        relative,
        at,
        normalize(positionWorld.negate()) as V3,
        0.25,
        leaf.s,
        crown,
      );
      return L.applyAerial(lit, air.inscatter, air.transmittance);
    }
    const s: Surface = {
      color: vColor,
      normal,
      uv: vUv,
      id: vId,
      pane: vNormal.w as F,
      snow: air.snow,
      level: max(vLocal.w, 0) as F,
      inscatter: air.inscatter,
      transmittance: air.transmittance,
    };
    if (vOwn && vDust) {
      // A part of its own has no wall over it and stands on its foot; its moss is its neglect.
      const e = {
        dust: vDust,
        place: vLocal.xyz.add(vec3(vSeed.x.mul(23), 0, vSeed.x.mul(41))) as V3,
        over: vLocal.y.add(0.12) as F,
        side: vOwn.xz as V2,
        neglect: vId.w as F,
        stain: float(0) as F,
        run: vec2(0, -10) as V2,
      };
      const id = vec4(vId.x, vSeed.x, vId.z, 0) as V4;
      return shadeEarthen(L, weather, { ...s, id }, e, room, earthen!);
    }
    return shadeBuilt(L, weather, s, room);
  })();
  return m;
}
