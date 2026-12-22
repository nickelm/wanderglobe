/**
 * The packs' skinned files, read into the canonical bind pose and cut into the parts that items
 * and appearances name (P-051).
 */
import type { Rig } from '../../src/game/animation';
import type { BodyFrame } from '../../src/game/character/peoples';
import { TriangleTree } from './fitGeometry';
import { growRegion } from './fitOver';
import { cutAlong, plane } from './regionsCut';
import type { Field } from './regionsCut';
import { bindTurns, FRAME_WORD, packFile } from './rig';
import {
  pickVertices,
  readSkinned,
  rebindMatrices,
  skinMesh,
  subMesh,
  triangleCount,
  vertexCount,
  weld,
} from './skinMesh';
import type { MeshData, SourceMesh } from './skinMesh';

/** Where the wrist lies between elbow and hand joint: the outfits' sleeves end and gloves begin. */
export const WRIST_LINE = 0.95;

/** Reads one mesh of a file, by the start of its name where the file has several. */
export async function readOne(path: string, name = ''): Promise<SourceMesh> {
  const found = (await readSkinned(path)).filter((s) =>
    s.name.toLowerCase().startsWith(name.toLowerCase()),
  );
  if (found.length !== 1) throw new Error(`Skin: ${found.length} meshes "${name}" in ${path}`);
  return found[0];
}

/** The path of a modular outfit part, `Peasant_Arms` say, whose name may differ by frame. */
export function outfitPart(packs: string, frame: BodyFrame, part: string): string {
  const ends = [part, `${part}s`, part.replace('KneePads', 'Kneepads')];
  for (const end of ends)
    try {
      return packFile(packs, 'outfits', `Modular Parts/${FRAME_WORD[frame]}_${end}.gltf`);
    } catch {
      continue;
    }
  throw new Error(`Skin: no outfit part ${part} for the ${frame} frame`);
}

/**
 * A bare body in the bind pose. The bodies' ankles are higher than the outfits': the foot is not
 * turned, and is made as much lower as puts its sole on the ground.
 */
export function rebindBody(source: SourceMesh, to: Rig): MeshData {
  const turns = bindTurns(source.rig, to);
  const matrices = rebindMatrices(source.rig, to, straightFeet(source.rig, turns));
  const name = source.rig.names;
  const mesh = source.mesh;
  for (const side of ['l', 'r']) {
    const foot = name.indexOf(`foot_${side}`);
    const toes = [name.indexOf(`ball_${side}`), name.indexOf(`ball_leaf_${side}`)];
    const own = source.rig.restModelT[foot * 3 + 1];
    const here = to.restModelT[to.index(`foot_${side}`) * 3 + 1];
    let low = Infinity;
    for (let i = 0; i < vertexCount(mesh); i++)
      if (mesh.position[i * 3] > 0 === (side === 'l'))
        low = Math.min(low, mesh.position[i * 3 + 1]);
    const scale = here / (own - low);
    for (const b of [foot, ...toes]) {
      matrices[b * 16 + 5] = scale;
      matrices[b * 16 + 13] = here - scale * own;
    }
  }
  const map = name.map((n) => to.index(n));
  const bent = skinMesh(mesh, matrices);
  return { ...bent, joints: bent.joints.map((j) => map[j]) };
}

function straightFeet(from: Rig, turns: Float64Array): Float64Array {
  from.names.forEach((n, i) => {
    if (/^(foot|ball)/.test(n)) turns.set([0, 0, 0, 1], i * 4);
  });
  return turns;
}

/** Triangles joined by corners of one place and one uv: what was painted in one piece. */
export function islands(m: MeshData): Int32Array {
  const { id } = weld(m.position);
  const at = new Map<string, number>();
  const parent: number[] = [];
  const corner = Array.from(id, (p, i) => {
    const key = `${p},${Math.round(m.uv[i * 2] * 4096)},${Math.round(m.uv[i * 2 + 1] * 4096)}`;
    let v = at.get(key);
    if (v === undefined) {
      at.set(key, (v = parent.length));
      parent.push(v);
    }
    return v;
  });
  const top = (v: number): number => {
    while (parent[v] !== v) v = parent[v] = parent[parent[v]];
    return v;
  };
  for (let t = 0; t < m.index.length; t += 3) {
    const a = top(corner[m.index[t]]);
    parent[top(corner[m.index[t + 1]])] = a;
    parent[top(corner[m.index[t + 2]])] = a;
  }
  return Int32Array.from({ length: triangleCount(m) }, (_, t) => top(corner[m.index[t * 3]]));
}

/** Cuts a pair of arms into sleeves and gloves: whole painted pieces, by how far out they lie. */
export function splitGloves(m: MeshData, wrist: number): { sleeves: MeshData; gloves: MeshData } {
  const of = islands(m);
  const far = new Map<number, [number, number]>();
  of.forEach((island, t) => {
    const s = far.get(island) ?? [0, 0];
    for (let k = 0; k < 3; k++) s[0] += Math.abs(m.position[m.index[t * 3 + k] * 3]) / 3;
    s[1]++;
    far.set(island, s);
  });
  const glove = (t: number) => {
    const [sum, n] = far.get(of[t])!;
    return sum / n > wrist;
  };
  return { sleeves: subMesh(m, (t) => !glove(t)), gloves: subMesh(m, glove) };
}

