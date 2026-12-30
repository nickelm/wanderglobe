/**
 * What a character is drawn from (P-051): the pieces its appearance and its gear name, in the
 * order they are merged, each with its dyes. Plain data without three or the DOM, so that a
 * worker can build from it and a test can read it.
 *
 * Two parts of it change at different times. The `mesh` half decides the vertices: a new hood or
 * another build needs a new mesh (`meshKey` differs). The `dyes` half is colors alone: another
 * dye or more wear writes a few texels. Whether a weapon is drawn changes neither.
 *
 * A plan says which files it is drawn from. Where one did not come its piece is left out before
 * anything else is decided, so that a glove that is missing hides no hand and a hat no hair.
 */
import { createRig } from '../../game/animation';
import type { Rig } from '../../game/animation';
import { ARROW_MESH, isStrung } from './bow';
import { SWING_ENTRIES } from './cloak';
import { largeFor } from './large';
import type { Large } from './large';
import { depths, stowed } from './stow';
import type { Appearance, BodyMeasures } from '../../game/character/appearance';
import { buildShare, faceOf, lookParts, skinColor } from '../../game/character/appearance';
import { assembleItem, lipColor, socketFor } from '../../game/character/assembly';
import type {
  CharacterManifest,
  RigidMesh,
  SkinnedMesh,
  SocketFrame,
} from '../../game/character/manifest';
import type { BodyFrame, Fur, People } from '../../game/character/peoples';
import type { Face, HeadId } from '../../game/character/face';
import {
  BODY_REGIONS,
  coveredRegions,
  DYE_CHANNELS,
  itemPalette,
  mixHex,
  SLOTS,
  wornMaterial,
} from '../../game/items';
import type {
  BodyRegion,
  DyeChannel,
  Equipment,
  Item,
  ItemPalette,
  Part,
  PartCatalog,
  Slot,
} from '../../game/items';
import { itemType, socketedItems } from '../../game/items';

/** The most pieces one character is merged from: rows of its block in the dye table. */
export const MAX_PIECES = 48;
/** The items that move between two sockets as they are drawn: each has a matrix of its own. */
export const HELD_SLOTS = ['mainHand', 'offHand'] as const satisfies readonly Slot[];
export type HeldSlot = (typeof HELD_SLOTS)[number];
/** After theirs: a bow's string at its middle, and the arrow (`bow.ts`). */
export const STRING_ENTRY = HELD_SLOTS.length;
export const ARROW_ENTRY = STRING_ENTRY + 1;
/** After those the cloak's (`cloak.ts`). */
export const SWING_ENTRY = ARROW_ENTRY + 1;
/** The palette's entries beyond the bones. */
export const HELD_ENTRIES = SWING_ENTRY + SWING_ENTRIES;
export const LEVELS = 3;

/** What a surface is, where the color alone does not say it. */
export type PieceKind = 'skin' | 'eye' | 'hair' | 'fur' | 'gear';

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
  /** Its texture set; where that lies in the arrays is the renderer's (`textures.ts`). */
  set: string;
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
  /** The heavy build's share. */
  build: number;
  /** A bit for each of BODY_REGIONS that is left out. */
  hide: number;
  /** How far out it is worn: of two sheets that meet, the material draws the outer one. */
  rank: number;
  /**
   * A rigid mesh: the palette entry that carries it whole, and the matrix (column-major) that
   * takes its frame into that entry's: the bind pose for a bone, the grip for a held item. The
   * middle of a bow's string goes with the entry `middle`. A held thing is drawn `large`.
   */
  rigid: { entry: number; matrix: number[]; middle?: number; large?: Large } | null;
  /** Made for the frame's own head, and worn on this people's. */
  fit?: HeadId;
  /** A cloak: the first of the entries its lower half hangs on. */
  swing?: number;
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
  /** Whether a robe hangs under the cloak, which then keeps more room. */
  robed: boolean;
  /** The files its meshes are in and the texture sets on them, by their keys. */
  needs: readonly string[];
  /** The texture sets by their ids. */
  sets: readonly string[];
  /** The files it goes without. */
  lacks: readonly string[];
}

/** What a texture set's files go by among the files (`CharacterAssets.files`). */
export const textureKey = (set: string): string => `texture/${set}`;

