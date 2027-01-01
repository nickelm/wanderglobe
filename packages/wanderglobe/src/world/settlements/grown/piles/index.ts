/**
 * A village on piles over the water (P-068): the plan a settlement with `piles` gets in place of
 * streets and terraces. A walkway leaves the nearest shore and leads out to the platform of the
 * hall, where the side walkways meet; every house stands on a platform of its own, and the
 * walkways end in landings with steps down into the water.
 *
 * It is a `GrownPlan` like any other: the houses come from the same grammar, and the furniture, the
 * doors and the ways on foot from the same stages, handed the decks as their ground. Its walkways
 * are its streets. Beside them the plan keeps the decks themselves (`GrownDetail.piles`), which the
 * renderer, the collision records and the tools read. It lays no ground: `groundOperators` and
 * `packPlan` leave the bed and the shore as they are.
 */
import * as exact from '../../../../core/exact';
import { rng } from '../../../../core/rng';
import type { Rng, WorldSeed } from '../../../../core/rng';
import { Decking, deckAt, PILES, RACK } from '../../../structures/piles';
import type { Deck } from '../../../structures/piles';
import { SpatialHash } from '../../geom';
import { LandmarkKind, PlaceKind, StreetKind } from '../../types';
import type { CandidatePlace, Landmark, SettlementInput } from '../../types';
import { buildingOf } from '../base';
import { composeHouse } from '../compose';
import type { HouseBuild } from '../composeTypes';
import { gameData } from '../gameData';
import { partOf } from '../grammarParts';
import { patchHeight, patchWater } from '../groundPatch';
import { ruleOf } from '../houses';
import type { KitManifest } from '../kitManifest';
import { bringLife } from '../life';
import { arcs, footprint, footprintCorners, hull, onLine } from '../lines';
import { kitOf } from '../packs';
import { defaultPast } from '../past';
import { Taken } from '../room';
import type { Room } from '../room';
import type { StylePack } from '../stylePack';
import type {
  GroundPatch,
  GrownPlan,
  GrownStreet,
  House,
  HouseType,
  Plot,
  Prop,
  SettlementPast,
  StreetRole,
} from '../types';
import { LAYOUT, nearestShore, PileLayout, Rows, swinging } from './layout';
import type { Placed, Stand, Walk } from './layout';
import { pileHouses, pileScale } from './sites';

/** How a village on piles is built (m); tuning values. */
export const VILLAGE = {
  /** The lowest deck's top over the highest water: a swimmer passes under it (P-068). */
  over: 1.5,
  /**
   * The floor of a house on posts over its platform: a short stair up, and no room to stand under
   * it. Over 1.2 m, from where its door is come to by the stair's foot (`climbOf`, gameData.ts).
   */
  floor: 1.3,
  /** How deep a house's foot goes into its platform. */
  footing: 0.3,
  /** The least land a walkway starts from (m²). */
  shore: 20_000,
  /** Ground this far over high water is land. */
  dry: 0.05,
  /** The steps' foot under the lowest water: deeper than a swimmer's feet hang. */
  steps: 1.35,
  /** A lantern on a walkway every so many meters. */
  lantern: 30,
} as const;

/** What stands on a deck: nothing that grows, and no fence but the rails. */
const FURNITURE: ReadonlySet<string> = new Set([
  'woodpile',
  'barrels',
  'bench',
  'handcart',
  'laundry-line',
  'market-stall',
  'notice-board',
  'trough',
]);

/** What is built after the hall, the first nearest to it; then homes and stores by share. */
const FIRST: readonly HouseType[] = ['inn', 'shrine', 'shop', 'workshop', 'storehouse'];
/** A hamlet of so few houses has no hall, and no more to it than a store and homes. */
const HAMLET = 10;
const FEW: readonly HouseType[] = ['storehouse'];
const REST: readonly [HouseType, number][] = [
  ['cottage', 0.66],
  ['townhouse', 0.12],
  ['storehouse', 0.13],
  ['workshop', 0.09],
];

/** Events a village that never had streets or a wall does not remember. */
const FOREIGN = new Set(['siege', 'sack', 'flood', 'road', 'monument', 'boom', 'refounded']);

