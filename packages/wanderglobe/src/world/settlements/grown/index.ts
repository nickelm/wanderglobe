/**
 * The grown settlement planner (P-065): a pure function of the settlement's input, the ground it
 * stands on, its past, a style pack and the seed. It founds the place at its reason, lays the
 * first ways, and lets it grow era by era.
 */
import * as exact from '../../../core/exact';
import { rng } from '../../../core/rng';
import type { WorldSeed } from '../../../core/rng';
import type { SettlementInput } from '../types';
import { District, Ground, Tier } from '../types';
import { blocksOf, buildingOf, landmarksOf, measure, placesOf, streetsOf } from './base';
import { layBeds } from './beds';
import { BRIDGE, raiseBridge } from './bridges';
import type { TownBridge } from './bridges';
import { layCrossings } from './crossings';
import type { Beds } from './beds';
import { layDefenses } from './defenses';
import { erasOf } from './eras';
import type { Era } from './eras';
import { gameData } from './gameData';
import { kitId } from './grammarParts';
import { boathouses, housed, housesFor, settle } from './growth';
import { markBacks } from './backs';
import { buildHouses, buildYards } from './houses';
import { inDesert } from './desert';
import { dressGreen, dressGround } from './dressing';
import { cutTerraces, finishedGround, setFloors } from './levels';
import { onLine } from './lines';
import { bringLife } from './life';
import { linkUp } from './links';
import { nameInns, nameStreets } from './naming';
import { StreetNet } from './net';
import { commonsOf } from './commons';
import { patchHeight, patchWater } from './groundPatch';
import { buildHouse, kitOf } from './packs';
import { defaultPast } from './past';
import { settleGuests } from './guests';
import { setStuff } from './stuff';
import { harborOf } from './harbor/works';
import { growOnPiles } from './piles';
import { onPiles } from './piles/sites';
import { layQuarters } from './quarters';
import { keepWithin, townWall, wallTown } from './ramparts';
import { claimServices, growGardens } from './services';
import { siteFor, SiteGround } from './site';
import { firstStreets, web } from './streets';
import type { StylePack } from './stylePack';
import { farmsteads, TOWNLY } from './town';
import type { Lot, Town } from './town';
import { paving } from './surfaces';
import { tidyStreets } from './tidy';
import { leaveTraces } from './traces';
import type { HeightAt } from './levels';
import type { GroundPatch, GrownPlan, GrownStreet, House, Plot, SettlementPast } from './types';

/** The most houses a plan holds: a larger city is planned as its old core and first suburbs. */
export const MOST_HOUSES = 1700;

export interface GrowOptions {
  past?: SettlementPast;
  /** The planet's radius (m), for callers that place the plan on the sphere. */
  radius?: number;
}

/** Grows the streets, lots and walls; the houses and levels come after (`index.ts`). */
export function growTown(
  input: SettlementInput,
  patch: GroundPatch,
  seed: WorldSeed,
  pack: StylePack,
  past: SettlementPast,
  boats: boolean,
  tight = false,
): { town: Town; eras: Era[] } {
  const ground = new SiteGround(patch, input, seed, pack.layout.steep);
  const cell = input.tier === Tier.City ? 3 : input.tier === Tier.Town ? 2 : 1.5;
  const stream = (name: string) => rng(seed, `settlements/grown/${name}`).fork(input.key);
  const eras = erasOf(past, input.tier);
  const peak = Math.max(...eras.map((e) => e.most));
  const t: Town = {
    input,
    pack,
    ground,
    net: new StreetNet(
      ground,
      cell,
      Math.min(ground.radius + 70, 0.5 * (patch.nx - 1) * patch.cell),
      peak >= TOWNLY ? 1 : 0.7,
    ),
    site: siteFor(ground, past.founding),
    lots: [],
    square: null,
    walls: [],
    people: eras[0]!.most,
    homes: 1,
    peak,
    era: 0,
    year: past.founded,
    regular: pack.layout.plan === 'grid',
    crafts: null,
    high: null,
    axis: 0,
    harbor: null,
    tight,
    guests: null,
    rng: {
      lanes: stream('lanes'),
      lots: stream('lots'),
      square: stream('square'),
      houses: stream('houses'),
      marks: stream('marks'),
      names: stream('names'),
    },
  };
  firstStreets(t, boats);
  quarters(t);
  const loose = farmsteads(t) !== null;
  if (loose) boathouses(t);
  const most = Math.min(MOST_HOUSES, housesFor(t, peak));
  const share = most / housesFor(t, peak);
  eras.forEach((e, k) => {
    t.era = k;
    t.people = e.most;
    const from = k ? eras[k - 1]!.year : past.founded;
    t.year = Math.round(0.5 * (from + e.year));
    t.regular =
      pack.layout.plan === 'grid' || (!pack.layout.web && k > 0 && e.event?.kind === 'boom');
    // What found no room in the last age may find some now.
    for (const w of t.net.ways) {
      w.tip.tries = 0;
      for (const s of w.sides) for (const m of s.mouths) m.tries = 0;
    }
    t.homes = Math.round(housesFor(t, e.most) * share);
    settle(t, t.homes - housed(t));
    // Farmsteads have their own tracks, and nobody treads a round behind them.
    if (k && !loose)
      linkUp(t, Math.ceil((web(t)?.links ?? 1) * (3 + Math.round(t.net.ways.length / 5))));
    walls(t, eras, k, share);
  });
  return { town: t, eras };
}

