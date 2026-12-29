/**
 * Houses on posts (P-069, WP-2.212): the record's rectangle is the floor, a person's height over
 * the ground; verandas are cut from its edges and what is left is the one room. A steep roof lies
 * on the room's walls and a low skirt of the same thatch over the verandas. The skirt falls by the
 * same height on every side, so that its corners close on straight hips whatever the depths.
 */
import * as exact from '../../../core/exact';
import type { Rng } from '../../../core/rng';
import { frontOf, weighted, type Rect, type Shape, type Side } from './grammarMasses';
import type { HouseRule, RaisedRule, RoofMaterial, RoofRule } from './stylePack';
import type { House } from './types';

export interface Raised {
  rule: RaisedRule;
  floor: Rect;
  room: Rect;
  /** Depth of the veranda on each side (m), 0 for none. */
  deep: Record<Side, number>;
  /** The tall roof is hipped at both ends. */
  hip: boolean;
  /** The skirt: its height at the room's wall, and its fall to the floor's edge (m). */
  skirt: { y: number; fall: number };
  /** Where the way up and the door are along the front (build-frame x). */
  way: number;
}

/** From a floor's top to the underside of what carries it (m): no body passes higher. */
export const UNDER = 0.4;
/** The skirt starts this far under the wall heads (m), behind the tall roof's own eave. */
const TUCK = 0.45;
/** The narrowest room (m). */
const LEAST = 3.4;

export function raisedShape(
  house: House,
  rule: HouseRule,
  roof: { material: RoofMaterial; rule: RoofRule },
  r: Rng,
): Shape {
  const raised = rule.raised!;
  const floor: Rect = {
    x0: -house.halfLength,
    x1: house.halfLength,
    z0: -house.halfWidth,
    z1: house.halfWidth,
  };
  const v = r.fork('verandas');
  const deep: Record<Side, number> = { front: 0, right: 0, back: 0, left: 0 };
  const depth = (side: Side, range: readonly [number, number]) => {
    const across = side === 'front' || side === 'back';
    const spare = 2 * (across ? house.halfWidth : house.halfLength) - LEAST;
    const taken = across ? deep.front + deep.back : deep.left + deep.right;
    const d = Math.min(v.range(range[0], range[1]), spare - taken);
    deep[side] = d < 0.7 ? 0 : d;
  };
  depth('front', raised.front);
  const first: Side = v.chance(0.5) ? 'left' : 'right';
  const wants = [
    raised.round || v.chance(raised.sides),
    raised.round || v.chance(raised.sides * 0.6),
    raised.round || v.chance(raised.back),
  ];
  const party = { left: house.partyLeft, right: house.partyRight };
  const other: Side = first === 'left' ? 'right' : 'left';
  if (wants[0] && !party[first]) depth(first, raised.side);
  if (wants[1] && !party[other]) depth(other, raised.side);
  if (wants[2]) depth('back', raised.side);
  const room: Rect = {
    x0: floor.x0 + deep.left,
    x1: floor.x1 - deep.right,
    z0: floor.z0 + deep.back,
    z1: floor.z1 - deep.front,
  };
  const ridge = house.gableFront ? 'z' : 'x';
  const half = (ridge === 'x' ? room.z1 - room.z0 : room.x1 - room.x0) / 2;
  const eaves = rule.ground;
  const kind = weighted(rule.walls, (w) => w.weight, r.fork('walls')).part;
  const drop = Math.max(0.12, house.floorZ - house.lowZ);
  const free = { front: 'free', back: 'free', left: 'free', right: 'free' } as const;
  const wide = (room.x1 - room.x0) / 2 - 1.1;
  return {
    main: {
      role: 'main',
      levels: [{ ...room, y0: 0, h: eaves, kind }],
      ridge,
      sides: { ...free },
      eaves,
      top: eaves + half * exact.tan(roof.rule.pitch),
      pitch: roof.rule.pitch,
      hips: [null, null],
    },
    raised: {
      rule: raised,
      floor,
      room,
      deep,
      hip: r.fork('hips').chance(raised.hip),
      skirt: { y: eaves - TUCK, fall: deep.front * exact.tan(roof.rule.skirt ?? 0.36) },
      way: (room.x0 + room.x1) / 2 + r.fork('way').range(-1, 1) * Math.max(0, Math.min(1.6, wide)),
    },
    wing: null,
    ranges: [],
    court: null,
    stair: null,
    domes: [],
    bay: null,
    leanTo: null,
    roof,
    drop,
    front: frontOf(house, rule, drop),
  };
}
