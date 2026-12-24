/**
 * All skinned meshes of one body frame in the canonical bind pose, fitted to each other (P-051):
 * the body under the garments, the garments over the body, gloves on hands, hood and hair on
 * the head.
 */
import { basename } from 'node:path';
import type { Rig } from '../../src/game/animation';
import type { AssetSource } from '../../src/game/character/manifest';
import type { BodyFrame } from '../../src/game/character/peoples';
import type { ArmorWeight } from '../../src/game/items';
import { axisPoints, fitUnder, widen } from './fit';
import { placeGraph, TriangleTree } from './fitGeometry';
import { growRegion, layOver, moveHair } from './fitOver';
import { FRAME_WORD, packFile } from './rig';
import { mergeMeshes, rebind, subMesh, vertexCount, weld } from './skinMesh';
import type { MeshData } from './skinMesh';
import { headUv } from './texturesHead';
import type { HeadSheet } from './texturesHead';
import {
  dropHidden,
  gloveFromHand,
  outfitPart,
  readOne,
  rebindBody,
  splitGloves,
} from './skinParts';

/** What an item type calls a skinned part. */
export interface GearPart {
  id: string;
  types: readonly string[];
  slot: string;
  weight?: ArmorWeight;
  texture: 'peasant' | 'ranger';
  /** The pack's files it comes from, by their modular names. */
  files: readonly string[];
}

/**
 * The outfits as parts. The sleeves are merged into their chest piece, so that no tunic can be
 * worn without them. The packs paint gloves and sleeves as one mesh of arms; they are cut apart,
 * so that a glove is an item of its own.
 */
export const GEAR: readonly GearPart[] = [
  {
    id: 'peasant.tunic',
    types: ['tunic'],
    slot: 'base',
    weight: 'cloth',
    texture: 'peasant',
    files: ['Peasant_Body', 'Peasant_Arms'],
  },
  {
    id: 'peasant.trousers',
    types: ['trousers'],
    slot: 'base',
    weight: 'cloth',
    texture: 'peasant',
    files: ['Peasant_Legs'],
  },
  {
    id: 'peasant.boots',
    types: ['boots', 'shoes'],
    slot: 'base',
    texture: 'peasant',
    files: ['Peasant_Feet'],
  },
  {
    id: 'peasant.gloves',
    types: ['gloves', 'wraps'],
    slot: 'base',
    texture: 'peasant',
    files: ['Peasant_Arms'],
  },
  {
    id: 'ranger.jerkin',
    types: ['jerkin'],
    slot: 'base',
    weight: 'leather',
    texture: 'ranger',
    files: ['Ranger_Body', 'Ranger_Arms'],
  },
  {
    id: 'ranger.breeches',
    types: ['breeches'],
    slot: 'base',
    weight: 'leather',
    texture: 'ranger',
    files: ['Ranger_Legs'],
  },
  {
    id: 'ranger.kneepads',
    types: ['breeches'],
    slot: 'knee',
    weight: 'leather',
    texture: 'ranger',
    files: ['Ranger_Feet_KneePads'],
  },
  {
    id: 'ranger.boots',
    types: ['boots'],
    slot: 'base',
    weight: 'leather',
    texture: 'ranger',
    files: ['Ranger_Feet_Boots'],
  },
  {
    id: 'ranger.gloves',
    types: ['gloves'],
    slot: 'base',
    weight: 'leather',
    texture: 'ranger',
    files: ['Ranger_Arms'],
  },
  {
    id: 'ranger.bracers',
    types: ['gloves'],
    slot: 'cuff',
    weight: 'leather',
    texture: 'ranger',
    files: ['Ranger_Arms_Bracer'],
  },
  {
    id: 'ranger.belt',
    types: ['belt'],
    slot: 'base',
    weight: 'leather',
    texture: 'ranger',
    files: ['Ranger_Body_Belts'],
  },
  {
    id: 'ranger.pauldrons',
    types: ['shoulderPads'],
    slot: 'base',
    weight: 'leather',
    texture: 'ranger',
    files: ['Ranger_Acc_Pauldron'],
  },
  {
    id: 'ranger.hood',
    types: ['hood'],
    slot: 'base',
    weight: 'cloth',
    texture: 'ranger',
    files: ['Ranger_Head_Hood'],
  },
];