export function growOnPiles(
  input: SettlementInput,
  patch: GroundPatch,
  seed: WorldSeed,
  pack: StylePack,
  told: SettlementPast | null,
): GrownPlan {
  const stream = (name: string): Rng =>
    rng(seed, `settlements/grown/piles/${name}`).fork(input.key);
  const bed = (x: number, y: number): number => patchHeight(patch, x, y);
  const lake = lakeUnder(patch);
  const high = lake ?? patch.highWater ?? 0;
  const low = lake ?? -high;
  const past = told ?? pastOf(input, patch, seed, lake !== null);
  const kit = kitOf(pack);

  const decking = new Decking(bed, high + VILLAGE.over);
  const l = new PileLayout(decking);
  const lay = stream('layout');
  const now = past.presentYear;
  const draw = stream('houses');

  // The hall first: its platform is the middle of the village.
  const most = pileHouses(input.population);
  const small = most < HAMLET;
  const hallBuilt = house(
    pack,
    small ? 'townhouse' : 'hall',
    draw.fork('hall'),
    past,
    decking.level('platform'),
  );
  const hall = composeHouse(hallBuilt, pack, kit, past.stone);
  const { out, ends, square } = walkways(input, patch, l, lay, standOf(hall), high);
  Object.assign(hallBuilt, out);
  const lowest = low - VILLAGE.steps;
  for (const e of ends) l.landing(e.walk, e.dx, e.dy, e.side, lowest);

  const houses: House[] = [{ ...hallBuilt }];
  const builds: HouseBuild[] = [hall];
  const placed: (Placed | null)[] = [null];
  const wet = (x: number, y: number): boolean =>
    patchWater(patch, x, y) && bed(x, y) < high - VILLAGE.dry;
  const rows = new Rows(l, wet, stream('rows'));
  for (let k = 1; k < most; k++) {
    const r = draw.fork(`house-${k}`);
    const type = (small ? FEW : FIRST)[k - 1] ?? pick(REST, r);
    const h = house(pack, type, r, past, decking.level('platform'));
    const b = composeHouse(h, pack, kit, past.stone);
    const p = rows.place(standOf(b));
    if (!p) continue;
    houses.push({ ...h, x: p.x, y: p.y, angle: p.angle });
    builds.push(b);
    placed.push(p);
  }
  const { work } = decking;
  decking.rails((d) => d.kind === 'walk' || d.kind === 'bend' || d === square.deck);

  // The records every reader of a settlement knows.
  const names = nameWalks(l.walks, placed, houses, past, lake !== null);
  const grownStreets = l.walks.map((w, k): GrownStreet => {
    const z: number[] = [];
    for (let i = 0; i < w.points.length; i += 2)
      z.push(deckAt(work, w.points[i]!, w.points[i + 1]!) ?? bed(w.points[i]!, w.points[i + 1]!));
    return {
      id: `${input.key}/street/${k}`,
      role: ROLE[w.kind],
      ...names[k]!,
      halfWidth: w.halfWidth,
      surface: 'planks',
      era: 0,
      z,
    };
  });
  const plots = houses.map((h, k): Plot => {
    const p = placed[k];
    const d = p ? p.platform : square.deck;
    // The street runs along its front, on the right going from a to b.
    const c = footprintCorners(footprint(d.x, d.y, h.angle, d.halfLength, d.halfWidth));
    return {
      polygon: c,
      frontage: [c[0]!, c[1]!, c[2]!, c[3]!],
      street: p ? p.walk : 0,
      era: 0,
      quarter: 0,
      use: 'house',
    };
  });
  plots.push({
    polygon: square.court,
    frontage: square.court.slice(0, 4) as Plot['frontage'],
    street: 0,
    era: 0,
    quarter: 0,
    use: 'market',
  });
  houses.forEach((h, k) => {
    h.id = `${input.key}/building/${k}`;
    h.plot = k;
  });
  nameInn(houses, pack, stream('names'));
  const landmarks = marksOf(houses);
  const buildings = houses.map((h, k) =>
    buildingOf(
      { pack },
      h,
      k,
      -1,
      landmarks.findIndex((q) => q.building === k),
    ),
  );
  const length = (kind: Walk['kind'][]): number =>
    l.walks.reduce(
      (s, w) => s + (kind.includes(w.kind) ? arcs(w.points)[w.points.length / 2 - 1]! : 0),
      0,
    );
  const corners = work.decks.flatMap((d) =>
    footprintCorners(footprint(d.x, d.y, d.angle, d.halfLength, d.halfWidth)),
  );
  const plan: GrownPlan = {
    key: input.key,
    name: input.name,
    tier: input.tier,
    style: input.style,
    center: [...input.center],
    coreRadius: 0,
    streets: l.walks.map((w) => ({
      kind: w.kind === 'main' ? StreetKind.Lane : StreetKind.Path,
      points: w.points,
      grade: 0,
    })),
    blocks: [],
    parcels: plots.map((p) => ({ polygon: p.polygon, block: -1, frontage: p.frontage })),
    buildings,
    landmarks,
    places: placesOf(houses, plots),
    wall: null,
    plumes: [],
    pads: [],
    metrics: {
      streetLength: [0, 0, 0, length(['main']), length(['arm', 'onward', 'across']), 0],
      slopedMinor: 0,
      slopedMinorAlong: 0,
      steepVehicle: 0,
      outsideParcel: 0,
      noFrontage: 0,
      inWater: 0,
      droppedBlocks: 0,
      gridOrder: 0,
      wallDropped: 0,
      ms: 0,
    },
    grown: {
      pack: pack.id,
      ...(input.people ? { people: input.people } : {}),
      past,
      specialty: input.specialty ?? null,
      eras: [{ year: now, people: input.population, event: null }],
      founded: { x: 0, y: 0 },
      streets: grownStreets,
      plots,
      quarters: [{ kind: 'harbor', name: 'the Piles', outline: hull(corners), era: 0 }],
      benches: [],
      walls: [],
      stairs: [],
      houses,
      props: [],
      doors: [],
      shops: [],
      spawns: [],
      places: [],
      walk: { nodes: new Float32Array(0), links: new Uint32Array(0), areas: [] },
      hearths: [],
      lanterns: [],
      piles: { ...work, highWater: high, lowWater: low, boats: [] },
    },
  };

  // Furniture, doors and ways, on the decks as on any ground.
  const over = deckIndex(work);
  const ground = (x: number, y: number): number => over(x, y) ?? bed(x, y);
  const own = stream('life');
  const life = bringLife({
    plan,
    builds,
    pack,
    kit,
    ground,
    wet: (x, y) => over(x, y) === null && patchWater(patch, x, y),
    rng: own,
    only: FURNITURE,
  });
  const { piles } = plan.grown;
  racks(plan, l, life.room, own.fork('racks'));
  const lanterns = light(l, pack, life.room, over, own.fork('lanterns'));
  piles!.boats = boats(l, kit, own.fork('boats'));
  const props = [...life.props, ...lanterns.props];
  const game = gameData({
    plan,
    builds,
    ground,
    room: life.room,
    props,
    yards: life.yards,
    gates: false,
    rng: own.fork('places'),
  });
  Object.assign(plan.grown, game);
  plan.grown.props = props;
  plan.grown.lanterns = [...life.lanterns, ...lanterns.lamps];
  plan.grown.hearths = life.hearths;
  return plan;
}

