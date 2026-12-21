/**
 * The label fonts' files (visual-style Part II, Labels; WP-2.137, D-790): EB Garamond italic
 * for water, Fira Sans for landforms and settlements, in the package's `assets/fonts/` under
 * the SIL Open Font License (`assets/fonts/OFL.txt`). Each loads by `new URL(…,
 * import.meta.url)` from this module, which Vite turns into an asset URL in the app's build and
 * which Node reads as a file (`readFileSync(labelFontUrls().sans)`), or from under the asset
 * base when the host set one (`setAssetBase`, core/assets.ts).
 */
import { assetUrl } from '../../../core/assets';
import type { FontId } from './fontAtlas';

/** The file of each label font in `assets/fonts/`. */
export const LABEL_FONT_FILES: Readonly<Record<FontId, string>> = {
  serifItalic: 'eb-garamond-latin-500-italic.woff',
  sans: 'fira-sans-latin-500-normal.woff',
  sansBold: 'fira-sans-latin-600-normal.woff',
};

/** The URL of each label font: under the asset base when one is set, else in the package. */
export function labelFontUrls(): Record<FontId, URL> {
  const at = (id: FontId) => assetUrl(`assets/fonts/${LABEL_FONT_FILES[id]}`);
  return {
    serifItalic:
      at('serifItalic') ??
      new URL('../../../../assets/fonts/eb-garamond-latin-500-italic.woff', import.meta.url),
    sans:
      at('sans') ??
      new URL('../../../../assets/fonts/fira-sans-latin-500-normal.woff', import.meta.url),
    sansBold:
      at('sansBold') ??
      new URL('../../../../assets/fonts/fira-sans-latin-600-normal.woff', import.meta.url),
  };
}
