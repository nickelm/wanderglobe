/**
 * Objects in the paint (WP-2.55a, D-331, D-347): the material textures of the objects' painted
 * kit (`src/workers/materialKit.ts`) on the built world (houses, town walls, the settlement kit,
 * bridges) and on the ground cover's rock and wood, read in one fetch per face (three for rock,
 * on the object's three planes) instead of noise computed per pixel.
 *
 * - **Built** (`materialTone`): a face's texture coordinates (m, across it and up it, from the
 *   CPU: `faceUv` in materials.ts) over its layer's size, one read of the array at the level the
 *   screen's derivatives give. The kit's tones have a mean of 1, so the mipmaps fade a far face
 *   to the part's own color.
 * - **Rock** (`kitRock`): the cover's stones and the landform props: three reads on the planes of
 *   the object's frame, weighted by the face's normal, give WP-2.54b's grain, speckle, cracks,
 *   vein, mottle and the lichen's and moss's patches, at the level the footprint gives.
 * - **End grain** (`kitEndGrain`): a log's cut face, one read of the disk round its axis.
 *
 * The switch (`OBJECT_PAINT.built`): a uniform, 1 on, 0 the built world without its textures,
 * as before the package. `setObjectPaint` sets it for the app's `?paintObjects=`, the render
 * preview's `PAINT_OBJECTS=` and the benchmarks' `OFF=objectPaint`. WP-2.54b's per-pixel rock
 * and end grain, which the kit replaced, were kept behind `rocks` and `wood` switches until
 * WP-2.55b removed them (D-376); the cover's rock and wood always read the kit now.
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
import { abs, float, int, log2, max, mix, pow, select, texture, vec2, vec3 } from 'three/tsl';
import {
  MATERIAL,
  MATERIAL_KIT,
  MATERIAL_TONE_MAX,
  materialKit,
} from '../../../workers/materialKit';
import type { MaterialKit } from '../../../workers/materialKit';
import { workerFromBase } from '../../../core/assets';
import { sceneUniform } from '../sceneUniforms';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

/** The objects' paint switch (WP-2.55a): 1 on (the default), 0 the look before. */
export const OBJECT_PAINT = {
  /** Plaster, stone, timber, thatch and tile on houses, walls, the settlement kit and bridges. */
  built: sceneUniform(1),
};

export const OBJECT_PAINT_PARTS = ['built'] as const;
export type ObjectPaintPart = (typeof OBJECT_PAINT_PARTS)[number];

/** Every part on (`on` true) or off, or the listed parts on and the rest off. */
export function setObjectPaint(on: boolean | readonly ObjectPaintPart[]): void {
  const has = (p: ObjectPaintPart) => (typeof on === 'boolean' ? on : on.includes(p));
  for (const p of OBJECT_PAINT_PARTS) OBJECT_PAINT[p].value = has(p) ? 1 : 0;
}

/**
 * Parses a switch's value (`?paintObjects=`, `PAINT_OBJECTS=`): `on` or empty all on, `off` all
 * off, or a comma list of the parts on. Throws on a part it does not know.
 */
export function parseObjectPaint(value: string | null | undefined): boolean | ObjectPaintPart[] {
  const v = (value ?? '').trim();
  if (v === '' || v === 'on') return true;
  if (v === 'off') return false;
  const parts = v.split(',').map((x) => x.trim());
  for (const p of parts)
    if (!(OBJECT_PAINT_PARTS as readonly string[]).includes(p))
      throw new Error(`paintObjects: unknown part "${p}"; known: on, off, ${OBJECT_PAINT_PARTS}`);
  return parts as ObjectPaintPart[];
}

/**
 * The tunnels' growth switch (WP-2.54b's lichen and moss, on the bore D-384 and the throats):
 * 1 on (the default), 0 the bare rock. `?growth=off` in the app and `GROWTH=0` in the render
 * preview draw it out, to tell the growth's shimmer under motion apart from the mouths' rim
 * in the inside flicker (WP-2.83's deferral).
 */
export const TUNNEL_GROWTH = sceneUniform(1);

/** Sets the tunnels' growth for the app's `?growth=` and the render preview's `GROWTH=`. */
export function setTunnelGrowth(on: boolean): void {
  TUNNEL_GROWTH.value = on ? 1 : 0;
}

/** 1 once the kit is on the GPU: until then every object keeps its own color. */
export const MATERIAL_KIT_READY = sceneUniform(0);
/** The kit's baking time (ms) on the CPU, once baked. */
export let materialKitMs = 0;