const ROLE: Record<Walk['kind'], StreetRole> = {
  main: 'main',
  arm: 'street',
  onward: 'street',
  across: 'lane',
};

// ---- The walkways -------------------------------------------------------------------------------

interface End {
  walk: number;
  dx: number;
  dy: number;
  side: number;
}

/** Lays the hall's platform and every walkway; gives the hall's place and the walkways' ends. */
function walkways(
  input: SettlementInput,
  patch: GroundPatch,
  l: PileLayout,
  r: Rng,
  hall: Stand,
  high: number,
): {
  out: Pick<House, 'x' | 'y' | 'angle'>;
  ends: End[];
  square: { deck: Deck; court: number[] };
} {
  const { decking } = l;
  const bed = (x: number, y: number): number => patchHeight(patch, x, y);
  const dry = high + VILLAGE.dry;
  // The shore its road ends on, or the nearest.
  const [sx, sy] = input.landing ?? [0, 0];
  const shore =
    nearestShore(patch, sx, sy, dry, VILLAGE.shore) ?? nearestShore(patch, 0, 0, dry, 0);
  if (!shore) throw new Error(`${input.key}: no shore within reach of its piles`);
  const k = pileScale(input.population);
  const before = Math.min(LAYOUT.before * k, 0.5 * exact.hypot(shore.x, shore.y));
  // The court before the hall lies at the plan's middle, open to the shore; +v leads out to sea.
  const far = exact.hypot(shore.x, shore.y);
  const v: [number, number] = [-shore.x / far, -shore.y / far];
  const u: [number, number] = [v[1], -v[0]];
  const at = (a: number, b: number): [number, number] => [u[0] * a + v[0] * b, u[1] * a + v[1] * b];
  const angle = exact.atan2(u[1], u[0]);
  // From the walkways' line through (0, 0): the court's front edge, the hall behind it.
  const front = -(LAYOUT.side + 0.9);
  const porch = front + LAYOUT.court;
  const middle = porch - (hall.v0 + LAYOUT.front);
  const u0 = hall.u0;
  const u1 = hall.u1 + LAYOUT.passage;
  const back = middle + hall.v1;
  const [px, py] = at(0.5 * (u0 + u1), 0.5 * (front + back));
  const deck = l.platform(px, py, angle, 0.5 * (u1 - u0), 0.5 * (back - front));
  const lap = 0.4;

  // From the shore: straight for the waterline, then out in a gentle swing.
  const edge = at(0, front + lap);
  let start = far;
  while (start > 40 && bed(-v[0] * start, -v[1] * start) > high + VILLAGE.dry) start -= 0.25;
  const from: [number, number] = [-v[0] * start, -v[1] * start];
  const crossing = at(0, front - before);
  const main = [...swinging(from, crossing, r), ...edge, 0, 0];
  // Between the crossing and the hall the way is straight, with one joint.
  const n = main.length;
  main.splice(n - 4, 0, ...at(0, front - 0.5 * before));
  const arc = arcs(main);
  const cross = arc[arc.length - 4]!;
  const mainWalk = l.walk(
    {
      kind: 'main',
      points: main,
      halfWidth: LAYOUT.main,
      from: cross - 42 * k,
      to: arc[arc.length - 2]! - 5,
    },
    0,
    1,
  );
  const [ax, ay, bx, by] = main as [number, number, number, number];
  const d = exact.hypot(bx - ax, by - ay);
  const [ix, iy] = [(ax - bx) / d, (ay - by) / d];
  // The ramp starts at the first deck's end; the street goes on down to its foot.
  const first = decking.work.decks.find((q) => q.kind === 'walk')!;
  const ramp = decking.ramp(first, ax, ay, ix, iy, LAYOUT.main);
  l.walks[mainWalk]!.points.unshift(ramp.x0, ramp.y0);
  const w = l.walks[mainWalk]!;
  const more = exact.hypot(ramp.x0 - ax, ramp.y0 - ay);
  w.from += more;
  w.to += more;

  const ends: End[] = [];
  const side = (
    kind: Walk['kind'],
    lead: [number, number][],
    a: [number, number],
    b: [number, number],
  ): void => {
    const line = swinging(a, b, r);
    const points = [...lead.flat(), ...line];
    const own = arcs(points);
    const total = own[own.length - 1]!;
    const walk = l.walk(
      {
        kind,
        points,
        halfWidth: LAYOUT.side,
        from: own[lead.length]! + 3,
        to: total - LAYOUT.landing[0] - 1,
      },
      lead.length,
    );
    const o = onLine(points, own, total);
    ends.push({ walk, dx: o.tx, dy: o.ty, side: r.chance(0.5) ? 1 : -1 });
  };
  const long = (m: number): number => m * k * r.range(0.92, 1.08);
  /** A little forward or back of straight across. */
  const slant = (m: number): number => m * r.range(-0.12, 0.2);
  let reach = long(LAYOUT.arms);
  side('arm', [[0, 0]], at(u0 + lap, 0), at(u0 - reach, slant(reach)));
  const turn = at(u1 - LAYOUT.passage / 2, 0);
  reach = long(LAYOUT.arms);
  side('arm', [[0, 0], turn], at(u1 - lap, 0), at(u1 + reach, slant(reach)));
  reach = long(LAYOUT.onward);
  const past = u1 - LAYOUT.passage / 2;
  side('onward', [turn], at(past, back - lap), at(past + slant(reach), back + reach));
  // A hamlet has no walkway across.
  for (const s of pileHouses(input.population) < HAMLET ? [] : [-1, 1]) {
    reach = long(LAYOUT.across);
    side('across', [], crossing, at(s * reach, front - before + slant(reach)));
  }
  const court = [
    ...at(u0 + 0.6, LAYOUT.side),
    ...at(u1 - LAYOUT.passage, LAYOUT.side),
    ...at(u1 - LAYOUT.passage, porch - 0.2),
    ...at(u0 + 0.6, porch - 0.2),
  ];
  const [x, y] = at(0, middle);
  return { out: { x, y, angle }, ends, square: { deck, court } };
}

