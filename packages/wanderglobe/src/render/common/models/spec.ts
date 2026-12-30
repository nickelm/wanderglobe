/**
 * Model specifications (visual-style, Procedural Model Builders): small JSON documents
 * that the builder (builder.ts) turns into flat-shaded meshes.
 *
 * Frame: meters, +x forward, +y up, +z to the right, the model's origin on the ground
 * or at its reference point. Every part names a color group; the spec's `groups` map
 * gives each group a color: a hex string, a named model color (palettes.ts
 * MODEL_COLORS), or "patch" for the spec's patch scheme. A group not in `groups` that
 * is itself a model color name (e.g. "timber") takes that color.
 *
 * Parts:
 * - `loft`: a body or hull lofted through cross-sections (`stations`) along x, each
 *   an ellipse-like ring of `sides` (4–8) points with half width `w` and half height
 *   `h` about (y, z); `square` (0..1) squares the ring off. A station with w = h = 0
 *   is a point (a tip). Open ends get a flat cap.
 * - `wing`: an extruded planform (a wing, a fin, a sail, a blade): leading edge at
 *   `root`, chords at root and tip, `span` outward (+z, or +y when `vertical`),
 *   leading-edge `sweep` and `dihedral` (or cant) in degrees, a thin diamond section
 *   `thickness` × chord deep with a sharp leading edge. Wings are usually mirrored.
 * - `box`: a box at `center` of `size` [x, y, z], optionally `bevel`ed along its top
 *   edges and turned by `yaw` (deg).
 * - `frustum`: a four-sided frustum (pyramid when the top is 0) standing on `center`.
 * - `cylinder`: from `from` to `to`, radius `radius` (and `radius2` at `to`), `sides`.
 * - `blob`: an icosphere (detail 0 or 1) at `center` with radii [x, y, z]; `half` keeps
 *   the upper half (a dome). With `sides` and `stacks` it is a latitude-longitude sphere
 *   instead, alternate rings staggered by half a step: 2 × sides × (stacks − 1) triangles.
 *   `waves` swells and hollows it by up to ± this fraction in a few broad waves (picked by
 *   `seed`), so a boulder is lumpy and still smooth; `jitter` moves each vertex on its own.
 * - `skirt`: a conifer's tier (WP-2.46), a drooping, rounded skirt about the vertical
 *   through `center` (its top, where it meets the trunk): `radius` at the rim, `height` from
 *   the top to the rim, a rim that curls under by `droop` of the height and wavers by
 *   ± `scallop` of the radius (hashed by `seed`), `sides` around.
 * - `trunk`: a trunk or limb from `from` to `to`, `radius` to `radius2`, `sides` around and
 *   `segments` along (denser toward the base), flaring by `flare` (a share of the radius) over
 *   its first 2.6 m, bending sideways by up to `bend` m toward `bendYaw` (deg about the
 *   axis); its normals point out from its axis, so it shades round. `waves` swells and
 *   hollows it as a blob's do: burls and old scars.
 * - `limb`: a trunk, a branch or a root along a smooth line (WP-2.231a) through `points`, each
 *   [x, y, z, radius], with `sides` (3-24) around and `segments` (1-24) along; round all over,
 *   with normals of its own. `ridges` bark ridges stand out of its ring by ± `ridge` of the radius,
 *   `lobes` broad ones by `lobe` over its first quarter (a root flare); `waves` as a trunk's.
 *   `start` and `end`: `open` (buried in another part), `round` (blunt) or `broken` (torn into
 *   uneven tongues, the torn face in group `wood`). `dress`: nothing for a body to meet.
 * - `plate`: the ragged disc of earth under a fallen tree (WP-2.231a), on edge, square to x, about
 *   `center`: `radius`, `thickness` in the middle and less toward the rim, which runs in and out
 *   by ± `ragged` of the radius; lumps by `waves`; 4 × `sides` (6-40) × `rings` (2-8) triangles
 *   less the two poles', with normals of its own.
 * - `frond`: a fern's leaf (WP-2.231a), arching from `from` out along `yaw` (deg, from +x
 *   toward -z) over `length` m: up `rise` m and down again, its tip `droop` m under its crest,
 *   with `segments` pointed leaflets a side, the widest `width` m out from the midrib. Both of
 *   its faces are drawn: 4 × segments triangles.
 * - `arch`: an arched shell along x (barns, vaults): `length`, `width`, `height`,
 *   `sides` around the arch; a closed back wall and a front wall in group `door`.
 * - `house`: a box with a gable roof (`roof` m high, ridge along x), walls in `group`
 *   and roof in `roofGroup`.
 * - `mast`: a lattice mast of four legs and X braces, `height` tall, `base` and `top`
 *   widths.
 * - `wall`: a symmetric cross-section extruded along x (a field wall, WP-2.64c): `profile`
 *   lists [y, half width] from the foot up (the last half width may be 0, a ridge), `length`
 *   along x centered on `center`, cut into `segments` (1–12) so the boundary layer can bend
 *   its crest; both ends capped.
 *
 * **Painterly crowns** (tree class, WP-2.46, P-034). A `blob`, `skirt` or (a far model's cone)
 * `cylinder` with `soft: true` is
 * a lump of the crown: each vertex's normal points out from the lump's own center, blended by
 * the spec's `crown.blend` into the normal out from the crown's center (the box round all
 * soft parts, as an ellipsoid), so the crown lights as one rounded mass; its color runs by
 * value from the crown's `core` group deep inside to the part's own group and the crown's
 * `rim` group at its surface and top. A triangle whose corners all lie inside another soft
 * part is dropped. Soft parts and trunks skip the ray-traced occlusion (only the ground's).
 * `crown.fill` sets the least share of sunlight on the crown's side turned from the sun, in
 * the forest layer's shading (the conifers' dense, dark needles; D-255).
 *
 * Any part may set `mirror: true` to add its reflection across z = 0, and `yaw` (deg)
 * to turn it about the y axis through `center` (box, frustum, house, arch). Animated
 * parts may set `anim` to turn about a hinge.
 *
 * Rotors (windmills, waterwheels, propellers): `rotors` lists them, each a hub at
 * `hub` turning about `axis` (unit, default [0, 1, 0]; a wheel on its side uses about
 * [0, 0, ±1]), `blades` (2–8) flat blades of `chord` out to `radius`, turning in
 * `direction` (+1: counterclockwise seen from the axis's tip, right-handed about it;
 * −1: clockwise). Blades and hub take color `group`; the translucent disc they blur
 * into at speed takes `disc` (default the blade group). At azimuth 0 the first blade
 * points aft along the axis's plane. The static model shows the hub and stopped
 * blades; the disc is drawn only by an animated view.
 */
