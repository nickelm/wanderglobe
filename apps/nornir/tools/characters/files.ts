/**
 * Where the import's files lie, and how they are split up (P-051): so small that a page fetches
 * what its characters wear, hold and do, and no more.
 *
 * The steps leave plain files in `tools/out/characters/files/`. The last one (`manifestWrite.ts`)
 * puts them into `assets/characters/`: a GLB gzipped, because a static host packs no GLB on its
 * way, and every file with a share of its content's digest in its name. A browser may keep such a
 * file for good; a changed one has another name. Only `manifest.json` keeps its own.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { ClipRole, ClipTable } from '../../src/game/animation';
import { peopleById } from '../../src/game/character/peoples';
import type { CharacterManifest, RigidMesh, SkinnedMesh } from '../../src/game/character/manifest';

export const ASSETS = join(import.meta.dirname, '../../assets/characters');
export const OUT = join(import.meta.dirname, '../out/characters');
export const WORK = join(OUT, 'files');

/** What a step knows of a mesh: its file is named when all of them are there. */
export type SkinnedRecord = Omit<SkinnedMesh, 'file'>;
export type RigidRecord = Omit<RigidMesh, 'file'>;

// ---- Which file holds what

/**
 * The file of a skinned mesh: the bare body with its eyes and brows, a people's own body with all
 * that grows on it, and every head of hair, beard and garment for itself.
 */
export function skinFile({ part, kind, frame }: Pick<SkinnedMesh, 'part' | 'kind' | 'frame'>) {
  if (kind === 'body' || kind === 'eyes' || kind === 'brows') return `body.${frame}`;
  return `${kind === 'extra' ? part.split('.')[0] : part}.${frame}`;
}

/** The file of a rigid mesh: its family, the first word of its id. */
export const rigidFile = ({ id }: Pick<RigidMesh, 'id'>): string => `rigid.${id.split('.')[0]}`;

/** The file of what no role plays: only the gallery shows it. */
const SPARE = 'clips.spare';

/**
 * The file of each clip: what any character on foot may need at once, each kind of weapon with
 * what its bearer casts, the spells of an empty hand and of a blade, what is done outside a fight,
 * the emotes, and a foe's frenzy. Those of a weapon in each hand lie by themselves, `clips.dual`.
 * A people's own clips lie apart, in the same groups: `clips.troll.staff`. A foe's own lie in one
 * file, `clips.draug`: whoever meets it needs them all, and nobody else any.
 */
export function clipFiles(
  names: readonly string[],
  table: ClipTable,
  people?: string,
): Map<string, string> {
  const out = new Map(names.map((n) => [n, SPARE]));
  const of = people === undefined ? '' : `${people}.`;
  const foe = people !== undefined && !peopleById(people);
  for (const [role, entry] of Object.entries(table) as [ClipRole, string | { clip: string }][]) {
    const clip = typeof entry === 'string' ? entry : entry.clip;
    // Of two roles the first in the table has it: getting up is of the base, lying down after it.
    if (out.get(clip) === SPARE)
      out.set(clip, foe ? `clips.${people}` : `clips.${of}${groupOf(role)}`);
  }
  return out;
}

function groupOf(role: ClipRole): string {
  const [what, which] = role.split('.');
  switch (what) {
    case 'ready':
    case 'block':
    case 'attack':
    case 'draw':
    case 'sheathe':
      if (which === 'unarmed') return 'base';
      return which === 'shield' || which === 'focus' ? 'oneHanded' : which;
    case 'cast':
      return which === 'staff' || which === 'bow' || which === 'dual' ? which : 'cast';
    case 'life':
    case 'sit':
    case 'ground':
    case 'lying':
      return 'life';
    case 'emote':
      return 'emotes';
    case 'frenzy':
      return 'frenzy';
    default:
      return 'base';
  }
}

// ---- The steps' files

/** Empties a folder of the steps' files, for the step that fills it. */
export function emptyWork(folder: string): void {
  rmSync(join(WORK, folder), { recursive: true, force: true });
}

/** The path of a step's file, its folder made. */
export function workFile(name: string): string {
  const path = join(WORK, name);
  mkdirSync(dirname(path), { recursive: true });
  return path;
}

// ---- The committed files

/** Puts the steps' files into the assets folder and takes out what is no longer named. */
export class Shelf {
  private readonly kept = new Set<string>();

  /** `name` under the steps' folder; the path under the assets folder comes back. */
  put(name: string): string {
    const data = readFileSync(join(WORK, name));
    const [, stem, end] = /^(.*)(\.\w+)$/.exec(name)!;
    const glb = end === '.glb';
    const path = `${stem}.${digestOf(data)}${glb ? '.glbz' : end}`;
    mkdirSync(dirname(join(ASSETS, path)), { recursive: true });
    writeFileSync(join(ASSETS, path), glb ? pack(data) : data);
    this.kept.add(path);
    return path;
  }

  /** Removes every other file but the manifest. */
  finish(): void {
    const all = readdirSync(ASSETS, { recursive: true, withFileTypes: true });
    for (const f of all) {
      if (!f.isFile()) continue;
      const path = relative(ASSETS, join(f.parentPath, f.name)).replaceAll('\\', '/');
      if (path !== 'manifest.json' && !this.kept.has(path)) rmSync(join(ASSETS, path));
    }
    for (const f of all)
      if (f.isDirectory() && readdirSync(join(f.parentPath, f.name)).length === 0)
        rmdirSync(join(f.parentPath, f.name));
  }
}

/** The share of a file's digest that its name carries: of a GLB as it is before it is packed. */
export const digestOf = (data: Uint8Array): string =>
  createHash('sha256').update(data).digest('hex').slice(0, 10);

/** A GLB gzipped, as a `.glbz` holds it. */
export function pack(data: Uint8Array): Buffer {
  const out = gzipSync(data, { level: 9 });
  // The byte that names the system it was packed on: the same bytes on all of them.
  out[9] = 255;
  return out;
}

/** A file of ours as it was before it was packed. */
export function readPacked(path: string): Uint8Array {
  const data = readFileSync(path);
  return Uint8Array.from(data[0] === 0x1f && data[1] === 0x8b ? gunzipSync(data) : data);
}

export const readManifest = (): CharacterManifest =>
  JSON.parse(readFileSync(join(ASSETS, 'manifest.json'), 'utf8')) as CharacterManifest;

/** The path of one of the manifest's files on this machine. */
export const assetFile = (m: CharacterManifest, file: string): string => {
  const path = m.files[file];
  if (path === undefined) throw new Error(`The manifest has no file ${file}`);
  return join(ASSETS, path);
};
