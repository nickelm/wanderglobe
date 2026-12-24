/** The troll as the import and the manifest take it (P-051). */
import { join } from 'node:path';
import type { TextureSet } from '../../../src/game/character/manifest';
import type { SkinnedRecord } from '../files';
import { peopleById } from '../../../src/game/character/peoples';
import type { BodyFrame } from '../../../src/game/character/peoples';
import type { Part } from '../../../src/game/items';
import type { Rig } from '../../../src/game/animation';
import type { NamedMesh } from '../skinGlb';
import { triangleCount } from '../skinMesh';
import type { MeshData } from '../skinMesh';
import type { Images } from './bake';
import { writeWebp } from '../texturesBake';
import { HEAD_SET } from '../texturesHead';
import { trollSet } from './make';
import { restand, standOf } from './stand';
import { TROLL_WEAR } from './wardrobe';

const FOLDER = 'apps/nornir/tools/characters/troll';

export const TROLL_TEXTURE: TextureSet = {
  id: 'troll',
  mask: 'textures/troll.mask.webp',
  surface: 'textures/troll.surface.webp',
  // Bark, moss, the flush of a cold nose.
  colors: { primary: '#6b5b46', secondary: '#4d5a26', accent: '#8f5340' },
  // By the file that makes the part.
  partColors: {
    kilt: { primary: '#5e4a38', secondary: '#4a3a2b', accent: '#9a8560' },
    vest: { primary: '#6d4c33', secondary: '#7d705a', accent: '#5b5a3c' },
    garden: { primary: '#4f6630', secondary: '#c9b998', accent: '#8f4527' },
    tusks: { primary: '#cdbd98' },
  },
  source: { pack: 'nornir', file: `${FOLDER}/paint.ts` },
};

/** The file of this folder a part comes from. */
const FILES: Record<string, string> = {
  'troll.body': 'body.ts',
  'troll.kilt': 'kilt.ts',
  'troll.vest': 'vest.ts',
  'troll.hair': 'hair.ts',
  'troll.tufts': 'hair.ts',
  'troll.beard': 'hair.ts',
  'troll.garden': 'garden.ts',
  'troll.tusks': 'tusks.ts',
};

type GearPart = Omit<Part, 'channels'>;

const VEST: GearPart = {
  id: 'troll.vest',
  slot: 'base',
  types: ['jerkin'],
  weight: 'leather',
  covers: [],
  peoples: ['troll'],
};

/** What it may wear, as parts of the item catalog. */
export const TROLL_GEAR: readonly GearPart[] = [VEST, ...TROLL_WEAR.map((w) => w.part)];

export interface Troll {
  images: Images;
  meshes: NamedMesh[];
  records: SkinnedRecord[];
}

/** The troll's one frame. */
export const TROLL_FRAME: BodyFrame = 'masculine';

/** The troll on its frame's rig. `eyes` are that body's, from the pack. */
export async function makeTroll(
  rig: Rig,
  eyes: MeshData,
  eyesSource: SkinnedRecord['source'],
  log?: (line: string) => void,
): Promise<Troll> {
  const troll = peopleById('troll');
  if (!troll) throw new Error('no people named troll');
  const stand = standOf(rig, troll);
  const { parts, images } = await trollSet(stand, eyes, log);
  const frame = TROLL_FRAME;
  const meshes = parts.map((p) => ({
    id: `${p.part}.${frame}`,
    levels: p.levels.map((m) => restand(m, stand, null)),
  }));
  const records = parts.map((p, i): SkinnedRecord => ({
    id: `${p.part}.${frame}`,
    frame,
    kind: p.part === 'troll.vest' ? 'gear' : 'extra',
    part: p.part,
    texture: p.part === 'troll.eyes' ? HEAD_SET : 'troll',
    build: false,
    triangles: meshes[i].levels.map(triangleCount),
    doubleSided: p.doubleSided,
    source: FILES[p.part] ? { pack: 'nornir', file: `${FOLDER}/${FILES[p.part]}` } : eyesSource,
  }));
  const wear = await makeTrollWear(rig);
  return {
    images,
    meshes: [...meshes, ...wear.meshes],
    records: [...records, ...wear.records],
  };
}

/** What it wears but its vest, or some of it. */
export async function makeTrollWear(
  rig: Rig,
  only?: readonly string[],
): Promise<Pick<Troll, 'meshes' | 'records'>> {
  const stand = standOf(rig, peopleById('troll')!);
  const meshes: NamedMesh[] = [];
  const records: SkinnedRecord[] = [];
  for (const { part, make } of TROLL_WEAR) {
    if (only && !only.includes(part.id)) continue;
    const id = `${part.id}.${TROLL_FRAME}`;
    const levels = (await make(stand)).map((m) => restand(m, stand, null));
    meshes.push({ id, levels });
    records.push({
      id,
      frame: TROLL_FRAME,
      kind: 'gear',
      part: part.id,
      texture: 'nornir',
      build: false,
      triangles: levels.map(triangleCount),
      doubleSided: false,
      source: { pack: 'nornir', file: `${FOLDER}/wardrobe.ts` },
    });
  }
  return { meshes, records };
}

/** Writes its two images under a folder; gives their bytes. */
export async function writeTrollImages(images: Images, folder: string): Promise<number> {
  return (
    (await writeWebp(images.mask, join(folder, TROLL_TEXTURE.mask), 'painted')) +
    (await writeWebp(images.surface, join(folder, TROLL_TEXTURE.surface), 'relief'))
  );
}
