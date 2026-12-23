/**
 * The characters' two texture arrays (P-051): a layer for each texture set, so that one material
 * draws every character. `mask` says how light a texel is and which dye it takes, `surface` holds
 * the normal and the occlusion (`character/manifest.ts`).
 *
 * The painting is in the mask and the relief is soft, so the surface is stored at half its size.
 * A touch screen takes half the mask as well: 28 MB on the GPU for the ten sets instead of 70.
 */
import {
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
} from 'three/webgpu';
import type { TexturePixels, TextureSizes } from './load';

export const TEXTURE_SIZES: Readonly<Record<'full' | 'touch', TextureSizes>> = {
  full: { mask: 1024, surface: 512 },
  touch: { mask: 512, surface: 512 },
};

export interface CharacterTextures {
  readonly mask: DataArrayTexture;
  readonly surface: DataArrayTexture;
  /** On the GPU, mipmaps included. */
  readonly bytes: number;
  dispose(): void;
}

export function characterTextures(pixels: TexturePixels): CharacterTextures {
  const make = (name: 'mask' | 'surface') => {
    const size = pixels.sizes[name];
    const t = new DataArrayTexture(pixels[name], size, size, pixels.layers);
    t.name = `characters ${name}`;
    t.colorSpace = NoColorSpace;
    t.magFilter = LinearFilter;
    t.minFilter = LinearMipmapLinearFilter;
    t.wrapS = t.wrapT = RepeatWrapping;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  };
  const [mask, surface] = [make('mask'), make('surface')];
  return {
    mask,
    surface,
    bytes: Math.round(((pixels.mask.length + pixels.surface.length) * 4) / 3),
    dispose() {
      mask.dispose();
      surface.dispose();
    },
  };
}