/** The highest deck over a point, by a lookup: the ways on foot ask thousands of times. */
export function deckIndex(
  w: Parameters<typeof deckAt>[0],
): (x: number, y: number) => number | null {
  const cells = new SpatialHash<{ decks: Deck[]; slopes: typeof w.slopes }>(8);
  for (const d of w.decks) {
    const c = footprintCorners(footprint(d.x, d.y, d.angle, d.halfLength, d.halfWidth));
    const xs = [c[0]!, c[2]!, c[4]!, c[6]!];
    const ys = [c[1]!, c[3]!, c[5]!, c[7]!];
    cells.addBox(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), {
      decks: [d],
      slopes: [],
    });
  }
  for (const q of w.slopes)
    cells.addBox(
      Math.min(q.x0, q.x1) - q.halfWidth,
      Math.min(q.y0, q.y1) - q.halfWidth,
      Math.max(q.x0, q.x1) + q.halfWidth,
      Math.max(q.y0, q.y1) + q.halfWidth,
      { decks: [], slopes: [q] },
    );
  return (x, y) => {
    let z: number | null = null;
    cells.near(x, y, 0, (some) => {
      const h = deckAt(some, x, y);
      if (h !== null && (z === null || h > z)) z = h;
    });
    return z;
  };
}

// ---- The houses ---------------------------------------------------------------------------------