let kitTexture: DataArrayTexture | null = null;
let inProcess: MaterialKit | null = null;

function accept(t: DataArrayTexture, kit: MaterialKit): void {
  t.image = { data: kit.data, width: kit.size, height: kit.size, depth: kit.layers };
  t.needsUpdate = true;
  materialKitMs = kit.ms;
  MATERIAL_KIT_READY.value = 1;
}

/**
 * The kit's texture array, made on the first call: baked in a worker in the browser (objects
 * keep their own color the half second until it lands), in process in Node.
 */
export function materialTexture(): DataArrayTexture {
  if (kitTexture) return kitTexture;
  const { size, layers } = MATERIAL_KIT;
  const t = new DataArrayTexture(
    new Uint8Array(size * size * layers.length * 4),
    size,
    size,
    layers.length,
  );
  t.name = 'object materials';
  t.format = RGBAFormat;
  t.type = UnsignedByteType;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.wrapS = RepeatWrapping;
  t.wrapT = RepeatWrapping;
  t.generateMipmaps = true;
  // The bores' walls and floors are read at grazes along the run (`kitRock`, `kitFloor`).
  t.anisotropy = 16;
  t.needsUpdate = true;
  kitTexture = t;
  if (typeof Worker !== 'undefined' && typeof window !== 'undefined') {
    try {
      const worker =
        workerFromBase('materialKit') ??
        new Worker(new URL('../../../workers/materialKit.worker.ts', import.meta.url), {
          type: 'module',
        });
      worker.onmessage = (e: MessageEvent<MaterialKit>) => {
        accept(t, e.data);
        worker.terminate();
      };
      worker.postMessage({});
      return t;
    } catch {
      // Baked in process below.
    }
  }
  inProcess ??= materialKit();
  accept(t, inProcess);
  return t;
}

/** A layer's size (m) by its index, for the built materials and the tunnels' floors (a `select` chain). */
function layerMeters(layer: Node<'int'>): F {
  const L = MATERIAL_KIT.layers;
  let m: F = float(L[MATERIAL.tile].meters) as F;
  for (let k = MATERIAL.turf; k >= MATERIAL.plaster; k--)
    m = select(layer.equal(int(k)), float(L[k]!.meters), m) as F;
  return m;
}

/**
 * The built material's tone at a face's texture coordinates `uv` (m) for material `material`
 * (`MATERIAL`; 255 none): an RGB multiplier with a mean of 1, faded to 1 by the mipmaps with
 * distance, 1 where the part takes none, the kit is not ready or `OBJECT_PAINT.built` is off.
 * Reads with the screen's derivatives: call it where control flow is uniform.
 */
export function materialTone(material: F, uv: V2): V3 {
  const tex = materialTexture();
  // The kit's tone layers: every one but the end grain (its own channels) and none. The
  // tunnels' floors (gravel, earth, sett, D-441) and the wooden shingle and turf of the grown
  // settlements' roofs (P-065) sit past the end grain's id.
  const floors = material
    .greaterThan(MATERIAL.endgrain + 0.5)
    .and(material.lessThan(MATERIAL.turf + 0.5));
  const has = material.lessThan(MATERIAL.endgrain - 0.5).or(floors);
  const layer = int(max(material.add(0.5), 0)).toVar();
  const safe = select(has, layer, int(0));
  const t = texture(tex, uv.div(layerMeters(safe))).depth(safe);
  // The rock's layer holds one tone and three masks (mottle, lichen, moss), not a color.
  const tone = select(layer.equal(int(MATERIAL.rock)), vec3(t.x), t.xyz);
  const on = select(has, float(1), float(0)).mul(OBJECT_PAINT.built).mul(MATERIAL_KIT_READY);
  return mix(vec3(1), tone.mul(MATERIAL_TONE_MAX), on) as V3;
}

/**
 * The screen's gradients of a kit read's coordinates (m), taken where control flow is uniform
 * (`dFdx`, `dFdy` held in a variable at the top of the shader), for anisotropic reads.
 */
export interface KitGrad {
  dx: V3;
  dy: V3;
}

/** What the kit's rock gives a pixel: value, mottle (0 none), lichen and moss masks. */
export interface KitRock {
  value: F;
  mottle: F;
  lichen: F;
  moss: F;
}

