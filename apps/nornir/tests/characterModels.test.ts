/**
 * Meshes from a file (P-051, `tools/characters/README.md`): a glove cut from the committed body
 * goes out as a glTF, without a skin and rigged in another pose, and must come back as it was.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRig } from '../src/game/animation';
import type { Rig } from '../src/game/animation';
import type { CharacterManifest } from '../src/game/character/manifest';
import { BODY_REGIONS } from '../src/game/items';
import manifestJson from '../assets/characters/manifest.json';
import { ownMeshes, readAnyMesh } from '../tools/characters/ownModels';
import { meshesOf, readSkinnedGlb } from '../tools/characters/skinGlb';
import { subMesh, vertexCount } from '../tools/characters/skinMesh';
import type { MeshData } from '../tools/characters/skinMesh';

const manifest = manifestJson as unknown as CharacterManifest;
const folder = mkdtempSync(join(tmpdir(), 'nornir-models-'));
afterAll(() => rmSync(folder, { recursive: true }));

let rig: Rig;
let body: MeshData;
let glove: MeshData;
beforeAll(async () => {
  rig = createRig(manifest.rigs.masculine);
  const file = join(import.meta.dirname, '../assets/characters', manifest.files.skinned.masculine);
  body = meshesOf(await readSkinnedGlb(file)).get('body.masculine')!;
  const hands = BODY_REGIONS.indexOf('hands');
  const { position, normal, uv, joints, weights, index } = subMesh(
    body,
    (t) => body.region![body.index[t * 3]] === hands,
  );
  glove = { position, normal, uv, joints, weights, index };
}, 60_000);

/** Writes a mesh as a glTF: with a skeleton in the pose of `on`, or without a skin. */
async function write(name: string, m: MeshData, on?: { rig: Rig; order: number[] }) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene();
  const attribute = (type: 'VEC2' | 'VEC3' | 'VEC4', a: Float32Array | Uint8Array) =>
    doc
      .createAccessor('', buffer)
      .setType(type)
      .setArray(a as Float32Array<ArrayBuffer>);
  const prim = doc
    .createPrimitive()
    .setIndices(
      doc.createAccessor('', buffer).setType('SCALAR').setArray(Uint32Array.from(m.index)),
    )
    .setAttribute('POSITION', attribute('VEC3', m.position))
    .setAttribute('NORMAL', attribute('VEC3', m.normal))
    .setAttribute('TEXCOORD_0', attribute('VEC2', m.uv));
  const node = doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim));
  scene.addChild(node);
  if (on) {
    const { rig: r, order } = on;
    const place = order.map((_, i) => order.indexOf(i));
    const bones = r.names.map((n, i) =>
      doc
        .createNode(n)
        .setTranslation([r.restT[i * 3], r.restT[i * 3 + 1], r.restT[i * 3 + 2]])
        .setRotation([r.restR[i * 4], r.restR[i * 4 + 1], r.restR[i * 4 + 2], r.restR[i * 4 + 3]]),
    );
    r.parent.forEach((p, i) => (p < 0 ? scene : bones[p]).addChild(bones[i]));
    const inverse = new Float32Array(order.length * 16);
    const skin = doc.createSkin();
    order.forEach((b, i) => {
      skin.addJoint(bones[b]);
      inverse.set(r.inverseBind.subarray(b * 16, b * 16 + 16), i * 16);
    });
    skin.setInverseBindMatrices(doc.createAccessor('', buffer).setType('MAT4').setArray(inverse));
    prim
      .setAttribute(
        'JOINTS_0',
        attribute(
          'VEC4',
          m.joints.map((j) => place[j]),
        ),
      )
      .setAttribute('WEIGHTS_0', attribute('VEC4', m.weights));
    node.setSkin(skin);
  }
  // Blender writes objects with places of their own; a skinned mesh's is to be ignored.
  const s = Math.SQRT1_2;
  node.setTranslation([0.1, 0, 0]).setRotation([0, s, 0, s]);
  const path = join(folder, name);
  writeFileSync(path, await new NodeIO().writeBinary(doc));
  return path;
}