/** Where the crafts and the better houses gather. */
function quarters(t: Town): void {
  if (t.peak < TOWNLY) return;
  const g = t.ground;
  const r = t.rng.marks;
  // Crafts want water; without any they keep to one side.
  let best: [number, number] = [1, 0];
  let low = Infinity;
  const { x, y } = t.site;
  for (let k = 0; k < 16; k++) {
    const a = (k * Math.PI) / 8;
    const c = [exact.cos(a), exact.sin(a)] as const;
    const d = Math.min(g.shore(x + c[0] * 150, y + c[1] * 150), 260) + 60 * r.nextFloat();
    if (d < low) {
      low = d;
      best = [c[0], c[1]];
    }
  }
  t.crafts = best;
  if (t.peak < 1500) return;
  // The better houses stand a little higher and away from the crafts.
  let top = -Infinity;
  for (let k = 0; k < 16; k++) {
    const a = (k * Math.PI) / 8;
    const d = 70 + 1.6 * Math.sqrt(t.peak);
    const px = x + d * exact.cos(a);
    const py = y + d * exact.sin(a);
    if (!g.buildable(px, py)) continue;
    const s =
      0.25 * (g.height(px, py) - g.height(x, y)) -
      2.4 * (exact.cos(a) * best[0] + exact.sin(a) * best[1]) +
      r.nextFloat();
    if (s > top) {
      top = s;
      t.high = { x: px, y: py, r: 30 + 0.8 * Math.sqrt(t.peak) };
    }
  }
}

/** Whether a town of close lanes has a wall: every city, the larger towns, and some of the rest. */
function walled(t: Town): boolean {
  const { wall, some = 0 } = t.pack.defenses;
  if (t.input.tier === Tier.City || t.peak >= wall) return true;
  return t.input.tier === Tier.Town && t.rng.marks.fork('wall').chance(some);
}

/** Raises the walls the pack asks for, when the town has the people for one. */
function walls(t: Town, eras: Era[], k: number, share: number): void {
  const rule = t.pack.defenses;
  if (web(t)) {
    // Built close from the start, such a town raises one wall round all it has when it is grown;
    // who lost a house to it finds room within, or before a gate.
    if (k < eras.length - 1 || t.lots.length < 40 || !walled(t)) return;
    const homes = housed(t);
    wallTown(t, true);
    settle(t, Math.min(homes - housed(t), Math.ceil(0.06 * homes)));
    keepWithin(t);
    return;
  }
  if (k === eras.length - 1 || t.lots.length < 40) return;
  const last = t.walls[t.walls.length - 1];
  const stone = t.peak >= rule.wall;
  if (!stone && t.peak < rule.palisade) return;
  const next = eras[k + 1]!.most;
  if (!last) {
    // A town that will grow far gets an early wall that it outgrows.
    const early = t.peak >= 6000 && t.people >= Math.max(1200, 0.2 * t.peak);
    if (early || next >= 0.98 * t.peak || t.people >= 0.6 * t.peak) wallTown(t, stone);
    return;
  }
  const early = last.standing && t.peak >= 6000 && t.walls.length === 1;
  if (early && (next >= 0.98 * t.peak || t.people >= 0.62 * t.peak) && share > 0)
    wallTown(t, stone);
}

