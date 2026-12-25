/**
 * Naming: every named feature, every settlement, every pass and coast road and
 * every bridge gets a name from `rng(seed, "names")`.
 *
 * - **Naming regions.** One flavor per land node for now (design open question).
 *   Landmass nodes, largest first, cycle through the land flavors in an order
 *   shuffled by `names/flavors`; archipelago nodes take the island flavor. Water
 *   and small islands in no node take the flavor of the node whose land is nearest
 *   (the feature's `region`).
 * - **Streams.** Features draw from `names/features` in id order, settlements from
 *   `names/settlements` in placement order, routes from `names/roads` in route
 *   order, so a change in one
 *   list leaves the others' names alone.
 * - **Generic terms.** See `featureName`.
 */
import * as exact from '../../core/exact';
import { rng } from '../../core/rng';
import type { WorldSeed } from '../../core/rng';
import {
  BridgeKind,
  FeatureKind,
  hamletStart,
  RouteKind,
  STRAIT_MAX_WIDTH,
  WonderKind,
} from '../graph/graph';
import type { BridgeList, SettlementList, WorldGraph } from '../graph/graph';
import type { WorldGiven } from '../graph/given';
import { CountryNames } from './country';
import { ISLAND_FLAVOR, LAND_FLAVORS } from './flavors';
import { Toponymy } from './toponymy';

export { FLAVORS } from './flavors';
export { Toponymy } from './toponymy';
export { labelText } from '../graph/graph';

