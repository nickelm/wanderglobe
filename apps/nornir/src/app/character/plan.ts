/**
 * What a character is drawn from (P-051): the pieces its appearance and its gear name, in the
 * order they are merged, each with its dyes. Plain data without three or the DOM, so that a
 * worker can build from it and a test can read it.
 *
 * Two parts of it change at different times. The `mesh` half decides the vertices: a new hood or
 * another build needs a new mesh (`meshKey` differs). The `dyes` half is colors alone: another
 * dye or more wear writes a few texels. Whether a weapon is drawn changes neither.
 */
import { createRig } from '../../game/animation';
import type { Rig } from '../../game/animation';
import type { Appearance, BodyMeasures } from '../../game/character/appearance';
import { buildShare, faceOf, lookParts, skinColor } from '../../game/character/appearance';
import { assembleItem, lipColor, socketFor } from '../../game/character/assembly';
import type {
  CharacterManifest,
  RigidMesh,
  SkinnedMesh,
  SocketFrame,
} from '../../game/character/manifest';
import type { BodyFrame, People } from '../../game/character/peoples';
import type { Face } from '../../game/character/face';
import {
  BODY_REGIONS,
  coveredRegions,
  DYE_CHANNELS,
  itemPalette,
  mixHex,
  SLOTS,
} from '../../game/items';
import type {
  DyeChannel,
  Equipment,
  Item,
  ItemPalette,
  Part,
  PartCatalog,
  Slot,
} from '../../game/items';
import { socketedItems } from '../../game/items';

/** The most pieces one character is merged from: rows of its block in the dye table. */
export const MAX_PIECES = 48;
/** The items that move between two sockets as they are drawn: each has a matrix of its own. */
export const HELD_SLOTS = ['mainHand', 'offHand'] as const satisfies readonly Slot[];
export type HeldSlot = (typeof HELD_SLOTS)[number];
export const LEVELS = 3;

/** What a surface is, where the color alone does not say it. */
export type PieceKind = 'skin' | 'eye' | 'hair' | 'gear';

/** What brows and lashes lean to. */
const BROW = '#1f1610';

export interface Dye {
  /** sRGB hex. */
  color: string;
  roughness: number;
  metalness: number;
}

export interface PieceDyes {
  kind: PieceKind;
  channels: readonly [Dye, Dye, Dye, Dye];
  wear: number;
  /** The edge's color and how it is worked; null for a plain edge. */
  trim: ItemPalette['trim'];
  /** How far a skin is bark, 0 or 1, and the share of it under moss. */
  bark: number;
  moss: number;
}

/** A mesh of the library and what is done to it. */
export interface MeshPiece {
  /** The library's name for it, without the level. */
  mesh: string;
  /** Its set's layer in the texture arrays. */
  layer: number;
  /** The heavy build's share. */
  build: number;
  /** A bit for each of BODY_REGIONS that is left out. */
  hide: number;
  /** How far out it is worn: of two sheets that meet, the material draws the outer one. */
  rank: number;
  /**
   * A rigid mesh: the palette entry that carries it whole, and the matrix (column-major) that
   * takes its frame into that entry's: the bind pose for a bone, the grip for a held item.
   */
  rigid: { entry: number; matrix: number[] } | null;
}

export interface MeshPlan {
  frame: BodyFrame;
  /** Equal keys give equal meshes. */
  key: string;
  pieces: readonly MeshPiece[];
  /** The shape of the face; it holds for every mesh on the head. */
  face: Face;
}

/** An item in a hand or on its place of rest. */
export interface HeldItem {
  slot: HeldSlot;
  item: Item;
  drawn: SocketFrame;
  sheathed: SocketFrame;
}

export interface CharacterPlan {
  mesh: MeshPlan;
  /** A row for each piece, in the pieces' order. */
  dyes: readonly PieceDyes[];
  held: readonly HeldItem[];
  /** The rank of the hands, bare or gloved. */
  handRank: number;
}

