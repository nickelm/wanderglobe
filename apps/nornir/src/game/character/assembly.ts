/**
 * From the records to what is drawn (P-051): the rules a page, a tool and a test share when they
 * put a character together from the asset manifest. Plain and headless.
 */
import type { BoneProportion, BoneRole as RigRole } from '../animation';
import type { DyeChannel, Part } from '../items';
import type { BoneProportions } from './appearance';
import type { RigidMesh, SocketFrame } from './manifest';
import type { BoneRole, People } from './peoples';

export interface PlacedMesh<M = RigidMesh> {
  mesh: M;
  part: Part;
  /** The mesh's origin in the item's grip frame (m); parts are never turned against each other. */
  offset: readonly [number, number, number];
}

/**
 * The rigid meshes of an item's parts and where they go. One part lies in the hand and is the
 * root (a sword's grip, an axe's haft, a shield's face); each part's `joints` name the part slots
 * that hang on it and where. Of a part with a mesh for each shape it takes the root's shape.
 * Parts without a rigid mesh are left out. The rigid parts of a worn item (a buckle, a pouch) do
 * not hang on each other: each goes by itself to the socket named by its part slot.
 */
export function assembleItem<M extends Omit<RigidMesh, 'file'>>(
  parts: readonly Part[],
  rigid: readonly M[],
): PlacedMesh<M>[] {
  const own = parts
    .map((part) => ({ part, meshes: rigid.filter((m) => m.part === part.id) }))
    .filter((q) => q.meshes.length > 0);
  const hung = new Set(own.flatMap((q) => Object.keys(q.meshes[0].joints ?? {})));
  const root = own.find((q) => !hung.has(q.part.slot)) ?? own[0];
  if (!root) return [];
  const shape = root.meshes[0].shape;
  const out: PlacedMesh<M>[] = [{ mesh: root.meshes[0], part: root.part, offset: [0, 0, 0] }];
  const left = own.filter((q) => q !== root);
  for (let i = 0; i < out.length; i++) {
    const { mesh, offset } = out[i];
    for (const [slot, at] of Object.entries(mesh.joints ?? {})) {
      const k = left.findIndex((q) => q.part.slot === slot);
      if (k < 0 || !at) continue;
      const [q] = left.splice(k, 1);
      const m = q.meshes.find((x) => x.shape === undefined || x.shape === shape);
      if (m)
        out.push({
          mesh: m,
          part: q.part,
          offset: [offset[0] + at[0], offset[1] + at[1], offset[2] + at[2]],
        });
    }
  }
  return out;
}

/** The place a thing of an item type hangs from: the type's own where it has one. */
export function socketFor(
  sockets: Readonly<Record<string, SocketFrame>>,
  socket: string,
  type?: string,
): SocketFrame | null {
  return (type !== undefined && sockets[`${socket}.${type}`]) || sockets[socket] || null;
}

/** The rig's bones that take each role of a body's proportions. */
export const RIG_ROLES: Readonly<Record<BoneRole, readonly RigRole[]>> = {
  pelvis: ['pelvis'],
  spine: ['spine1', 'spine2', 'spine3'],
  neck: ['neck'],
  head: ['head'],
  clavicle: ['clavicleL', 'clavicleR'],
  upperArm: ['upperArmL', 'upperArmR'],
  lowerArm: ['lowerArmL', 'lowerArmR'],
  hand: ['handL', 'handR'],
  thigh: ['thighL', 'thighR'],
  calf: ['calfL', 'calfR'],
  foot: ['footL', 'footR'],
};

/** An appearance's proportions as `createProportions` of the pose core takes them. */
export function rigProportions(
  p: BoneProportions,
  people?: Pick<People, 'bones'> | null,
): Partial<Record<RigRole, BoneProportion>> {
  const out: Partial<Record<RigRole, BoneProportion>> = {};
  for (const [role, bones] of Object.entries(RIG_ROLES))
    for (const b of bones) {
      const own = people?.bones?.[b];
      const { length, thickness } = p[role as BoneRole];
      out[b] = own
        ? { length: length * own.length, thickness: thickness * own.thickness }
        : p[role as BoneRole];
    }
  return out;
}

const toLinear = (s: number): number => (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4);
const toSrgb = (l: number): number => (l <= 0.0031308 ? 12.92 * l : 1.055 * l ** (1 / 2.4) - 0.055);

/**
 * The lips and the blush that go with a skin (sRGB hex): the accent channel of the bodies'
 * textures. `painted` is the texture set's own colors; their ratio is carried over in linear light.
 */
export function lipColor(skin: string, painted: Partial<Record<DyeChannel, string>>): string {
  const line = (h: string) => [1, 3, 5].map((i) => toLinear(parseInt(h.slice(i, i + 2), 16) / 255));
  const [s, p, a] = [skin, painted.primary ?? skin, painted.accent ?? skin].map(line);
  return (
    '#' +
    s
      .map((v, k) => Math.round(255 * toSrgb(Math.min(1, (v * a[k]) / Math.max(p[k], 1e-4)))))
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}
