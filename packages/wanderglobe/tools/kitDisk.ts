/** The settlement kits from the disk, for the tools and the tests, which fetch nothing (WP-2.305). */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { kitUrl } from '../src/render/common/kit/kitFiles';
import type { Kit, KitPart } from '../src/render/common/kit/kitGlb';
import { parsePacked } from '../src/render/common/kit/kitPacked';
import type { KitManifest } from '../src/world/settlements/grown/kitManifest';
import { PACKS } from '../src/world/settlements/grown/packs';

/** One kit file's bytes, or null for one that is not there. */
export function kitBytes(name: string): Buffer | null {
  const url = kitUrl(name);
  return url && existsSync(fileURLToPath(url)) ? readFileSync(fileURLToPath(url)) : null;
}

/** One kit file's parts: what `GrownLayer.readKit` is given here. */
export function readKitFile(name: string): Map<string, KitPart> | null {
  const b = kitBytes(name);
  return b && parsePacked(gunzipSync(b));
}

/** A whole kit, by its own name or a pack's, with its manifest; null without one. */
export function readKit(pack: string): { kit: Kit; manifest: KitManifest } | null {
  const id = PACKS[pack]?.kit ?? pack;
  const json = join(import.meta.dirname, `../src/data/settlements/${id}.kit.json`);
  if (!kitUrl(id) || !existsSync(json)) return null;
  const manifest = JSON.parse(readFileSync(json, 'utf8')) as KitManifest;
  const files = Object.keys(manifest.files).map(readKitFile);
  if (files.some((f) => !f)) return null;
  return { kit: new Map(files.flatMap((f) => [...f!])), manifest };
}