export interface HairPart {
  id: string;
  kind: 'hair' | 'facialHair';
  /** The packs' hair sheet it is painted on: a part of the `head` set (`texturesHead.ts`). */
  sheet: 'hair.1' | 'hair.2';
  file: string;
  /** The head it was made for. */
  made: BodyFrame;
  /** The pack's own cut for the feminine head, where there is one. */
  feminine?: string;
}

export const HAIR: readonly HairPart[] = [
  { id: 'parted', kind: 'hair', sheet: 'hair.1', file: 'Hair_SimpleParted', made: 'masculine' },
  { id: 'long', kind: 'hair', sheet: 'hair.2', file: 'Hair_Long', made: 'feminine' },
  { id: 'buns', kind: 'hair', sheet: 'hair.2', file: 'Hair_Buns', made: 'feminine' },
  {
    id: 'buzzed',
    kind: 'hair',
    sheet: 'hair.1',
    file: 'Hair_Buzzed',
    made: 'masculine',
    feminine: 'Hair_BuzzedFemale',
  },
  { id: 'beard', kind: 'facialHair', sheet: 'hair.1', file: 'Hair_Beard', made: 'masculine' },
];

/** The bones whose flesh is not matched to cloth, and those where the body does not move. */
const HELD = /^(Head|hand|index|middle|ring|pinky|thumb)/;
const FIRM = /^(Head|index|middle|ring|pinky|thumb)/;
/** How far out an outfit's gloves begin, in its own rest pose (m). */
const WRIST: Record<BodyFrame, { Peasant: number; Ranger: number }> = {
  masculine: { Peasant: Infinity, Ranger: 0.65 },
  feminine: { Peasant: 0.46, Ranger: 0.5 },
};

export const bodyFile = (packs: string, frame: BodyFrame): string =>
  packFile(packs, 'bodies', `Godot - UE/Superhero_${FRAME_WORD[frame]}_FullBody.gltf`);
export const hairFile = (packs: string, file: string): string =>
  packFile(packs, 'bodies', `Rigged to Head Bone/glTF (Godot -Unreal)/${file}.gltf`);

/** The parts both frames have from the feminine files. */
const HERS = ['peasant.gloves', 'ranger.bracers'];

/** What `partSource` tells apart: the body's file, or a part. */
export type SourceKey = 'body' | GearPart | HairPart;

/** The pack and the file a mesh came from; the first where a part has several. */
export function partSource(packs: string, frame: BodyFrame, key: SourceKey): AssetSource {
  if (key === 'body')
    return { pack: 'bodies', file: `Superhero_${FRAME_WORD[frame]}_FullBody.gltf` };
  if ('made' in key) {
    const file = (frame === 'feminine' && key.feminine) || key.file;
    return { pack: 'bodies', file: `${file}.gltf` };
  }
  const own = HERS.includes(key.id) ? 'feminine' : frame;
  return { pack: 'outfits', file: basename(outfitPart(packs, own, key.files[0])) };
}

export interface FrameMeshes {
  body: MeshData;
  eyes: MeshData;
  brows: MeshData;
  hair: Map<string, MeshData>;
  gear: Map<string, MeshData>;
  /** The fingerless glove for a level of the body: made from that level's own hands. */
  fingerless: (level: MeshData) => MeshData;
  /** What the fit did, in words. */
  notes: string[];
}

/** The skin of a fingerless glove lies this far off the hand's (m). */
const GLOVE_HEIGHT = 0.0025;

const WORN_OVER: readonly [string, readonly string[]][] = [
  ['ranger.belt', ['peasant.tunic', 'ranger.jerkin']],
  ['ranger.bracers', ['ranger.jerkin']],
  ['peasant.gloves', ['ranger.jerkin']],
];

/**
 * The metal shoulder piece moves out as a whole, so that the edge of the jerkin's shoulder does not
 * come through it and it gets no dents (m).
 */
const PAULDRON_OUT = 0.009;

function movedOut(m: MeshData, rig: Rig): MeshData {
  const o = rig.index('upperarm_l') * 3;
  const joint = [0, 1, 2].map((k) => rig.restModelT[o + k]);
  const n = vertexCount(m);
  const mid = [0, 0, 0];
  for (let i = 0; i < n * 3; i++) mid[i % 3] += m.position[i] / n;
  // It may lie on either shoulder.
  joint[0] *= Math.sign(mid[0]);
  const way = mid.map((v, k) => v - joint[k]);
  const l = Math.hypot(...way);
  return { ...m, position: m.position.map((v, i) => v + (PAULDRON_OUT * way[i % 3]) / l) };
}

