/**
 * The characters' assets on the page (P-051): a small manifest that says what there is, and the
 * files behind it, each fetched when a character first wears, holds or plays what is in it, and
 * then shared by all. A worker reads and decodes, so neither the page's start nor a frame waits.
 *
 * A file that does not come is a piece less, not a failure: whoever asks is told, and may wait for
 * it (`fetches.ts`). Without the manifest there are no characters; the next call tries again.
 */
import { ClipSet, createRig } from '../../game/animation';
import type { AnimClip, ClipRole, Rig } from '../../game/animation';
import { STANDARD_PARTS } from '../../game/character/appearance';
import type { AvailableParts, BodyMeasures } from '../../game/character/appearance';
import { FACE_SHAPES } from '../../game/character/face';
import type { CharacterManifest, SocketFrame } from '../../game/character/manifest';
import { BODY_FRAMES, peopleById } from '../../game/character/peoples';
import type { BodyFrame } from '../../game/character/peoples';
import { partCatalog } from '../../game/items';
import type { PartCatalog } from '../../game/items';
import { bodyFor } from './carriage';
import { clipRecords } from './clipFile';
import { Fetches } from './fetches';
import { measureBody, textureKey, Wardrobe } from './plan';
import type { BuiltCharacter, MeshPlan } from './plan';
import { MESH_LIMIT } from './store';
import type { AssetReport, SetPixels, Store, TextureSizes } from './store';
import { TEXTURE_SIZES } from './textures';
import { WorkerLink } from './workerLink';

/** The folder under the site's base (Vite's `publicDir` is `apps/nornir/assets`). */
export const CHARACTER_PATH = 'characters/';

/** What the bodies of one frame share. */
export interface CharacterFrame {
  readonly rig: Rig;
  /** Grows as the clips come. */
  readonly clips: ClipSet;
  /** The same for the peoples and the foes that have clips of their own, by `peopleClips`' keys. */
  readonly own: Readonly<Record<string, ClipSet>>;
  /** Every clip that is there, those that fill no role as well (the gallery). */
  readonly library: readonly AnimClip[];
  /** The base body's heights, for `toBoneProportions`. */
  readonly measures: BodyMeasures;
  readonly sockets: Readonly<Record<string, SocketFrame>>;
}

export interface CharacterAssets {
  readonly manifest: CharacterManifest;
  readonly catalog: PartCatalog;
  /** The parts the creator may offer (`clampAppearance`, `randomAppearance`). */
  readonly available: AvailableParts;
  readonly frames: Readonly<Record<BodyFrame, CharacterFrame>>;
  readonly wardrobe: Wardrobe;
  readonly report: Readonly<AssetReport>;
  /** The texture arrays' sizes. */
  readonly sizes: TextureSizes;
  /** Whether as little as possible is fetched ahead: a touch screen, or a link that is counted. */
  readonly sparing: boolean;
  /** The files: a mesh file by its name, a texture set by `textureKey`, clips by `clipKeys`. */
  readonly files: Pick<Fetches, 'want' | 'has' | 'lacks' | 'whenHere'>;
  /** The keys of the files that hold the clips of some roles, for a people, or a foe, of one frame. */
  clipKeys(frame: BodyFrame, roles: readonly ClipRole[], people?: string): string[];
  /** A texture set's texels, for a renderer to take over (`textures.ts`). */
  pixels(set: string): Promise<SetPixels>;
  /** Puts a character's meshes together, off the main thread. */
  build(plan: MeshPlan): Promise<BuiltCharacter>;
}

/**
 * What every character on its feet plays: it is not shown before these are there. Both lie in
 * `clips/base`, but for a foe that stands in its own way and falls in everyone's.
 */
export const BASE_ROLES: readonly ClipRole[] = ['locomotion.idle', 'death'];

export interface LoadOptions {
  /** The URL of the characters' folder, with its slash at the end. */
  base?: string;
  /** The texture arrays' sizes; by the screen's kind where left out. */
  sizes?: TextureSizes;
}

let pending: Promise<CharacterAssets> | null = null;

/** The assets, opened on the first call; every later one gets the same. */
export function loadCharacterAssets(options: LoadOptions = {}): Promise<CharacterAssets> {
  pending ??= load(options).catch((e: unknown) => {
    pending = null;
    throw e;
  });
  return pending;
}

