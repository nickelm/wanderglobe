/**
 * The packs' weapons and tools as rigid parts (P-051, section 7): each prop is cut into its
 * connected pieces, sorted into parts (`grips.ts`), turned into the grip frame, thinned to the
 * budget and moved onto the `props` texture set by the atlas's layout (`propsAtlas.json`).
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import type { RigidMesh } from '../../src/game/character/manifest';
import { DYE_CHANNELS } from '../../src/game/items';
import type { DyeChannel, Part } from '../../src/game/items';
import { PROP_GRIPS } from './grips';
import type { Axis, PropGrip } from './grips';
import { packFile, readGltf } from './rig';
import { compact, mergeGeometry, nearUv, simplify } from './rigidMesh';
import type { RigidGeometry } from './rigidMesh';
import { boxOf } from './vec';

type Vec3 = [number, number, number];

interface AtlasCell {
  u0: number;
  v0: number;
  scaleU: number;
  scaleV: number;
  covers?: { v: readonly [number, number] };
}

export interface PackRigid {
  part: Part;
  mesh: Omit<RigidMesh, 'triangles' | 'min' | 'max'>;
  levels: RigidGeometry[];
}

/** A prop's primitives in the axes of its scene, UVs already on the atlas. */
async function readProp(file: string, atlas: Record<string, AtlasCell>) {
  const doc = await readGltf(file);
  const out: { geometry: RigidGeometry; material: string }[] = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const position = Float32Array.from(prim.getAttribute('POSITION')!.getArray()!);
      const normal = Float32Array.from(prim.getAttribute('NORMAL')!.getArray()!);
      const from = prim.getAttribute('TEXCOORD_0')!;
      const uri = prim.getMaterial()!.getBaseColorTexture()!.getURI();
      const cell = atlas[uri];
      if (!cell) throw new Error(`${file}: the atlas has no ${uri}`);
      const uv = new Float32Array(from.getCount() * 2);
      const [lo, hi] = cell.covers?.v ?? [0, 1];
      for (let i = 0; i < from.getCount(); i++) {
        const [u, v] = from.getElement(i, [0, 0]);
        if (v < lo - 0.01 || v > hi + 0.01)
          throw new Error(`${file}: a UV of ${v} is outside what the atlas holds of ${uri}`);
        uv[i * 2] = cell.u0 + u * cell.scaleU;
        uv[i * 2 + 1] = cell.v0 + Math.min(hi, Math.max(lo, v)) * cell.scaleV;
        const [x, y, z] = position.subarray(i * 3, i * 3 + 3);
        const [a, b, c] = normal.subarray(i * 3, i * 3 + 3);
        for (let k = 0; k < 3; k++) {
          position[i * 3 + k] = m[k] * x + m[4 + k] * y + m[8 + k] * z + m[12 + k];
          normal[i * 3 + k] = m[k] * a + m[4 + k] * b + m[8 + k] * c;
        }
        const l = Math.hypot(normal[i * 3], normal[i * 3 + 1], normal[i * 3 + 2]) || 1;
        for (let k = 0; k < 3; k++) normal[i * 3 + k] /= l;
      }
      out.push({
        geometry: { position, normal, uv, index: Uint32Array.from(prim.getIndices()!.getArray()!) },
        material: prim.getMaterial()!.getName(),
      });
    }
  }
  return out;
}

