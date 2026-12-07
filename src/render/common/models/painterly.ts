/**
 * The painterly style study (WP-2.49, P-037): treatments of the objects (buildings, kit
 * models, bridges, the walker) that the study renders side by side. Nothing here changes the
 * default scene: a layer builds the study's shaders only when `painterly.compiled` is set
 * before it is made (the render preview's `OBJECTS`/`PAINTERLY`, the app's `?objects=`), and
 * then picks the treatment by a uniform each frame, so one scene shows all three.
 *
 * - **A**: as today, the flat facets lit by `shadeDiffuse` and the ink outline.
 * - **B**: soft forms (normals averaged across a part, hard edges kept where faces turn by
 *   more than `SOFT_CREASE`), brushed color (daubs of two or three tones of a face's color in
 *   object space, generated here, fading to the flat color with distance), a soft terminator
 *   (the diffuse wrapped a little past it) with a warm rim toward the sun, and a thinner
 *   outline tinted from the object's own dark tone.
 * - **C**: as B without the outline; the edges darken in the shading instead, where a surface
 *   turns away from the eye.
 */
import type { Node } from 'three/webgpu';
import {
  abs,
  clamp,
  dot,
  float,
  floor,
  Fn,
  If,
  max,
  mix,
  mx_cell_noise_float,
  mx_noise_float,
  normalize,
  pow,
  select,
  smoothstep,
  uniform,
  vec2,
  vec3,
} from 'three/tsl';
import type { PlanetLighting } from '../../world/lighting/planetLighting';

type V3 = Node<'vec3'>;
type F = Node<'float'>;

export type ObjectStyle = 'a' | 'b' | 'c';
export const OBJECT_STYLES: readonly ObjectStyle[] = ['a', 'b', 'c'];

/** The study's state: whether layers build its shaders, and the treatment shown. */
export const painterly = {
  /** Set before the scene is made: layers then build the treatments' shaders. */
  compiled: false,
  style: 'a' as ObjectStyle,
};

/** The treatment as a uniform: 0 A, 1 B, 2 C. */
export const objectStyleU = uniform(0);

/** Shows treatment `s` (needs `painterly.compiled` for B and C to differ from A). */
export function setObjectStyle(s: ObjectStyle): void {
  painterly.style = s;
  objectStyleU.value = OBJECT_STYLES.indexOf(s);
}

/**
 * Turns the study on before the scene is made, from a switch's value: `a`, `b` or `c`
 * (or `1` for A with the study's shaders built). Returns false for an empty value.
 */
export function enablePainterly(value: string | null | undefined): boolean {
  if (!value || value === '0') return false;
  const s = value.toLowerCase();
  painterly.compiled = true;
  setObjectStyle(OBJECT_STYLES.includes(s as ObjectStyle) ? (s as ObjectStyle) : 'a');
  return true;
}

/** Whether the ink outline is drawn (not in C). */
export const inkShown = (): boolean => painterly.style !== 'c';

/** The ink outline's width relative to today's (B's outline is thinner). */
export const inkScale = (): number => (painterly.style === 'b' ? INK_THIN : 1);

/** B's outline width as a share of the ink's (1.6 px → about 1 px). */
export const INK_THIN = 0.6;
/** Faces meeting at more than this angle keep a hard edge (rad; 55°). */
export const SOFT_CREASE = (55 * Math.PI) / 180;
/**
 * The soft terminator: the sun's light eases in from this far past the terminator (N·L) to
 * Lambert's at WRAP_TO, never below it. The renderer's shaded sides take the sky's light alone,
 * a small share of the sun's, so a wide wrap (half-Lambert) lit them nearly as the sunlit ones
 * in the first renders; this one softens the edge and leaves the shade.
 */