async function load(options: LoadOptions): Promise<CharacterAssets> {
  const base =
    options.base ?? new URL(import.meta.env.BASE_URL + CHARACTER_PATH, document.baseURI).href;
  const kind = matchMedia('(pointer: coarse)').matches ? 'touch' : 'full';
  // `?surface=512` in the page's URL takes the surfaces at half size, to compare the two.
  const half = new URLSearchParams(location.search).get('surface') === '512';
  const sizes = options.sizes ?? { ...TEXTURE_SIZES[kind], ...(half ? { surface: 512 } : {}) };
  const { connection } = navigator as { connection?: { saveData?: boolean } };
  const link = new WorkerLink(
    () => new Worker(new URL('./character.worker.ts', import.meta.url), { type: 'module' }),
    { base, sizes, meshLimit: MESH_LIMIT[kind] },
  );
  try {
    const manifest = await link.start();
    const store: Store = {
      report: link.report,
      mesh: async (file, ahead) => void (await link.ask('mesh', { file, ahead })),
      clips: (file, frame, ahead) => link.ask('clips', { file, frame, ahead }),
      images: async (set, ahead) => void (await link.ask('images', { set, ahead })),
      pixels: (set) => link.ask('pixels', { set }),
      build: (plan) => link.ask('build', { plan }),
    };
    const { assets, files } = assembleAssets(manifest, store, {
      sizes,
      sparing: kind === 'touch' || connection?.saveData === true,
    });
    addEventListener('online', () => files.retry());
    return assets;
  } catch (e) {
    link.close();
    throw e;
  }
}

/** The assets over a store: the page's worker, or one in process for a tool or a test. */
export function assembleAssets(
  manifest: CharacterManifest,
  store: Store,
  o: { sizes: TextureSizes; sparing?: boolean; fetches?: (get: Get) => Fetches },
): { assets: CharacterAssets; files: Fetches } {
  const catalog = partCatalog(manifest.parts);
  const tables = Object.fromEntries(
    Object.entries(manifest.peopleClips).map(([id, p]) => [
      id,
      { ...manifest.clipTable, ...p.table },
    ]),
  );
  const frames = {} as Record<BodyFrame, CharacterFrame & { library: AnimClip[] }>;
  for (const f of BODY_FRAMES) {
    const rig = createRig(manifest.rigs[f]);
    const measures = measureBody(rig, manifest.bodies[f].crown);
    const own: Record<string, ClipSet> = {};
    for (const [id, table] of Object.entries(tables)) {
      const p = peopleById(id);
      // A foe's are made on the library's body, as everyone's are.
      if (!p) own[id] = new ClipSet(rig, [], table);
      else if (p.frames.includes(f))
        own[id] = new ClipSet(rig, [], table, bodyFor(rig, p, measures));
    }
    frames[f] = {
      rig,
      clips: new ClipSet(rig, [], manifest.clipTable),
      own,
      library: [],
      measures,
      sockets: manifest.sockets[f],
    };
  }
  const sets = new Map(manifest.textures.map((t) => [textureKey(t.id), t.id]));
  const get: Get = async (key, ahead) => {
    const set = sets.get(key);
    if (set !== undefined) return store.images(set, ahead);
    const [file, frame] = key.split('/') as [string, BodyFrame | undefined];
    if (!frame) return store.mesh(file, ahead);
    const clips = await store.clips(file, frame, ahead);
    frames[frame].library.push(...clips);
    frames[frame].clips.add(clips);
    for (const set of Object.values(frames[frame].own)) set.add(clips);
  };
  const files = o.fetches?.(get) ?? new Fetches(get);
  const clipFile = new Map(clipRecords(manifest).map((c) => [c.name, c.file]));
  const ids = (kind: string) => [
    ...new Set(manifest.skinned.filter((m) => m.kind === kind).map((m) => m.part)),
  ];
  const assets: CharacterAssets = {
    manifest,
    catalog,
    available: {
      bodies: STANDARD_PARTS.bodies,
      hair: ids('hair'),
      facialHair: ids('facialHair'),
      faces: FACE_SHAPES.map((f) => f.id),
    },
    frames,
    wardrobe: new Wardrobe(manifest, catalog),
    report: store.report,
    sizes: o.sizes,
    sparing: o.sparing ?? false,
    files,
    clipKeys(frame, roles, people) {
      const keys = new Set<string>();
      const table = (people !== undefined && tables[people]) || manifest.clipTable;
      for (const role of roles) {
        const m = table[role];
        const file = m && clipFile.get(typeof m === 'string' ? m : m.clip);
        if (file) keys.add(clipKey(file, frame));
      }
      return [...keys];
    },
    pixels: (set) => store.pixels(set),
    build: (plan) => store.build(plan),
  };
  return { assets, files };
}

type Get = ConstructorParameters<typeof Fetches>[0];

/** What a file of clips goes by, laid on one frame's rig. */
export const clipKey = (file: string, frame: BodyFrame): string => `${file}/${frame}`;

/** Fetches every clip there is on some frames, for whoever shows them all. */
export async function everyClip(
  assets: CharacterAssets,
  frames: readonly BodyFrame[] = BODY_FRAMES,
): Promise<void> {
  const { clips, peopleClips } = assets.manifest;
  const keys = frames.flatMap((f) => {
    const own = Object.keys(assets.frames[f].own).flatMap((p) => peopleClips[p].clips);
    return [...new Set([...clips, ...own].map((c) => c.file))].map((n) => clipKey(n, f));
  });
  const there = await Promise.all(keys.map((k) => assets.files.want(k)));
  const lost = keys.filter((_, i) => !there[i]);
  if (lost.length) throw new Error(`The clips ${lost.join(', ')} did not load`);
}
