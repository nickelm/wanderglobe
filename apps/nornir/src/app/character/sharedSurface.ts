/** One surface for all the characters of a page: one material, one table of dyes, one set of textures. */
import type { CharacterAssets } from './assets';
import type { CharacterSurface } from './material';

/** Hands out a host's one surface for its characters. */
export type SurfaceSource = (assets: CharacterAssets) => CharacterSurface;

/**
 * One surface for every character a scene draws, made when the first of them asks. Whoever has
 * it cannot give it back (`dispose` does nothing): it is the page's, and lasts as long.
 */
export function sharedSurface(
  make: (assets: CharacterAssets) => CharacterSurface,
): SurfaceSource & { readonly made: CharacterSurface | null } {
  let own: CharacterSurface | null = null;
  let lent: CharacterSurface | null = null;
  const source = (assets: CharacterAssets): CharacterSurface => {
    own ??= make(assets);
    const { material, dyes, textures } = own;
    return (lent ??= { material, dyes, textures, dispose() {} });
  };
  return Object.defineProperty(source, 'made', { get: () => own }) as SurfaceSource & {
    readonly made: CharacterSurface | null;
  };
}