/**
 * A fingerless glove made from the hand it is worn on: the hand's own triangles from the wrist to
 * the first finger joint, `height` off the skin, painted by the nearest points of the pack's
 * glove. It fits every pose, since it bends as the skin under it does.
 */
export function gloveFromHand(body: MeshData, glove: MeshData, rig: Rig, height: number): MeshData {
  let hand = body;
  const cuts: { side: string; field: Field; bones: RegExp }[] = [];
  const at = (n: string) =>
    Array.from(rig.restModelT.subarray(rig.index(n) * 3, rig.index(n) * 3 + 3));
  const along = (a: string, b: string, share: number) => {
    const [p, q] = [at(a), at(b)];
    const l = Math.sqrt(p.reduce((s, v, k) => s + (q[k] - v) ** 2, 0));
    return plane(
      p.map((v, k) => v + share * (q[k] - v)),
      p.map((v, k) => (q[k] - v) / l),
    );
  };
  for (const side of ['l', 'r']) {
    cuts.push({
      side,
      field: along(`lowerarm_${side}`, `hand_${side}`, WRIST_LINE - 0.06),
      bones: /./,
    });
    for (const f of ['index', 'middle', 'ring', 'pinky', 'thumb']) {
      const joints = f === 'thumb' ? ['02', '03'] : ['01', '02'];
      const line = along(`${f}_${joints[0]}_${side}`, `${f}_${joints[1]}_${side}`, 0.85);
      cuts.push({ side, field: line, bones: new RegExp(`^${f}_`) });
    }
  }
  // A finger's line cuts that finger alone.
  const drop = (m: MeshData, c: (typeof cuts)[number], wrist: boolean) => {
    const on = (v: number) => {
      let w = 0;
      for (let k = 0; k < 4; k++)
        if (c.bones.test(rig.names[m.joints[v * 4 + k]])) w += m.weights[v * 4 + k];
      return w > 0.4 && m.position[v * 3] > 0 === (c.side === 'l');
    };
    return subMesh(m, (t) => {
      const v = [0, 1, 2].map((k) => m.index[t * 3 + k]);
      if (!v.some(on)) return true;
      const mid = [0, 1, 2].map((k) => v.reduce((s, i) => s + m.position[i * 3 + k] / 3, 0));
      return c.field(mid[0], mid[1], mid[2]) > 0 === wrist;
    });
  };
  for (const c of cuts) {
    const wrist = c.bones.source === '.';
    const sided: Field = (x, y, z) => (x > 0 === (c.side === 'l') ? c.field(x, y, z) : 1);
    hand = drop(cutAlong(hand, sided, 0.001), c, wrist);
  }
  const grown = growRegion(
    hand,
    () => true,
    () => height,
  );
  return paintFrom(grown, glove);
}

/** The mesh with the uvs of the nearest points of another, one painted piece a triangle. */
function paintFrom(m: MeshData, source: MeshData): MeshData {
  const of = islands(source);
  const tree = new TriangleTree(source.position, source.index);
  const list: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const made = new Map<string, number>();
  for (let t = 0; t < triangleCount(m); t++) {
    const v = [0, 1, 2].map((k) => m.index[t * 3 + k]);
    const mid = [0, 1, 2].map((k) => v.reduce((s, i) => s + m.position[i * 3 + k] / 3, 0));
    const n = v.reduce((s, i) => s.map((x, k) => x + m.normal[i * 3 + k]), [0, 0, 0]);
    const facing = (c: number) => {
      const q = tree.normal(c);
      return q[0] * n[0] + q[1] * n[1] + q[2] * n[2] > 0;
    };
    const island = of[tree.nearest(mid[0], mid[1], mid[2], Infinity, facing).triangle];
    for (const i of v) {
      const key = `${i},${island}`;
      let to = made.get(key);
      if (to === undefined) {
        made.set(key, (to = list.length));
        list.push(i);
        const p = m.position.subarray(i * 3, i * 3 + 3);
        const near = tree.nearest(p[0], p[1], p[2], Infinity, (c) => of[c] === island);
        for (let k = 0; k < 2; k++)
          uv.push(
            near.weights.reduce(
              (s, w, c) => s + w * source.uv[source.index[near.triangle * 3 + c] * 2 + k],
              0,
            ),
          );
      }
      index.push(to);
    }
  }
  return { ...pickVertices(m, list), uv: Float32Array.from(uv), index: Uint32Array.from(index) };
}

/** The part of an under layer that shows, with a rim that reaches `rim` rings under the upper. */
export function dropHidden(under: MeshData, upper: MeshData, rim = 2): MeshData {
  const tree = new TriangleTree(upper.position, upper.index);
  const { id, count } = weld(under.position);
  let shown = new Uint8Array(count);
  for (let v = 0; v < id.length; v++) {
    const o = under.position.subarray(v * 3, v * 3 + 3);
    if (tree.ray(o, under.normal.subarray(v * 3, v * 3 + 3), 0, 0.05).length === 0)
      shown[id[v]] = 1;
  }
  const corners = (t: number) => [0, 1, 2].map((k) => id[under.index[t * 3 + k]]);
  for (let r = 0; r < rim; r++) {
    const wider = Uint8Array.from(shown);
    for (let t = 0; t < triangleCount(under); t++) {
      const c = corners(t);
      if (c.some((p) => shown[p])) for (const p of c) wider[p] = 1;
    }
    shown = wider;
  }
  return subMesh(under, (t) => corners(t).some((p) => shown[p]));
}
