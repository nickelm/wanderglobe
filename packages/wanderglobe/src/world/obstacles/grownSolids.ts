/**
 * What a body meets of a settlement that grew (P-065): its houses as the grammar composes them, the
 * inn one can enter with its walls, floors and stair, and the solids the kit's manifest gives each
 * thing out of doors, the town's wall and gates among them. Everything stands at the plan's own
 * heights, on the ground its edits lay, so no ground is read.
 *
 * A village on piles (P-068), and a port's harbor (WP-2.201), adds its decks, rails, piles, ramp and steps (`pileSolids`), and its
 * boats: a solid stands still, so a boat is met from its keel at low water to its side at high.
 * The bridges of a settlement on two banks (WP-2.234) are met the same way (`bridgeSolids`).
 */
import * as exact from '../../core/exact';
import type { Vec3d } from '../../core/vec3d';
import { bridgeSolids } from '../settlements/grown/bridges';
import { buildHouse, kitOf, PACKS } from '../settlements/grown/packs';
import { houseSolids } from '../settlements/grown/solids';
import type { PlanSolid } from '../settlements/grown/solids';
import type { GrownPlan, Prop, TempleSign } from '../settlements/grown/types';
import { pileSolids } from '../structures/piles';
import type { PileSolid } from '../structures/piles';
import { box, round } from './solid';
import type { Solid } from './solid';

/** A trunk's radius per scale, and how high it is met (m). */
const TRUNK = { radius: 0.24, top: 6, foot: 1 };
/** How far a house's solids may lie from its middle (m), and a prop's from its own. */
const REACH = { house: 24, prop: 8 };

/** Houses are composed once, when a body first comes near. */
const composed = new WeakMap<GrownPlan, Map<number, { sign?: TempleSign; list: PlanSolid[] }>>();

/** What a body meets of one house of a plan. */
export function solidsOf(plan: GrownPlan, index: number): PlanSolid[] {
  let own = composed.get(plan);
  if (!own) composed.set(plan, (own = new Map()));
  const house = plan.grown.houses[index]!;
  const known = own.get(index);
  // What stands in a temple's middle follows its people's faith.
  if (
    known &&
    known.sign?.aspect === house.sign?.aspect &&
    known.sign?.stance === house.sign?.stance
  )
    return known.list;
  const build = buildHouse(house, PACKS[plan.grown.pack]!, plan.grown.past.stone);
  const list = houseSolids(house, build);
  own.set(index, { list, ...(house.sign ? { sign: house.sign } : {}) });
  return list;
}

/** The decks' and the bridges' solids, made once a plan. */
const decked = new WeakMap<GrownPlan, PileSolid[]>();

function deckSolids(plan: GrownPlan): readonly PileSolid[] {
  const { piles = plan.grown.harbor, bridges = [] } = plan.grown;
  if (!piles && !bridges.length) return [];
  let list = decked.get(plan);
  if (!list) {
    list = [...(piles ? pileSolids(piles) : []), ...bridges.flatMap(bridgeSolids)];
    decked.set(plan, list);
  }
  return list;
}

export function grownSolids(
  plan: GrownPlan,
  near: (x: number, y: number, r: number) => boolean,
  dir: (x: number, y: number) => Vec3d,
  way: (angle: number) => Vec3d,
  put: (s: Solid) => void,
  mine: (d: Readonly<Vec3d>) => boolean,
): void {
  const { houses, props } = plan.grown;
  const place = (q: PlanSolid, grade = 0): void => {
    if (!near(q.x, q.y, 0)) return;
    const d = dir(q.x, q.y);
    if (!mine(d)) return;
    const opts = grade ? { grade } : {};
    put(box(q.what, q.cls, d, way(q.angle), q.halfLength, q.halfWidth, q.base, q.top, opts));
  };
  houses.forEach((h, k) => {
    if (near(h.x, h.y, REACH.house)) for (const q of solidsOf(plan, k)) place(q);
  });
  const kit = kitOf(PACKS[plan.grown.pack]!);
  for (const p of props) {
    if (!p.solid || !near(p.x, p.y, REACH.prop)) continue;
    if (p.part.includes(':')) {
      if (near(p.x, p.y, 0)) {
        const d = dir(p.x, p.y);
        if (mine(d))
          put(round('tree', 'block', d, TRUNK.radius * p.scale, p.z - TRUNK.foot, p.z + TRUNK.top));
      }
      continue;
    }
    for (const q of propSolids(p, kit?.parts[p.part]?.solids ?? [])) place(q, p.grade);
  }
  for (const q of deckSolids(plan)) {
    if (!near(q.x, q.y, 0)) continue;
    const d = dir(q.x, q.y);
    if (!mine(d)) continue;
    put(
      q.radius > 0
        ? round(q.what, q.cls, d, q.radius, q.base, q.top, q.open)
        : box(q.what, q.cls, d, way(q.angle), q.halfLength, q.halfWidth, q.base, q.top, {
            grade: q.grade,
            open: q.open,
          }),
    );
  }
  const { boats = [], lowWater = 0, highWater = 0 } = plan.grown.piles ?? plan.grown.harbor ?? {};
  for (const p of boats)
    if (near(p.x, p.y, REACH.prop))
      for (const q of propSolids(p, kit?.parts[p.part]?.solids ?? []))
        place({ ...q, base: q.base + lowWater, top: q.top + highWater });
}

type PartSolid = NonNullable<
  NonNullable<ReturnType<typeof kitOf>>['parts'][string]['solids']
>[number];

/** A part's boxes where a prop stands. */
function propSolids(p: Prop, solids: readonly PartSolid[]): PlanSolid[] {
  const c = exact.cos(p.angle);
  const s = exact.sin(p.angle);
  return solids.map((q) => {
    const u = q.at[0]! * p.stretch * p.scale;
    const v = q.at[2]! * p.scale;
    const z = p.z + p.grade * u + q.at[1]! * p.scale;
    const half = q.half[1]! * p.scale;
    return {
      what: p.part,
      cls: q.kind,
      x: p.x + c * u + s * v,
      y: p.y + s * u - c * v,
      angle: p.angle + (q.turn ?? 0),
      halfLength: q.half[0]! * p.stretch * p.scale,
      halfWidth: q.half[2]! * p.scale,
      base: z - half,
      top: z + half,
    };
  });
}
