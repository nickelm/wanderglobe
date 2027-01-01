/**
 * The settlement kits' files (P-065): packed geometry in the package's `assets/kits/`
 * (`kitPacked.ts`), made by our own scripts (`tools/settlementKit/`). A kit is one file, and one
 * more for each people whose parts nobody else builds with (`<kit>.<people>`, WP-2.305): a
 * settlement names the files it needs (`packFiles`, world/settlements/grown/packs.ts). Each loads
 * by `new URL(…, import.meta.url)` from this module, as the label fonts do
 * (render/map/labels/fontFiles.ts): Vite turns it into an asset URL, Node reads it as a file
 * (`readFileSync(kitUrl(name))`), and a host's asset base goes before both. A worker may call
 * `loadKit` as the page does.
 */
import { assetUrl } from '../../../core/assets';
import type { Kit } from './kitGlb';
import { inflate, parsePacked } from './kitPacked';

/** The URL of a kit file, or null for one the package does not have. */
export function kitUrl(name: string): URL | null {
  // Each file is named whole, so that a bundler finds it.
  if (name === 'medieval-north')
    return (
      assetUrl('assets/kits/medieval-north.kit') ??
      new URL('../../../../assets/kits/medieval-north.kit', import.meta.url)
    );
  if (name === 'medieval-north.english')
    return (
      assetUrl('assets/kits/medieval-north.english.kit') ??
      new URL('../../../../assets/kits/medieval-north.english.kit', import.meta.url)
    );
  if (name === 'medieval-north.norse')
    return (
      assetUrl('assets/kits/medieval-north.norse.kit') ??
      new URL('../../../../assets/kits/medieval-north.norse.kit', import.meta.url)
    );
  if (name === 'medieval-north.celtic')
    return (
      assetUrl('assets/kits/medieval-north.celtic.kit') ??
      new URL('../../../../assets/kits/medieval-north.celtic.kit', import.meta.url)
    );
  if (name === 'earthen-courts')
    return (
      assetUrl('assets/kits/earthen-courts.kit') ??
      new URL('../../../../assets/kits/earthen-courts.kit', import.meta.url)
    );
  if (name === 'raised-timber')
    return (
      assetUrl('assets/kits/raised-timber.kit') ??
      new URL('../../../../assets/kits/raised-timber.kit', import.meta.url)
    );
  return null;
}

/** The files under way: who asks for one meanwhile waits for the same. */
const loading = new Map<string, Promise<Kit | null>>();

/**
 * A kit file's parts by its name. Nothing is kept here once it has come: the caller's is the only
 * copy. Resolves to null, with a warning, where the file does not exist, cannot be fetched or
 * cannot be read: the settlements then keep their boxes.
 */
export function loadKit(name: string): Promise<Kit | null> {
  let p = loading.get(name);
  if (!p) {
    p = fetchKit(name).finally(() => loading.delete(name));
    loading.set(name, p);
  }
  return p;
}

async function fetchKit(name: string): Promise<Kit | null> {
  const url = kitUrl(name);
  if (!url) return null;
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
    return parsePacked(await inflate(new Uint8Array(await r.arrayBuffer())));
  } catch (e) {
    console.warn(`The settlement kit ${name} did not load; settlements keep their boxes.`, e);
    return null;
  }
}
