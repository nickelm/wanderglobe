/**
 * The canonical rigs (P-051): one bind pose per body frame that every mesh and every clip of
 * Nornir's characters shares.
 *
 * The packs' files have the same bones and different rest poses. A clip stores absolute local
 * rotations, so the rest rotations must be the animation library's own; lengths and places come
 * from the frame's current outfits. The rest poses differ for two reasons, told apart by bone:
 *
 * - arms, hands, fingers, thighs and calves are **posed** differently: a bone keeps its length
 *   and its children their places in its own axes, and flesh turns with it;
 * - hips, spine, neck, clavicles and feet only have their axes laid differently, from joint to
 *   joint, in a body that stands the same: their joints stay where the outfit has them, and
 *   flesh is not turned. Turning it by the bones' angles would tip a sole by 10 degrees and the
 *   chest of the feminine outfits by 18.
 *
 * `bindTurns` gives that turn for any mesh of the skeleton; whoever brings a mesh into the bind
 * pose must use it and not the difference of the rest rotations. The whole is lifted until the
 * outfits' shoes touch y = 0.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import type { Document, Skin } from '@gltf-transform/core';
import { EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { createRig, orderBones } from '../../src/game/animation';
import type { Rig, RigData } from '../../src/game/animation';
import { quatBetween, quatMul, quatMulInv, rotate } from '../../src/game/animation/math';
import { BODY_FRAMES } from '../../src/game/character/peoples';
import type { BodyFrame } from '../../src/game/character/peoples';
import list from './packs.json';

/** The pack folder the tools read, from the env variable PACKS, once all in it is as it should be. */
export function packsFolder(): string {
  const dir = process.env.PACKS;
  if (!dir) throw new Error('Set PACKS to the folder of the unpacked packs (packs.json)');
  const wrong = packProblems(dir);
  if (wrong.length > 0) throw new Error(`PACKS=${dir}:\n${wrong.join('\n')}`);
  return dir;
}

/**
 * What is missing or another edition than the one of `packs.json`, in words; empty if nothing.
 * A pack is known by the names and sizes of its files (`contents`), which takes no reading.
 */
export function packProblems(dir: string): string[] {
  return Object.entries(list.packs).flatMap(([id, p]) => {
    const what = `"${p.title}" (${p.edition}, ${p.page})`;
    const root = join(dir, id);
    if (!statSync(root, { throwIfNoEntry: false })?.isDirectory())
      return [`no folder ${id}: unpack ${what} into it`];
    const files = readdirSync(root, { recursive: true, withFileTypes: true })
      // Without what an unpacker or a file browser leaves behind, and in whatever folders.
      .filter((f) => f.isFile() && !/^(\.|Thumbs\.db$|desktop\.ini$)/.test(f.name))
      .map((f) => `${f.name} ${statSync(join(f.parentPath, f.name)).size}`)
      .sort();
    const contents = createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 16);
    if (contents === p.contents) return [];
    return [
      `${id} is not the ${what} of packs.json: contents ${contents} in ${files.length} files, not ${p.contents}`,
    ];
  });
}

/** Finds a pack's file by the end of its path; exactly one must match. Skips "Legacy" folders. */
export function packFile(packsDir: string, pack: string, end: string): string {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        if (name !== 'Legacy') walk(path);
      } else if (path.endsWith('/' + end)) found.push(path);
    }
  };
  walk(join(packsDir, pack));
  if (found.length !== 1)
    throw new Error(`${pack}: ${found.length} files end in "${end}": ${found.join(', ')}`);
  return found[0];
}

let reader: Promise<NodeIO> | null = null;

/** A glTF reader that also takes meshopt-compressed files. */
export function gltfReader(): Promise<NodeIO> {
  reader ??= MeshoptDecoder.ready.then(() =>
    new NodeIO()
      .registerExtensions([EXTMeshoptCompression])
      .registerDependencies({ 'meshopt.decoder': MeshoptDecoder }),
  );
  return reader;
}

