/**
 * A settlement's plan as it is drawn with the forest's grown trees (WP-2.294, `settlementTrees.ts`): a
 * copy without the trees those replace, in which the lamps that hung in such a tree hang under its new
 * crown, each with its light. The plan itself is not changed.
 */
import { crownPlaces, grownKind, turned } from '../../../world/placement/crowns';
import type { HangingPlace, LeafMass } from '../../../world/placement/crowns';
import type { StylePack } from '../../../world/settlements/grown/stylePack';
import type { GrownPlan, Prop } from '../../../world/settlements/grown/types';
import { FESTOON } from './festoon';

export const HUNG = {
  /** A hung lamp is of the tree within this of it (m, at the tree's scale 1). */
  reach: 4.2,
  /** The air under a lamp over the ground (m), and how much longer a lamp is than its light hangs low. */
  over: 2.1,
  length: 1.25,
  /** The least between two lamps of a tree (m). */
  gap: 1.3,
  /** Another lamp's light is this near a lamp's own axis (m). */
  own: 0.3,
} as const;

export interface PlantedPlan {
  plan: GrownPlan;
  /** The trees the forest's stand for, with the places they have in the plan. */
  trees: Prop[];
}

/** The masses of leaves a plan gives, where it gives any. */
export const massesOf = (plan: GrownPlan): readonly LeafMass[] =>
  (plan.grown as { leafMasses?: readonly LeafMass[] }).leafMasses ?? [];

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
 * The place under a tree's crown nearest to where a lamp of this length hung, clear of the others, the
 * ground and the leaves below; where there is none such, the one with the most air under it.
 */
function hangingPlace(
  tree: Prop,
  p: Prop,
  length: number,
  used: readonly HangingPlace[],
): HangingPlace | null {
  let best: HangingPlace | null = null;
  let least = Infinity;
  let most: HangingPlace | null = null;
  for (const q of crownPlaces(tree.part.slice(5), tree.seed, tree.scale).under) {
    const at = turned(q, tree);
    if (!most || q.free > most.free) most = at;
    if (q.free < length + 0.2 || q.z < length + HUNG.over) continue;
    if (used.some((u) => Math.hypot(u.x - at.x, u.y - at.y) < HUNG.gap)) continue;
    // Low in the crown is where it is seen from.
    const d = Math.hypot(at.x - p.x, at.y - p.y) + 0.35 * (q.z - length - HUNG.over);
    if (d < least) [best, least] = [at, d];
  }
  return best ?? most;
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
