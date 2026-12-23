/**
 * Skinned parts from a file (P-051, section 7, source 3): meshes made in Blender or elsewhere, a
 * glTF or GLB each, listed in `models/models.json`. A mesh rigged to the universal skeleton is
 * brought into the canonical bind pose whatever pose it was made in. A mesh without a skin must
 * stand in that pose already (over `plain-<frame>.glb`) and takes the weights of the nearest skin.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRig } from '../../src/game/animation';
import type { Rig } from '../../src/game/animation';
import type { AssetSource, SkinnedMesh } from '../../src/game/character/manifest';
import type { BodyFrame } from '../../src/game/character/peoples';
import type { ArmorWeight } from '../../src/game/items';
import { TriangleTree } from './fitGeometry';
import { copyWeights, layOver } from './fitOver';
import { gltfReader, readSkeleton } from './rig';
import { mergeMeshes, pickVertices, readPrimitive, rebind, vertexCount } from './skinMesh';
import type { MeshData } from './skinMesh';

export interface OwnModel {
  file: string;
  frame: BodyFrame;
  kind: SkinnedMesh['kind'];
  /** What an item or an appearance calls it; gear needs one model for each frame. */
  part: string;
  /** For gear: the item types and the part slot it fills. */
  types?: readonly string[];
  slot?: string;
  weight?: ArmorWeight;
  peoples?: readonly string[];
  /** A texture set of the manifest that its uvs are laid out on. */
  texture: string;
  /** Triangles at the three levels. */
  triangles: readonly [number, number, number];
  /** Pushes it out where skin comes through, at both builds, and so gives it the heavy build. */
  fit?: boolean;
  doubleSided?: boolean;
  /** Where it came from, if not our own work: a pack's id in THIRD_PARTY.md. */
  pack?: string;
}

export const MODELS_FOLDER = join(import.meta.dirname, 'models');

export const readOwnModels = (folder = MODELS_FOLDER): OwnModel[] =>
  JSON.parse(readFileSync(join(folder, 'models.json'), 'utf8')) as OwnModel[];

export async function ownMeshes(
  frame: BodyFrame,
  on: { rig: Rig; body: MeshData },
  folder = MODELS_FOLDER,
): Promise<{ model: OwnModel; mesh: MeshData; source: AssetSource }[]> {
  const out = [];
  for (const model of readOwnModels(folder).filter((m) => m.frame === frame)) {
    let mesh = await readAnyMesh(join(folder, model.file), on);
    if (model.fit) mesh = layOver(mesh, on.body).mesh;
    const file = `apps/nornir/tools/characters/models/${model.file}`;
    out.push({ model, mesh, source: { pack: model.pack ?? 'nornir', file } });
  }
  return out;
}

/** All meshes of a file as one, in the canonical bind pose, every vertex on its bones. */
export async function readAnyMesh(
  path: string,
  { rig, body }: { rig: Rig; body: MeshData },
): Promise<MeshData> {
  const doc = await (await gltfReader()).read(path);
  const list: MeshData[] = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const skin = node.getSkin();
    const { data, jointOf } = skin ? readSkeleton(skin) : { data: null, jointOf: new Int16Array() };
    for (const prim of mesh.listPrimitives()) {
      const m = readPrimitive(prim, jointOf, true);
      const bound = Array.from({ length: vertexCount(m) }, (_, i) => m.weights[i * 4] > 0);
      if (data && bound.some(Boolean)) {
        const source = createRig(data);
        list.push(rebind({ name: node.getName(), mesh: shareWeights(m, bound), rig: source }, rig));
      } else list.push(copyWeights(moved(m, node.getWorldMatrix()), body));
    }
  }
  if (list.length === 0) throw new Error(`${path}: no mesh in it`);
  return mergeMeshes(list);
}

/** Vertices without weights take those of the nearest vertex of the mesh that has some. */
function shareWeights(m: MeshData, bound: readonly boolean[]): MeshData {
  if (bound.every(Boolean)) return m;
  const have = bound.flatMap((b, i) => (b ? [i] : []));
  const some = pickVertices(m, have);
  const points = new TriangleTree(
    some.position,
    Uint32Array.from(have.flatMap((_, i) => [i, i, i])),
  );
  const out = { ...m, joints: m.joints.slice(), weights: m.weights.slice() };
  bound.forEach((b, i) => {
    if (b) return;
    const [x, y, z] = m.position.subarray(i * 3, i * 3 + 3);
    const v = points.nearest(x, y, z).triangle;
    out.joints.set(some.joints.subarray(v * 4, v * 4 + 4), i * 4);
    out.weights.set(some.weights.subarray(v * 4, v * 4 + 4), i * 4);
  });
  return out;
}

/** A mesh by its node's matrix; the scale must be even, or its normals would lean. */
function moved(m: MeshData, a: readonly number[]): MeshData {
  const turn = (p: Float32Array, shift: number) =>
    p.map((_, i) => {
      const [v, k] = [i - (i % 3), i % 3];
      return a[k] * p[v] + a[4 + k] * p[v + 1] + a[8 + k] * p[v + 2] + shift * a[12 + k];
    });
  const size = Math.cbrt(
    a[0] * (a[5] * a[10] - a[6] * a[9]) -
      a[4] * (a[1] * a[10] - a[2] * a[9]) +
      a[8] * (a[1] * a[6] - a[2] * a[5]),
  );
  return { ...m, position: turn(m.position, 1), normal: turn(m.normal, 0).map((v) => v / size) };
}
