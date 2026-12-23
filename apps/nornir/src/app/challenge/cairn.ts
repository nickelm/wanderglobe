/**
 * The summit cairn (WP-2.125a): the mark at the peak's top, a man-high cone of stacked field
 * stones with one set upright on it. Built in code, of rounded stones in courses, the lowest
 * courses under the ground's level so that it stands on a sloping top without a gap. Each stone is
 * painted per pixel in its own frame: a mottled gray, a fine grain, dark seams of dirt where stones
 * meet, and lichen on what faces the sky.
 */
import {
  BufferAttribute,
  BufferGeometry,
  IcosahedronGeometry,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  attribute,
  clamp,
  color,
  float,
  mix,
  mx_fractal_noise_float,
  mx_noise_float,
  normalLocal,
  positionLocal,
  smoothstep,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng } from '@nickelm/wanderglobe/core';
import type { Rng, Vec3d } from '@nickelm/wanderglobe/core';
import { localFrame } from '@nickelm/wanderglobe/edits';
import { entityMaterial, RAMP } from '@nickelm/wanderglobe/render';
import type { WorldScene } from '@nickelm/wanderglobe/render';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

/** Its height over the ground with the upright stone, and its foot's radius (m). */
export const CAIRN = { height: 2.3, radius: 1.15, sunk: 0.9 } as const;
/** Drawn within this of the camera (m): two pixels high at the end. */
const RANGE = 1500;

/** One stone: a rounded, uneven block about `size` m, set at `at`, with its own shade and seed. */
function stone(r: Rng, size: Vector3, at: Vector3, turn: Quaternion): BufferGeometry {
  const g = new IcosahedronGeometry(1, 2);
  const p = g.getAttribute('position');
  const v = new Vector3();
  // A few flat cuts make a field stone of the ball; corners stay round between them.
  const cuts = Array.from({ length: 7 }, () => ({
    n: new Vector3(r.range(-1, 1), r.range(-1, 1), r.range(-1, 1)).normalize(),
    d: r.range(0.62, 0.9),
  }));
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (const c of cuts) {
      const over = v.dot(c.n) - c.d;
      if (over > 0) v.addScaledVector(c.n, -0.85 * over);
    }
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.deleteAttribute('uv');
  g.applyMatrix4(new Matrix4().compose(at, turn, size));
  g.computeVertexNormals();
  smoothNormals(g);
  // Its shade, a seed that moves the paint, and how far a vertex is from the stone's middle.
  const own = new Float32Array(p.count * 3);
  const shade = r.range(0.78, 1.12);
  const seed = r.range(0, 50);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).sub(at);
    own.set([shade, seed, v.y / size.y], i * 3);
  }
  g.setAttribute('stone', new BufferAttribute(own, 3));
  return g;
}

/** Averages the face normals of the vertices that share a place: the ball's facets are not shown. */
function smoothNormals(g: BufferGeometry): void {
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const sums = new Map<string, Vector3>();
  const key = (i: number) =>
    `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`;
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    const k = key(i);
    const s = sums.get(k) ?? new Vector3();
    sums.set(k, s.add(v.fromBufferAttribute(n, i)));
  }
  for (let i = 0; i < p.count; i++) {
    v.copy(sums.get(key(i))!).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
}