import { EMISSIVE_COLORS, MODEL_COLORS, SCHEMES } from './palettes';

export type Vec3 = [number, number, number];

/** Model classes and their triangle budgets (visual-style, Polygon Budgets). */
export const MODEL_BUDGETS = {
  /** Characters and creatures: a walker, a mount. */
  person: [60, 150],
  /** Vehicles, carts, boats and other craft. */
  craft: [150, 800],
  building: [12, 200],
  /** Tree Kit: 18 (far fir) to about 400 (near trees, WP-2.46) triangles. */
  tree: [12, 420],
  /** Ground cover: tufts, reeds, bushes, boulders, slabs, pebbles; ferns, stumps, logs, mushrooms, stones. */
  cover: [8, 40],
  /**
   * The forest floor's kit (WP-2.231a): ferns and branches of the near floor, and the set
   * pieces' fallen giants, boulders, old stumps, snags and saplings. A giant takes most of it for
   * its roots; one or two stand in a view.
   */
  floor: [8, 7000],
} as const satisfies Record<string, readonly [number, number]>;
export type ModelClass = keyof typeof MODEL_BUDGETS;

export interface Station {
  x: number;
  /** Center height (default 0). */
  y?: number;
  /** Half width and half height (m). */
  w: number;
  h: number;
  /** 0: elliptical, 1: square (default 0). */
  square?: number;
}

/**
 * Animation channels of a model's hinged parts, driven by whatever animates the
 * model: doors and lids swing, limbs and booms hinge, heads and sails turn, legs fold.
 */
