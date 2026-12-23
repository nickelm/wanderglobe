/**
 * What the character worker does (P-051): reads the files it is asked for, each once, decodes
 * their meshes, lays their clips on a rig, and merges a character's meshes. Without a DOM or a
 * renderer, so a tool or a test runs it in process with its own way of reading and decoding.
 *
 * A file is kept as it came, packed, for the life of the page: what is decoded from it may go and
 * come again without the network.
 */
import { createRig } from '../../game/animation';
import type { AnimClip } from '../../game/animation';
import type { CharacterManifest } from '../../game/character/manifest';
import { MANIFEST_VERSION } from '../../game/character/manifest';
import type { BodyFrame } from '../../game/character/peoples';
import { ARROW_MESH, isStrung } from './bow';
import { clipBytes, clipRecords, clipsOn, readClips } from './clipFile';
import { Glb } from './glb';
import { MeshLibrary } from './library';
import { buildCharacter } from './merge';
import type { BuiltCharacter, MeshPlan } from './plan';

/** The sizes of the two texture arrays (px); a file holds 1024. */
export interface TextureSizes {
  mask: number;
  surface: number;
}

/** A texture set's two images, RGBA. */
export interface SetPixels {
  mask: Uint8Array;
  surface: Uint8Array;
}

export interface Reader {
  /**
   * A file under the characters' folder; `ahead` where nothing waits for it yet, `anew` where what
   * came last time was no good, so that no cache gives it once more.
   */
  read(path: string, ahead?: boolean, anew?: boolean): Promise<ArrayBuffer>;
  /** An image as RGBA, `size` × `size`. */
  decode(file: ArrayBuffer, size: number): Promise<Uint8ClampedArray | Uint8Array>;
}

/** What the characters have cost so far. */
export interface AssetReport {
  /** Files fetched, and their bytes. */
  files: number;
  bytes: number;
  /** Time spent on meshes, clips and textures (ms). */
  decodeMs: number;
  clipMs: number;
  textureMs: number;
  /** Bytes held: files as they came, decoded meshes, clips. */
  packedBytes: number;
  meshBytes: number;
  clipBytes: number;
}

/** What the page asks of it, in the worker or in process. */
export interface Store {
  /** Counts on as things are fetched. */
  readonly report: Readonly<AssetReport>;
  /** Fetches a file of meshes; after that `build` finds what is in it. */
  mesh(file: string, ahead: boolean): Promise<void>;
  /** A file's clips, laid on one frame's rig. */
  clips(file: string, frame: BodyFrame, ahead: boolean): Promise<AnimClip[]>;
  /** Fetches a texture set. */
  images(set: string, ahead: boolean): Promise<void>;
  /** The set's texels; they are the caller's. */
  pixels(set: string): Promise<SetPixels>;
  build(plan: MeshPlan): Promise<BuiltCharacter>;
}

/** The bytes of decoded meshes that are kept at most; a dressed character has some 2 MB of them. */
export const MESH_LIMIT = { full: 16e6, touch: 8e6 } as const;

/** Reads and checks the manifest. */
export async function readManifest(reader: Reader): Promise<CharacterManifest> {
  const text = new TextDecoder().decode(await reader.read('manifest.json'));
  const manifest = JSON.parse(text) as CharacterManifest;
  if (manifest.v !== MANIFEST_VERSION)
    throw new Error(`The characters' manifest is version ${manifest.v}, not ${MANIFEST_VERSION}`);
  return manifest;
}

