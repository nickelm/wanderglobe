/**
 * A house the kit holds whole (P-077, WP-2.238): a temple is one shell and the room inside it, each
 * a part in one frame, and not walls and roofs laid bay by bay. What the grammar gives every other
 * house it gives this one too: a door, steps to the ground, what a body meets, a room with its
 * lights and its places. In the middle of the room stands the sign of what the town's people hold
 * to, and round it how they stand to it; where nobody has said, a hearth.
 */
import type { Rng } from '../../../core/rng';
import { houseColors } from './composeColors';
import { Draft, runOf } from './composeDraft';
import { steps } from './composeFeatures';
import {
  BOTH,
  FAR,
  type HouseBuild,
  type HouseSolid,
  type Interior,
  type PartPlacement,
  type V3,
} from './composeTypes';
import { shapeOf } from './grammarMasses';
import { Room } from './interior';
import { lamp } from './interiorHall';
import type { KitManifest, PartSolid } from './kitManifest';
import type { HouseRule, StylePack, WholeRule } from './stylePack';
import type { GrownPlan, House, TempleSign } from './types';
import { STILL, UPRIGHT } from './warp';
import type { RockKind } from '../../geology/rocks';

/** The width of the steps before its stoop, and its inner stone foot, hidden (half, m). */
const STEPS = 4.2;
const FOOT = 1.5;

/** What stands in the middle: the sign, and what is laid round it. Shunned, the place is empty. */
export function middleOf(sign: TempleSign | undefined): string[] {
  if (!sign) return ['sign-hearth'];
  return sign.stance === 'shun' ? ['round-shun'] : [`sign-${sign.aspect}`, `round-${sign.stance}`];
}

/** Writes what its people hold to on a plan's temples; whether that changed any. */
export function believe(plan: GrownPlan, sign: TempleSign | null): boolean {
  let changed = false;
  for (const h of plan.grown.houses) {
    if (h.type !== 'temple') continue;
    if (h.sign?.aspect === sign?.aspect && h.sign?.stance === sign?.stance) continue;
    changed = true;
    if (sign) h.sign = { ...sign };
    else delete h.sign;
  }
  return changed;
}

/** Whether a fire burns in the middle. */
export const burning = (sign: TempleSign | undefined): boolean =>
  !sign || (sign.aspect === 'fire' && sign.stance !== 'shun');

/** Composes a house whose rule names its parts whole. */
export function composeWhole(
  house: House,
  rule: HouseRule & { whole: WholeRule },
  pack: StylePack,
  kit: KitManifest | null,
  stone: RockKind,
  r: Rng,
): HouseBuild {
  const { whole } = rule;
  const shape = shapeOf(house, rule, pack, r.fork('shape'));
  const colors = houseColors(house, pack, stone, shape.roof.rule, r.fork('colors'));
  const d = new Draft(house, rule, pack, kit, shape, r, colors);
  const shell = d.part(whole.part).info;
  const floor = rule.plinth;
  const seed = r.fork('whole');
  const put = (id: string, at: V3, more: Partial<PartPlacement> = {}): PartPlacement => ({
    part: id,
    cls: 'shell',
    at,
    turn: UPRIGHT,
    scale: [1, 1, 1],
    seed: seed.nextUint32(),
    lods: BOTH,
    ...more,
  });
  d.parts.push(put(whole.part, [0, -floor, 0], { lods: BOTH | FAR }));
  const main = shape.main.levels[0]!;
  const front = runOf(main, 'front');
  const door = shell.anchors.door ?? [0, floor, main.z1];
  steps(d, { ...front, z: door[2] }, front.length / 2, STEPS, whole.before, -shape.front);
  const standing = house.state !== 'burnt' && house.state !== 'ruined';
  // Lanterns on the porch's posts: whoever needs a healer at night finds the door.
  const lamps: V3[] = [];
  const bracket = pack.props?.['lantern-bracket'] ?? 'lantern-bracket';
  for (let k = 0; standing && shell.anchors[`lamp-${k}`]; k++) {
    const [x, y, z] = shell.anchors[`lamp-${k}`]!;
    const [lx, ly, lz] = d.part(bracket).info.anchors.lamp ?? [0, 0.2, 0.3];
    d.parts.push(put(bracket, [x, y - floor, z], { cls: 'detail' }));
    lamps.push([x + lx, y - floor + ly, z + lz]);
  }
  const [width, height] = shell.opening ?? [2.4, 3];
  const high = rule.ground;
  return {
    type: house.type,
    state: house.state,
    seed: house.seed,
    // Its shell stands whatever befalls it, and the roof on it.
    roof: shape.roof.material ?? rule.roof[0]![0],
    parts: d.parts,
    faces: d.faces,
    boxes: d.boxes,
    clips: [],
    roofs: [],
    slabs: (shell.roofs ?? []).map(({ at: [x, y, z], down: [dx, dz], ...r }) => {
      const l = Math.sqrt(dx * dx + dz * dz);
      return {
        what: 'roof',
        at: [x, y - floor, z] as V3,
        down: [dx / l, dz / l] as [number, number],
        ...r,
      };
    }),
    warp: STILL,
    colors,
    doors: [
      {
        at: [door[0], 0, door[2]],
        out: [0, 0, 1],
        width,
        height,
        main: true,
        ground: -shape.front,
        open: true,
        part: 0,
      },
    ],
    // It rises through the opening.
    smokes: burning(house.sign) ? [[0, whole.room.top, 0]] : [],
    lamps,
    signs: [],
    footprint: [[main.x0, -main.z1, main.x1, -main.z1, main.x1, -main.z0, main.x0, -main.z0]],
    masses: [
      {
        x0: main.x0,
        x1: main.x1,
        z0: main.z0,
        z1: main.z1,
        y0: -shape.drop,
        y1: high,
        ridge: 'z',
        top: shell.max[1] - floor,
        wall: shell.slots.includes('stone') ? 'stone' : 'board',
      },
    ],
    outside: [...d.outside, ...solidsOf(whole.part, shell.solids, -floor)],
    stands: [],
    base: { x0: -FOOT, x1: FOOT, z0: -FOOT, z1: FOOT },
    bay: false,
    soot: null,
    drop: shape.drop,
    lit: standing && house.state !== 'abandoned' ? (rule.lit ?? 0.35) : 0,
    late: rule.late ?? 1,
    interior: inside(d, whole, put, house),
  };
}