/** One level of a character's mesh, ready for a GPU. */
export interface BuiltLevel {
  position: Float32Array;
  /** Four a vertex, −127 to 127; the fourth is unused. */
  normal: Int8Array;
  uv: Float32Array;
  joints: Uint8Array;
  weights: Uint8Array;
  /** Four a vertex: the dye row, the way round its hem and the distance to it (`rim.ts`), the rank. */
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
export const RANK: Readonly<Record<Slot, number>> = {
  legs: 1,
  chest: 2,
  feet: 2,
  hands: 3,
  belt: 3,
  shoulders: 5,
  // A coif's collar goes under what lies on the shoulders.
  head: 2,
  cloak: 6,
  back: 9,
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
/** What is worn for a blow goes over a cloak's cape, and shows. */
const OVER_CLOAK = RANK.cloak + 2;
/** A people with a body of its own is larger, and so is what its skin comes through by. */
const OWN_BODY = 5;
const rankOf = (slot: Slot, item: Item): number =>
  slot === 'shoulders' && item.armorWeight !== 'cloth' ? OVER_CLOAK : RANK[slot];
const HANGING: ReadonlySet<Slot> = new Set<Slot>(['chest', 'belt', 'cloak']);
const OVER = new Set(['layer', 'cuff', 'knee']);
const HAIR_RANK = 1;
/** The long hair of a people with a body of its own falls over what it wears. */
const HAIR_OVER = RANK.chest + 6;

/** Sleeves end where the hands begin, some over the glove: none is cut there. */
const HANDS = 1 << BODY_REGIONS.indexOf('hands');
const HEAD = bitsOf(['hair', 'ears', 'face']);
const NECK = 1 << BODY_REGIONS.indexOf('neck');

/** A bit for each of the regions. */
function bitsOf(regions: Iterable<BodyRegion>): number {
  let bits = 0;
  for (const r of regions) bits |= 1 << BODY_REGIONS.indexOf(r);
  return bits;
}

const FEEL = {
  skin: { roughness: 0.6, metalness: 0 },
  eye: { roughness: 0.25, metalness: 0 },
  hair: { roughness: 0.65, metalness: 0 },
  horn: { roughness: 0.45, metalness: 0 },
  cloth: { roughness: 0.9, metalness: 0 },
  metal: { roughness: 0.45, metalness: 0.8 },
};

/** A coat's colors: claws and teeth are on the channel of a garment's metal, and none. */
const furDyes = (f: Fur): Record<DyeChannel, Dye> => ({
  primary: { color: f.coat, ...FEEL.hair },
  secondary: { color: f.pale, ...FEEL.hair },
  metal: { color: f.horn, ...FEEL.horn },
  accent: { color: f.bare, ...FEEL.horn },
});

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
  private readonly skinned = new Map<string, SkinnedMesh>();
  private readonly rigid: readonly RigidMesh[];
  private readonly depthOf: (part: string) => number;

  constructor(
    readonly manifest: CharacterManifest,
    readonly catalog: PartCatalog,
  ) {
    for (const m of manifest.skinned) this.skinned.set(`${m.part}/${m.frame}`, m);
    this.rigid = manifest.rigid;
    this.depthOf = depths(manifest.rigid);
    this.rigs = {
      masculine: createRig(manifest.rigs.masculine),
      feminine: createRig(manifest.rigs.feminine),
    };
  }

  /** `lacks` are the keys of the files that did not come; `kilt` what its own hide is dyed. */
  plan(
    a: Appearance,
    people: People,
    wanted: Equipment,
    lacks: ReadonlySet<string> = NONE,
    kilt: string | null = null,
  ): CharacterPlan {
    const { manifest, catalog } = this;
    const { frame } = a.body;
    const gone = new Set<string>();
    /** Whether a mesh is to be had; what it lacks is noted. */
    const there = (m: Pick<RigidMesh, 'file' | 'texture'>): boolean => {
      const without = [m.file, textureKey(m.texture)].filter((k) => lacks.has(k));
      for (const k of without) gone.add(k);
      return without.length === 0;
    };
    const equipment = lacks.size > 0 ? this.without(wanted, frame, there) : wanted;
    const needs = new Set<string>();
    const sets = new Set<string>();
    const rig = this.rigs[frame];
    const sockets = manifest.sockets[frame];
    const build = buildShare(a, people);
    // A shape's coat, in place of the person's skin and hair; nothing is worn over it.
    const fur = people.surface.furs?.[a.skin.index];
    const larger = people.held.size !== 1 && !fur ? OWN_BODY : 0;
    const pieces: MeshPiece[] = [];
    const dyes: PieceDyes[] = [];
    /** Whether a mesh was made for the frame's own head: not the body, nor what the people grows. */
    const fits = (mesh: SkinnedMesh | RigidMesh) =>
      !('kind' in mesh) || (mesh.kind !== 'body' && mesh.kind !== 'extra');
    const add = (
      mesh: SkinnedMesh | RigidMesh,
      kind: PieceKind,
      own: Partial<Record<DyeChannel, Dye>>,
      more: Partial<MeshPiece> = {},
      worn: Pick<PieceDyes, 'wear' | 'trim'> = { wear: 0, trim: null },
    ) => {
      const rough = kind === 'skin' && people.surface.kind === 'bark';
      if (pieces.length >= MAX_PIECES) return;
      sets.add(mesh.texture);
      needs.add(mesh.file).add(textureKey(mesh.texture));
      pieces.push({
        mesh: mesh.id,
        build: 'build' in mesh && mesh.build ? build : 0,
        hide: 0,
        rank: kind === 'hair' ? (larger ? HAIR_OVER : HAIR_RANK) : 0,
        rigid: null,
        ...(people.head && fits(mesh) ? { fit: people.head } : {}),
        ...more,
      });
      dyes.push({
        kind,
        set: mesh.texture,
        channels: this.channels(mesh, own, kind),
        ...worn,
        bark: rough ? 1 : 0,
        moss: rough ? people.surface.moss : 0,
      });
    };
    const skinned = (part: string) => this.skinned.get(`${part}/${frame}`);
    /** The same where the character can go without it: not the body, nor a people's own one. */
    const spare = (part: string) => {
      const m = skinned(part);
      const whole =
        m?.kind === 'body' ||
        m?.kind === 'eyes' ||
        // A shape comes whole or not at all: its people stays until then.
        people.extras.some((e) => e.id === part && (fur || e.replaces.includes('body')));
      return m && (whole || there(m)) ? m : undefined;
    };

    // ---- The body and what grows on it ----
    const covered = coveredRegions(equipment, catalog);
    const hide = bitsOf(covered);
    const skin = skinColor(a, people);
    const painted = manifest.textures.find((t) => t.id === `body.${frame}`)?.colors ?? {};
    const skinDyes = {
      primary: { color: skin, ...FEEL.skin },
      accent: { color: lipColor(skin, painted), ...FEEL.skin },
    };
    const hair = fur ? furDyes(fur) : { primary: { color: a.hair.color, ...FEEL.hair } };
    // Darker than the hair: the lashes are of the same mesh, and white ones look like paint.
    const brows = { primary: { color: mixHex(a.hair.color, BROW, 0.62), ...FEEL.hair } };
    // The pack paints an iris light: a pale one would be lost in the white of the eye.
    const eyes = { primary: { color: mixHex(a.eyes, '#0a0a0a', 0.3), ...FEEL.eye } };
    const hides = kilt === null ? null : wornMaterial(kilt, 0);
    type Look = readonly [PieceKind, Partial<Record<DyeChannel, Dye>>];
    const looks: Record<ReturnType<typeof lookParts>[number]['dye'], Look> = {
      skin: ['skin', skinDyes],
      hair: [fur ? 'fur' : 'hair', hair],
      eyes: ['eye', eyes],
      own: ['gear', {}],
      hide: ['gear', hides ? { primary: hides } : {}],
    };
    // A part the files do not have replaces nothing: the body it stands in for is drawn.
    const drawn = { ...people, extras: people.extras.filter((e) => spare(e.id)) };
    const beheaded = drawn.extras.some((e) => e.replaces.includes('head'));
    for (const { part, dye, body } of lookParts(a, drawn)) {
      const m = spare(part);
      const hairy =
        m?.kind === 'hair' ||
        people.extras.some((e) => e.id === part && e.replaces.includes('hair'));
      if (!m || (hairy && covered.has('hair'))) continue;
      const [kind, colors] = looks[dye];
      add(m, kind, m.kind === 'brows' ? brows : colors, {
        hide: body ? hide | (part === 'body' && beheaded ? HEAD : 0) : 0,
        ...(dye === 'own' || dye === 'hide' ? { rank: RANK.legs + larger + HANGS } : {}),
      });
    }

    // ---- What is worn ----
    // A garment leaves out what lies beneath one further out, as the skin does. A cape covers
    // nothing whole: it lifts with the arms.
    const coats = SLOTS.flatMap((slot) => {
      const item = equipment.items[slot];
      const over = item?.parts.flatMap((id) => catalog.get(id)?.covers ?? []) ?? [];
      return item && over.length > 0
        ? { rank: rankOf(slot, item) + larger, hide: bitsOf(over) & ~HANDS }
        : [];
    });
    // A mantle's own collar stands where that of a coat beneath it does. A people with a body of
    // its own wears bands on its arms for a mantle, which have none.
    const mantled = larger === 0 && equipment.items.shoulders?.armorWeight === 'cloth';
    const beneath = (rank: number) =>
      coats.reduce((bits, c) => (c.rank > rank ? bits | c.hide : bits), 0);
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
          rankOf(slot, item) +
          larger +
          (OVER.has(part?.slot ?? '') ? 1 : 0) +
          (HANGING.has(slot) ? HANGS : 0);
        if (m) {
          const swing = slot === 'cloak' ? { swing: rig.count + SWING_ENTRY } : {};
          const collar = mantled && slot === 'chest' ? NECK : 0;
          const hide = beneath(rank % HANGS) | collar;
          add(m, 'gear', p.channels, { rank, hide, ...swing }, worn);
          continue;
        }
        const socket = part && socketFor(sockets, part.slot, item.type);
        if (part && socket) this.hang(add, [part], p, item, rig, socket);
      }
    }