export class CharacterStore implements Store {
  readonly library: MeshLibrary;
  readonly report: AssetReport = {
    files: 0,
    bytes: 0,
    decodeMs: 0,
    clipMs: 0,
    textureMs: 0,
    packedBytes: 0,
    meshBytes: 0,
    clipBytes: 0,
  };
  private readonly packed = new Map<string, Promise<ArrayBuffer>>();
  /** The files that did not come or were no good when they were last asked for. */
  private readonly bad = new Set<string>();
  /** The file of each mesh, and the frame of each file of skinned ones. */
  private readonly fileOf = new Map<string, string>();
  private readonly frameOf = new Map<string, BodyFrame>();
  /** Decoding and merging go one after another, so that nothing in use is let go. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    readonly manifest: CharacterManifest,
    private readonly reader: Reader,
    private readonly sizes: TextureSizes,
    meshLimit = Infinity,
  ) {
    this.library = new MeshLibrary(meshLimit);
    for (const m of manifest.skinned) {
      this.fileOf.set(m.id, m.file);
      this.frameOf.set(m.file, m.frame);
    }
    for (const m of manifest.rigid) {
      this.fileOf.set(m.id, m.file);
      if (isStrung(m.id)) this.fileOf.set(ARROW_MESH, m.file);
    }
  }

  async mesh(file: string, ahead = false): Promise<void> {
    await this.fetch(this.pathOf(file), ahead);
    await this.inTurn(async () => {
      await this.decode(file);
      this.library.trim(new Set([file]));
      this.report.meshBytes = this.library.bytes;
    });
  }

  async clips(file: string, frame: BodyFrame, ahead = false): Promise<AnimClip[]> {
    const path = this.pathOf(file);
    const packed = await this.fetch(path, ahead);
    return this.checked(path, async () => {
      const glb = await Glb.open(await unpacked(packed));
      const t0 = performance.now();
      const read = readClips(glb, clipRecords(this.manifest));
      const clips = clipsOn(createRig(this.manifest.rigs[frame]), read);
      this.report.clipMs += performance.now() - t0;
      this.report.clipBytes += clips.reduce((s, c) => s + clipBytes(c), 0);
      return clips;
    });
  }

  async images(set: string, ahead = false): Promise<void> {
    const { mask, surface } = this.setOf(set);
    await Promise.all(
      [mask, surface].map(async (path) => {
        const b = await this.fetch(path, ahead);
        await this.checked(path, () => {
          if (tag(b, 0) !== 'RIFF' || tag(b, 8) !== 'WEBP') throw new Error('not a WebP file');
          // A decoder would paint the rest of a file that was cut off gray.
          if (new DataView(b).getUint32(4, true) + 8 !== b.byteLength) throw new Error('cut off');
        });
      }),
    );
  }

  async pixels(set: string): Promise<SetPixels> {
    const paths = this.setOf(set);
    const image = async (kind: 'mask' | 'surface') => {
      const file = await this.fetch(paths[kind], false);
      const t0 = performance.now();
      const texels = await this.checked(paths[kind], () =>
        this.reader.decode(file, this.sizes[kind]),
      );
      this.report.textureMs += performance.now() - t0;
      return new Uint8Array(texels.buffer, texels.byteOffset, texels.byteLength);
    };
    const mask = await image('mask');
    return { mask, surface: await image('surface') };
  }

  build(plan: MeshPlan): Promise<BuiltCharacter> {
    return this.inTurn(async () => {
      const files = new Set<string>();
      for (const { mesh } of plan.pieces) {
        const file = this.fileOf.get(mesh);
        if (file === undefined) throw new Error(`The character files have no mesh ${mesh}`);
        files.add(file);
      }
      for (const file of files) await this.decode(file);
      this.library.trim(files);
      this.report.meshBytes = this.library.bytes;
      return buildCharacter(plan, this.library);
    });
  }

  private setOf(id: string): { mask: string; surface: string } {
    const set = this.manifest.textures.find((t) => t.id === id);
    if (!set) throw new Error(`The character files have no texture set ${id}`);
    return set;
  }

  private pathOf(file: string): string {
    const path = this.manifest.files[file];
    if (path === undefined) throw new Error(`The characters have no file ${file}`);
    return path;
  }

  /** The file as it came, fetched once; one that failed is fetched again when asked for. */
  private fetch(path: string, ahead: boolean): Promise<ArrayBuffer> {
    let file = this.packed.get(path);
    if (file) return file;
    file = this.reader.read(path, ahead, this.bad.has(path)).then(
      (b) => {
        this.bad.delete(path);
        this.report.files++;
        this.report.bytes += b.byteLength;
        this.report.packedBytes += b.byteLength;
        return b;
      },
      (e: unknown) => {
        this.packed.delete(path);
        this.bad.add(path);
        throw e;
      },
    );
    this.packed.set(path, file);
    return file;
  }

  /** Runs `f` on a file that came; one it cannot read is not kept. */
  private async checked<T>(path: string, f: () => T | Promise<T>): Promise<T> {
    try {
      return await f();
    } catch (e) {
      this.packed.delete(path);
      this.bad.add(path);
      throw new Error(`${path}: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
    }
  }

  private async decode(file: string): Promise<void> {
    if (this.library.use(file)) return;
    const path = this.pathOf(file);
    const packed = await this.fetch(path, false);
    await this.checked(path, async () => {
      const glb = await Glb.open(await unpacked(packed));
      const t0 = performance.now();
      const frame = this.frameOf.get(file);
      this.library.add(file, glb, frame ? this.manifest.bodies[frame] : null);
      this.report.decodeMs += performance.now() - t0;
    });
  }

  private inTurn<T>(f: () => Promise<T>): Promise<T> {
    const next = this.queue.then(f);
    this.queue = next.catch(() => {});
    return next;
  }
}

const tag = (b: ArrayBuffer, at: number) =>
  String.fromCharCode(...new Uint8Array(b.byteLength < at + 4 ? new ArrayBuffer(4) : b, at, 4));

/**
 * A GLB as it was before it was packed. Ours are gzipped: the server packs a page's scripts, but
 * no GLB. One that is not comes back as it is.
 */
async function unpacked(file: ArrayBuffer): Promise<ArrayBuffer> {
  const [a, b] = new Uint8Array(file);
  if (a !== 0x1f || b !== 0x8b) return file;
  const stream = new Blob([file]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

/** The buffers of clips, for handing over to another thread. */
export function buffersOfClips(clips: readonly AnimClip[]): ArrayBuffer[] {
  const out = clips.flatMap((c) => [
    c.rotations.buffer,
    c.rootT.buffer,
    c.pelvisT.buffer,
    c.contactL.buffer,
    c.contactR.buffer,
  ]);
  return [...new Set(out as ArrayBuffer[])];
}