export const ANIM_CHANNELS = ['swing', 'hinge', 'turn', 'fold', 'extend'] as const;
export type AnimChannel = (typeof ANIM_CHANNELS)[number];

/**
 * A part that turns about a hinge: the axis from `hinge[0]` to `hinge[1]` (model
 * frame), by up to `angle` degrees (right-handed about the axis). A mirrored part
 * turns about the mirrored axis, symmetrically (a `fold` folds both legs inward).
 */
export interface PartAnim {
  channel: AnimChannel;
  hinge: [Vec3, Vec3];
  angle: number;
}

interface PartBase {
  group: string;
  mirror?: boolean;
  anim?: PartAnim;
  /** A lump of a painterly crown (`blob`, `skirt`, a far model's `cylinder`): see the header. */
  soft?: boolean;
}

/** How a limb's end is closed (`limb`). */
export const LIMB_ENDS = ['open', 'round', 'broken'] as const;
export type LimbEnd = (typeof LIMB_ENDS)[number];

export type PartSpec =
  | (PartBase & { type: 'loft'; sides: number; stations: Station[] })
  | (PartBase & {
      type: 'wing';
      root: Vec3;
      rootChord: number;
      tipChord: number;
      span: number;
      sweep: number;
      dihedral?: number;
      thickness?: number;
      vertical?: boolean;
    })
  | (PartBase & { type: 'box'; center: Vec3; size: Vec3; bevel?: number; yaw?: number })
  | (PartBase & {
      type: 'frustum';
      center: Vec3;
      base: [number, number];
      top: [number, number];
      height: number;
      yaw?: number;
    })
  | (PartBase & {
      type: 'cylinder';
      from: Vec3;
      to: Vec3;
      radius: number;
      radius2?: number;
      sides: number;
      caps?: boolean;
    })
  | (PartBase & {
      type: 'blob';
      center: Vec3;
      radius: Vec3;
      detail?: number;
      half?: boolean;
      /** Moves each vertex along its radius by up to ± this fraction, for lumpy crowns. */
      jitter?: number;
      /** Swells and hollows it in a few broad waves by up to ± this fraction. */
      waves?: number;
      /** Picks the jitter's pattern and the waves' (default 0). */
      seed?: number;
      /** A latitude-longitude sphere of `sides` around and `stacks` bands, not an icosphere. */
      sides?: number;
      stacks?: number;
    })
  | (PartBase & {
      type: 'skirt';
      center: Vec3;
      radius: number;
      height: number;
      sides: number;
      droop?: number;
      scallop?: number;
      seed?: number;
    })
  | (PartBase & {
      type: 'trunk';
      from: Vec3;
      to: Vec3;
      radius: number;
      radius2?: number;
      sides: number;
      segments?: number;
      flare?: number;
      bend?: number;
      bendYaw?: number;
      waves?: number;
      seed?: number;
    })
  | (PartBase & {
      type: 'limb';
      points: [number, number, number, number][];
      sides: number;
      segments: number;
      ridges?: number;
      ridge?: number;
      lobes?: number;
      lobe?: number;
      waves?: number;
      seed?: number;
      start?: LimbEnd;
      end?: LimbEnd;
      dress?: boolean;
    })
  | (PartBase & {
      type: 'plate';
      center: Vec3;
      radius: number;
      thickness: number;
      sides: number;
      rings: number;
      ragged?: number;
      waves?: number;
      seed?: number;
    })
  | (PartBase & {
      type: 'frond';
      from: Vec3;
      yaw?: number;
      length: number;
      rise: number;
      droop?: number;
      width: number;
      segments: number;
    })
  | (PartBase & {
      type: 'arch';
      center: Vec3;
      length: number;
      width: number;
      height: number;
      sides: number;
      yaw?: number;
    })
  | (PartBase & {
      type: 'house';
      center: Vec3;
      size: Vec3;
      roof: number;
      roofGroup: string;
      yaw?: number;
    })
  | (PartBase & { type: 'mast'; center: Vec3; height: number; base: number; top: number })
  | (PartBase & {
      type: 'wall';
      center: Vec3;
      length: number;
      profile: [number, number][];
      segments?: number;
    })
  | (PartBase & {
      /**
       * A vertical column of rings (stones of the ground cover). Each ring has a height, a radius and an offset (x, z) for lean and bulge;
       * `jitter` moves each ring vertex in or out by up to ± that fraction; the base is
       * closed and the top ends in a peak `top` m above the last ring (0: flat).
       */
      type: 'column';
      sides: number;
      rings: { y: number; r: number; x?: number; z?: number }[];
      top?: number;
      jitter?: number;
      seed?: number;
    });