/** The side of a garment that faces away from the limbs in it: no linings. */
function outside(m: MeshData, rig: Rig): MeshData {
  const tree = new TriangleTree(m.position, m.index);
  const g = placeGraph(m, weld(m.position));
  const axis = axisPoints(m, g, rig);
  return subMesh(m, (t) => {
    const n = tree.normal(t);
    let d = 0;
    for (let c = 0; c < 3; c++) {
      const v = m.index[t * 3 + c];
      for (let k = 0; k < 3; k++) d += n[k] * (m.position[v * 3 + k] - axis[g.of[v] * 3 + k]);
    }
    return d > 0;
  });
}

const side = (m: MeshData, v: number, bone: string): string =>
  `${bone}_${m.position[v * 3] > 0 ? 'l' : 'r'}`;

/** How much of a vertex hangs on a bone. */
function boneShare(m: MeshData, v: number, bone: number): number {
  let w = 0;
  for (let k = 0; k < 4; k++) if (m.joints[v * 4 + k] === bone) w += m.weights[v * 4 + k];
  return w;
}

/** A mesh in the space of its head bone, only the flesh of the head. */
async function headOf(packs: string, frame: BodyFrame): Promise<MeshData> {
  const { mesh, rig } = await readOne(bodyFile(packs, frame), 'super');
  const head = rig.index('Head');
  const own = shifted(mesh, rig, -1);
  return subMesh(own, (t) => boneShare(mesh, mesh.index[t * 3], head) > 0.5);
}

/** A mesh that hangs on the head bone, to that bone's space (−1) or out of it (1). */
function shifted(m: MeshData, rig: Rig, sign: 1 | -1): MeshData {
  const o = rig.index('Head') * 3;
  return { ...m, position: m.position.map((v, i) => v + sign * rig.restModelT[o + (i % 3)]) };
}

