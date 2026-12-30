/**
 * Where things hang on a dressed body (P-051). The sockets are measured on a lean outfit; here a
 * thing gives way to what is worn beneath it: long arms go to a pack's side, a shield over the
 * pack, a bow over the quiver, and all of it lies on the cloak, which stands off the back. A blade
 * at the hip leans out over a skirt, and an axe or a mace hangs so far down that its head is at the waist. Worked out once, when the gear changes.
 */
import type { Rig } from '../../game/animation';
import { quatMul, rotate } from '../../game/animation/math';
import type { RigidMesh, SocketFrame } from '../../game/character/manifest';
import type { Equipment, Item } from '../../game/items';

export const STOW_TUNING = {
  /** Under a cloak: how far the back's things move out, and lean away below the shoulders (m, rad). */
  cloak: { out: 0.022, lean: 0.24 },
  /** The same for a shield, which is hollow and lies over the folds. */
  shieldOnCloak: { out: -0.02, lean: 0.1 },
  /** The same for a pack or a quiver, which is short and lies on the cape. */
  packOnCloak: { out: 0.03, lean: 0.14 },
  /** Long arms beside a pack: from the middle of the back, and behind it (m). */
  beside: { x: 0.19, z: 0.11 },
  /** How far a shield's hollow takes the pack in (m). */
  hollow: 0.05,
  /**
   * An axe or a mace at the hip: its head, so far up the haft from the grip (m, as large as it is
   * drawn: `HELD_LARGE`, D-1219), is at the waist, so far over the pelvis and before it; the haft
   * runs back along the thigh (rad), as a blade does, and so clears a small one's ground.
   */
  hafted: { types: ['axe', 'mace'], head: 0.6, over: -0.08, before: -0.02, back: 0.5 },
  /** How far a thing at the hip leans out over each skirt, below the waist (rad). */
  skirts: { robe: 0.24, hauberk: 0.08, cuirass: 0.08 } as Readonly<Record<string, number>>,
} as const;

/**
 * What hangs from a socket on someone who wears `worn`. `depthOf` is how far a part
 * stands out; `own` says that the sockets are on a body of its own, a troll's, which is as tall as its axe.
 */
export function stowed(
  rig: Rig,
  socket: SocketFrame,
  place: string,
  item: Item,
  worn: Equipment['items'],
  depthOf: (part: string) => number,
  own = false,
): SocketFrame {
  const T = STOW_TUNING;
  if (place.startsWith('hip')) {
    const lean = T.skirts[worn.chest?.type ?? ''] ?? 0;
    const hafted = !own && T.hafted.types.some((t) => t === item.type);
    if (lean === 0 && !hafted) return socket;
    const f = inModel(rig, socket);
    if (hafted) {
      const { head, over, before, back } = T.hafted;
      turnAbout(f, f.t, [back, 0, 0]);
      const up = [0, 0, 0];
      rotate(up, 0, f.r, 0, 0, head, 0);
      f.t[1] = rig.restModelT[rig.role.pelvis * 3 + 1] + over - up[1];
      f.t[2] = before - up[2];
    }
    if (lean === 0) return inBone(rig, socket.bone, f);
    // About a line along the waist, to the side the thing hangs on.
    const waist = rig.restModelT[rig.role.pelvis * 3 + 1] + 0.12;
    turnAbout(f, [Math.sign(f.t[0]) * WAIST, waist, 0], [0, 0, Math.sign(f.t[0]) * lean]);
    return inBone(rig, socket.bone, f);
  }
  if (!place.startsWith('back')) return socket;
  const low = place === 'back_low';
  const { cloak, back } = worn;
  const load = !low && back && back !== item ? depthOf(back.parts[0]) : 0;
  if (!cloak && load === 0) return socket;
  const f = inModel(rig, socket);
  const shoulder = rig.restModelT[rig.role.upperArmL * 3 + 1];
  if (cloak) {
    const { out, lean } = low
      ? T.packOnCloak
      : item.type === 'shield' && load === 0
        ? T.shieldOnCloak
        : T.cloak;
    turnAbout(f, [0, shoulder, f.t[2]], [lean, 0, 0]);
    f.t[2] -= out;
  }
  if (load === 0) return inBone(rig, socket.bone, f);
  if (item.type === 'shield') f.t[2] -= load - T.hollow;
  else if (back!.type === 'quiver') f.t[2] -= load;
  else {
    // Upright at the pack's side, the way up it had.
    const side = Math.sign(
      f.t[0] + 1e-3 * (item.type === 'staff' || item.type === 'spear' ? 1 : -1),
    );
    const up = [0, 0, 0];
    rotate(up, 0, f.r, 0, 0, 1, 0);
    turnAbout(f, f.t, [0, 0, Math.atan2(up[0], Math.abs(up[1])) * Math.sign(up[1])]);
    f.t[0] = side * T.beside.x;
    f.t[2] -= T.beside.z;
  }
  return inBone(rig, socket.bone, f);
}

/** Half a waist's width (m). */
const WAIST = 0.17;

interface Placed {
  t: number[];
  r: number[];
}

/** The socket in the model space of the bind pose. */
function inModel(rig: Rig, s: SocketFrame): Placed {
  const b = rig.index(s.bone);
  const t = [0, 0, 0];
  const r = [0, 0, 0, 1];
  rotate(t, 0, rig.restModelR, b * 4, s.position[0], s.position[1], s.position[2]);
  for (let k = 0; k < 3; k++) t[k] += rig.restModelT[b * 3 + k];
  quatMul(r, 0, rig.restModelR, b * 4, s.rotation, 0);
  return { t, r };
}

function inBone(rig: Rig, bone: string, f: Placed): SocketFrame {
  const b = rig.index(bone) * 4;
  const [x, y, z, w] = [0, 1, 2, 3].map((k) => rig.restModelR[b + k]);
  const back = [-x, -y, -z, w];
  const d = [0, 1, 2].map((k) => f.t[k] - rig.restModelT[(b / 4) * 3 + k]);
  const position: [number, number, number] = [0, 0, 0];
  rotate(position, 0, back, 0, d[0], d[1], d[2]);
  const rotation: [number, number, number, number] = [0, 0, 0, 1];
  quatMul(rotation, 0, back, 0, f.r, 0);
  return { bone, position, rotation };
}

/** Turns a place about a point, by an angle about one of the axes (rad). */
function turnAbout(f: Placed, pivot: readonly number[], by: readonly number[]): void {
  const a = Math.hypot(...by);
  if (a === 0) return;
  const s = Math.sin(a / 2) / a;
  const q = [by[0] * s, by[1] * s, by[2] * s, Math.cos(a / 2)];
  const p = [...pivot];
  const d = [0, 1, 2].map((k) => f.t[k] - p[k]);
  rotate(f.t, 0, q, 0, d[0], d[1], d[2]);
  for (let k = 0; k < 3; k++) f.t[k] += p[k];
  const r = [0, 0, 0, 1];
  quatMul(r, 0, q, 0, f.r, 0);
  f.r = r;
}

/** How far a rigid part stands out from its socket (m). */
export const depths = (rigid: readonly RigidMesh[]): ((part: string) => number) => {
  const by = new Map(rigid.map((m) => [m.part, m.max[2]]));
  return (part) => by.get(part) ?? 0;
};