export type PartType = PartSpec['type'];

export interface EmissiveSpec {
  kind: keyof typeof EMISSIVE_COLORS;
  at: Vec3;
  /** Also at the mirror image across z = 0 (same kind). */
  mirror?: boolean;
}

/** A rotor: see the header. */
export interface RotorSpec {
  /** Hub center (model frame, m). */
  hub: Vec3;
  /** Spin axis, unit (default [0, 1, 0]). */
  axis?: Vec3;
  /** Blade tip radius (m). */
  radius: number;
  /** Blade count, 2–8. */
  blades: number;
  /** Blade chord (m). */
  chord: number;
  /** +1: right-handed about the axis (counterclockwise seen from its tip), −1: the other way. */
  direction: 1 | -1;
  /** Color group of the blades and hub. */
  group: string;
  /** Color group of the spinning disc (default `group`). */
  disc?: string;
}

export interface ModelSpec {
  /** Identifier (file name without .json). */
  id: string;
  /** Display name, e.g. "Old Mill". */
  name: string;
  class: ModelClass;
  /** Default patch scheme (palettes.ts SCHEMES) for `patch` groups. */
  scheme?: string;
  /** Color per group: hex, a MODEL_COLORS name, or "patch". */
  groups: Record<string, string>;
  parts: PartSpec[];
  emissives?: EmissiveSpec[];
  /** Rotors, in the order an animated view's pose lists them. */
  rotors?: RotorSpec[];
  /** Darken faces near y = 0 (models standing on the ground). Default true for buildings. */
  ground?: boolean;
  /**
   * A painterly crown's colors and light (WP-2.46): the groups at its core and at its rim, and
   * how far a soft part's normals lean from its own center toward the crown's (0..1, default
   * 0.5). See the header.
   */
  crown?: {
    core: string;
    rim: string;
    blend?: number;
    /**
     * The least share of sunlight on the crown's side turned from the sun (0–1, default 0):
     * light scattered through dense, dark foliage, so a backlit conifer reads dark green.
     */
    fill?: number;
  };
}

export class ModelSpecError extends Error {}

const FIELDS: Record<
  PartType,
  Record<string, 'number' | 'vec3' | 'vec2' | 'string' | 'stations'>
> = {
  loft: { sides: 'number', stations: 'stations' },
  wing: {
    root: 'vec3',
    rootChord: 'number',
    tipChord: 'number',
    span: 'number',
    sweep: 'number',
  },
  box: { center: 'vec3', size: 'vec3' },
  frustum: { center: 'vec3', base: 'vec2', top: 'vec2', height: 'number' },
  cylinder: { from: 'vec3', to: 'vec3', radius: 'number', sides: 'number' },
  blob: { center: 'vec3', radius: 'vec3' },
  skirt: { center: 'vec3', radius: 'number', height: 'number', sides: 'number' },
  trunk: { from: 'vec3', to: 'vec3', radius: 'number', sides: 'number' },
  limb: { points: 'stations', sides: 'number', segments: 'number' },
  plate: {
    center: 'vec3',
    radius: 'number',
    thickness: 'number',
    sides: 'number',
    rings: 'number',
  },
  frond: { from: 'vec3', length: 'number', rise: 'number', width: 'number', segments: 'number' },
  arch: { center: 'vec3', length: 'number', width: 'number', height: 'number', sides: 'number' },
  house: { center: 'vec3', size: 'vec3', roof: 'number', roofGroup: 'string' },
  mast: { center: 'vec3', height: 'number', base: 'number', top: 'number' },
  column: { sides: 'number' },
  wall: { center: 'vec3', length: 'number', profile: 'stations' },
};

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isVec = (v: unknown, n: number) =>
  Array.isArray(v) && v.length === n && v.every((x) => isNum(x));

