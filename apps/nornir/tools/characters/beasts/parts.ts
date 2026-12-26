/** The shapes as the import and the manifest take them (P-056). */
import { join } from 'node:path';
import type { Rig } from '../../../src/game/animation';
import type { TextureSet } from '../../../src/game/character/manifest';
import type { Fur } from '../../../src/game/character/peoples';
import { shapeBody, shapeById, SHAPES } from '../../../src/game/character/shapes';
import type { SkinnedRecord } from '../files';
import type { NamedMesh } from '../skinGlb';
import { triangleCount, type MeshData } from '../skinMesh';
import { writeWebp } from '../texturesBake';
import type { Images } from '../troll/bake';
import { restand, standOf } from '../troll/stand';
import type { Stand } from '../troll/stand';
import { bearHead } from './bearCoat';
import { boarBody } from './boar';
import { boarHead } from './boarCoat';
import { beastBody } from './body';
import type { BeastBody } from './body';
import { beastSet } from './make';
import type { BeastHead } from './make';
import { stagBody } from './stag';
import { stagHead } from './stagCoat';
import { wolfBody } from './wolf';
import { wolfHead } from './wolfCoat';

const FOLDER = 'apps/nornir/tools/characters/beasts';

const setOf = (id: string, file: string, plain: Fur): TextureSet => ({
  id,
  mask: `textures/${id}.mask.webp`,
  surface: `textures/${id}.surface.webp`,
  // The plain coat's; a figure in a shape brings the four colors of its own (`shapes.ts`).
  colors: { primary: plain.coat, secondary: plain.pale, metal: plain.horn, accent: plain.bare },
  source: { pack: 'nornir', file: `${FOLDER}/${file}` },
});

/** How a shape is made. */
interface Recipe {
  /** Its body, in the shape's stand, and what the shape adds to it. */
  make: (s: Stand) => { body: BeastBody; head: BeastHead };
  /** What it is painted on: the set for the common body with a cell for each head, or one of its own. */
  texture: TextureSet;
  /** The module of each part; what grows is the last one's. */
  files: Readonly<Record<string, string>> & { coat: string };
}

const BEASTS: Readonly<Record<string, Recipe>> = {
  bear: {
    make: (s) => {
      const body = beastBody(s);
      return { body, head: bearHead(s, body) };
    },
    texture: {
      ...setOf('beast', 'hide.ts', shapeById('bear')!.furs[0]),
      colors: { primary: '#5b3a22', secondary: '#9a6f45', metal: '#4a3f33', accent: '#211a18' },
    },
    files: { body: 'body.ts', head: 'bear.ts', coat: 'bearCoat.ts' },
  },
  wolf: {
    make: (s) => {
      const body = wolfBody(s);
      return { body, head: wolfHead(s, body) };
    },
    texture: setOf('wolf', 'wolfCoat.ts', shapeById('wolf')!.furs[0]),
    files: { body: 'wolf.ts', head: 'wolf.ts', coat: 'wolfCoat.ts' },
  },
  boar: {
    make: (s) => {
      const body = boarBody(s);
      return { body, head: boarHead(s, body) };
    },
    texture: setOf('boar', 'boarCoat.ts', shapeById('boar')!.furs[0]),
    files: { body: 'boar.ts', head: 'boar.ts', coat: 'boarCoat.ts' },
  },
  stag: {
    make: (s) => {
      const body = stagBody(s);
      return { body, head: stagHead(s, body) };
    },
    texture: setOf('stag', 'stagCoat.ts', shapeById('stag')!.furs[0]),
    files: { body: 'stag.ts', head: 'stag.ts', coat: 'stagCoat.ts' },
  },
};

export const BEAST_TEXTURES: readonly TextureSet[] = Object.values(BEASTS).map((b) => b.texture);

/** The frame every shape is made on; its skeleton is common to them. */
export const BEAST_FRAME = SHAPES[0].frame;

export interface Beasts {
  images: { texture: TextureSet; images: Images }[];
  meshes: NamedMesh[];
  records: SkinnedRecord[];
}

/** The shapes on their frame's rig, all or those of `only`. */
export async function makeBeasts(
  rig: Rig,
  o: { paint?: boolean; only?: readonly string[]; log?: (line: string) => void } = {},
): Promise<Beasts> {
  const out: Beasts = { images: [], meshes: [], records: [] };
  for (const shape of SHAPES) {
    if (o.only && !o.only.includes(shape.id)) continue;
    const { make, texture, files } = BEASTS[shape.id];
    const { frame } = shape;
    const stand = standOf(rig, shapeBody(shape));
    const { body, head } = make(stand);
    const { parts, images } = await beastSet(stand, body, head, o);
    out.images.push({ texture, images });
    for (const p of parts) {
      const id = `${p.part}.${frame}`;
      const levels = p.levels.map((m) => {
        const stood = restand(m, stand, null);
        return /coat|ruff/.test(p.part) ? coarse(stood) : stood;
      });
      out.meshes.push({ id, levels });
      out.records.push({
        id,
        frame,
        kind: 'extra',
        part: p.part,
        texture: texture.id,
        build: false,
        triangles: levels.map(triangleCount),
        doubleSided: false,
        source: {
          pack: 'nornir',
          file: `${FOLDER}/${files[p.part.split('.')[1]] ?? files.coat}`,
        },
      });
    }
  }
  return out;
}

/** Hair needs no tenth of a millimeter and no degree of a normal: a quarter of the coat's bytes. */
const FINE = 1 / 512;
const TURN = 1 / 12;
const SHARE = 1 / 15;
const to = (a: Float32Array, step: number) => a.map((v) => Math.round(v / step) * step);
const coarse = (m: MeshData): MeshData => {
  const weights = to(m.weights, SHARE);
  return {
    ...m,
    position: to(m.position, FINE),
    normal: to(m.normal, TURN),
    weights,
    joints: m.joints.map((j, i) => (weights[i] > 0 ? j : 0)),
  };
};

/** Writes each set's two images under a folder; gives their bytes. */
export async function writeBeastImages(
  sets: Beasts['images'],
  folder: string,
): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const { texture, images } of sets)
    out[texture.id] =
      (await writeWebp(withAlpha(images), join(folder, texture.mask), 'painted')) +
      (await writeWebp(images.surface, join(folder, texture.surface), 'relief'));
  return out;
}

/** The mask with its alpha as a fourth channel. */
function withAlpha({ mask, alpha }: Images): Uint8Array {
  if (!alpha) return mask;
  return Uint8Array.from({ length: alpha.length * 4 }, (_, i) =>
    i % 4 === 3 ? alpha[i >> 2] : mask[(i >> 2) * 3 + (i % 4)],
  );
}