/** A caller's past, with a first and a last count of people where it gives none. */
function told(past: SettlementPast | undefined, input: SettlementInput): SettlementPast | null {
  if (!past || past.population.length) return past ?? null;
  const people = Math.max(8, input.population);
  return {
    ...past,
    population: [
      { year: past.founded, people: Math.min(people, 20) },
      { year: past.presentYear, people },
    ],
  };
}

/** Grows a settlement; the furniture and the game's records (`life.ts`, `gameData.ts`) come after. */
export function growSettlement(
  input: SettlementInput,
  patch: GroundPatch,
  seed: WorldSeed,
  asked: StylePack,
  opts: GrowOptions = {},
): GrownPlan {
  const pack = inDesert(asked, input.desert);
  // Where the ground under it has turned out dry, it is a village as any other.
  if (onPiles(input) && patchWater(patch, 0, 0))
    return growOnPiles(input, patch, seed, pack, told(opts.past, input));
  const past = told(opts.past, input) ?? defaultPast(input, patch, seed);
  let grown = growTown(input, patch, seed, pack, past, true);
  // A harbor without a town is none: its middle lies in the water, and next to nobody settled.
  if (grown.town.harbor && housed(grown.town) < Math.max(4, input.population / 40))
    grown = growTown(input, patch, seed, pack, past, false);
  // Between a cliff and the water there is no room for farmsteads: people live closer there.
  if (farmsteads(grown.town) && housed(grown.town) < 0.55 * grown.town.homes) {
    const boats = grown.town.harbor !== null;
    const close = growTown(input, patch, seed, pack, past, boats, true);
    if (housed(close.town) > housed(grown.town)) grown = close;
  }
  const { town: t, eras } = grown;
  tidyStreets(t);
  claimServices(t, past);
  const wallMarks = leaveTraces(t, past);
  growGardens(t);
  const crossings = layCrossings(t);
  const beds = layBeds(t, paving(t, past.wealth), crossings);
  settleGuests(t);
  const built = buildHouses(t, past);
  const levels = cutTerraces(t, beds, built.drafts);
  buildYards(t, built, levels.walls, past);
  setFloors(t, levels, built.drafts);
  // A shed the slope would bury was never built.
  const drafts = built.drafts.filter((d) => !d.yard || !d.buried);
  drafts.sort(
    (a, b) =>
      a.house.era - b.house.era || Number(a.yard) - Number(b.yard) || a.lot.index - b.lot.index,
  );
  const wall = townWall(t, wallMarks, crossings);
  nameInns(t, drafts, past);
  const quarters = layQuarters(t, drafts, wall);
  const names = nameStreets(t, drafts, beds, wall, past);

  const lots = t.lots.filter((l) => !l.gone);
  const plotOf = new Map(lots.map((l, k) => [l.index, k]));
  const plots = [
    ...lots.map((l) => plotFrom(l, beds, quarters.of[l.index]!)),
    ...openPlots(t, beds),
  ];
  const houses = drafts.map((d, k): House => ({
    ...d.house,
    id: `${input.key}/building/${k}`,
    plot: plotOf.get(d.lot.index)!,
    quarter: quarters.of[d.lot.index]!,
  }));
  setStuff(houses, pack, input.treeless, t.rng.houses.fork('stuff'));
  if (pack.massive || t.guests?.pack.massive)
    markBacks(
      houses,
      beds.list,
      [
        ...levels.walls.map((w) => ({ points: w.points, half: 0.45 })),
        ...(wall?.sections ?? []).map((s) => ({ points: s.points, half: 1.3 })),
      ],
      (x, y) => patchWater(patch, x, y),
    );
  const tall = new Map<number, number[]>();
  const landmarks = landmarksOf(t, houses);
  const standsFor = new Map(landmarks.map((l, k) => [l.building, k]));
  const buildings = houses.map((h, k) => buildingOf(t, h, h.plot, 0, standsFor.get(k) ?? -1));
  buildings.forEach((b) =>
    tall.set(b.parcel, [...(tall.get(b.parcel) ?? []), b.height + b.roofHeight / 2]),
  );
  const { blocks, parcels } = blocksOf(t, lots, plots, (k) => Math.max(0, ...(tall.get(k) ?? [])));
  for (const b of buildings) b.block = parcels[b.parcel]!.block;
  const streets = streetsOf(t, beds);
  const { pasture, ends } = commonsOf(
    blocks,
    streets,
    (k) => t.net.ways[beds.list[k]!.way]!.halfWidth,
    patch,
    t.walls.filter((w) => w.standing).at(-1)?.ring ?? null,
  );
  for (let k = 0; k < pasture.length; k += 4) {
    const [x0, y0, x1, y1] = pasture.slice(k, k + 4) as [number, number, number, number];
    blocks.push({
      polygon: [x0, y0, x1, y0, x1, y1, x0, y1],
      district: District.Civic,
      ground: Ground.Croft,
      area: (x1 - x0) * (y1 - y0),
      height: 0,
      slope: 0,
    });
  }
  const standing = t.walls.find((w) => w.standing);
  const plan: GrownPlan = {
    key: input.key,
    name: input.name,
    tier: input.tier,
    style: input.style,
    center: [...input.center],
    coreRadius: standing ? meanRadius(standing.ring) : 0,
    streets,
    blocks,
    parcels,
    buildings,
    landmarks,
    places: placesOf(t, drafts),
    wall,
    plumes: [],
    pads: [],
    metrics: measure(t, streets, drafts, 0),
    grown: {
      ends,
      pack: pack.id,
      ...(input.people ? { people: input.people } : {}),
      past,
      specialty: input.specialty ?? null,
      eras: eras.map((e) => ({ year: e.year, people: e.people, event: e.event?.text ?? null })),
      founded: { x: t.site.x, y: t.site.y },
      streets: beds.list.map((b, k): GrownStreet => {
        const w = t.net.ways[b.way]!;
        const rule = pack.layout.streets[b.role];
        return {
          id: `${input.key}/street/${k}`,
          role: b.role,
          name: names[b.way]!.name,
          reason: names[b.way]!.reason,
          halfWidth: w.halfWidth,
          surface: b.role === 'steps' ? 'steps' : b.paved ? 'cobble' : rule.surface,
          era: w.era,
          z: b.z,
          ...(b.over ? { bridge: true } : {}),
        };
      }),
      plots,
      quarters: quarters.list,
      benches: levels.benches,
      walls: levels.walls,
      stairs: beds.stairs,
      houses,
      props: [],
      doors: [],
      shops: [],
      spawns: [],
      places: [],
      walk: { nodes: new Float32Array(0), links: new Uint32Array(0), areas: [] },
      hearths: [],
      lanterns: [],
      ...(standing && !standing.stone ? { palisade: true } : {}),
      ...(wall && wallMarks.length ? { wallMarks } : {}),
      oldWalls: t.walls.filter((w) => !w.standing).map((w) => ({ ring: w.ring, year: w.year })),
    },
  };
  if (crossings.length) plan.grown.bridges = bridgesOf(plan, beds, patch, pack);
  const kit = kitOf(pack);
  const ground = finishedGround(plan, patch);
  if (t.harbor) {
    const works = harborOf(t, t.harbor, ground);
    if (works) plan.grown.harbor = works;
  }
  const own = rng(seed, 'settlements/grown/life').fork(input.key);
  const works = layDefenses(plan, kit, ground, own.fork('defenses'), pack.props);
  const builds = houses.map((h) => buildHouse(h, pack, past.stone));
  const life = bringLife({
    plan,
    builds,
    pack,
    kit,
    ground,
    works: works.props,
    wet: (x, y) => patchWater(patch, x, y),
    rng: own,
    laid: input.laid,
    treeless: input.treeless,
    ring: standing?.ring,
  });
  const game = gameData({
    plan,
    builds,
    ground,
    room: life.room,
    props: life.props,
    yards: life.yards,
    gates: kitId(kit, 'garden-gate') !== null,
    fire: pack.night?.fires?.ring,
    rng: own.fork('places'),
  });
  Object.assign(plan.grown, game);
  plan.grown.props = [...works.props, ...life.props];
  plan.grown.lanterns = [...works.lanterns, ...life.lanterns];
  plan.grown.hearths = life.hearths;
  if (life.guardians.length) plan.grown.guardians = life.guardians;
  if (life.floors.length) plan.grown.floors = life.floors;
  plan.grown.trodden = [...game.trodden, ...life.worn];
  if (pack.massive || pack.plants?.dry) {
    const dust = rng(seed, 'settlements/grown/dressing').fork(input.key);
    plan.grown.dressing = dressGround(plan, builds, life.room, ground, dust);
  } else if (pack.damp) {
    const green = rng(seed, 'settlements/grown/dressing').fork(input.key);
    plan.grown.dressing = dressGreen(plan, life.room, green);
  }
  return plan;
}

