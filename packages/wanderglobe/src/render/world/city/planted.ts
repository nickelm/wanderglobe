/**
 * A settlement's plan as it is drawn with the forest's grown trees (WP-2.294, `settlementTrees.ts`): a
 * copy without the trees those replace, in which the lamps that hung in such a tree hang under its new
 * crown, each with its light. The plan itself is not changed.
 */
import { crownPlaces, grownKind, turned } from '../../../world/placement/crowns';
import type { HangingPlace, LeafMass } from '../../../world/placement/crowns';
import { leavesOf } from '../../../world/settlements/grown/leaves';
import type { StylePack } from '../../../world/settlements/grown/stylePack';
import type { GrownPlan, Prop } from '../../../world/settlements/grown/types';
import { FESTOON } from './festoon';

export const HUNG = {
  /** A hung lamp is of the tree within this of it (m, at the tree's scale 1). */
  reach: 4.2,
  /** The air under a lamp over the ground (m), and how much longer a lamp is than its light hangs low. */
  over: 2.2,
  length: 1.25,
  /** The least between two lamps of a tree (m). */
  gap: 1.6,
  /**
   * What a place costs (m): for each radian off the lamp's own side, for each meter higher than it need
   * be or that it lacks of room, and what it gains for each meter out from the bole and for facing outward.
   */
  aside: 2,
  high: 0.9,
  lacks: 20,
  out: 0.8,
  facing: 1,
  /** Another lamp's light is this near a lamp's own axis (m). */
  own: 0.3,
} as const;

export interface PlantedPlan {
  plan: GrownPlan;
  /** The trees the forest's stand for, with the places they have in the plan. */
  trees: Prop[];
}

/** The masses of leaves in a plan: those over its houses. */
export const massesOf = (plan: GrownPlan, pack: StylePack | null): readonly LeafMass[] =>
  plan.grown.houses.flatMap((h) => leavesOf(pack, h));

/** The plan without the trees that `draws` says are drawn elsewhere. */
export function plantedPlan(
  plan: GrownPlan,
  pack: StylePack | null,
  draws: (part: string) => boolean,
): PlantedPlan {
  const g = plan.grown;
  const trees = g.props.filter((p) => grownKind(p.part) && draws(p.part));
  if (trees.length === 0) return { plan, trees };
  const gone = new Set(trees);
  const lanterns = g.lanterns.slice();
  const hung = pack?.greens?.hung;
  const taken = new Map<Prop, HangingPlace[]>();
  const props = g.props.flatMap((p): Prop[] => {
    if (gone.has(p)) return [];
    if (p.part !== hung) return [p];
    const tree = nearest(trees, p);
    if (!tree) return [p];
    const used = taken.get(tree) ?? [];
    taken.set(tree, used);
    const light = lightOf(g.lanterns, p);
    const low = light < 0 ? 0 : p.z - g.lanterns[light + 2]!;
    const at = hangingPlace(tree, p, low * HUNG.length, used);
    if (!at) return [p];
    used.push(at);
    if (light >= 0) lanterns.splice(light, 3, at.x, at.y, at.z - low);
    return [{ ...p, x: at.x, y: at.y, z: at.z }];
  });
  return { plan: { ...plan, grown: { ...g, props, lanterns } }, trees };
}

function nearest(trees: readonly Prop[], p: Prop): Prop | null {
  let best: Prop | null = null;
  let least = Infinity;
  for (const t of trees) {
    const d = Math.hypot(t.x - p.x, t.y - p.y);
    if (d < HUNG.reach * t.scale && d < least) [best, least] = [t, d];
  }
  return best;
}

/** Where a lamp's own light is in the list of lanterns, or −1. */
function lightOf(lanterns: ArrayLike<number>, p: Prop): number {
  for (let i = 0; i + 2 < lanterns.length; i += 3) {
    const low = p.z - lanterns[i + 2]!;
    if (low < 0 || low > 4 * p.scale) continue;
    if (Math.hypot(lanterns[i]! - p.x, lanterns[i + 1]! - p.y) < HUNG.own) return i;
  }
  return -1;
}

/**
 * A place for a lamp of this length under a tree's crown, clear of the others, the ground and the leaves
 * below: on the side it hung on, low and out at the rim, where it is seen and no limb runs. Where no
 * place has all the room, the one that lacks least; never one that another lamp has.
 */
function hangingPlace(
  tree: Prop,
  p: Prop,
  length: number,
  used: readonly HangingPlace[],
): HangingPlace | null {
  let best: HangingPlace | null = null;
  let least = Infinity;
  const side = Math.atan2(p.y - tree.y, p.x - tree.x);
  for (const q of crownPlaces(tree.part.slice(5), tree.seed, tree.scale).under) {
    const at = turned(q, tree);
    const apart = Math.min(...used.map((u) => Math.hypot(u.x - at.x, u.y - at.y, u.z - at.z)));
    if (apart < 0.3) continue;
    const spare = q.z - length - HUNG.over;
    const lacks =
      Math.max(0, length + 0.2 - q.free) + Math.max(0, -spare) + Math.max(0, HUNG.gap - apart);
    const [x, y] = [at.x - tree.x, at.y - tree.y];
    const r = Math.hypot(x, y) || 1;
    const off = Math.abs(
      Math.atan2(Math.sin(Math.atan2(y, x) - side), Math.cos(Math.atan2(y, x) - side)),
    );
    const facing = (at.nx * x + at.ny * y) / r;
    const d =
      HUNG.aside * off +
      HUNG.high * Math.max(0, spare) +
      HUNG.lacks * lacks -
      HUNG.out * r -
      HUNG.facing * facing;
    if (d < least) [best, least] = [at, d];
  }
  return best;
}

/** Points on a grown crown for its small lights, as `crownPoints` has them on the older models. */
export function grownCrownPoints(p: Prop): Float32Array {
  const places = crownPlaces(p.part.slice(5), p.seed, p.scale).outside;
  const out = new Float32Array(places.length * 3);
  places.forEach((q, i) => {
    out[3 * i] = (q.x + FESTOON.off * q.nx) / p.scale;
    out[3 * i + 1] = (q.z + FESTOON.off * q.nz) / p.scale;
    out[3 * i + 2] = -(q.y + FESTOON.off * q.ny) / p.scale;
  });
  return out;
}
