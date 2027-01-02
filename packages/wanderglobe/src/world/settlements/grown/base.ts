/**
 * The grown town told as a `SettlementPlan` (P-065), for everything that reads settlements
 * without knowing how they were made: streets by class, blocks of ground, one box per house,
 * landmarks and working places.
 */
import * as exact from '../../../core/exact';
import { pointInPoly, polyArea, polyCentroid } from '../geom';
import type { Poly } from '../geom';
import {
  BuildingKind,
  District,
  Extra,
  Ground,
  LandmarkKind,
  PlaceKind,
  Roof,
  StreetKind,
} from '../types';
import type {
  Block,
  Building,
  CandidatePlace,
  Landmark,
  Parcel,
  PlanMetrics,
  Street,
} from '../types';
import type { Bed, Beds } from './beds';
import type { Draft } from './houses';
import { ruleOf } from './houses';
import { packOf } from './packs';
import { footprintCorners, onLine } from './lines';
import type { Lot, Town } from './town';
import type { House, HouseType, Plot, QuarterKind } from './types';

export function streetsOf(t: Town, beds: Beds): Street[] {
  return beds.list.map((b) => ({ kind: kindOf(t, b), points: b.points, grade: b.grade }));
}

function kindOf(t: Town, b: Bed): StreetKind {
  if (b.role === 'steps') return StreetKind.Stairs;
  if (b.role === 'main') return StreetKind.Arterial;
  if (b.role === 'street') return t.peak >= 900 ? StreetKind.Major : StreetKind.Minor;
  if (b.role === 'lane') return StreetKind.Lane;
  return StreetKind.Path;
}

const DISTRICTS: Record<QuarterKind, District> = {
  heart: District.OldCore,
  market: District.OldCore,
  craft: District.Crafts,
  harbor: District.Waterfront,
  mill: District.Crafts,
  homes: District.Terraced,
  farms: District.Detached,
  high: District.Detached,
  suburb: District.Detached,
};

const GROUNDS: Record<QuarterKind, Ground> = {
  heart: Ground.Courtyard,
  market: Ground.Courtyard,
  craft: Ground.Yard,
  harbor: Ground.Yard,
  mill: Ground.Yard,
  homes: Ground.Croft,
  farms: Ground.Croft,
  high: Ground.Croft,
  suburb: Ground.Croft,
};

const OPEN: Partial<Record<Plot['use'], Ground>> = {
  green: Ground.Green,
  market: Ground.Square,
  yard: Ground.Yard,
  quay: Ground.Paving,
};

/** Blocks: runs of neighbors on one ground, then the open plots; with each plot's block. */
export function blocksOf(
  t: Town,
  lots: readonly Lot[],
  plots: readonly Plot[],
  heightAt: (plot: number) => number,
): { blocks: Block[]; parcels: Parcel[] } {
  const surface = t.pack.massive || t.pack.plants?.dry ? bareOf : groundOf;
  const blocks: Block[] = [];
  const of = new Array<number>(plots.length).fill(-1);
  const add = (polygon: Poly, district: District, ground: Ground, mine: number[]): void => {
    let height = 0;
    let slope = 0;
    for (const k of mine) {
      of[k] = blocks.length;
      height += heightAt(k) / mine.length;
      const f = plots[k]!.polygon;
      for (let i = 0; i < f.length; i += 2)
        slope = Math.max(slope, t.ground.slope(f[i]!, f[i + 1]!));
    }
    blocks.push({ polygon, district, ground, area: Math.abs(polyArea(polygon)), height, slope });
  };
  const order = lots
    .map((_, k) => k)
    .sort((a, b) => {
      const [p, q] = [lots[a]!, lots[b]!];
      return p.way - q.way || p.side - q.side || p.a0 - q.a0;
    });
  let run: number[] = [];
  const close = (): void => {
    if (!run.length) return;
    const l = lots[run[0]!]!;
    const ks = t.net.ways[l.way]!.sides[l.side].way === 1 ? run : run.slice().reverse();
    const front: number[] = [];
    const rear: number[] = [];
    for (const k of ks) {
      const p = lots[k]!.polygon;
      front.push(...p.slice(0, -4));
      rear.unshift(...p.slice(-4));
    }
    add([...front, ...rear], DISTRICTS[l.kind], surface(l), run);
    run = [];
  };
  for (const k of order) {
    const l = lots[k]!;
    const last = run.length ? lots[run[run.length - 1]!]! : null;
    const goes =
      last &&
      last.way === l.way &&
      last.side === l.side &&
      l.a1 - l.a0 > 0.1 &&
      Math.abs(last.a1 - l.a0) < 0.02 &&
      surface(last) === surface(l) &&
      DISTRICTS[last.kind] === DISTRICTS[l.kind] &&
      run.length < 10;
    if (!goes) close();
    run.push(k);
  }
  close();
  for (let k = lots.length; k < plots.length; k++) {
    const p = plots[k]!;
    add(
      p.polygon,
      p.use === 'quay' ? District.Waterfront : District.Civic,
      t.pack.damp && p.use === 'quay' ? Ground.Yard : (OPEN[p.use] ?? Ground.Green),
      [k],
    );
  }
  return {
    blocks,
    parcels: plots.map((p, k) => ({ polygon: p.polygon, block: of[k]!, frontage: p.frontage })),
  };
}

