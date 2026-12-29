/**
 * The settlement kits' files (P-065): one GLB per style pack in the package's `assets/kits/`,
 * made by our own scripts (`tools/settlementKit/`). Each loads by `new URL(…, import.meta.url)`
 * from this module, as the label fonts do (render/map/labels/fontFiles.ts): Vite turns it into an
 * asset URL, Node reads it as a file (`readFileSync(kitUrl(id))`), and a host's asset base goes
 * before both. A worker may call `loadKit` as the page does.
 */
import { assetUrl } from '../../../core/assets';
import { parseKit } from './kitGlb';
import type { Kit } from './kitGlb';

/** The kits the package ships. */
export const KIT_IDS = ['medieval-north', 'earthen-courts', 'raised-timber'] as const;

/** The URL of a kit's GLB, or null for a kit the package does not have. */
export function kitUrl(id: string): URL | null {
  // Each file is named whole, so that a bundler finds it.
  if (id === 'medieval-north')
    return (
      assetUrl('assets/kits/medieval-north.glb') ??
      new URL('../../../../assets/kits/medieval-north.glb', import.meta.url)
    );
  if (id === 'earthen-courts')
    return (
      assetUrl('assets/kits/earthen-courts.glb') ??
      new URL('../../../../assets/kits/earthen-courts.glb', import.meta.url)
    );
  if (id === 'raised-timber')
    return (
      assetUrl('assets/kits/raised-timber.glb') ??
      new URL('../../../../assets/kits/raised-timber.glb', import.meta.url)
    );
  return null;
}

const loading = new Map<string, Promise<Kit | null>>();

/**
 * A kit by id, fetched and read once. Resolves to null, with one warning, where the kit does not
 * exist, cannot be fetched or cannot be read: the settlements then keep their boxes.
 */
export function loadKit(id: string): Promise<Kit | null> {
  let p = loading.get(id);
  if (!p) loading.set(id, (p = fetchKit(id)));
  return p;
}

async function fetchKit(id: string): Promise<Kit | null> {
  const url = kitUrl(id);
  if (!url) return null;
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
    return parseKit(await r.arrayBuffer());
  } catch (e) {
    console.warn(`The settlement kit ${id} did not load; settlements keep their boxes.`, e);
    return null;
  }
}