/** A house's record before it has a place: standing on a deck at `z`. */
function house(pack: StylePack, type: HouseType, r: Rng, past: SettlementPast, z: number): House {
  const rule = ruleOf(pack, type);
  const posts = pack.houses[type]?.raised !== undefined;
  const gable = rule.ridge === 'across' || (rule.ridge === 'either' && r.chance(0.5));
  const long = r.range(rule.length[0], rule.length[1]);
  const wide = r.range(rule.width[0], rule.width[1]);
  const great = type === 'hall' || type === 'inn' || type === 'shrine';
  const wealth = Math.max(0, Math.min(1, past.wealth + (great ? 0.12 : 0) + r.range(-0.2, 0.2)));
  const [lo, hi] = rule.stories;
  const now = past.presentYear;
  // Timber over the water is built anew more often than on land.
  const built = Math.round(now - (great ? 40 + 160 * r.nextFloat() : 170 * r.nextFloat()));
  const trades = past.trades.filter((t) => t.good !== 'grain' && t.good !== 'stone');
  const works = type === 'shop' || type === 'workshop';
  return {
    id: '',
    type,
    x: 0,
    y: 0,
    angle: 0,
    halfLength: 0.5 * (gable ? wide : long),
    halfWidth: 0.5 * (gable ? long : wide),
    ...(gable ? { gableFront: true } : {}),
    floorZ: z + (posts ? Math.min(VILLAGE.floor, rule.plinth) : rule.plinth),
    forecourt: 4,
    lowZ: z,
    frontZ: z,
    footing: VILLAGE.footing,
    stories: lo + Math.round((hi - lo) * Math.min(1, wealth)),
    wing: null,
    seed: Math.floor(r.nextFloat() * 4294967296) >>> 0,
    era: 0,
    built,
    state: now - built < 14 ? 'new' : now - built > 60 && r.chance(0.2) ? 'patched' : 'sound',
    wealth,
    trade:
      type === 'inn'
        ? 'ale'
        : works
          ? r.pick(type === 'shop' ? SOLD : MADE)
          : type === 'storehouse'
            ? (trades[0]?.good ?? 'fish')
            : null,
    name: null,
    reason: null,
    quarter: 0,
    plot: 0,
    partyLeft: false,
    partyRight: false,
  };
}