const groundOf = (l: Lot): Ground => (l.use === 'burnt' ? Ground.Yard : GROUNDS[l.kind]);

/** The same in an earthen settlement, where feet keep every yard bare (WP-2.210). */
const bareOf = (l: Lot): Ground => (groundOf(l) === Ground.Croft ? Ground.Yard : groundOf(l));

const KINDS: Record<HouseType, BuildingKind> = {
  cottage: BuildingKind.House,
  farmhouse: BuildingKind.Farm,
  barn: BuildingKind.Barn,
  shed: BuildingKind.Barn,
  townhouse: BuildingKind.Terrace,
  workshop: BuildingKind.Workshop,
  shop: BuildingKind.Terrace,
  inn: BuildingKind.House,
  smithy: BuildingKind.Workshop,
  mill: BuildingKind.Workshop,
  shrine: BuildingKind.Landmark,
  hall: BuildingKind.Civic,
  guildhall: BuildingKind.Civic,
  temple: BuildingKind.Landmark,
  storehouse: BuildingKind.Warehouse,
  gatehouse: BuildingKind.Civic,
};

const hex = (s: string | undefined, other: number): number =>
  s ? parseInt(s.replace('#', ''), 16) : other;

/** A house as the ward planner's box: walls to the eaves, a gable roof, the pack's own colors. */
export function buildingOf(
  t: Pick<Town, 'pack'>,
  h: House,
  parcel: number,
  block: number,
  landmark: number,
): Building {
  const pack = packOf(t.pack, h);
  const rule = pack.houses[h.type];
  const wall = rule ? rule.ground + rule.upper * Math.max(0, h.stories - 1) : 2.6 * h.stories;
  const roof =
    h.stuff?.roof ?? rule?.roof.find(([, upTo]) => h.wealth <= upTo)?.[0] ?? rule?.roof[0]?.[0];
  const walls = h.stuff?.wall ?? rule?.walls[0]?.part;
  const pitch = (roof && pack.roofs[roof]?.pitch) ?? 0.85;
  const span = h.gableFront ? h.halfLength : h.halfWidth;
  const [c, s] = [exact.cos(pitch), exact.sin(pitch)];
  const slot =
    walls === 'stone' ? 'stone' : pack.massive || walls === 'plaster' ? 'plaster' : 'board';
  const cover = roof === 'thatch' || roof === 'turf' ? roof : 'shingle';
  const pick = (list: string[] | undefined): string | undefined => list?.[h.seed % list.length];
  // The box's length axis is the ridge.
  return {
    kind: KINDS[h.type],
    x: h.x,
    y: h.y,
    angle: h.gableFront ? h.angle + Math.PI / 2 : h.angle,
    halfLength: h.gableFront ? h.halfWidth : h.halfLength,
    halfWidth: h.gableFront ? h.halfLength : h.halfWidth,
    height: wall + Math.max(0, ruleOf(pack, h.type).plinth),
    floors: h.stories,
    roof: pack.massive ? Roof.Flat : Roof.Gable,
    roofHeight: pack.massive ? 0 : Math.min(1.9 * span, (span * s) / Math.max(0.2, c)),
    wall: hex(pick(pack.palette[slot]), 0xb8a88c),
    roofColor: hex(pick(pack.palette[pack.massive ? 'plaster' : cover]), 0x7a6a4c),
    extras: pack.massive || pack.damp || h.type === 'barn' || h.type === 'shed' ? 0 : Extra.Chimney,
    parcel,
    block,
    landmark,
  };
}