/** One level of a character's mesh, ready for a GPU. */
export interface BuiltLevel {
  position: Float32Array;
  /** Four a vertex, −127 to 127; the fourth is unused. */
  normal: Int8Array;
  uv: Float32Array;
  joints: Uint8Array;
  weights: Uint8Array;
  /** Four a vertex: the dye row, the texture layer, the distance to the piece's edge, the rank. */
  piece: Uint8Array;
  index: Uint16Array | Uint32Array;
}

export interface BuiltCharacter {
  key: string;
  levels: readonly BuiltLevel[];
  /** Time the merge took (ms). */
  ms: number;
}

/** How far out what a slot holds is worn, over the bare body's 0; a second layer is one more. */
const RANK: Readonly<Record<Slot, number>> = {
  legs: 1,
  chest: 2,
  feet: 2,
  hands: 3,
  belt: 3,
  shoulders: 4,
  // A coif's collar goes under what lies on the shoulders.
  head: 2,
  cloak: 5,
  back: 6,
  mainHand: 15,
  offHand: 15,
};
/** The rank of what is held changes: with the hand while it is drawn, over all else at rest. */
export const HELD_RANK = RANK.mainHand;
export const AT_REST_RANK = RANK.back;
/**
 * Added to the rank of what hangs over the legs: below the waist it is drawn further out, over a
 * knee and a calf that a stride pushes through it.
 */
export const HANGS = 32;
const HANGING: ReadonlySet<Slot> = new Set<Slot>(['chest', 'cloak']);
const OVER = new Set(['layer', 'cuff', 'knee']);
const HAIR_RANK = 1;

const FEEL = {
  skin: { roughness: 0.6, metalness: 0 },
  eye: { roughness: 0.25, metalness: 0 },
  hair: { roughness: 0.65, metalness: 0 },
  cloth: { roughness: 0.9, metalness: 0 },
  metal: { roughness: 0.45, metalness: 0.8 },
};

/** The base body's heights in its bind pose; `crown` is the top of its head (m). */
export function measureBody(rig: Rig, crown: number): BodyMeasures {
  const y = (b: number) => rig.restModelT[b * 3 + 1];
  const r = rig.role;
  const [ankle, knee, hip, spine, neck, head] = [
    y(r.footL),
    y(r.calfL),
    y(r.thighL),
    y(r.spine1),
    y(r.neck),
    y(r.head),
  ];
  return {
    foot: ankle,
    calf: knee - ankle,
    thigh: hip - knee,
    pelvis: spine - hip,
    spine: neck - spine,
    neck: head - neck,
    head: crown - head,
  };
}

/** Column-major T·R. */
export function socketMatrix(s: SocketFrame): number[] {
  const [x, y, z, w] = s.rotation;
  return [
    ...[1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0],
    ...[2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0],
    ...[2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0],
    ...[s.position[0], s.position[1], s.position[2], 1],
  ];
}

export function times(a: ArrayLike<number>, b: ArrayLike<number>): number[] {
  const out = new Array<number>(16);
  for (let c = 0; c < 16; c += 4)
    for (let r = 0; r < 4; r++)
      out[c + r] = a[r] * b[c] + a[4 + r] * b[c + 1] + a[8 + r] * b[c + 2] + a[12 + r] * b[c + 3];
  return out;
}

/** Everything a plan is made from that does not change from one character to the next. */
export class Wardrobe {
  readonly rigs: Record<BodyFrame, Rig>;
  private readonly layers = new Map<string, number>();
  private readonly skinned = new Map<string, SkinnedMesh>();
  private readonly rigid: readonly RigidMesh[];

  constructor(
    readonly manifest: CharacterManifest,
    readonly catalog: PartCatalog,
  ) {
    manifest.textures.forEach((t, i) => this.layers.set(t.id, i));
    for (const m of manifest.skinned) this.skinned.set(`${m.part}/${m.frame}`, m);
    this.rigid = manifest.rigid;
    this.rigs = {
      masculine: createRig(manifest.rigs.masculine),
      feminine: createRig(manifest.rigs.feminine),
    };
  }