export const WRAP = 0.12;
export const WRAP_TO = 0.3;
/** The warm rim's color and strength (a share of the sunlight). */
export const RIM: readonly [number, number, number] = [1.0, 0.78, 0.52];
export const RIM_STRENGTH = 0.35;
/** Daubs: their size (m), stretch, and where they fade to the flat color (m). */
export const DAUB = 0.55;
export const DAUB_FADE: readonly [number, number] = [35, 180];
/** The dark and light tones of a face's color (multipliers: cool shade, warm light). */
export const TONE_DARK: readonly [number, number, number] = [0.84, 0.87, 0.93];
export const TONE_LIGHT: readonly [number, number, number] = [1.1, 1.07, 1.0];

/**
 * Soft normals of a triangle soup: each vertex takes the normalized sum of the distinct face
 * normals that meet at its position (to 0.1 mm) and turn from its own face by less than
 * `crease`, so a cylinder's sides or a rounded roof shade as one surface while a box's corners
 * and a roof's ridge stay sharp. Coplanar triangles of one face count once, as in
 * `outlineNormals`.
 */
export function softNormals(
  position: Float32Array,
  normal: Float32Array,
  crease = SOFT_CREASE,
): Float32Array {
  const cosCrease = Math.cos(crease);
  const key = (i: number) =>
    `${Math.round(position[i]! * 1e4)},${Math.round(position[i + 1]! * 1e4)},${Math.round(position[i + 2]! * 1e4)}`;
  const groups = new Map<string, number[]>();
  const keys: string[] = new Array<string>(position.length / 3);
  for (let i = 0; i < position.length; i += 3) {
    const k = key(i);
    keys[i / 3] = k;
    let g = groups.get(k);
    if (!g) groups.set(k, (g = []));
    const nx = normal[i]!;
    const ny = normal[i + 1]!;
    const nz = normal[i + 2]!;
    let seen = false;
    for (let j = 0; j < g.length; j += 3)
      if (g[j]! * nx + g[j + 1]! * ny + g[j + 2]! * nz > 0.9999) {
        seen = true;
        break;
      }
    if (!seen) g.push(nx, ny, nz);
  }
  const out = new Float32Array(position.length);
  for (let i = 0; i < position.length; i += 3) {
    const g = groups.get(keys[i / 3]!)!;
    const nx = normal[i]!;
    const ny = normal[i + 1]!;
    const nz = normal[i + 2]!;
    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (let j = 0; j < g.length; j += 3) {
      if (g[j]! * nx + g[j + 1]! * ny + g[j + 2]! * nz < cosCrease) continue;
      sx += g[j]!;
      sy += g[j + 1]!;
      sz += g[j + 2]!;
    }
    const l = Math.hypot(sx, sy, sz);
    if (l < 0.2) out.set([nx, ny, nz], i);
    else out.set([sx / l, sy / l, sz / l], i);
  }
  return out;
}

/**
 * Brushed color: daubs of a face's color in two or three tones, in object space. `local` is
 * the position in the object's own frame (m), `localNormal` its face normal there, `dist` the
 * distance from the eye (m): the daubs fade to the flat color between DAUB_FADE's distances,
 * where they would shimmer. Each face takes its own pattern, projected along its dominant
 * axis; the daubs are cells of a warped lattice, a second lattice laid half a cell over the
 * first where a noise says, so strokes overlap.
 */
export function brushedAlbedo(albedo: V3, local: V3, localNormal: V3, dist: F): V3 {
  const n = abs(localNormal);
  const alongX = n.x.greaterThan(max(n.y, n.z));
  const alongY = n.y.greaterThan(n.z);
  const uv = select(
    alongX,
    vec2(local.z, local.y),
    select(alongY, vec2(local.x, local.z), vec2(local.x, local.y)),
  );
  // A face's own pattern: which axis and which side.
  const face = select(alongX, float(1), select(alongY, float(2), float(3))).add(
    dot(localNormal, vec3(0.37, 0.53, 0.71))
      .greaterThan(0)
      .select(0, 4),
  );
  // Strokes a little longer than they are tall.
  const q = uv.div(vec2(DAUB * 1.5, DAUB));
  const warp = vec2(
    mx_noise_float(vec3(q.mul(0.7), face.add(1.7))),
    mx_noise_float(vec3(q.mul(0.7), face.add(9.2))),
  ).mul(0.55);
  const a = mx_cell_noise_float(vec3(floor(q.add(warp)), face));
  const b = mx_cell_noise_float(
    vec3(floor(q.add(vec2(0.5, 0.41)).add(warp.mul(1.4))), face.add(13)),
  );
  const over = smoothstep(0.1, 0.25, mx_noise_float(vec3(q.mul(1.3), face.add(5.1))));
  const t = mix(a, b, over);
  const dark = albedo.mul(vec3(...TONE_DARK));
  const light = albedo.mul(vec3(...TONE_LIGHT));
  const tone = mix(
    mix(dark, albedo, smoothstep(0.28, 0.36, t)),
    light,
    smoothstep(0.66, 0.74, t),
  ) as V3;
  const fade = float(1).sub(smoothstep(DAUB_FADE[0], DAUB_FADE[1], dist));
  return mix(albedo, tone, fade) as V3;
}