/** What stands out: shrines, halls, the well and the market on the square. */
export function landmarksOf(t: Town, houses: readonly House[]): Landmark[] {
  const out: Landmark[] = [];
  let shrines = 0;
  const temple = houses.some((h) => h.type === 'temple');
  houses.forEach((h, building) => {
    const hall = h.type === 'hall' || h.type === 'guildhall';
    if (h.type !== 'shrine' && h.type !== 'temple' && !hall) return;
    const kind = hall
      ? LandmarkKind.Hall
      : (temple ? h.type === 'temple' : shrines++ === 0) && t.peak >= 8000
        ? LandmarkKind.GreatTemple
        : LandmarkKind.Temple;
    out.push({
      kind,
      x: h.x,
      y: h.y,
      size: Math.max(h.halfLength, h.halfWidth),
      height: (h.type === 'temple' ? 13 : hall ? 11 : 9) + 2 * (h.stories - 1),
      name:
        h.name ??
        (h.type === 'guildhall'
          ? 'the Guild Hall'
          : hall
            ? 'the Hall'
            : h.type === 'temple'
              ? 'the Temple'
              : 'the Shrine'),
      building,
    });
  });
  if (t.square) {
    const ring = t.square.ring;
    const [cx, cy] = polyCentroid(ring);
    // The well stands off the middle, where carts can still turn.
    const r = t.rng.marks.fork('well');
    const a = r.range(0, 2 * Math.PI);
    let d = 0.32 * Math.sqrt(Math.abs(polyArea(ring)));
    let [x, y] = [cx, cy];
    for (let k = 0; k < 6; k++, d *= 0.7) {
      x = cx + d * exact.cos(a);
      y = cy + d * exact.sin(a);
      if (pointInPoly(x, y, ring)) break;
    }
    out.push({
      kind: LandmarkKind.Well,
      x,
      y,
      size: 1.2,
      height: 3,
      name: 'the Well',
      building: -1,
    });
    if (t.square.use === 'market')
      out.push({
        kind: LandmarkKind.Market,
        x: 2 * cx - x,
        y: 2 * cy - y,
        size: 5,
        height: 3,
        name: 'the Market',
        building: -1,
      });
  }
  return out;
}

const PLACES: Partial<Record<HouseType, PlaceKind>> = {
  mill: PlaceKind.Mill,
  smithy: PlaceKind.Forge,
  storehouse: PlaceKind.Warehouse,
};