/** Trades of a place that lives by its boats. */
const SOLD = ['salt and spice', 'bread', 'candles'];
const MADE = ['ships', 'barrels'];

/** What a composed house and its steps cover, with the room a deck gives them round it. */
function standOf(b: HouseBuild): Stand {
  let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const p of b.footprint)
    for (let i = 0; i < p.length; i += 2) {
      u0 = Math.min(u0, p[i]!);
      u1 = Math.max(u1, p[i]!);
      v0 = Math.min(v0, p[i + 1]!);
      v1 = Math.max(v1, p[i + 1]!);
    }
  for (const q of b.outside) {
    u0 = Math.min(u0, q.x - q.halfX);
    u1 = Math.max(u1, q.x + q.halfX);
    v0 = Math.min(v0, -q.z - q.halfZ);
    v1 = Math.max(v1, -q.z + q.halfZ);
  }
  const door = b.doors.find((d) => d.main) ?? b.doors[0];
  const { yard, front } = LAYOUT;
  return { u0: u0 - yard, u1: u1 + yard, v0: v0 - front, v1: v1 + yard, door: door?.at[0] ?? 0 };
}

function pick(list: readonly [HouseType, number][], r: Rng): HouseType {
  let left = r.nextFloat() * list.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of list) if ((left -= w) <= 0) return k;
  return list[0]![0];
}

/**
 * The level of the lake the village stands in (m), or null in the sea. The first dry ground out from
 * its middle tells: a lake's shore lies at the lake's level or over it, the sea's near the sea.
 */
function lakeUnder(p: GroundPatch): number | null {
  const { nx, ny, lakeLevel: lake, highWater: high = 0 } = p;
  if (lake === undefined) return null;
  const mid = Math.round(-p.y0 / p.cell) * nx + Math.round(-p.x0 / p.cell);
  if (p.height[mid]! > high) return lake;
  const seen = new Uint8Array(nx * ny);
  const queue = [mid];
  seen[mid] = 1;
  for (let q = 0; q < queue.length; q++) {
    const c = queue[q]!;
    const i = c % nx;
    for (const o of [i > 0 ? -1 : 0, i + 1 < nx ? 1 : 0, -nx, nx]) {
      const m = c + o;
      if (o === 0 || m < 0 || m >= nx * ny || seen[m]) continue;
      seen[m] = 1;
      if (p.water[m]) queue.push(m);
      else if (p.height[m]! < lake - 0.1) return null;
    }
  }
  return lake;
}

// ---- What is told of it -------------------------------------------------------------------------

/** The engine's own past, its founding the one reason to build here. */
function pastOf(
  input: SettlementInput,
  patch: GroundPatch,
  seed: WorldSeed,
  lake: boolean,
): SettlementPast {
  const p = defaultPast(input, patch, seed);
  return {
    ...p,
    founding: 'cove',
    because: lake
      ? 'Fishers drove the first piles here, over the shallows of the lake.'
      : 'Fishers drove the first piles here, over a shoal too far out to walk to at low water.',
    trades: fishers(p.trades),
    events: p.events.filter((e) => !FOREIGN.has(e.kind)),
  };
}

/** Fish before all else, and no grain from the sea. */
function fishers(trades: SettlementPast['trades']): SettlementPast['trades'] {
  const kept = trades.filter((t) => !['fish', 'grain', 'stone', 'iron'].includes(t.good));
  const sum = kept.reduce((s, t) => s + t.weight, 0) || 1;
  return [
    { good: 'fish', weight: kept.length ? 0.55 : 1 },
    ...kept.map((t) => ({ good: t.good, weight: (0.45 * t.weight) / sum })),
  ];
}