/**
 * Painted light: `shadeDiffuse` on the soft normal, with the sun's light wrapped past the
 * terminator (WRAP) and a warm rim where the surface turns from the eye on the sun's side;
 * in C the surface darkens where it turns from the eye, in place of the outline.
 * `relative` is the camera-relative position (the eye at the origin).
 */
export function paintedLight(L: PlanetLighting, albedo: V3, soft: V3, relative: V3): V3 {
  const at = L.at(relative, soft);
  const lambert = L.shadeDiffuse(albedo, soft, relative, at);
  const sunFacing = dot(soft, L.sunDirection);
  const wrapped = smoothstep(-WRAP, WRAP_TO, sunFacing).mul(WRAP_TO);
  // The wrap's light beyond Lambert's, at the terminator only.
  const extra = max(wrapped.sub(max(sunFacing, 0)), 0);
  const toEye = normalize(relative.negate());
  const nv = clamp(dot(soft, toEye), 0, 1);
  const rim = pow(float(1).sub(nv), 3)
    .mul(smoothstep(-0.35, 0.4, sunFacing))
    .mul(RIM_STRENGTH);
  const lit = lambert.add(albedo.mul(at.sunlight).mul(extra)).add(
    albedo
      .mul(at.sunlight)
      .mul(vec3(...RIM))
      .mul(rim),
  );
  const edge = select(
    objectStyleU.greaterThan(1.5),
    float(1).sub(smoothstep(0.5, 0.05, nv).mul(0.5)),
    float(1),
  );
  return lit.mul(edge) as V3;
}

/**
 * A model's color in the study: `today()` in A, else the painted surface (brushed albedo
 * under painted light). Branches on the uniform, so A costs what it did and B or C what they
 * cost.
 */
export function styledSurface(
  today: () => V3,
  L: PlanetLighting,
  surface: { albedo: V3; soft: V3; local: V3; localNormal: V3; relative: V3; extra?: V3 },
): V3 {
  return Fn(() => {
    const out = vec3(0).toVar();
    If(objectStyleU.lessThan(0.5), () => {
      out.assign(today());
    }).Else(() => {
      const dist = surface.relative.length();
      const albedo = brushedAlbedo(surface.albedo, surface.local, surface.localNormal, dist);
      const lit = paintedLight(L, albedo, surface.soft, surface.relative);
      out.assign(surface.extra ? lit.add(surface.extra) : lit);
    });
    return out;
  })() as V3;
}

/**
 * The outline's color in the study: `ink` in A, else the object's own dark tone, a deep and
 * a little more saturated shade of its color, lit as the surface under it.
 */
export function styledInk(ink: V3, L: PlanetLighting, albedo: V3, normal: V3, relative: V3): V3 {
  return Fn(() => {
    const out = vec3(0).toVar();
    If(objectStyleU.lessThan(0.5), () => {
      out.assign(ink);
    }).Else(() => {
      const deep = pow(max(albedo, vec3(1e-4)), vec3(1.35)).mul(0.42) as V3;
      out.assign(L.shadeDiffuse(deep, normal, relative));
    });
    return out;
  })() as V3;
}