/**
 * The kit's rock at point `p` (m, the object's frame) with the face's normal `n` (object frame)
 * at `footprint` m per pixel, its patterns `scale` times their size (the landform props are
 * larger): three reads on the frame's planes, weighted by the normal, at the level the footprint
 * gives. Inlined: call it inside a `Fn`.
 */
export function kitRock(p: V3, n: V3, footprint: F, scale: F, grad?: KitGrad): KitRock {
  const tex = materialTexture();
  const S = MATERIAL_KIT.layers[MATERIAL.rock].meters;
  const texel = scale.mul(S / MATERIAL_KIT.size);
  const lod = max(log2(footprint.div(texel)), 0);
  const w0 = pow(abs(n), vec3(4));
  const w = w0.div(max(w0.x.add(w0.y).add(w0.z), 1e-5));
  const q = p.div(scale.mul(S));
  // With the screen's gradients of `p` the reads are anisotropic: a face seen at a graze (a
  // bore's walls and floor along the run) takes the long axis of its footprint, which the
  // distance alone does not see, so the pattern does not alias and crawl as the eye moves.
  const k = grad ? scale.mul(S) : null;
  const gx = grad && k ? grad.dx.div(k) : null;
  const gy = grad && k ? grad.dy.div(k) : null;
  const at = (uv: V2, pick: (v: V3) => V2) => {
    const t = texture(tex, uv).depth(int(MATERIAL.rock));
    return (gx && gy ? t.grad(pick(gx), pick(gy)) : t.level(lod)) as V4;
  };
  const x = at(vec2(q.z, q.y) as V2, (v) => vec2(v.z, v.y) as V2);
  const y = at(vec2(q.x, q.z).add(0.37) as V2, (v) => vec2(v.x, v.z) as V2);
  const z = at(vec2(q.x, q.y).add(0.61) as V2, (v) => vec2(v.x, v.y) as V2);
  const s = x.mul(w.x).add(y.mul(w.y)).add(z.mul(w.z));
  return {
    value: s.x.mul(MATERIAL_TONE_MAX) as F,
    mottle: s.y.sub(0.5) as F,
    lichen: s.z as F,
    moss: s.w as F,
  };
}

/**
 * The kit's end grain at point `p` (m, the trunk's frame: y along it, its axis through x = z =
 * 0): the grain's tone (about 1.06), the rings' and the checks' strength, at `footprint`. One read
 * of the disk. Inlined: call it inside a `Fn`.
 */
export function kitEndGrain(p: V3, footprint: F): V3 {
  const tex = materialTexture();
  const S = MATERIAL_KIT.layers[MATERIAL.endgrain].meters;
  const lod = max(log2(footprint.div(S / MATERIAL_KIT.size)), 0);
  const g = texture(tex, vec2(p.x, p.z).div(S).add(0.5)).depth(int(MATERIAL.endgrain)).level(lod);
  return vec3(g.x.mul(MATERIAL_TONE_MAX), g.y, g.z) as V3;
}

/**
 * The kit's floor layer for the tunnels' floors — gravel, earth, sett (WP-2.83, D-441): one
 * read of the layer at `uv` (m, along and across the bore) at the level the footprint gives,
 * for a floor lies under the eye at a graze, where the screen's derivatives would blur it too
 * soon. 1 where the material is none of the three, the kit is not ready or the objects' paint
 * is off. Inlined: call it inside a `Fn`.
 */
export function kitFloor(material: F, uv: V2, footprint: F, grad?: { dx: V2; dy: V2 }): V3 {
  const tex = materialTexture();
  const isFloor = material
    .greaterThan(MATERIAL.endgrain + 0.5)
    .and(material.lessThan(MATERIAL.sett + 0.5));
  const safe = select(isFloor, int(max(material.add(0.5), 0)), int(0));
  const m = layerMeters(safe);
  const lod = max(log2(footprint.div(m.div(float(MATERIAL_KIT.size)))), 0);
  const read = texture(tex, uv.div(m)).depth(safe);
  // Anisotropic with the screen's gradients (as `kitRock`): the floor at a graze ahead.
  const t = (grad ? read.grad(grad.dx.div(m), grad.dy.div(m)) : read.level(lod)) as V4;
  const on = select(isFloor, float(1), float(0)).mul(MATERIAL_KIT_READY).mul(OBJECT_PAINT.built);
  return mix(vec3(1), t.xyz.mul(MATERIAL_TONE_MAX), on) as V3;
}