/** Walkways are called after where they lead or who lives on them, each name once. */
function nameWalks(
  walks: readonly Walk[],
  placed: readonly (Placed | null)[],
  houses: readonly House[],
  past: SettlementPast,
  lake: boolean,
): { name: string; reason: string }[] {
  const used = new Set<string>();
  return walks.map((w, k) => {
    const on = houses.filter((_, i) => placed[i]?.walk === k);
    const has = (t: HouseType): boolean => on.some((h) => h.type === t);
    const [fx, fy] = w.points.slice(-2) as [number, number];
    const options: [string, string][] = [
      ...(w.kind === 'main' ? [['the Long Walk', 'it runs from the shore to the hall']] : []),
      ...(w.kind === 'onward'
        ? [
            lake
              ? ['Lakeward Walk', 'it leads on past the hall, out over the lake']
              : ['Seaward Walk', 'it leads on past the hall, out to sea'],
          ]
        : []),
      ...(has('shrine') ? [['Shrine Walk', 'the shrine stands on it']] : []),
      ...(has('inn') ? [['Inn Walk', 'the inn stands on it']] : []),
      ...(on.some((h) => h.trade === 'ships')
        ? [['Boatwright Walk', 'boats are built there']]
        : []),
      ...(on.some((h) => h.trade === 'barrels') ? [['Cooper Walk', 'a cooper works there']] : []),
      ...(has('storehouse')
        ? [['Store Walk', `${past.trades[0]?.good ?? 'fish'} is stored there`]]
        : []),
      ...(has('shop') ? [['Market Walk', 'the shop stands on it']] : []),
      [`${QUARTERS[quarterOf(fx, fy)]!} Walk`, 'it leads that way'],
      [`${QUARTERS[quarterOf(fx, fy)]!} Landing Walk`, 'its landing lies that way'],
    ] as [string, string][];
    const [name, reason] = options.find(([n]) => !used.has(n)) ?? [`Walk ${k + 1}`, 'laid last'];
    used.add(name);
    return { name, reason };
  });
}

const QUARTERS = ['East', 'North', 'West', 'South'];
const quarterOf = (x: number, y: number): number =>
  (Math.round(exact.atan2(y, x) / (Math.PI / 2)) + 4) % 4;

/** Signs that suit a house over the water. */
const WATERY = ['Oar', 'Otter', 'Heron', 'Trout', 'Lantern', 'Goose'];
function nameInn(houses: readonly House[], pack: StylePack, r: Rng): void {
  const { adjectives, things } = pack.names.signs;
  const fit = things.filter((t) => WATERY.includes(t));
  for (const h of houses) {
    if (h.type !== 'inn' || !adjectives.length || !things.length) continue;
    const thing = r.pick(fit.length ? fit : things);
    h.name = `the ${r.pick(adjectives)} ${thing}`;
    h.reason = `a ${thing.toLowerCase()} is painted on its sign`;
  }
}

function marksOf(houses: readonly House[]): Landmark[] {
  return houses.flatMap((h, building): Landmark[] =>
    h.type !== 'hall' && h.type !== 'shrine'
      ? []
      : [
          {
            kind: h.type === 'hall' ? LandmarkKind.Hall : LandmarkKind.Temple,
            x: h.x,
            y: h.y,
            size: Math.max(h.halfLength, h.halfWidth),
            height: h.type === 'hall' ? 11 : 9,
            name: h.type === 'hall' ? 'the Hall' : 'the Shrine',
            building,
          },
        ],
  );
}

function placesOf(houses: readonly House[], plots: readonly Plot[]): CandidatePlace[] {
  return houses.flatMap((h, k): CandidatePlace[] =>
    h.type !== 'storehouse'
      ? []
      : [
          {
            kind: PlaceKind.Warehouse,
            x: h.x,
            y: h.y,
            footprint: plots[k]!.polygon,
            name: 'the Storehouse',
            buildings: [k],
          },
        ],
  );
}

// ---- What lies on the decks and beside them -----------------------------------------------------

/** Nets hung to dry: one on every other landing, and by a house or two with room behind it. */
function racks(plan: GrownPlan, l: PileLayout, room: Room, r: Rng): void {
  const { racks: out } = plan.grown.piles!;
  l.landings.forEach((q, k) => {
    if (k % 2) return;
    const { deck, dx, dy, side } = q;
    // Along the edge across from the steps.
    const v = -side * (deck.halfWidth - 0.75);
    const x = deck.x - dy * v + dx * 0.9;
    const y = deck.y + dx * v + dy * 0.9;
    const f = footprint(x, y, deck.angle, RACK.half, RACK.spread / 2);
    if (room.meets(f, 0.2, Taken.All & ~Taken.Street)) return;
    room.take(Taken.Prop, f);
    out.push({ x, y, z: deck.z, angle: deck.angle + r.range(-0.06, 0.06) });
  });
}