/** A part's collision boxes, set down in the build frame `y` m up. */
function solidsOf(what: string, solids: readonly PartSolid[] = [], y = 0): HouseSolid[] {
  return solids.map((s) => ({
    what,
    cls: s.kind,
    x: s.at[0],
    z: s.at[2],
    halfX: s.half[0],
    halfZ: s.half[2],
    base: y + s.at[1] - s.half[1],
    top: y + s.at[1] + s.half[1],
    ...(s.turn ? { turn: s.turn } : {}),
  }));
}

/** Its room: what the kit built of it, the middle, lamps on cords, and who stands where. */
function inside(
  d: Draft,
  whole: WholeRule,
  put: (id: string, at: V3, more?: Partial<PartPlacement>) => PartPlacement,
  house: House,
): Interior {
  const floor = d.rule.plinth;
  const own = d.part(whole.inside).info;
  const on = (p: readonly number[] | undefined): V3 | null =>
    p ? [p[0]!, p[1]! - floor, p[2]!] : null;
  const room = new Room(d);
  const parts = [put(whole.inside, [0, -floor, 0])];
  room.solids.push(...solidsOf(whole.inside, own.solids, -floor));
  const middle = on(own.anchors.sign) ?? [0, 0, 0];
  let fire: Interior['fire'];
  let glows = false;
  for (const id of middleOf(house.sign)) {
    const { info, real } = d.part(id);
    if (!real) continue;
    parts.push(put(id, middle, { glow: true }));
    room.solids.push(...solidsOf(id, info.solids, middle[1]));
    for (const [name, a] of Object.entries(info.anchors)) {
      const at: V3 = [middle[0] + a[0], middle[1] + a[1], middle[2] + a[2]];
      if (name === 'fire') {
        fire = { at, along: [1, 0, 0], count: 1, apart: 0 };
        room.lights.push({ at: [at[0], at[1] + 0.5, at[2]], kind: 'hearth', strength: 1.7 });
      } else if (name === 'glow' || name === 'lamp') {
        room.lights.push({ at, kind: 'lamp', strength: name === 'glow' ? 1 : 0.4 });
      } else continue;
      glows = true;
    }
  }
  if (!glows) room.lights.push({ at: [0, 2.2, 0], kind: 'lamp', strength: 0.5 });
  for (let k = 0; own.anchors[`lamp-${k}`]; k++) {
    const [x, y, z] = on(own.anchors[`lamp-${k}`])!;
    // The sick lie here, and healers see to them at night.
    lamp(room, x, y, z, 1);
  }
  const { x, z, top, cut } = whole.room;
  const door = d.part(whole.part).info.anchors.door?.[2] ?? z;
  room.spots.push({ what: 'entry', at: [0, 0, door - 0.95], facing: [0, 0, -1] });
  for (let k = 0; own.anchors[`healer-${k}`]; k++) {
    const at = on(own.anchors[`healer-${k}`])!;
    const to = on(own.anchors[`healer-${k}-to`])!;
    const [dx, dz] = [to[0] - at[0], to[2] - at[2]];
    const l = Math.sqrt(dx * dx + dz * dz);
    room.spots.push({ what: 'healer', at, facing: [dx / l, 0, dz / l] });
  }
  const rise = own.anchors['pane-rise']?.[1] ?? 0;
  const windows: NonNullable<Interior['windows']> = [];
  for (let k = 0; own.anchors[`pane-${k}`]; k++) {
    const at = on(own.anchors[`pane-${k}`])!;
    const side = on(own.anchors[`pane-${k}-side`])!;
    windows.push({ at, across: [side[0] - at[0], 0, side[2] - at[2]], up: [0, rise, 0] });
  }
  return {
    faces: room.faces,
    boxes: room.boxes,
    parts,
    lights: room.lights,
    ...(fire ? { fire } : {}),
    rooms: [{ min: [-x, 0, -z], max: [x, top, z] }],
    windows,
    open: whole.open,
    ...(cut ? { cut } : {}),
    // Ice lights the room pale, whatever burns beside it.
    ...(house.sign?.aspect === 'ice' && glows ? { tint: [0.6, 0.72, 0.82] as V3 } : {}),
    solids: room.solids,
    spots: room.spots,
  };
}