/** Flavor per land node. */
export function assignFlavors(graph: WorldGraph, seed: WorldSeed): Uint8Array {
  const r = rng(seed, 'names').fork('flavors');
  const order = [...LAND_FLAVORS];
  for (let i = order.length - 1; i > 0; i--) {
    const j = r.int(i + 1);
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  const out = new Uint8Array(graph.nodes.length);
  const land = graph.nodes
    .map((n, id) => ({ n, id }))
    .filter((x) => x.n.kind === 'landmass')
    .sort((a, b) => b.n.area - a.n.area || a.id - b.id);
  land.forEach((x, i) => (out[x.id] = order[i % order.length]!));
  graph.nodes.forEach((n, id) => {
    if (n.kind === 'archipelago') out[id] = ISLAND_FLAVOR;
  });
  return out;
}

/** A feature's full name from a fresh proper name (or land name). */
export function featureName(
  t: Toponymy,
  kind: FeatureKind,
  flavor: number,
  info: { size: number; measure: number; parent: number },
): string {
  const pick = (a: string, b: string) => (t.chance(0.5) ? a : b);
  switch (kind) {
    case FeatureKind.Continent:
      return t.land(flavor);
    case FeatureKind.Island:
      return info.size < 20_000e6 ? `${t.proper(flavor)} Island` : t.land(flavor);
    case FeatureKind.Archipelago:
      return `the ${t.proper(flavor)} Islands`;
    case FeatureKind.Ocean:
      return `the ${t.proper(flavor)} Ocean`;
    case FeatureKind.Sea:
      return `the ${t.proper(flavor)} Sea`;
    case FeatureKind.Bay:
      return info.size >= 15_000e6 ? `the Gulf of ${t.proper(flavor)}` : `${t.proper(flavor)} Bay`;
    case FeatureKind.Strait:
      return info.measure < STRAIT_MAX_WIDTH / 4
        ? `the ${t.proper(flavor)} Narrows`
        : `the ${t.proper(flavor)} Strait`;
    case FeatureKind.Lake:
      return `Lake ${t.proper(flavor)}`;
    case FeatureKind.Range:
      return `the ${t.proper(flavor)} ${pick('Range', 'Mountains')}`;
    case FeatureKind.Peak:
      return `Mount ${t.proper(flavor)}`;
    case FeatureKind.Hills:
      return `the ${t.proper(flavor)} Hills`;
    case FeatureKind.Plain:
      return `the ${t.proper(flavor)} Plain`;
    case FeatureKind.Plateau:
      return `the ${t.proper(flavor)} Plateau`;
    case FeatureKind.Desert:
      return info.measure >= 0.5
        ? `the ${t.proper(flavor)} Desert`
        : `the ${t.proper(flavor)} Waste`;
    case FeatureKind.Forest:
      return info.size < 60_000e6
        ? `the ${t.proper(flavor)} Woods`
        : `the ${t.proper(flavor)} Forest`;
    case FeatureKind.Wetland:
      return `the ${t.proper(flavor)} ${pick('Marshes', 'Fens')}`;
    case FeatureKind.River:
      return `the ${t.proper(flavor)} River`;
    case FeatureKind.SaltFlat:
      return info.size >= 1_000e6 ? `the ${t.proper(flavor)} Salt Flat` : `${t.proper(flavor)} Pan`;
    case FeatureKind.Wonder:
      return wonderName(t, info.measure as WonderKind, flavor);
  }
}

/** A natural wonder's name by its kind. */
export function wonderName(t: Toponymy, kind: WonderKind, flavor: number): string {
  const p = t.proper(flavor);
  switch (kind) {
    case WonderKind.Tepui:
      return `Mount ${p}`;
    case WonderKind.GiantFalls:
      return `the ${p} Falls`;
    case WonderKind.KarstBay:
      return `the ${p} Towers`;
    case WonderKind.PillarForest:
      return `the ${p} Pillars`;
    case WonderKind.SaltLake:
      return `the Pink Lake of ${p}`;
    case WonderKind.Travertine:
      return `the ${p} Terraces`;
    case WonderKind.CraterLake:
      return `${p} Crater`;
    case WonderKind.CalvingGlacier:
      return `the ${p} Glacier`;
    case WonderKind.MineralHills:
      return `the Painted Hills of ${p}`;
    case WonderKind.Monolith:
      return `${p} Rock`;
    case WonderKind.BlueHole:
      return `the Blue Hole of ${p}`;
    case WonderKind.BasaltCauseway:
      return `the ${p} Causeway`;
    default:
      return `the ${p} Wonder`;
  }
}

/** Bridges take the name of a village, town or city within this distance (m). */
export const BRIDGE_TOWN_REACH = 20e3;

const ROMAN = ['', '', ' II', ' III', ' IV', ' V', ' VI', ' VII', ' VIII', ' IX', ' X'];

/**
 * Names the bridges of `b` in place: after the nearest town within
 * BRIDGE_TOWN_REACH ("Brann Bridge", of any kind), else a
 * fresh name in the nearest town's flavor; a name already in `used` takes a
 * numeral ("Brann Bridge II").
 */
export function nameBridges(
  b: BridgeList,
  s: SettlementList,
  graph: Pick<WorldGraph, 'nodes' | 'radius'>,
  t: Toponymy,
  used: Set<string>,
): void {
  for (let i = 0; i < b.cells.length; i++) {
    const place = placeNear(
      b.points[i * 3]!,
      b.points[i * 3 + 1]!,
      b.points[i * 3 + 2]!,
      s,
      graph,
      t,
    );
    b.names[i] = unique(`${place} Bridge`, used);
  }
}

/** The name of the town within BRIDGE_TOWN_REACH of a unit direction, else a fresh name in the nearest town's flavor. */
function placeNear(
  px: number,
  py: number,
  pz: number,
  s: SettlementList,
  graph: Pick<WorldGraph, 'nodes' | 'radius'>,
  t: Toponymy,
): string {
  let best = -1;
  let bestDot = -2;
  // Villages and larger: a bridge is not named after a hamlet.
  const count = hamletStart(s);
  for (let k = 0; k < count; k++) {
    const d = px * s.points[k * 3]! + py * s.points[k * 3 + 1]! + pz * s.points[k * 3 + 2]!;
    if (d > bestDot) {
      bestDot = d;
      best = k;
    }
  }
  const dist = best >= 0 ? exact.acos(Math.min(1, bestDot)) * graph.radius : Infinity;
  const node = best >= 0 ? s.node[best]! : -1;
  const flavor = node >= 0 ? graph.nodes[node]!.flavor : LAND_FLAVORS[0]!;
  return dist <= BRIDGE_TOWN_REACH ? s.names[best]! : t.proper(flavor);
}

/** `stem`, or with a numeral where `used` has it ("Brann Bridge II"); added to `used`. */
function unique(stem: string, used: Set<string>): string {
  let name = stem;
  for (let n = 2; used.has(name); n++)
    name = n < ROMAN.length ? `${stem}${ROMAN[n]}` : `${stem} ${n}`;
  used.add(name);
  return name;
}

/**
 * Names the bridges over dry valleys of the aligned roads (`archSites`), from their own
 * stream: a stone bridge of arches after the nearest town ("the Kessar Arches"), a rope
 * bridge like a river bridge ("Kessar Bridge"), unique among the world's bridges.
 */
export function nameArches(
  sites: readonly { center: { x: number; y: number; z: number }; kind: number }[],
  graph: Pick<WorldGraph, 'nodes' | 'radius' | 'settlements' | 'bridges'>,
  seed: WorldSeed,
): string[] {
  const t = new Toponymy(rng(seed, 'names').fork('arches'));
  const used = new Set(graph.bridges.names);
  return sites.map((site) => {
    const { x, y, z } = site.center;
    const place = placeNear(x, y, z, graph.settlements, graph, t);
    return unique(site.kind === BridgeKind.Rope ? `${place} Bridge` : `the ${place} Arches`, used);
  });
}

/**
 * Names for a culture's hamlets, in the order given; those borne already are passed over the first
 * time round. A list that runs out begins again: hamlets far apart may well be called the same.
 */
function folkNames(names: readonly string[], taken: ReadonlySet<string>): () => string | undefined {
  const free = names.filter((name) => !taken.has(name));
  let k = 0;
  return () => (free.length > 0 ? free[k++ % free.length] : undefined);
}

/**
 * Names features, settlements, corridors and pass and coast roads in place. What was given its
 * name (`WorldGiven`) keeps it; the rest draws from its stream as without.
 */
export function nameWorld(graph: WorldGraph, seed: WorldSeed, given: WorldGiven = {}): void {
  const flavors = assignFlavors(graph, seed);
  graph.nodes.forEach((n, id) => (n.flavor = flavors[id]!));
  const flavorOf = (region: number) => (region >= 0 ? flavors[region]! : LAND_FLAVORS[0]!);
  const base = rng(seed, 'names');

  // One generator keeps every name in the world unique; each list has its own stream.
  const f = graph.features;
  const tf = new Toponymy(base.fork('features'));
  for (let i = 0; i < f.count; i++) {
    if (f.kind[i] === FeatureKind.Wonder) continue;
    f.names[i] = featureName(tf, f.kind[i] as FeatureKind, flavorOf(f.region[i]!), {
      size: f.size[i]!,
      measure: f.measure[i]!,
      parent: f.parent[i]!,
    });
  }
  // Where no one had a name for it, the feature is called after the country it lies in.
  if (given.featureNames) f.names = f.names.map((name, i) => given.featureNames![i] || name);
  const country = given.cultures && new CountryNames(given, graph);
  if (country)
    for (let i = 0; i < f.count; i++) {
      if (given.featureNames?.[i] || f.kind[i] === FeatureKind.Wonder) continue;
      country.serve(tf, f.anchor, i * 3);
      f.names[i] = featureName(tf, f.kind[i] as FeatureKind, flavorOf(f.region[i]!), {
        size: f.size[i]!,
        measure: f.measure[i]!,
        parent: f.parent[i]!,
      });
    }
  // Natural wonders from their own stream, so the others keep their names.
  const tw = new Toponymy(base.fork('wonders'));
  for (let i = 0; i < f.count; i++) {
    if (f.kind[i] !== FeatureKind.Wonder) continue;
    f.names[i] =
      given.featureNames?.[i] || wonderName(tw, f.measure[i] as WonderKind, flavorOf(f.region[i]!));
  }

  const s = graph.settlements;
  const ts = new Toponymy(base.fork('settlements'));
  const taken = new Set(f.names);
  for (const name of given.settlements?.names ?? []) if (name) taken.add(name);
  const pools = (given.cultures ?? []).map((c) => folkNames(c.names ?? [], taken));
  for (let i = 0; i < s.cells.length; i++) {
    const own = given.settlements?.names?.[s.given?.[i] ?? -1] || pools[s.culture?.[i] ?? -1]?.();
    if (own) {
      s.names[i] = own;
      continue;
    }
    let name = ts.town(flavorOf(s.node[i]!));
    while (taken.has(name)) name = ts.town(flavorOf(s.node[i]!));
    taken.add(name);
    s.names[i] = name;
  }

  const tr = new Toponymy(base.fork('roads'));
  const rt = graph.routes;
  for (let i = 0; i < rt.count; i++) {
    const kind = rt.kind[i];
    if (kind !== RouteKind.Pass && kind !== RouteKind.Coast) continue;
    const generic = kind === RouteKind.Pass ? 'Pass Road' : 'Coast Road';
    const flavor = flavorOf(rt.region[i]!);
    country?.serve(tr, graph.roads.points, graph.roads.offsets[rt.roads[rt.offsets[i]!]!]! * 3);
    let name = `the ${tr.proper(flavor)} ${generic}`;
    while (taken.has(name)) name = `the ${tr.proper(flavor)} ${generic}`;
    taken.add(name);
    rt.names[i] = name;
  }

  // Bridges, from their own stream.
  const tb = new Toponymy(base.fork('bridges'));
  nameBridges(graph.bridges, s, graph, tb, new Set<string>());
}
