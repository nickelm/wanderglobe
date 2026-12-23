/**
 * What the character worker does (P-051): reads the files, decodes the meshes and the textures,
 * lays the clips on both rigs, and merges a character's meshes when asked. Without a DOM or a
 * renderer, so a tool or a test runs it in process with its own way of reading and decoding.
 */
import { createRig } from '../../game/animation';
import type { AnimClip } from '../../game/animation';
import type { CharacterManifest } from '../../game/character/manifest';
import { MANIFEST_VERSION } from '../../game/character/manifest';
import { BODY_FRAMES } from '../../game/character/peoples';
import type { BodyFrame } from '../../game/character/peoples';
import { clipBytes, clipsOn, readClips } from './clipFile';
import { Glb } from './glb';
import { fileList, MeshLibrary } from './library';

/** The sizes of the two texture arrays (px); a file holds 1024. */
export interface TextureSizes {
  mask: number;
  surface: number;
}

/** The sets' images, one layer after the other, RGBA. */
export interface TexturePixels {
  sizes: TextureSizes;
  layers: number;
  mask: Uint8Array;
  surface: Uint8Array;
}

export interface LoadedFiles {
  manifest: CharacterManifest;
  clips: Record<BodyFrame, AnimClip[]>;
  /** The top of each frame's head in the bind pose (m). */
  crowns: Record<BodyFrame, number>;
  textures: TexturePixels;
  cost: {
    bytes: number;
    decodeMs: number;
    clipMs: number;
    textureMs: number;
    meshBytes: number;
    clipBytes: number;
  };
}

export interface Reader {
  /** A file under the characters' folder. */
  read(path: string): Promise<ArrayBuffer>;
  /** An image as RGBA, `size` × `size`. */
  decode(file: ArrayBuffer, size: number): Promise<Uint8ClampedArray | Uint8Array>;
}

export async function loadFiles(
  reader: Reader,
  sizes: TextureSizes,
): Promise<{ loaded: LoadedFiles; library: MeshLibrary }> {
  let bytes = 0;
  const read = async (path: string) => {
    const b = await reader.read(path);
    bytes += b.byteLength;
    return b;
  };
  const text = new TextDecoder().decode(await read('manifest.json'));
  const manifest = JSON.parse(text) as CharacterManifest;
  if (manifest.v !== MANIFEST_VERSION)
    throw new Error(`The characters' manifest is version ${manifest.v}, not ${MANIFEST_VERSION}`);

  const sets = manifest.textures;
  const textures: TexturePixels = {
    sizes,
    layers: sets.length,
    mask: new Uint8Array(sets.length * sizes.mask ** 2 * 4),
    surface: new Uint8Array(sets.length * sizes.surface ** 2 * 4),
  };
  // Everything is fetched at once; the decoding goes one after another on this one thread.
  const meshFiles = Promise.all(fileList(manifest).map(read));
  const clipFile = read(manifest.files.clips);
  const images = sets.map((t) => [read(t.mask), read(t.surface)] as const);
  // A failed fetch is reported by the await below; the others must not go unhandled meanwhile.
  for (const p of [clipFile, ...images.flat()]) p.catch(() => {});

  const meshes = await meshFiles;
  let t0 = performance.now();
  const library = await MeshLibrary.read(meshes);
  const decodeMs = performance.now() - t0;

  const glb = await Glb.open(await clipFile);
  t0 = performance.now();
  const file = readClips(glb, manifest.clips);
  const clips = {} as Record<BodyFrame, AnimClip[]>;
  const crowns = {} as Record<BodyFrame, number>;
  for (const frame of BODY_FRAMES) {
    clips[frame] = clipsOn(createRig(manifest.rigs[frame]), file);
    const { position } = library.get(`body.${frame}`, 0)!;
    crowns[frame] = 0;
    for (let i = 1; i < position.length; i += 3)
      crowns[frame] = Math.max(crowns[frame], position[i]);
  }
  const clipMs = performance.now() - t0;

  let textureMs = 0;
  for (const [i, pair] of images.entries())
    for (const [k, name] of (['mask', 'surface'] as const).entries()) {
      const image = await pair[k];
      t0 = performance.now();
      textures[name].set(await reader.decode(image, sizes[name]), i * sizes[name] ** 2 * 4);
      textureMs += performance.now() - t0;
    }
  const cost = {
    bytes,
    decodeMs,
    clipMs,
    textureMs,
    meshBytes: library.bytes,
    clipBytes: BODY_FRAMES.flatMap((f) => clips[f]).reduce((s, c) => s + clipBytes(c), 0),
  };
  return { loaded: { manifest, clips, crowns, textures, cost }, library };
}

/** The buffers of what was loaded, for handing over to another thread. */
export function buffersOfFiles(f: LoadedFiles): ArrayBuffer[] {
  const out = [f.textures.mask.buffer, f.textures.surface.buffer];
  for (const frame of BODY_FRAMES)
    for (const c of f.clips[frame])
      out.push(
        c.rotations.buffer,
        c.rootT.buffer,
        c.pelvisT.buffer,
        c.contactL.buffer,
        c.contactR.buffer,
      );
  return [...new Set(out as ArrayBuffer[])];
}