  plan(a: Appearance, people: People, equipment: Equipment): CharacterPlan {
    const { manifest, catalog } = this;
    const { frame } = a.body;
    const rig = this.rigs[frame];
    const sockets = manifest.sockets[frame];
    const build = buildShare(a, people);
    const pieces: MeshPiece[] = [];
    const dyes: PieceDyes[] = [];
    const add = (
      mesh: SkinnedMesh | RigidMesh,
      kind: PieceKind,
      own: Partial<Record<DyeChannel, Dye>>,
      more: Partial<MeshPiece> = {},
      worn: Pick<PieceDyes, 'wear' | 'trim'> = { wear: 0, trim: null },
    ) => {
      const rough = kind === 'skin' && people.surface.kind === 'bark';
      if (pieces.length >= MAX_PIECES) return;
      pieces.push({
        mesh: mesh.id,
        layer: this.layers.get(mesh.texture) ?? 0,
        build: 'build' in mesh && mesh.build ? build : 0,
        hide: 0,
        rank: kind === 'hair' ? HAIR_RANK : 0,
        rigid: null,
        ...more,
      });
      dyes.push({
        kind,
        channels: this.channels(mesh, own, kind),
        ...worn,
        bark: rough ? 1 : 0,
        moss: rough ? people.surface.moss : 0,
      });
    };
    const skinned = (part: string) => this.skinned.get(`${part}/${frame}`);

    // ---- The body and what grows on it ----
    const covered = coveredRegions(equipment, catalog);
    let hide = 0;
    for (const r of covered) hide |= 1 << BODY_REGIONS.indexOf(r);
    const skin = skinColor(a, people);
    const painted = manifest.textures.find((t) => t.id === `body.${frame}`)?.colors ?? {};
    const skinDyes = {
      primary: { color: skin, ...FEEL.skin },
      accent: { color: lipColor(skin, painted), ...FEEL.skin },
    };
    const hair = { primary: { color: a.hair.color, ...FEEL.hair } };
    // Darker than the hair: the lashes are of the same mesh, and white ones look like paint.
    const brows = { primary: { color: mixHex(a.hair.color, BROW, 0.62), ...FEEL.hair } };
    // The pack paints an iris light: a pale one would be lost in the white of the eye.
    const eyes = { primary: { color: mixHex(a.eyes, '#0a0a0a', 0.3), ...FEEL.eye } };
    type Look = readonly [PieceKind, Partial<Record<DyeChannel, Dye>>];
    const looks: Record<ReturnType<typeof lookParts>[number]['dye'], Look> = {
      skin: ['skin', skinDyes],
      hair: ['hair', hair],
      eyes: ['eye', eyes],
      own: ['gear', {}],
    };
    // A part the files do not have replaces nothing: the body it stands in for is drawn.
    const drawn = { ...people, extras: people.extras.filter((e) => skinned(e.id)) };
    for (const { part, dye, body } of lookParts(a, drawn)) {
      const m = skinned(part);
      const hairy =
        m?.kind === 'hair' ||
        people.extras.some((e) => e.id === part && e.replaces.includes('hair'));
      if (!m || (hairy && covered.has('hair'))) continue;
      const [kind, colors] = looks[dye];
      add(m, kind, m.kind === 'brows' ? brows : colors, {
        hide: body ? hide : 0,
        ...(dye === 'own' ? { rank: RANK.legs } : {}),
      });
    }

    // ---- What is worn ----
    const hung = new Set(socketedItems(equipment).map((h) => h.item));
    for (const slot of SLOTS) {
      const item = equipment.items[slot];
      if (!item || hung.has(item)) continue;
      const p = itemPalette(item);
      const worn = { wear: item.wear, trim: p.trim };
      for (const id of item.parts) {
        const m = skinned(id);
        const part = catalog.get(id);
        const rank =
          RANK[slot] + (OVER.has(part?.slot ?? '') ? 1 : 0) + (HANGING.has(slot) ? HANGS : 0);
        if (m) {
          add(m, 'gear', p.channels, { rank }, worn);
          continue;
        }
        const socket = part && socketFor(sockets, part.slot);
        if (part && socket) this.hang(add, [part], p, item, rig, socket);
      }
    }

    // ---- What hangs: held things on entries of their own, the rest on its bone ----
    const held: HeldItem[] = [];
    const ends = [true, false].map((drawn) => socketedItems({ ...equipment, drawn }));
    ends[0].forEach(({ slot, item, socket }, i) => {
      const parts = item.parts.flatMap((id) => catalog.get(id) ?? []);
      const p = itemPalette(item);
      const drawn = socketFor(sockets, socket, item.type);
      const sheathed = socketFor(sockets, ends[1][i].socket, item.type);
      if (!drawn || !sheathed) return;
      const k = (HELD_SLOTS as readonly Slot[]).indexOf(slot);
      if (k < 0) this.hang(add, parts, p, item, rig, drawn);
      else {
        this.hang(add, parts, p, item, rig, null, rig.count + k, HELD_RANK);
        held.push({ slot: HELD_SLOTS[k], item, drawn, sheathed });
      }
    });

    const mesh = { frame, pieces, face: faceOf(a, people) };
    return {
      mesh: { ...mesh, key: JSON.stringify(mesh) },
      dyes,
      held,
      handRank: equipment.items.hands ? RANK.hands : 0,
    };
  }