/** The bridges of the streets' beds that run over water, in the pack's way of building. */
function bridgesOf(plan: GrownPlan, beds: Beds, patch: GroundPatch, pack: StylePack): TownBridge[] {
  const style = pack.massive ? 'earth' : 'timber';
  const bed: HeightAt = (x, y) => patchHeight(patch, x, y);
  return beds.list.flatMap((b, street) => {
    const c = b.over;
    if (!c) return [];
    const p = plan.streets[street]!.points;
    const n = p.length;
    const [x0, y0, x1, y1] = [p[0]!, p[1]!, p[n - 2]!, p[n - 1]!];
    const share = exact.hypot(x1 - x0, y1 - y0) / (c.a1 - c.a0);
    const wet: [number, number] = [(c.w0 - c.a0) * share, (c.w1 - c.a0) * share];
    const halfWidth = Math.min(BRIDGE.half[style], plan.grown.streets[street]!.halfWidth);
    const line = { street, style, x0, y0, x1, y1, halfWidth, z: b.z.slice() } as const;
    return [raiseBridge(line, { wet, water: c.level }, bed)];
  });
}

function meanRadius(ring: readonly number[]): number {
  let r = 0;
  for (let i = 0; i < ring.length; i += 2) r += exact.hypot(ring[i]!, ring[i + 1]!);
  return (2 * r) / ring.length;
}

