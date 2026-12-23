/**
 * The characters' assets on the page (P-051): fetched once, when first asked for, and decoded in
 * a worker, so that neither the page's start nor a frame waits for them. A failure is reported to
 * whoever asked; the page goes on without characters, and the next call tries again.
 */
import { ClipSet, createRig } from '../../game/animation';
import type { AnimClip, Rig } from '../../game/animation';
import { STANDARD_PARTS } from '../../game/character/appearance';
import type { AvailableParts, BodyMeasures } from '../../game/character/appearance';
import { FACE_SHAPES } from '../../game/character/face';
import type { CharacterManifest, SocketFrame } from '../../game/character/manifest';
import { BODY_FRAMES } from '../../game/character/peoples';
import type { BodyFrame } from '../../game/character/peoples';
import { partCatalog } from '../../game/items';
import type { PartCatalog } from '../../game/items';
import type { WorkerReply, WorkerRequest } from './character.worker';
import type { LoadedFiles, TextureSizes } from './load';
import { measureBody, Wardrobe } from './plan';
import type { BuiltCharacter, MeshPlan } from './plan';
import { characterTextures, TEXTURE_SIZES } from './textures';
import type { CharacterTextures } from './textures';

/** The folder under the site's base (Vite's `publicDir` is `apps/nornir/assets`). */
export const CHARACTER_PATH = 'characters/';

/** What the bodies of one frame share. */
export interface CharacterFrame {
  readonly rig: Rig;
  readonly clips: ClipSet;
  /** Every clip of the library, those that fill no role as well (the gallery). */
  readonly library: readonly AnimClip[];
  /** The base body's heights, for `toBoneProportions`. */
  readonly measures: BodyMeasures;
  readonly sockets: Readonly<Record<string, SocketFrame>>;
}

/** What loading cost. */
export interface AssetReport {
  /** Bytes fetched. */
  bytes: number;
  /** From the call to the end (ms), and the worker's shares of it. */
  totalMs: number;
  decodeMs: number;
  clipMs: number;
  textureMs: number;
  /** Bytes held: the meshes in the worker, the clips on the page, the textures on the GPU. */
  meshBytes: number;
  clipBytes: number;
  textureBytes: number;
}

export interface CharacterAssets {
  readonly manifest: CharacterManifest;
  readonly catalog: PartCatalog;
  /** The parts the creator may offer (`clampAppearance`, `randomAppearance`). */
  readonly available: AvailableParts;
  readonly frames: Readonly<Record<BodyFrame, CharacterFrame>>;
  readonly wardrobe: Wardrobe;
  readonly textures: CharacterTextures;
  readonly report: Readonly<AssetReport>;
  /** Puts a character's meshes together, off the main thread. */
  build(plan: MeshPlan): Promise<BuiltCharacter>;
}

export interface LoadOptions {
  /** The URL of the characters' folder, with its slash at the end. */
  base?: string;
  /** The texture arrays' sizes; by the screen's kind where left out. */
  sizes?: TextureSizes;
}

let pending: Promise<CharacterAssets> | null = null;

/** The assets, loaded on the first call; every later one gets the same. */
export function loadCharacterAssets(options: LoadOptions = {}): Promise<CharacterAssets> {
  pending ??= load(options).catch((e: unknown) => {
    pending = null;
    throw e;
  });
  return pending;
}

async function load(options: LoadOptions): Promise<CharacterAssets> {
  const t0 = performance.now();
  const worker = new Worker(new URL('./character.worker.ts', import.meta.url), { type: 'module' });
  const waiting = new Map<
    number,
    { resolve: (r: WorkerReply) => void; reject: (e: Error) => void }
  >();
  const failAll = (e: Error) => {
    for (const w of waiting.values()) w.reject(e);
    waiting.clear();
  };
  worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
    const w = waiting.get(data.id);
    waiting.delete(data.id);
    if ('error' in data) w?.reject(new Error(data.error));
    else w?.resolve(data);
  };
  worker.onerror = (e) => failAll(new Error(`The characters' worker failed: ${e.message}`));
  let next = 0;
  const ask = (m: WorkerRequest) =>
    new Promise<WorkerReply>((resolve, reject) => {
      waiting.set(m.id, { resolve, reject });
      worker.postMessage(m);
    });
  const base =
    options.base ?? new URL(import.meta.env.BASE_URL + CHARACTER_PATH, document.baseURI).href;
  const touch = matchMedia('(pointer: coarse)').matches;
  const sizes = options.sizes ?? TEXTURE_SIZES[touch ? 'touch' : 'full'];
  try {
    const r = await ask({ type: 'load', id: next++, base, sizes });
    if (!('loaded' in r)) throw new Error('The characters did not load');
    return assembleAssets(r.loaded, performance.now() - t0, async (plan) => {
      const b = await ask({ type: 'build', id: next++, plan });
      if (!('built' in b)) throw new Error('The character was not built');
      return b.built;
    });
  } catch (e) {
    worker.terminate();
    throw e;
  }
}

/** The assets from what `loadFiles` gave and a way to build: the page's worker, or a tool. */
export function assembleAssets(
  loaded: LoadedFiles,
  totalMs: number,
  build: CharacterAssets['build'],
): CharacterAssets {
  const { manifest, cost } = loaded;
  const catalog = partCatalog(manifest.parts);
  const wardrobe = new Wardrobe(manifest, catalog);
  const frames = {} as Record<BodyFrame, CharacterFrame>;
  for (const f of BODY_FRAMES) {
    const rig = createRig(manifest.rigs[f]);
    frames[f] = {
      rig,
      clips: new ClipSet(rig, loaded.clips[f], manifest.clipTable),
      library: loaded.clips[f],
      measures: measureBody(rig, loaded.crowns[f]),
      sockets: manifest.sockets[f],
    };
  }
  const textures = characterTextures(loaded.textures);
  const ids = (kind: string) => [
    ...new Set(manifest.skinned.filter((m) => m.kind === kind).map((m) => m.part)),
  ];
  return {
    manifest,
    catalog,
    available: {
      bodies: STANDARD_PARTS.bodies,
      hair: ids('hair'),
      facialHair: ids('facialHair'),
      faces: FACE_SHAPES.map((f) => f.id),
    },
    frames,
    wardrobe,
    textures,
    report: {
      bytes: cost.bytes,
      totalMs,
      decodeMs: cost.decodeMs,
      clipMs: cost.clipMs,
      textureMs: cost.textureMs,
      meshBytes: cost.meshBytes,
      clipBytes: cost.clipBytes,
      textureBytes: textures.bytes,
    },
    build,
  };
}