/** The pieces of a mesh that share no corner. */
function connected(g: RigidGeometry): RigidGeometry[] {
  const at = new Map<string, number>();
  const corner = Array.from({ length: g.position.length / 3 }, (_, i) => {
    const key = [0, 1, 2].map((k) => Math.round(g.position[i * 3 + k] * 1e4)).join();
    if (!at.has(key)) at.set(key, at.size);
    return at.get(key)!;
  });
  const parent = Array.from({ length: at.size }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  for (let t = 0; t < g.index.length; t += 3)
    for (const k of [1, 2]) parent[find(corner[g.index[t + k]])] = find(corner[g.index[t]]);
  const pieces = new Map<number, number[]>();
  for (let t = 0; t < g.index.length; t += 3) {
    const id = find(corner[g.index[t]]);
    if (!pieces.has(id)) pieces.set(id, []);
    pieces.get(id)!.push(g.index[t], g.index[t + 1], g.index[t + 2]);
  }
  return [...pieces.values()].map((index) => compact({ ...g, index: Uint32Array.from(index) }));
}

const AXES = { x: 0, y: 1, z: 2 } as const;
const pick = (v: ArrayLike<number>, o: number, axis: Axis): number =>
  axis.length === 2 ? -v[o + AXES[axis[1] as 'x']] : v[o + AXES[axis as 'x']];

function intoGrip(g: RigidGeometry, grip: PropGrip, origin: Vec3): RigidGeometry {
  const position = new Float32Array(g.position.length);
  const normal = new Float32Array(g.normal.length);
  for (let o = 0; o < position.length; o += 3)
    grip.axes.forEach((axis, k) => {
      position[o + k] = pick(g.position, o, axis) * grip.scale + grip.move[k] - origin[k];
      normal[o + k] = pick(g.normal, o, axis);
    });
  return { ...g, position, normal };
}

/** The dye channels a mesh shows on a mask, by the share of its area. */
export function channelsOn(
  g: RigidGeometry,
  mask: { data: Uint8Array; size: number; channels: number },
): DyeChannel[] {
  const share = [0, 0, 0, 0];
  let total = 0;
  const at = (i: number) => [0, 1, 2].map((k) => g.position[i * 3 + k]);
  for (let t = 0; t < g.index.length; t += 3) {
    const [a, b, c] = [g.index[t], g.index[t + 1], g.index[t + 2]];
    const [p, q, r] = [at(a), at(b), at(c)];
    const u = q.map((x, k) => x - p[k]);
    const v = r.map((x, k) => x - p[k]);
    const area = Math.hypot(
      u[1] * v[2] - u[2] * v[1],
      u[2] * v[0] - u[0] * v[2],
      u[0] * v[1] - u[1] * v[0],
    );
    for (const w of [
      [0.33, 0.33, 0.34],
      [0.7, 0.15, 0.15],
      [0.15, 0.7, 0.15],
      [0.15, 0.15, 0.7],
    ]) {
      const s = [0, 1].map(
        (k) => w[0] * g.uv[a * 2 + k] + w[1] * g.uv[b * 2 + k] + w[2] * g.uv[c * 2 + k],
      );
      const x = Math.min(mask.size - 1, Math.floor((s[0] - Math.floor(s[0])) * mask.size));
      const y = Math.min(mask.size - 1, Math.floor(s[1] * mask.size));
      const o = (y * mask.size + x) * mask.channels;
      const k = (mask.data[o + 1] > 127 ? 1 : 0) + (mask.data[o + 2] > 127 ? 2 : 0);
      share[k] += area;
      total += area;
    }
  }
  return DYE_CHANNELS.filter((_, k) => share[k] > 0.02 * total);
}

/** Every prop of `grips.ts` as parts. The texture set `props` must have been written before. */
export async function packRigids(packs: string, assets: string): Promise<PackRigid[]> {
  const atlasFile = join(import.meta.dirname, 'propsAtlas.json');
  const atlas = JSON.parse(readFileSync(atlasFile, 'utf8')) as Record<string, AtlasCell>;
  const maskFile = join(assets, 'textures', 'props.mask.webp');
  if (!existsSync(maskFile)) throw new Error('Run textures.preview.ts first: no props.mask.webp');
  const raw = await sharp(maskFile).raw().toBuffer({ resolveWithObject: true });
  const mask = { data: raw.data, size: raw.info.width, channels: raw.info.channels };
  const out: PackRigid[] = [];
  for (const grip of PROP_GRIPS) {
    const file = packFile(packs, 'props', `Exports/glTF/${grip.file}.gltf`);
    const sorted = new Map<string, RigidGeometry[]>();
    for (const { geometry, material } of await readProp(file, atlas))
      for (const piece of connected(geometry)) {
        const triangles = piece.index.length / 3;
        const id = grip.sort
          ? grip.sort({ triangles, material, ...boxOf(piece.position) })
          : grip.parts[0].id;
        if (id === null) continue;
        sorted.set(id, [...(sorted.get(id) ?? []), piece]);
      }
    for (const p of grip.parts) {
      const pieces = sorted.get(p.id);
      if (!pieces) throw new Error(`${grip.file}: no piece was sorted into ${p.id}`);
      const whole = intoGrip(mergeGeometry(pieces), grip, p.origin);
      const used = new Set(channelsOn(whole, mask).map((c) => p.dyes?.[c] ?? c));
      const levels = [];
      // The smallest may lose more of their shape to reach it.
      for (const target of p.triangles)
        levels.push(nearUv(await simplify(whole, target, target < 60 ? 0.25 : 0.05)));
      out.push({
        part: {
          id: p.id,
          slot: p.slot,
          types: p.types,
          covers: [],
          channels: DYE_CHANNELS.filter((c) => used.has(c)),
        },
        mesh: {
          id: p.id,
          part: p.id,
          texture: 'props',
          ...(p.joints ? { joints: p.joints } : {}),
          ...(p.shape ? { shape: p.shape } : {}),
          ...(p.dyes ? { dyes: p.dyes } : {}),
          source: { pack: 'props', file: `Exports/glTF/${grip.file}.gltf` },
        },
        levels,
      });
    }
  }
  return out;
}