    // ---- What hangs: held things on entries of their own, the rest on its bone ----
    const held: HeldItem[] = [];
    const ends = [true, false].map((drawn) => socketedItems({ ...equipment, drawn }));
    ends[0].forEach(({ slot, item, socket }, i) => {
      const parts = item.parts.flatMap((id) => catalog.get(id) ?? []);
      const p = itemPalette(item);
      const at = [socket, ends[1][i].socket].map((place) => {
        const s = socketFor(sockets, place, item.type);
        return (
          s && stowed(rig, s, place, item, equipment.items, this.depthOf, people.held.size !== 1)
        );
      });
      const [drawn, sheathed] = at;
      if (!drawn || !sheathed) return;
      const k = (HELD_SLOTS as readonly Slot[]).indexOf(slot);
      if (k < 0) this.hang(add, parts, p, item, rig, drawn);
      else {
        const { weaponClass, offHandClass } = itemType(item.type) ?? {};
        const kind = weaponClass ?? offHandClass;
        const large = kind && largeFor(kind, people.held.size);
        this.hang(add, parts, p, item, rig, null, rig.count + k, HELD_RANK, large);
        held.push({ slot: HELD_SLOTS[k], item, drawn, sheathed });
      }
    });

    const mesh = { frame, pieces, face: fur ? {} : faceOf(a, people) };
    return {
      mesh: { ...mesh, key: JSON.stringify(mesh) },
      dyes,
      held,
      handRank: equipment.items.hands ? RANK.hands : 0,
      robed: equipment.items.chest?.type === 'robe',
      needs: [...needs],
      sets: [...sets],
      lacks: [...gone],
    };
  }

  /** The equipment without the parts whose files are not there, and the items nothing is left of. */
  private without(
    e: Equipment,
    frame: BodyFrame,
    there: (m: SkinnedMesh | RigidMesh) => boolean,
  ): Equipment {
    const items: Partial<Record<Slot, Item>> = {};
    for (const slot of SLOTS) {
      const item = e.items[slot];
      if (!item) continue;
      const parts = item.parts.filter((id) => {
        const m = this.skinned.get(`${id}/${frame}`);
        if (m) return there(m);
        const own = this.rigid.filter((r) => r.part === id);
        return own.length === 0 || own.every(there);
      });
      if (parts.length === item.parts.length) items[slot] = item;
      else if (parts.length > 0) items[slot] = { ...item, parts };
    }
    return { ...e, items };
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
    large?: Large,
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
        {
          rank,
          rigid: {
            entry: bone,
            matrix: times(base, at),
            ...(isStrung(mesh.id) ? { middle: rig.count + STRING_ENTRY } : {}),
            ...(large ? { large } : {}),
          },
        },
        // A trim follows the open edges of cloth; a blade has none.
        { wear: item.wear, trim: null },
      );
      if (!isStrung(mesh.id)) continue;
      const rigid = { entry: rig.count + ARROW_ENTRY, matrix: [...IDENTITY] };
      add(
        { ...mesh, id: ARROW_MESH },
        'gear',
        own,
        { rank, rigid },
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
    const feel =
      kind === 'gear' || kind === 'skin' ? FEEL.cloth : FEEL[kind === 'fur' ? 'hair' : kind];
    return DYE_CHANNELS.map(
      (c): Dye =>
        own[c] ?? {
          color: colors[c] ?? colors.primary ?? '#808080',
          ...(c === 'metal' ? FEEL.metal : feel),
        },
    ) as unknown as PieceDyes['channels'];
  }
}

const NONE: ReadonlySet<string> = new Set();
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