export const readGltf = async (path: string): Promise<Document> => (await gltfReader()).read(path);

/** The animation library's file, whose rest pose is everyone's. */
export const libraryFile = (packsDir: string): string =>
  packFile(packsDir, 'ual1', 'Unreal-Godot/UAL1_Standard.glb');

/** The packs' word for a frame in their file names. */
export const FRAME_WORD: Record<BodyFrame, string> = { masculine: 'Male', feminine: 'Female' };

/** A frame's whole outfits, current export. */
export const outfitFiles = (packsDir: string, frame: BodyFrame): string[] =>
  ['Peasant', 'Ranger'].map((o) =>
    packFile(packsDir, 'outfits', `Outfits/${FRAME_WORD[frame]}_${o}.gltf`),
  );

/**
 * A skin's bones in its nodes' own rest pose, parents first. What lies above the first bone (the
 * Armature node) is folded into it. `jointOf[i]` is the bone of the skin's joint i.
 */
export function readSkeleton(skin: Skin): { data: RigData; jointOf: Int16Array } {
  const joints = skin.listJoints();
  const at = new Map(joints.map((j, i) => [j, i]));
  const names: string[] = [];
  const parent: number[] = [];
  const restT: number[] = [];
  const restR: number[] = [];
  for (const j of joints) {
    const p = j.getParentNode();
    const up = p ? (at.get(p) ?? -1) : -1;
    names.push(j.getName());
    parent.push(up);
    const rooted = up < 0;
    const scale = rooted ? j.getWorldScale() : j.getScale();
    if (scale.some((s) => Math.abs(s - 1) > 1e-3))
      throw new Error(`Rig: bone "${j.getName()}" is scaled by ${scale.join(', ')}`);
    restT.push(...(rooted ? j.getWorldTranslation() : j.getTranslation()));
    restR.push(...(rooted ? j.getWorldRotation() : j.getRotation()));
  }
  const { data, order } = orderBones({ names, parent, restT, restR });
  const jointOf = new Int16Array(joints.length);
  order.forEach((old, i) => (jointOf[old] = i));
  return { data, jointOf };
}

export async function readRigFile(path: string): Promise<RigData> {
  const skins = (await readGltf(path)).getRoot().listSkins();
  if (skins.length === 0) throw new Error(`Rig: no skin in ${path}`);
  return readSkeleton(skins[0]).data;
}

/** The bones of `data` in the order of `names`. */
export function sortLike(data: RigData, names: readonly string[]): RigData {
  const from = names.map((n) => {
    const i = data.names.indexOf(n);
    if (i < 0) throw new Error(`Rig: no bone "${n}"`);
    return i;
  });
  if (data.names.length !== names.length) throw new Error('Rig: the skeletons differ');
  const pick = (a: ArrayLike<number>, size: number) =>
    from.flatMap((i) => Array.from({ length: size }, (_, k) => a[i * size + k]));
  return {
    names: [...names],
    parent: from.map((i) => (data.parent[i] < 0 ? -1 : names.indexOf(data.names[data.parent[i]]))),
    restT: pick(data.restT, 3),
    restR: pick(data.restR, 4),
  };
}

/** The bones whose flesh turns with their axes; the rest keep it upright (see the top). */
const POSED = /^(upperarm|lowerarm|hand|index|middle|ring|pinky|thumb|thigh|calf)_/;
/** Where the axis of a bone that is not posed runs to. */
const AXIS_TO: Readonly<Record<string, string>> = {
  pelvis: 'spine_01',
  spine_01: 'spine_02',
  spine_02: 'spine_03',
  spine_03: 'neck_01',
  neck_01: 'Head',
  clavicle_l: 'upperarm_l',
  clavicle_r: 'upperarm_r',
  foot_l: 'ball_l',
  foot_r: 'ball_r',
};