/** The farthest any vertex lies from where it was (m), and the most any weight differs. */
function off(a: MeshData, b: MeshData): [number, number] {
  expect(vertexCount(a)).toBe(vertexCount(b));
  let [far, heavy] = [0, 0];
  for (let i = 0; i < vertexCount(a); i++) {
    const d = [0, 1, 2].map((k) => a.position[i * 3 + k] - b.position[i * 3 + k]);
    far = Math.max(far, Math.hypot(...d));
    const w = new Map<number, number>();
    for (let k = i * 4; k < i * 4 + 4; k++) {
      w.set(a.joints[k], (w.get(a.joints[k]) ?? 0) + a.weights[k]);
      w.set(b.joints[k], (w.get(b.joints[k]) ?? 0) - b.weights[k]);
    }
    for (const x of w.values()) heavy = Math.max(heavy, Math.abs(x));
  }
  return [far, heavy];
}

const turnedBack = ([x, y, z, w]: readonly number[]) => [-x, -y, -z, w];
const times = ([ax, ay, az, aw]: readonly number[], [bx, by, bz, bw]: readonly number[]) => [
  aw * bx + ax * bw + ay * bz - az * by,
  aw * by - ax * bz + ay * bw + az * bx,
  aw * bz + ax * by - ay * bx + az * bw,
  aw * bw - ax * bx - ay * by - az * bz,
];

describe('a mesh from a file', () => {
  it('without a skin takes the weights of the skin under it', async () => {
    // Undo the node's own turn and shift, so that it stands where the hand is.
    const back = (p: Float32Array, shift: number) =>
      p.map((_, i) => {
        const v = i - (i % 3);
        return [-p[v + 2], p[v + 1], p[v] - shift][i % 3];
      });
    const m = { ...glove, position: back(glove.position, 0.1), normal: back(glove.normal, 0) };
    const read = await readAnyMesh(await write('plain.glb', m), { rig, body });
    const [far, heavy] = off(read, glove);
    expect(far).toBeLessThan(1e-5);
    expect(heavy).toBeLessThan(0.02);
  });

  it('rigged in another pose comes into the bind pose, loose vertices with it', async () => {
    // Arms lowered by 45 degrees, and the bones in another order.
    const data = manifest.rigs.masculine;
    const restR = Array.from(data.restR);
    const m = { ...glove, position: glove.position.slice(), normal: glove.normal.slice() };
    for (const [name, side] of [
      ['upperarm_l', 1],
      ['upperarm_r', -1],
    ] as const) {
      const [s, c] = [-side * Math.sin(Math.PI / 8), Math.cos(Math.PI / 8)];
      const i = rig.index(name);
      const up = rig.parent[i];
      const parent = Array.from(rig.restModelR.subarray(up * 4, up * 4 + 4));
      const own = Array.from(rig.restModelR.subarray(i * 4, i * 4 + 4));
      restR.splice(i * 4, 4, ...times(turnedBack(parent), times([0, 0, s, c], own)));
      const shoulder = rig.restModelT.subarray(i * 3, i * 3 + 3);
      const [sin, cos] = [2 * s * c, c * c - s * s];
      for (let v = 0; v < m.position.length; v += 3) {
        if (glove.position[v] * side < 0) continue;
        const [x, y] = [glove.position[v] - shoulder[0], glove.position[v + 1] - shoulder[1]];
        m.position[v] = shoulder[0] + cos * x - sin * y;
        m.position[v + 1] = shoulder[1] + sin * x + cos * y;
        const [nx, ny] = [glove.normal[v], glove.normal[v + 1]];
        m.normal[v] = cos * nx - sin * ny;
        m.normal[v + 1] = sin * nx + cos * ny;
      }
    }
    const low = createRig({ ...data, restR });
    const loose = m.weights.slice().fill(0, 0, 4);
    const order = [...rig.names.keys()].reverse();
    const path = await write('low.glb', { ...m, weights: loose }, { rig: low, order });
    const read = await readAnyMesh(path, { rig, body });
    const [far] = off(read, glove);
    expect(far).toBeLessThan(0.004);
    expect(read.weights[0]).toBeGreaterThan(0.2);
  });

  it('is found by its entry in models.json', async () => {
    writeFileSync(
      join(folder, 'models.json'),
      JSON.stringify([
        {
          file: 'low.glb',
          frame: 'masculine',
          kind: 'gear',
          part: 'test.glove',
          types: ['gloves'],
          slot: 'base',
          texture: 'nornir',
          triangles: [900, 300, 100],
          fit: true,
        },
      ]),
    );
    const [own, ...more] = await ownMeshes('masculine', { rig, body }, folder);
    expect(more).toEqual([]);
    expect(own.source.pack).toBe('nornir');
    // Fitted, so it lies over the skin and has the heavy build.
    expect(own.mesh.buildPosition).toBeDefined();
    expect(await ownMeshes('feminine', { rig, body }, folder)).toEqual([]);
  });
});