/** Checks a parsed spec and returns it typed; throws ModelSpecError naming the first problem. */
export function validateSpec(raw: unknown, id = '?'): ModelSpec {
  const fail = (path: string, msg: string): never => {
    throw new ModelSpecError(`model ${id}: ${path}: ${msg}`);
  };
  if (typeof raw !== 'object' || raw === null) fail('', 'not an object');
  const s = raw as Record<string, unknown>;
  if (typeof s.name !== 'string' || !s.name) fail('name', 'missing');
  if (typeof s.class !== 'string' || !(s.class in MODEL_BUDGETS))
    fail('class', `must be one of ${Object.keys(MODEL_BUDGETS).join(', ')}`);
  if (s.scheme !== undefined && (typeof s.scheme !== 'string' || !(s.scheme in SCHEMES)))
    fail('scheme', `unknown scheme "${String(s.scheme)}"`);
  if (typeof s.groups !== 'object' || s.groups === null) fail('groups', 'missing');
  const groups = s.groups as Record<string, unknown>;
  for (const [g, c] of Object.entries(groups)) {
    if (typeof c !== 'string') fail(`groups.${g}`, 'must be a string');
    const color = c as string;
    if (color === 'patch') {
      if (!s.scheme) fail(`groups.${g}`, '"patch" needs a scheme');
    } else if (!/^#[0-9a-fA-F]{6}$/.test(color) && !(color in MODEL_COLORS)) {
      fail(`groups.${g}`, `unknown color "${color}"`);
    }
  }
  if (!Array.isArray(s.parts) || s.parts.length === 0) fail('parts', 'must be a non-empty list');
  (s.parts as unknown[]).forEach((p, i) => {
    const path = `parts[${i}]`;
    if (typeof p !== 'object' || p === null) fail(path, 'not an object');
    const part = p as Record<string, unknown>;
    const type = part.type as PartType;
    const fields = FIELDS[type];
    if (!fields) fail(`${path}.type`, `unknown part type "${String(part.type)}"`);
    const known = (g: unknown) => typeof g === 'string' && (g in groups || g in MODEL_COLORS);
    if (!known(part.group))
      fail(`${path}.group`, `group "${String(part.group)}" has no color in groups`);
    if (type === 'column') {
      const rings = part.rings;
      if (
        !Array.isArray(rings) ||
        rings.length < 1 ||
        !rings.every(
          (r) =>
            typeof r === 'object' &&
            r !== null &&
            isNum((r as { y: unknown }).y) &&
            isNum((r as { r: unknown }).r),
        )
      )
        fail(`${path}.rings`, 'must be a list of { y, r } rings');
    }
    for (const [k, kind] of Object.entries(fields)) {
      const v = part[k];
      const ok =
        kind === 'number'
          ? isNum(v)
          : kind === 'vec3'
            ? isVec(v, 3)
            : kind === 'vec2'
              ? isVec(v, 2)
              : kind === 'string'
                ? typeof v === 'string'
                : Array.isArray(v) && v.length >= 2;
      if (!ok)
        fail(
          `${path}.${k}`,
          `missing or not a ${kind === 'stations' ? 'list of 2+ stations' : kind}`,
        );
    }
    if (type === 'house' && !known(part.roofGroup))
      fail(`${path}.roofGroup`, `group "${String(part.roofGroup)}" has no color in groups`);
    if (
      (type === 'loft' ||
        type === 'cylinder' ||
        type === 'arch' ||
        type === 'skirt' ||
        type === 'trunk' ||
        (type === 'blob' && part.sides !== undefined)) &&
      !(isNum(part.sides) && part.sides >= 3 && part.sides <= 16)
    )
      fail(`${path}.sides`, 'must be 3–16');
    if (
      type === 'blob' &&
      (part.sides !== undefined || part.stacks !== undefined) &&
      !(
        Number.isInteger(part.stacks) &&
        (part.stacks as number) >= 2 &&
        (part.stacks as number) <= 8
      )
    )
      fail(`${path}.stacks`, 'must be a whole number 2–8 with sides');
    if (
      (type === 'trunk' || type === 'frond') &&
      part.segments !== undefined &&
      !(
        Number.isInteger(part.segments) &&
        (part.segments as number) >= 1 &&
        (part.segments as number) <= (type === 'frond' ? 14 : 8)
      )
    )
      fail(`${path}.segments`, `must be a whole number 1–${type === 'frond' ? 14 : 8}`);
    const whole = (k: string, lo: number, hi: number) => {
      if (!(Number.isInteger(part[k]) && (part[k] as number) >= lo && (part[k] as number) <= hi))
        fail(`${path}.${k}`, `must be a whole number ${lo}–${hi}`);
    };
    if (type === 'limb') {
      whole('sides', 3, 24);
      whole('segments', 1, 24);
      if (!(part.points as unknown[]).every((q) => isVec(q, 4) && (q as number[])[3]! > 0))
        fail(`${path}.points`, 'must be a list of [x, y, z, radius > 0]');
      for (const k of ['ridge', 'lobe'] as const)
        if (part[k] !== undefined && !(isNum(part[k]) && part[k] >= 0 && part[k] <= 0.5))
          fail(`${path}.${k}`, 'must be 0–0.5');
      for (const k of ['start', 'end'] as const) {
        const end = part[k];
        if (end !== undefined && !(LIMB_ENDS as readonly unknown[]).includes(end))
          fail(`${path}.${k}`, `must be one of ${LIMB_ENDS.join(', ')}`);
        if (end === 'broken' && !known('wood'))
          fail(`${path}.${k}`, 'a broken end needs a group "wood"');
      }
    }
    if (type === 'plate') {
      whole('sides', 6, 40);
      whole('rings', 2, 8);
      if (
        part.ragged !== undefined &&
        !(isNum(part.ragged) && part.ragged >= 0 && part.ragged <= 0.4)
      )
        fail(`${path}.ragged`, 'must be 0–0.4');
    }
    if (
      part.soft !== undefined &&
      !(part.soft === true && (type === 'blob' || type === 'skirt' || type === 'cylinder'))
    )
      fail(`${path}.soft`, 'only a blob, a skirt or a cylinder may be soft (true)');
    for (const k of ['droop', 'scallop', 'flare'] as const) {
      if (
        part[k] !== undefined &&
        type !== 'frond' &&
        !(isNum(part[k]) && (part[k] as number) >= 0 && (part[k] as number) <= 1)
      )
        fail(`${path}.${k}`, 'must be 0–1');
    }
    if (type === 'wall') {
      const prof = part.profile as unknown[];
      prof.forEach((q, j) => {
        if (!isVec(q, 2) || (q as number[])[1]! < 0)
          fail(`${path}.profile[${j}]`, 'needs [y, half width ≥ 0]');
        if (j > 0 && (q as number[])[0]! <= (prof[j - 1] as number[])[0]!)
          fail(`${path}.profile[${j}]`, 'y must rise from the foot up');
      });
      if (
        part.segments !== undefined &&
        !(
          Number.isInteger(part.segments) &&
          (part.segments as number) >= 1 &&
          (part.segments as number) <= 12
        )
      )
        fail(`${path}.segments`, 'must be a whole number 1–12');
    }
    if (type === 'loft') {
      (part.stations as unknown[]).forEach((st, j) => {
        const q = st as Record<string, unknown>;
        if (!isNum(q.x) || !isNum(q.w) || !isNum(q.h) || (q.w as number) < 0 || (q.h as number) < 0)
          fail(`${path}.stations[${j}]`, 'needs x, w ≥ 0 and h ≥ 0');
      });
    }
    if (part.anim !== undefined) {
      const a = part.anim as Record<string, unknown>;
      if (!(ANIM_CHANNELS as readonly string[]).includes(a.channel as string))
        fail(`${path}.anim.channel`, `must be one of ${ANIM_CHANNELS.join(', ')}`);
      const h = a.hinge as unknown[];
      if (!Array.isArray(h) || h.length !== 2 || !isVec(h[0], 3) || !isVec(h[1], 3))
        fail(`${path}.anim.hinge`, 'must be two points [[x, y, z], [x, y, z]]');
      if (!isNum(a.angle)) fail(`${path}.anim.angle`, 'must be a number (degrees)');
    }
    if (
      part.waves !== undefined &&
      !(isNum(part.waves) && (part.waves as number) >= 0 && (part.waves as number) <= 0.6)
    )
      fail(`${path}.waves`, 'must be 0–0.6');
    if (
      part.jitter !== undefined &&
      !(isNum(part.jitter) && (part.jitter as number) >= 0 && (part.jitter as number) <= 0.5)
    )
      fail(`${path}.jitter`, 'must be 0–0.5');
    for (const k of ['size', 'radius'] as const) {
      const v = part[k];
      if (Array.isArray(v) && v.some((x) => !(x > 0))) fail(`${path}.${k}`, 'must be positive');
      if (typeof v === 'number' && !(v > 0)) fail(`${path}.${k}`, 'must be positive');
    }
    for (const k of ['length', 'width', 'height', 'span', 'rootChord', 'thickness'] as const) {
      if (part[k] !== undefined && !((part[k] as number) > 0))
        fail(`${path}.${k}`, 'must be positive');
    }
  });
  if (s.crown !== undefined) {
    const c = s.crown as Record<string, unknown>;
    const known = (g: unknown) => typeof g === 'string' && (g in groups || g in MODEL_COLORS);
    if (typeof c !== 'object' || c === null) fail('crown', 'must be an object');
    if (!known(c.core)) fail('crown.core', `group "${String(c.core)}" has no color in groups`);
    if (!known(c.rim)) fail('crown.rim', `group "${String(c.rim)}" has no color in groups`);
    if (c.blend !== undefined && !(isNum(c.blend) && c.blend >= 0 && c.blend <= 1))
      fail('crown.blend', 'must be 0–1');
    if (c.fill !== undefined && !(isNum(c.fill) && c.fill >= 0 && c.fill <= 1))
      fail('crown.fill', 'must be 0–1');
  }
  if (s.emissives !== undefined) {
    if (!Array.isArray(s.emissives)) fail('emissives', 'must be a list');
    (s.emissives as unknown[]).forEach((e, i) => {
      const q = e as Record<string, unknown>;
      if (typeof q.kind !== 'string' || !(q.kind in EMISSIVE_COLORS))
        fail(`emissives[${i}].kind`, `unknown kind "${String(q.kind)}"`);
      if (!isVec(q.at, 3)) fail(`emissives[${i}].at`, 'must be [x, y, z]');
    });
  }
  if (s.rotors !== undefined) {
    if (!Array.isArray(s.rotors)) fail('rotors', 'must be a list');
    const known = (g: unknown) => typeof g === 'string' && (g in groups || g in MODEL_COLORS);
    (s.rotors as unknown[]).forEach((r, i) => {
      const path = `rotors[${i}]`;
      if (typeof r !== 'object' || r === null) fail(path, 'not an object');
      const q = r as Record<string, unknown>;
      if (!isVec(q.hub, 3)) fail(`${path}.hub`, 'must be [x, y, z]');
      if (q.axis !== undefined) {
        const a = q.axis as number[];
        if (!isVec(a, 3) || Math.abs(Math.hypot(a[0]!, a[1]!, a[2]!) - 1) > 0.05)
          fail(`${path}.axis`, 'must be a unit vector [x, y, z] (length 0.95–1.05)');
      }
      if (!isNum(q.radius) || !(q.radius > 0)) fail(`${path}.radius`, 'must be positive (m)');
      if (!Number.isInteger(q.blades) || (q.blades as number) < 2 || (q.blades as number) > 8)
        fail(`${path}.blades`, 'must be a whole number 2–8');
      if (!isNum(q.chord) || !(q.chord > 0) || !(q.chord < (q.radius as number) / 2))
        fail(`${path}.chord`, 'must be positive and under half the radius (m)');
      if (q.direction !== 1 && q.direction !== -1) fail(`${path}.direction`, 'must be 1 or -1');
      if (!known(q.group))
        fail(`${path}.group`, `group "${String(q.group)}" has no color in groups`);
      if (q.disc !== undefined && !known(q.disc))
        fail(`${path}.disc`, `group "${String(q.disc)}" has no color in groups`);
    });
  }
  return { ...(s as unknown as ModelSpec), id };
}
