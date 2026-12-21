/**
 * The label fonts fetched in the browser from the package's `assets/fonts/` (fontFiles.ts);
 * Node reads the same files by `labelFontUrls()`.
 */
import type { FontId } from './fontAtlas';
import { labelFontUrls } from './fontFiles';
export { LABEL_FONT_FILES, labelFontUrls } from './fontFiles';

/** Fetches the three label fonts in the browser. */
export async function fetchLabelFonts(): Promise<Record<FontId, ArrayBuffer>> {
  const get = async (url: URL) => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`label font ${url.href}: ${r.status} ${r.statusText}`);
    return r.arrayBuffer();
  };
  const urls = labelFontUrls();
  const [serifItalic, sans, sansBold] = await Promise.all([
    get(urls.serifItalic),
    get(urls.sans),
    get(urls.sansBold),
  ]);
  return { serifItalic, sans, sansBold };
}
