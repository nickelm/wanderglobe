/** The committed character files as the checks take them (P-051): without their pictures. */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { assembleAssets } from '../../src/app/character/assets';
import type { CharacterAssets } from '../../src/app/character/assets';
import type { MeshLibrary } from '../../src/app/character/library';
import { loadFiles } from '../../src/app/character/load';
import { buildCharacter } from '../../src/app/character/merge';
import { CLIP_ROLES } from '../../src/game/animation';
import type { AnimClip, ClipSet } from '../../src/game/animation';

export const CHARACTER_FILES = join(import.meta.dirname, '../../assets/characters');

export async function loadForChecks(): Promise<{ assets: CharacterAssets; library: MeshLibrary }> {
  const { loaded, library } = await loadFiles(
    {
      async read(path) {
        return Uint8Array.from(await readFile(join(CHARACTER_FILES, path))).buffer;
      },
      decode: (_file, size) => Promise.resolve(new Uint8Array(size * size * 4)),
    },
    { mask: 4, surface: 4 },
  );
  const assets = assembleAssets(loaded, 0, (plan) =>
    Promise.resolve(buildCharacter(plan, library)),
  );
  return { assets, library };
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
