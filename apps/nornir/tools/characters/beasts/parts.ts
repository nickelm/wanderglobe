/** The shapes as the import and the manifest take them (P-056). */
import { join } from 'node:path';
import type { Rig } from '../../../src/game/animation';
import type { TextureSet } from '../../../src/game/character/manifest';
import { shapeBody, shapeById, SHAPES } from '../../../src/game/character/shapes';
import type { SkinnedRecord } from '../files';
import type { NamedMesh } from '../skinGlb';
import { triangleCount } from '../skinMesh';
import { writeWebp } from '../texturesBake';
import type { Images } from '../troll/bake';
import { restand, standOf } from '../troll/stand';
import { bearHead } from './bearCoat';
import { beastBody } from './body';
import { beastSet } from './make';

const FOLDER = 'apps/nornir/tools/characters/beasts';

/** The one set all shapes are painted on: the common body, and a cell for each head (`make.ts`). */
export const BEAST_TEXTURE: TextureSet = {
  id: 'beast',
  mask: 'textures/beast.mask.webp',
  surface: 'textures/beast.surface.webp',
  // The brown bear's; a figure in a shape brings the four colors of its own coat (`shapes.ts`).
  colors: { primary: '#5b3a22', secondary: '#9a6f45', metal: '#4a3f33', accent: '#211a18' },
  source: { pack: 'nornir', file: `${FOLDER}/hide.ts` },
};

/** The frame every shape is made on; its skeleton is common to them. */
export const BEAST_FRAME = SHAPES[0].frame;

const FILES: Record<string, string> = { body: 'body.ts', head: 'bear.ts' };

export interface Beasts {
  images: Images;
  meshes: NamedMesh[];
  records: SkinnedRecord[];
}

/** The bear on its frame's rig. */
export async function makeBeasts(
  rig: Rig,
  o: { paint?: boolean; log?: (line: string) => void } = {},
): Promise<Beasts> {
  const shape = shapeById('bear')!;
  const stand = standOf(rig, shapeBody(shape));
  const body = beastBody(stand);
  const { parts, images } = await beastSet(stand, body, bearHead(stand, body), o);
  const { frame } = shape;
  const meshes = parts.map((p) => ({
    id: `${p.part}.${frame}`,
    levels: p.levels.map((m) => {
      const stood = restand(m, stand, null);
      return /coat|ruff/.test(p.part) ? { ...stood, position: rounded(stood.position) } : stood;
    }),
  }));
  const records = parts.map((p, i): SkinnedRecord => ({
    id: `${p.part}.${frame}`,
    frame,
    kind: 'extra',
    part: p.part,
    texture: BEAST_TEXTURE.id,
    build: false,
    triangles: meshes[i].levels.map(triangleCount),
    doubleSided: false,
    source: { pack: 'nornir', file: `${FOLDER}/${FILES[p.part.split('.')[1]] ?? 'bearCoat.ts'}` },
  }));
  return { images, meshes, records };
}

/** Hair needs no tenth of a millimeter: a quarter of the coat's bytes. */
const FINE = 1 / 1024;
const rounded = (p: Float32Array) => p.map((v) => Math.round(v / FINE) * FINE);

/** Writes the set's two images under a folder; gives their bytes. */
export async function writeBeastImages(images: Images, folder: string): Promise<number> {
  return (
    (await writeWebp(withAlpha(images), join(folder, BEAST_TEXTURE.mask), 'painted')) +
    (await writeWebp(images.surface, join(folder, BEAST_TEXTURE.surface), 'relief'))
  );
}

/** The mask with its alpha as a fourth channel. */
function withAlpha({ mask, alpha }: Images): Uint8Array {
  if (!alpha) return mask;
  return Uint8Array.from({ length: alpha.length * 4 }, (_, i) =>
    i % 4 === 3 ? alpha[i >> 2] : mask[(i >> 2) * 3 + (i % 4)],
  );
}