  /** Adds an item's rigid parts: on a bone at a socket, or in the grip's frame on an entry. */
  private hang(
    add: (
      mesh: RigidMesh,
      kind: PieceKind,
      own: Partial<Record<DyeChannel, Dye>>,
      more: Partial<MeshPiece>,
      worn: Pick<PieceDyes, 'wear' | 'trim'>,
    ) => void,
    parts: readonly Part[],
    palette: ItemPalette,
    item: Item,
    rig: Rig,
    socket: SocketFrame | null,
    entry = 0,
    rank = RANK.back,
  ): void {
    const bone = socket ? rig.index(socket.bone) : entry;
    const base = socket ? times(bindMatrix(rig, bone), socketMatrix(socket)) : IDENTITY;
    for (const { mesh, offset } of assembleItem(parts, this.rigid)) {
      const own: Partial<Record<DyeChannel, Dye>> = {};
      for (const c of DYE_CHANNELS) own[c] = palette.channels[mesh.dyes?.[c] ?? c];
      const at = [...IDENTITY.slice(0, 12), ...offset, 1];
      add(
        mesh,
        'gear',
        own,
        { rank, rigid: { entry: bone, matrix: times(base, at) } },
        // A trim follows the open edges of cloth; a blade has none.
        { wear: item.wear, trim: null },
      );
    }
  }

  private channels(
    { texture, source }: SkinnedMesh | RigidMesh,
    own: Partial<Record<DyeChannel, Dye>>,
    kind: PieceKind,
  ): PieceDyes['channels'] {
    const set = this.manifest.textures.find((t) => t.id === texture);
    const file = source.file.replace(/^.*\//, '').replace(/\.[^.]*$/, '');
    const colors = { ...set?.colors, ...set?.partColors?.[file] };
    const feel = kind === 'gear' || kind === 'skin' ? FEEL.cloth : FEEL[kind];
    return DYE_CHANNELS.map(
      (c): Dye =>
        own[c] ?? {
          color: colors[c] ?? colors.primary ?? '#808080',
          ...(c === 'metal' ? FEEL.metal : feel),
        },
    ) as unknown as PieceDyes['channels'];
  }
}

const IDENTITY: readonly number[] = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** A bone's bind matrix, from the rest pose. */
function bindMatrix(rig: Rig, b: number): number[] {
  return socketMatrix({
    bone: '',
    position: [0, 1, 2].map((k) => rig.restModelT[b * 3 + k]) as unknown as [
      number,
      number,
      number,
    ],
    rotation: [0, 1, 2, 3].map((k) => rig.restModelR[b * 4 + k]) as unknown as [
      number,
      number,
      number,
      number,
    ],
  });
}