/**
 * How the flesh of each bone turns from a source's rest pose to a rig's bind pose, in model
 * space (4 a bone, in the order of `from`). A vertex at v of weight w to bone b goes to
 * `to.restModelT[b] + turn[b] · (v − from.restModelT[b])`, w times.
 *
 * A posed bone turns as its axes do. Another turns as little as brings its axis onto the rig's:
 * not at all for the outfits the rig was made from.
 */
export function bindTurns(from: Rig, to: Rig): Float64Array {
  const out = new Float64Array(from.count * 4);
  const axis = (rig: Rig, a: string, b: string) => {
    const [i, j] = [rig.index(a) * 3, rig.index(b) * 3];
    const d = [0, 1, 2].map((k) => rig.restModelT[j + k] - rig.restModelT[i + k]);
    const n = Math.hypot(d[0], d[1], d[2]);
    return d.map((x) => x / n);
  };
  from.names.forEach((name, i) => {
    const b = to.index(name);
    if (b < 0) throw new Error(`Rig: no bone "${name}"`);
    if (POSED.test(name)) quatMulInv(out, i * 4, to.restModelR, b * 4, from.restModelR, i * 4);
    else if (AXIS_TO[name]) {
      const u = axis(from, name, AXIS_TO[name]);
      const v = axis(to, name, AXIS_TO[name]);
      quatBetween(out, i * 4, u[0], u[1], u[2], v[0], v[1], v[2]);
    } else out[i * 4 + 3] = 1;
  });
  return out;
}

const round = (v: number): number => Math.round(v * 1e6) / 1e6 + 0;

/** The library's rotations with the outfit's lengths; the pelvis stays at the outfit's. */
function solve(library: RigData, outfit: Rig): RigData {
  const n = library.names.length;
  const lib = createRig(library);
  const restT: number[] = [];
  const turn = [0, 0, 0, 1];
  const inverse = [0, 0, 0, 1];
  for (let i = 0; i < n; i++) {
    const p = library.parent[i];
    const t = Array.from(outfit.restT.subarray(i * 3, i * 3 + 3));
    if (p >= 0 && !POSED.test(library.names[p])) {
      // From the outfit's axes of the parent to the library's, the joint staying where it is.
      for (let k = 0; k < 3; k++) inverse[k] = -lib.restModelR[p * 4 + k];
      inverse[3] = lib.restModelR[p * 4 + 3];
      quatMul(turn, 0, inverse, 0, outfit.restModelR, p * 4);
      rotate(t, 0, turn, 0, t[0], t[1], t[2]);
    }
    restT.push(...t);
  }
  return {
    names: [...library.names],
    parent: Array.from(library.parent),
    restT,
    restR: Array.from(library.restR),
  };
}

