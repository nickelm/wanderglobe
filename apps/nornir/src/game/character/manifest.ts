/**
 * The character assets' manifest (P-051, section 7): what the import pipeline
 * (`tools/characters/`) writes and the page loads. Plain data, headless. After this file nothing
 * asks whether a part came from a pack, from a spec in code or from someone's own model.
 *
 * Files. Each mesh and clip says which of `files` holds it, so that a page fetches what it shows
 * (`tools/characters/files.ts` splits them up). They are GLBs, gzipped (`.glbz`), and their names
 * and the textures' carry a digest of what is in them: another content is another file.
 *
 * `rigs` and the skinned meshes come once per body frame, all in one bind pose: the
 * animation library's own rest rotations with the frame's bone lengths, +y up, +z forward, +x to
 * the character's left, meters. A mesh is a node of its GLB named by its id, its coarser levels
 * `<id>.lod1` and `<id>.lod2`. Skinned vertices carry POSITION, NORMAL, TEXCOORD_0, JOINTS_0 and
 * WEIGHTS_0 (indices into the rig's bones, in the rig's order) and the custom attribute
 * `_REGION` (index into BODY_REGIONS) on bodies. A morph target named `build` runs from the
 * regular build (0) to the heavy one (1) where `build` is true. three's `GLTFLoader` calls the
 * attribute `_region` and takes the dots out of a node's name: find a mesh by `userData.name`.
 * A fragment shader rounds the region, which comes interpolated (2.9999 for 3).
 *
 * Textures. Every set is two square images of one common size, so that a page can stack them as
 * the layers of one texture array and draw a character in one call.
 * `mask`: R the painted detail, a value that multiplies the dye (0.5 leaves it as it is), as a
 * painter's value: the dye in linear light is multiplied by (2 R)^2.2;
 * G and B place the texel among the four dye channels as corners of a square: primary (0, 0),
 * secondary (1, 0), metal (0, 1), accent (1, 1). Between the corners the dyes mix by the weights
 * accent min(G, B), secondary max(G − B, 0), metal max(B − G, 0), primary 1 − max(G, B), so the
 * way from primary to accent (a blush on skin) crosses no other dye. A mask may have an alpha, which
 * cuts a tuft of fur out of its card: 1 where there is something, `CUT` where there is nothing, and
 * a texel's share between them. It never goes lower, since a browser's canvas keeps no color there.
 * `surface`: R and G the tangent-space normal's x and y (0.5 is flat, +y up as glTF has it),
 * B the ambient occlusion.
 * The set `head` is an atlas of what the packs paint on three images, the eye's and two sheets of
 * hair, so that eyes, brows, hair and beard take one layer (`tools/characters/texturesHead.ts` has
 * the cells). Its `colors` are the eye's; the hair's are in `partColors`, by the file of each style.
 */
import type { Part, DyeChannel } from '../items';
import type { ClipTable, RigData } from '../animation';
import type { BodyFrame } from './peoples';

export const MANIFEST_VERSION = 2;

/** A mask's alpha where there is nothing. */
export const CUT = 0.25;

/** Where a mesh, a clip or a texture came from: a pack of THIRD_PARTY.md, or our own work. */
export interface AssetSource {
  /** A pack's id, or `nornir`. */
  pack: string;
  /** The pack's file, or our spec's path in the repository. */
  file: string;
}

export interface TextureSet {
  id: string;
  /** Paths under the assets folder. */
  mask: string;
  surface: string;
  /** The dye of each channel as the author painted it (sRGB hex). */
  colors: Partial<Record<DyeChannel, string>>;
  /**
   * The same for single parts, by the source file's name without its ending, where the author
   * painted a channel of one part in another color than the set's. The detail is relative to it.
   */
  partColors?: Record<string, Partial<Record<DyeChannel, string>>>;
  source: AssetSource;
}

/** A mesh skinned to one frame's rig. */
export interface SkinnedMesh {
  id: string;
  frame: BodyFrame;
  /** Its file, a key of `CharacterManifest.files`; the same on a rigid mesh and a clip. */
  file: string;
  /** `body`, `eyes`, `brows`, `hair`, `facialHair`, `gear` or `extra` (a people's own part). */
  kind: 'body' | 'eyes' | 'brows' | 'hair' | 'facialHair' | 'gear' | 'extra';
  /** What an item or an appearance calls it: the catalog part's id or the hair style's id. */
  part: string;
  texture: string;
  /** Whether it has the `build` morph target. */
  build: boolean;
  /** Triangles per level, finest first. */
  triangles: readonly number[];
  /** Whether both sides draw (hair, cloth edges). */
  doubleSided: boolean;
  source: AssetSource;
}

/**
 * A rigid mesh, held or hung. Its frame is its grip: the origin where the middle of the closed
 * hand holds it, +y along the haft away from the little finger (a blade points up), +z the way
 * the edge or the face looks.
 */
export interface RigidMesh {
  id: string;
  file: string;
  part: string;
  texture: string;
  triangles: readonly number[];
  /** The box round it in its own frame (m). */
  min: readonly [number, number, number];
  max: readonly [number, number, number];
  /** Where another part of the same item is attached, by part slot: a guard's blade, say. */
  joints?: Partial<Record<string, readonly [number, number, number]>>;
  /** A shield's outline. A rim has a mesh for each; an item takes the one of its face's shape. */
  shape?: string;
  /**
   * Which of the item's channels each channel of the texture takes, where they differ: the packs
   * paint every blade as `metal`, a sword's type calls it `primary`.
   */
  dyes?: Partial<Record<DyeChannel, DyeChannel>>;
  source: AssetSource;
}

/** Where rigid meshes hang on the rig: a bone and the grip frame in that bone's own axes. */
export interface SocketFrame {
  bone: string;
  position: readonly [number, number, number];
  /** x, y, z, w. */
  rotation: readonly [number, number, number, number];
}

export interface ClipRecord {
  name: string;
  file: string;
  loop: boolean;
  /** Speed over the ground where the source says it (m/s), x left and z forward. */
  speed?: { x: number; z: number };
  /** Both hands hold one haft (`ClipSource.haft`). */
  haft?: boolean;
  source: AssetSource;
}

/**
 * What one people plays in the place of `clipTable`'s, its body being too far from a person's; or
 * one kind of foe of any people, which goes its own way.
 */
export interface PeopleClips {
  /** A people's are made on its own body, on the rig of its frame. */
  clips: readonly ClipRecord[];
  table: ClipTable;
}

/**
 * What is read off a frame's bare body in the bind pose, so that a garment can be laid on it and a
 * figure measured before the body itself is there.
 */
export interface BodyLines {
  /** The top of the head (m). */
  crown: number;
  /** By BODY_REGIONS: how far from the middle and how low each region begins (m). */
  side: readonly number[];
  low: readonly number[];
}

export interface CharacterManifest {
  v: typeof MANIFEST_VERSION;
  /** The meshes' and the clips' files by name: paths under the assets folder. */
  files: Readonly<Record<string, string>>;
  bodies: Record<BodyFrame, BodyLines>;
  rigs: Record<BodyFrame, RigData>;
  sockets: Record<BodyFrame, Record<string, SocketFrame>>;
  textures: readonly TextureSet[];
  skinned: readonly SkinnedMesh[];
  rigid: readonly RigidMesh[];
  clips: readonly ClipRecord[];
  clipTable: ClipTable;
  /** By a people's id, or a foe's: `draug`. */
  peopleClips: Readonly<Record<string, PeopleClips>>;
  /** The item catalog's parts (`partCatalog`). */
  parts: readonly Part[];
}