export async function buildFrame(packs: string, frame: BodyFrame, rig: Rig): Promise<FrameMeshes> {
  const notes: string[] = [];
  const mm = (v: readonly number[]) => v.map((x) => (x * 1000).toFixed(1)).join(' and ');
  const outfit = async (part: string) => rebind(await readOne(outfitPart(packs, frame, part)), rig);

  // ---- The garments as they come ----
  const raw = new Map<string, MeshData>();
  for (const o of ['Peasant', 'Ranger'] as const) {
    const chest = await outfit(`${o}_Body`);
    const arms = await readOne(outfitPart(packs, frame, `${o}_Arms`));
    const { sleeves, gloves } = splitGloves(arms.mesh, WRIST[frame][o]);
    const under = dropHidden(rebind({ ...arms, mesh: sleeves }, rig), chest);
    raw.set(o === 'Peasant' ? 'peasant.tunic' : 'ranger.jerkin', mergeMeshes([chest, under]));
    if (gloves.index.length > 0)
      raw.set(`${o.toLowerCase()}.gloves`, rebind({ ...arms, mesh: gloves }, rig));
  }
  for (const g of GEAR)
    if (!raw.has(g.id) && g.files.length === 1 && g.id !== 'peasant.gloves')
      raw.set(g.id, await outfit(g.files[0]));
  if (!raw.has('peasant.gloves')) {
    // The masculine peasant has no gloves: he gets hers, brought to his arms.
    const hers = await readOne(outfitPart(packs, 'feminine', 'Peasant_Arms'));
    const { gloves } = splitGloves(hers.mesh, WRIST.feminine.Peasant);
    raw.set('peasant.gloves', widen(rebind({ ...hers, mesh: gloves }, rig), rig, 1.15));
  }
  // His bracers have twice the triangles of hers, in small loose pieces no level can thin out.
  if (frame === 'masculine') {
    const hers = await readOne(outfitPart(packs, 'feminine', 'Ranger_Arms_Bracer'));
    raw.set('ranger.bracers', widen(rebind(hers, rig), rig, 1.36));
  }

  // ---- The body under them ----
  const file = bodyFile(packs, frame);
  const own = rebindBody(await readOne(file, 'super'), rig);
  const worn = ['tunic', 'trousers', 'boots'].map((p) => raw.get(`peasant.${p}`)!);
  worn.push(...['jerkin', 'breeches', 'boots'].map((p) => raw.get(`ranger.${p}`)!));
  const { mesh: body, pierced } = fitUnder(own, rig, worn, HELD, FIRM);
  notes.push(
    `body: cloth pierced by it at ${pierced.join(' and ')} samples before the garments give`,
  );

  // ---- The garments over it ----
  const gear = new Map<string, MeshData>();
  for (const g of GEAR) {
    const m = raw.get(g.id)!;
    if (g.id === 'ranger.gloves') {
      // It leaves the fingertips bare, so it must fit the hand as no other piece does.
      gear.set(g.id, gloveFromHand(body, m, rig, GLOVE_HEIGHT));
      continue;
    }
    // A whole glove hides the hand in it and only has to clear the forearm.
    const onArm = (v: number) => boneShare(m, v, rig.index(side(m, v, 'lowerarm'))) > 0.5;
    // The hood lies on the chest piece at the front and only has to clear the head.
    const onHead = (v: number) => boneShare(m, v, rig.index('Head')) > 0.5;
    const r = layOver(
      m,
      body,
      g.id === 'ranger.hood'
        ? { margin: 0.005, builds: [0], where: onHead }
        : g.id === 'peasant.gloves'
          ? { where: onArm }
          : {},
    );
    notes.push(
      `${g.id}: moved out by up to ${mm(r.moved)} mm, ${r.pierced.join(' and ')} skin points left`,
    );
    gear.set(g.id, g.id === 'ranger.pauldrons' ? movedOut(r.mesh, rig) : r.mesh);
  }
  // Pieces worn over others clear those as well, whichever set they are of.
  for (const [id, under] of WORN_OVER) {
    const cloth = mergeMeshes(under.map((u) => outside(gear.get(u)!, rig)));
    const m = gear.get(id)!;
    const onArm = (v: number) => boneShare(m, v, rig.index(side(m, v, 'lowerarm'))) > 0.5;
    const r = layOver(m, cloth, {
      margin: 0.005,
      deep: 0.045,
      rounds: 8,
      ...(id === 'peasant.gloves' && { where: onArm }),
    });
    notes.push(`${id} over ${under.join(' and ')}: moved out by up to ${mm(r.moved)} mm`);
    gear.set(id, r.mesh);
  }

  // ---- The head ----
  // Eyes, brows and hair are painted on images of their own; their UVs go to the one set first.
  const ofHead = async (sheet: HeadSheet, path: string, name = '') => {
    const source = await readOne(path, name);
    return { ...source, mesh: headUv(sheet, source.mesh, `${basename(path)} ${name}`) };
  };
  const eyes = rebind(await ofHead('eyes', file, 'Eyes'), rig);
  const brows = rebind(
    await ofHead(frame === 'masculine' ? 'hair.1' : 'hair.2', file, 'Eyebrows'),
    rig,
  );
  const hair = new Map<string, MeshData>();
  const here = await headOf(packs, frame);
  for (const h of HAIR) {
    const own = frame === 'feminine' && h.feminine;
    const source = await ofHead(h.sheet, hairFile(packs, own || h.file));
    let m = shifted(source.mesh, source.rig, -1);
    if (h.made !== frame && !own) m = moveHair(m, await headOf(packs, h.made), here);
    const map = source.rig.names.map((n) => rig.index(n));
    m = shifted({ ...m, joints: m.joints.map((j) => map[j]) }, rig, 1);
    // Cropped hair lies so close that the scalp comes through its wide triangles.
    if (h.id === 'buzzed')
      m = growRegion(
        m,
        () => true,
        () => 0.0015,
      );
    hair.set(h.id, m);
  }
  for (const [id, m] of [...gear, ...hair])
    if (vertexCount(m) === 0) throw new Error(`Skin: ${id} is empty`);
  const glove = raw.get('ranger.gloves')!;
  const fingerless = (level: MeshData) => gloveFromHand(level, glove, rig, GLOVE_HEIGHT);
  return { body, eyes, brows, hair, gear, fingerless, notes };
}