/** The lowest point of an outfit's shoes, brought into the bind pose of `rig` (m). */
function lowestShoe(outfit: Document, rig: Rig): number {
  let low = Infinity;
  const v = new Float64Array(3);
  const [p, j, w] = [
    [0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ];
  for (const node of outfit.getRoot().listNodes()) {
    const mesh = node.getMesh();
    const skin = node.getSkin();
    if (!mesh || !skin || !/_Feet(_Boots)?$/.test(node.getName())) continue;
    const { data, jointOf } = readSkeleton(skin);
    const own = createRig(data);
    const turns = bindTurns(own, rig);
    for (const prim of mesh.listPrimitives()) {
      const position = prim.getAttribute('POSITION')!;
      const joints = prim.getAttribute('JOINTS_0')!;
      const weights = prim.getAttribute('WEIGHTS_0')!;
      for (let i = 0; i < position.getCount(); i++) {
        position.getElement(i, p);
        joints.getElement(i, j);
        weights.getElement(i, w);
        let y = 0;
        for (let k = 0; k < 4; k++) {
          if (w[k] === 0) continue;
          const b = jointOf[j[k]];
          const t = own.restModelT.subarray(b * 3, b * 3 + 3);
          rotate(v, 0, turns, b * 4, p[0] - t[0], p[1] - t[1], p[2] - t[2]);
          y += w[k] * (v[1] + rig.restModelT[rig.index(own.names[b]) * 3 + 1]);
        }
        low = Math.min(low, y);
      }
    }
  }
  return low;
}

export interface RigResidual {
  bone: string;
  /** How far the canonical joint sits from the outfit's (m). */
  distance: number;
  /** How far its rest rotation is from the outfit's (rad). */
  angle: number;
}

export interface CanonicalRig {
  data: RigData;
  /** Against the frame's outfits, bone by bone. */
  residuals: RigResidual[];
  /** How far the hips moved up to put the shoes on the ground (m, negative for down). */
  lift: number;
}

/** The canonical rig of a frame with how far it is from the outfits it was measured on. */
export async function solveCanonicalRig(packsDir: string, frame: BodyFrame): Promise<CanonicalRig> {
  const library = await readRigFile(libraryFile(packsDir));
  const files = outfitFiles(packsDir, frame);
  const docs = await Promise.all(files.map(readGltf));
  const outfits = docs.map((d) =>
    createRig(sortLike(readSkeleton(d.getRoot().listSkins()[0]).data, library.names)),
  );
  const outfit = outfits[0];
  for (const o of outfits)
    for (let i = 0; i < o.restModelT.length; i++)
      if (Math.abs(o.restModelT[i] - outfit.restModelT[i]) > 1e-3)
        throw new Error(
          `Rig: the ${frame} outfits do not share a rest pose (${o.names[(i / 3) | 0]})`,
        );
  const data = solve(library, outfit);
  const low = Math.min(...docs.map((d) => lowestShoe(d, createRig(data))));
  // The pelvis hangs on the root, whose axes are not the model's.
  const restT = Array.from(data.restT);
  const pelvis = data.names.indexOf('pelvis');
  const root = data.parent[pelvis];
  const r = data.restR;
  const up = [0, 0, 0];
  rotate(up, 0, [-r[root * 4], -r[root * 4 + 1], -r[root * 4 + 2], r[root * 4 + 3]], 0, 0, -low, 0);
  for (let k = 0; k < 3; k++) restT[pelvis * 3 + k] += up[k];
  const out: RigData = { ...data, restT: restT.map(round), restR: Array.from(r, round) };
  const rig = createRig(out);
  const residuals = out.names.map((bone, i) => {
    const d = [0, 1, 2].map((k) => rig.restModelT[i * 3 + k] - outfit.restModelT[i * 3 + k]);
    let dot = 0;
    for (let k = 0; k < 4; k++) dot += rig.restModelR[i * 4 + k] * outfit.restModelR[i * 4 + k];
    return {
      bone,
      distance: Math.hypot(d[0], d[1], d[2]),
      angle: 2 * Math.acos(Math.min(1, Math.abs(dot))),
    };
  });
  return { data: out, residuals, lift: -low };
}

/** The bind pose of each body frame, bones in one order, parents first, feet at y = 0. */
export async function canonicalRigs(packsDir: string): Promise<Record<BodyFrame, RigData>> {
  const out = {} as Record<BodyFrame, RigData>;
  for (const frame of BODY_FRAMES) out[frame] = (await solveCanonicalRig(packsDir, frame)).data;
  return out;
}

export const RIGS_FILE = join(import.meta.dirname, 'rigCanonical.json');

/**
 * The canonical rigs as the last run of `rigCheck.preview.ts` left them, for what has no packs.
 * Read when asked for: an import of the JSON would be older than a run that has just written it.
 */
export const keptRigs = (): Record<BodyFrame, RigData> =>
  JSON.parse(readFileSync(RIGS_FILE, 'utf8')) as Record<BodyFrame, RigData>;