/** The works and yards of the plan, each with its lot; and a caller's own sites among them. */
export function placesOf(t: Town, drafts: readonly Draft[]): CandidatePlace[] {
  const out: CandidatePlace[] = [];
  drafts.forEach((d, k) => {
    const kind = PLACES[d.house.type];
    if (kind === undefined || d.yard) return;
    out.push({
      kind,
      x: d.house.x,
      y: d.house.y,
      footprint: d.lot.polygon,
      name: `the ${d.house.type === 'smithy' ? 'Smithy' : d.house.type === 'mill' ? 'Mill' : 'Storehouse'}`,
      buildings: [k],
    });
  });
  if (t.square?.use === 'market') {
    const [x, y] = polyCentroid(t.square.ring);
    out.push({
      kind: PlaceKind.Market,
      x,
      y,
      footprint: t.square.ring,
      name: 'the Market',
      buildings: [],
    });
  }
  for (const w of t.net.ways)
    if (w.kind === 'quay' && t.input.port) {
      const o = onLine(w.points, w.arc, w.length / 2);
      const f = footprintCorners({ x: o.x, y: o.y, ux: o.tx, uy: o.ty, hu: w.length / 2, hv: 6 });
      out.push({
        kind: PlaceKind.Port,
        x: o.x,
        y: o.y,
        footprint: f,
        name: 'the Quay',
        buildings: [],
      });
    }
  const kinds = { mill: 0, forge: 1, kiln: 2, quarry: 3, market: 4, warehouse: 5 } as const;
  for (const a of t.input.anchors ?? []) {
    const free = out.find((p) => p.kind === kinds[a.kind] && p.anchor === undefined);
    if (!free) continue;
    free.anchor = a.id;
    free.name = a.name;
  }
  return out;
}

/** Counts the checks read. */
export function measure(
  t: Town,
  streets: readonly Street[],
  drafts: readonly Draft[],
  ms: number,
): PlanMetrics {
  const m: PlanMetrics = {
    streetLength: [0, 0, 0, 0, 0, 0],
    slopedMinor: 0,
    slopedMinorAlong: 0,
    steepVehicle: 0,
    outsideParcel: 0,
    noFrontage: 0,
    inWater: 0,
    droppedBlocks: 0,
    gridOrder: 0,
    wallDropped: 0,
    ms,
  };
  const limit = t.pack.layout.streets.main.maxGrade * 1.1;
  const tiles = new Map<string, [number, number]>();
  let total = 0;
  for (const s of streets) {
    for (let i = 0; i + 3 < s.points.length; i += 2) {
      const [ax, ay, bx, by] = s.points.slice(i, i + 4) as [number, number, number, number];
      const l = exact.hypot(bx - ax, by - ay);
      m.streetLength[s.kind]! += l;
      if (l < 1e-6 || s.kind > StreetKind.Lane) continue;
      const x = (ax + bx) / 2;
      const y = (ay + by) / 2;
      const a = exact.atan2(by - ay, bx - ax);
      if (s.kind === StreetKind.Lane && t.ground.slope(x, y) > 0.1) {
        m.slopedMinor += l;
        const k = t.ground.node(x, y);
        const g = exact.hypot(t.ground.gx[k]!, t.ground.gy[k]!) || 1;
        const climb = Math.abs((bx - ax) * t.ground.gx[k]! + (by - ay) * t.ground.gy[k]!) / (l * g);
        if (climb < 0.5) m.slopedMinorAlong += l;
      }
      if (s.kind === StreetKind.Arterial) continue;
      const key = `${Math.floor(x / 250)},${Math.floor(y / 250)}`;
      const o = tiles.get(key) ?? [0, 0];
      o[0] += l * exact.cos(4 * a);
      o[1] += l * exact.sin(4 * a);
      tiles.set(key, o);
      total += l;
    }
    if (s.kind <= StreetKind.Lane && s.grade > limit) m.steepVehicle++;
  }
  let order = 0;
  for (const [x, y] of tiles.values()) order += exact.hypot(x, y);
  m.gridOrder = total ? order / total : 0;
  for (const d of drafts) {
    const c = footprintCorners(d.feet[0]!, -0.4);
    let out = false;
    let wet = false;
    for (let i = 0; i < c.length; i += 2) {
      if (!pointInPoly(c[i]!, c[i + 1]!, d.lot.polygon)) out = true;
      if (t.ground.water(c[i]!, c[i + 1]!)) wet = true;
    }
    if (out) m.outsideParcel++;
    // A mill stands in its stream by its wheel's wall.
    if (wet && d.house.water === undefined) m.inWater++;
  }
  return m;
}