/** The cairn's stones as one mesh's geometry: +y up, the ground at 0. */
export function cairnGeometry(): BufferGeometry {
  // The same cairn on every summit, so a fixed stream.
  const r = rng(0, 'nornir-cairn');
  const parts: BufferGeometry[] = [];
  const up = new Vector3(0, 1, 0);
  const turned = (tilt: number) =>
    new Quaternion()
      .setFromAxisAngle(new Vector3(r.range(-1, 1), 0, r.range(-1, 1)).normalize(), tilt)
      .multiply(new Quaternion().setFromAxisAngle(up, r.range(0, 2 * Math.PI)));
  const top = CAIRN.height - 0.55;
  let y = -CAIRN.sunk;
  while (y < top) {
    const thick = r.range(0.15, 0.2);
    // Wider below the ground than at it, and drawn in toward the top.
    const k = (top - y) / top;
    const ring = CAIRN.radius * Math.max(0.16, Math.pow(Math.max(0, k), 0.85)) - 0.12;
    const count = Math.max(1, Math.round((2 * Math.PI * ring) / 0.46));
    const phase = r.range(0, 2 * Math.PI);
    for (let i = 0; i < count && ring > 0.1; i++) {
      const a = phase + ((i + r.range(-0.12, 0.12)) / count) * 2 * Math.PI;
      const out = ring + r.range(-0.05, 0.05);
      const size = new Vector3(
        r.range(0.24, 0.33),
        thick * r.range(0.75, 0.95),
        r.range(0.2, 0.28),
      );
      const at = new Vector3(Math.cos(a) * out, y + thick / 2, Math.sin(a) * out);
      parts.push(stone(r, size, at, turned(r.range(-0.14, 0.14))));
    }
    // The heart of each course, so that no light comes through.
    const heart = Math.max(0.24, ring * 0.95);
    parts.push(
      stone(
        r,
        new Vector3(heart, thick * 0.85, heart),
        new Vector3(0, y + thick / 2, 0),
        turned(0.04),
      ),
    );
    y += thick * 1.45;
  }
  parts.push(
    stone(
      r,
      new Vector3(0.17, 0.42, 0.13),
      new Vector3(0.02, CAIRN.height - 0.36, 0),
      new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0.4).normalize(), 0.1),
    ),
  );
  return mergeGeometries(parts);
}

/** The stones' color (linear), per pixel, in the cairn's own frame. */
function stonePaint(): V3 {
  const own = attribute('stone', 'vec3') as V3;
  const p = positionLocal.add(own.y) as V3;
  const mottle = mx_fractal_noise_float(p.mul(5), 3, 2, 0.5, 1) as unknown as F;
  const grain = mx_noise_float(p.mul(46), 1, 0) as unknown as F;
  const crack = smoothstep(0.0, 0.07, mx_noise_float(p.mul(4.3).add(17), 1, 0).abs()) as F;
  const base = mix(color('#827c72'), color('#b3ac9d'), clamp(mottle.mul(0.7).add(0.5), 0, 1)) as V3;
  // Dirt and shade gather low on each stone, where it lies on the next.
  const low = smoothstep(-0.95, -0.1, own.z) as F;
  const stone = base
    .mul(own.x)
    .mul(float(1).add(grain.mul(0.16)))
    .mul(mix(0.72, 1, crack))
    .mul(mix(0.58, 1, low)) as V3;
  const spots = mx_noise_float(p.mul(7.5).add(5), 1, 0) as unknown as F;
  const sky = smoothstep(0.1, 0.8, normalLocal.y) as F;
  const lichen = smoothstep(0.22, 0.4, spots).mul(sky.mul(0.6).add(0.12)) as F;
  const crust = mix(color('#8f9668'), color('#c2b98a'), clamp(grain.add(0.5), 0, 1)) as V3;
  return mix(stone, crust, lichen) as V3;
}

/** The cairn in the world view's entity layer. */
export class Cairn {
  private readonly entity: ReturnType<WorldScene['entities']['add']>;
  private readonly mesh: Mesh;

  constructor(view: Pick<WorldScene, 'entities' | 'lighting'>) {
    this.mesh = new Mesh(
      cairnGeometry(),
      entityMaterial(view.lighting, { albedo: stonePaint(), ramp: RAMP.boulder }),
    );
    this.mesh.name = 'Summit cairn';
    this.entity = view.entities.add(this.mesh, {
      radius: CAIRN.height,
      height: CAIRN.height / 2,
      range: RANGE,
    });
  }

  /** Stands it on the ground at a unit direction, `height` m over the sea on a planet of `radius` m. */
  place(at: Readonly<Vec3d>, height: number, radius: number): void {
    this.entity.place(at.clone().scale(radius + height), at, localFrame(at).north);
  }

  dispose(): void {
    this.entity.remove();
    this.mesh.geometry.dispose();
    (this.mesh.material as { dispose(): void }).dispose();
  }
}
