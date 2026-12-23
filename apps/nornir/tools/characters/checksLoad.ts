/**
 * The committed character files in process (P-051), in the worker's place: for the checks and the
 * tests, without a GPU and without the pictures, unless a tool says how to decode them.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { assembleAssets, everyClip } from '../../src/app/character/assets';
import type { CharacterAssets } from '../../src/app/character/assets';
import { DyeTable } from '../../src/app/character/dyes';
import type { Fetches } from '../../src/app/character/fetches';
import type { MeshLibrary } from '../../src/app/character/library';
import type { CharacterSurface } from '../../src/app/character/material';
import { CharacterStore, readManifest } from '../../src/app/character/store';
import type { Reader, TextureSizes } from '../../src/app/character/store';
import { CharacterTextures } from '../../src/app/character/textures';
import { CLIP_ROLES } from '../../src/game/animation';
import type { AnimClip, ClipSet } from '../../src/game/animation';

export const CHARACTER_FILES = join(import.meta.dirname, '../../assets/characters');

/** Reads from the repository; the pictures are only counted. */
export const plainReader: Reader = {
  async read(path) {
    return Uint8Array.from(await readFile(join(CHARACTER_FILES, path))).buffer;
  },
  decode: (_file, size) => Promise.resolve(new Uint8Array(size * size * 4)),
};

export interface OpenAssets {
  assets: CharacterAssets;
  store: CharacterStore;
  library: MeshLibrary;
  files: Fetches;
}

/** The assets as a page has them at first: the manifest alone. */
export async function openForChecks(
  reader: Reader = plainReader,
  sizes: TextureSizes = { mask: 4, surface: 4 },
  o: Partial<Parameters<typeof assembleAssets>[2]> = {},
): Promise<OpenAssets> {
  const manifest = await readManifest(reader);
  const store = new CharacterStore(manifest, reader, sizes);
  return { store, library: store.library, ...assembleAssets(manifest, store, { sizes, ...o }) };
}

/** The assets with every mesh and every clip there. */
export async function loadForChecks(reader?: Reader, sizes?: TextureSizes): Promise<OpenAssets> {
  const open = await openForChecks(reader, sizes);
  const { assets, files } = open;
  const meshes = new Set([...assets.manifest.skinned, ...assets.manifest.rigid].map((m) => m.file));
  await Promise.all([everyClip(assets), ...[...meshes].map((f) => files.want(f))]);
  return open;
}

/** What a figure is made on where nothing is drawn. */
export function bareSurface(assets: CharacterAssets): CharacterSurface {
  return {
    material: new MeshBasicNodeMaterial(),
    dyes: new DyeTable(),
    textures: new CharacterTextures(assets, null),
    dispose() {},
  };
}

/** Every clip that a role plays, once, with up to `most` times spread over it. */
export function usedClips(
  set: ClipSet,
  most: number,
  every = 0.3,
): { clip: AnimClip; times: number[] }[] {
  const clips = [...new Set(CLIP_ROLES.flatMap(({ role }) => set.get(role) ?? []))];
  const once = clips.filter((c, i) => clips.findIndex((d) => d.name === c.name) === i);
  return once.map((clip) => {
    const n = Math.min(most, Math.max(1, Math.ceil(clip.duration / every)));
    return { clip, times: Array.from({ length: n }, (_, i) => ((i + 0.5) * clip.duration) / n) };
  });
}