function plotFrom(l: Lot, beds: Beds, quarter: number): Plot {
  return {
    polygon: l.polygon,
    frontage: l.frontage,
    street: beds.of(l.way, 0.5 * (l.a0 + l.a1)),
    era: l.era,
    quarter,
    use: l.use,
  };
}

/** The square, and the strip between the quay and the water. */
function openPlots(t: Town, beds: Beds): Plot[] {
  const out: Plot[] = [];
  if (t.square) {
    const w = t.net.ways[t.square.way]!;
    // Within the ring street's inner edge.
    const inner = t.square.ring;
    out.push({
      polygon: inner,
      frontage: [inner[0]!, inner[1]!, inner[2]!, inner[3]!],
      street: beds.of(w.index, 0),
      era: 0,
      quarter: -1,
      use: t.square.use,
    });
  }
  for (const w of t.net.ways) {
    // A harbor's wharf takes up the strip before its quay.
    if (w.kind !== 'quay' || w.level !== undefined) continue;
    const mid = onLine(w.points, w.arc, w.length / 2);
    const e = 6;
    const left = t.ground.shore(mid.x - mid.ty * e, mid.y + mid.tx * e);
    const right = t.ground.shore(mid.x + mid.ty * e, mid.y - mid.tx * e);
    const side = left < right ? 1 : -1;
    const near: number[] = [];
    const far: number[] = [];
    for (let a = 0; a <= w.length; a += 6) {
      const o = onLine(w.points, w.arc, a);
      const d = w.halfWidth + Math.max(1, Math.min(6, t.ground.shore(o.x, o.y) - w.halfWidth - 1));
      near.push(o.x - o.ty * w.halfWidth * side, o.y + o.tx * w.halfWidth * side);
      far.unshift(o.x - o.ty * d * side, o.y + o.tx * d * side);
    }
    const n = near.length;
    const polygon = side > 0 ? [...near, ...far] : [...near, ...far];
    if (n < 4) continue;
    out.push({
      polygon,
      frontage: [near[0]!, near[1]!, near[n - 2]!, near[n - 1]!],
      street: beds.of(w.index, w.length / 2),
      era: w.era,
      quarter: -1,
      use: 'quay',
    });
  }
  return out;
}

export { finishedGround, finishedHeight } from './levels';
export { defaultPast } from './past';