/** Lanterns inside the rails of the walkways, on alternate sides, and one on every landing. */
function light(
  l: PileLayout,
  pack: StylePack,
  room: Room,
  over: (x: number, y: number) => number | null,
  r: Rng,
): { props: Prop[]; lamps: number[] } {
  const props: Prop[] = [];
  const lamps: number[] = [];
  const part = pack.props?.['lantern-post'] ?? 'lantern-post';
  const lamp = partOf(kitOf(pack), part).info.anchors?.lamp ?? [0, 2.1, 0];
  const post = (x: number, y: number, nx: number, ny: number): boolean => {
    const f = footprint(x, y, 0, 0.14, 0.14);
    const z = over(x, y);
    if (z === null || room.meets(f, 0.1, Taken.All & ~Taken.Street)) return false;
    // No post stands in the way on to a gangway or a slope.
    if (over(x + nx * 0.6, y + ny * 0.6) !== null) return false;
    room.take(Taken.Prop, f, props.length);
    const angle = exact.atan2(-nx, ny);
    const [c, s] = [exact.cos(angle), exact.sin(angle)];
    lamps.push(x + c * lamp[0]! + s * lamp[2]!, y + s * lamp[0]! - c * lamp[2]!, z + lamp[1]!);
    props.push({
      part,
      x,
      y,
      z,
      angle,
      stretch: 1,
      scale: 1,
      grade: 0,
      seed: r.int(4294967296),
      solid: true,
    });
    return true;
  };
  for (const w of l.walks) {
    const arc = arcs(w.points);
    const total = arc[arc.length - 1]!;
    let side = r.chance(0.5) ? 1 : -1;
    for (let a = VILLAGE.lantern * r.range(0.3, 0.8); a < total - 6; a += VILLAGE.lantern) {
      for (const d of [0, 1.5, -1.5, 3, -3]) {
        const o = onLine(w.points, arc, a + d);
        const off = w.halfWidth - 2 * PILES.post - 0.24;
        const [nx, ny] = [-o.ty * side, o.tx * side];
        if (post(o.x + nx * off, o.y + ny * off, nx, ny)) break;
      }
      side = -side;
    }
  }
  for (const { deck, dx, dy, side } of l.landings) {
    const u = -deck.halfLength + 0.3;
    const v = side * (deck.halfWidth - 0.3);
    post(deck.x + dx * u - dy * v, deck.y + dy * u + dx * v, -dy * side, dx * side);
  }
  return { props, lamps };
}

/** A boat at every landing, across its end, and at some a second beside it. */
function boats(l: PileLayout, kit: KitManifest | null, r: Rng): Prop[] {
  const out: Prop[] = [];
  const { min, max } = partOf(kit, 'rowboat').info;
  const beam = 0.5 * (max[0] - min[0]);
  const boat = (x: number, y: number, along: number): void => {
    out.push({
      part: 'rowboat',
      x,
      y,
      // The kit's hull stands on its keel; so much of it lies under the water.
      z: -DRAFT,
      // The part's length runs along its z: across its +x.
      angle: along + Math.PI / 2,
      stretch: 1,
      scale: 1,
      grade: 0,
      seed: r.int(4294967296),
      solid: true,
    });
  };
  for (const { deck, dx, dy, side } of l.landings) {
    const off = deck.halfLength + beam + 0.45;
    const slip = r.range(-0.5, 0.5);
    boat(
      deck.x + dx * off - dy * slip,
      deck.y + dy * off + dx * slip,
      deck.angle + Math.PI / 2 + r.range(-0.08, 0.08),
    );
    if (!r.chance(0.6)) continue;
    // Across from the steps.
    const v = -side * (deck.halfWidth + beam + 0.4);
    boat(
      deck.x - dy * v + dx * r.range(-0.6, 0.6),
      deck.y + dx * v + dy * r.range(-0.6, 0.6),
      deck.angle + (r.chance(0.5) ? Math.PI : 0) + r.range(-0.08, 0.08),
    );
  }
  return out;
}

/** How deep a rowing boat lies (m), as the quays' boats do. */
export const DRAFT = 0.22;
