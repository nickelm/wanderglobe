/**
 * A grown settlement as a game reads it (P-065, stage 8): doors, shops, spawn points, the walking
 * net, open areas, streets and quarters with their names, and what its past was, placed on the
 * planet as unit directions and heights over the sea-level sphere (m). Plain data, headless: a
 * director plans over it, a body walks it.
 *
 * Heights are the plan's own, which the settlement's edits give the ground once its plan has
 * arrived (D-1172).
 */
import * as exact from '../../../core/exact';
import { SettlementFrame } from '../frame';
import type { SettlementPlan } from '../types';
import type { GrownPlan, HouseType, PlaceKind, Spawn, Stand, WalkNet } from './types';

/** A unit direction and the height over the sphere (m). */
export interface Spot {
  direction: [number, number, number];
  height: number;
}

export interface GameDoor extends Spot {
  id: string;
  /** The building's id. */
  building: string;
  /** Out of the house: radians clockwise from north. */
  heading: number;
  width: number;
  clearHeight: number;
  main: boolean;
  enters: string | null;
}

export interface GameShop {
  id: string;
  building: string;
  door: string;
  type: string;
  goods: string[];
  name: string;
}

export interface GameBuilding extends Spot {
  id: string;
  type: HouseType;
  state: string;
  name: string | null;
  reason: string | null;
  quarter: string | null;
  /** 0..1. */
  wealth: number;
  trade: string | null;
}

export interface GameSpawn extends Spot {
  id: string;
  kind: Spawn['kind'];
  heading: number;
}

export interface GameStand extends Spot {
  heading: number;
}

/** Something one comes to: where they stand before it, and where who keeps it stands. */
export interface GamePlace extends GameStand {
  id: string;
  kind: PlaceKind;
  building: string | null;
  inside: boolean;
  keeper: GameStand | null;
  /** Its node in `walk`. */
  node: number;
}

/** Where a guardian rests, and as what part (P-090); a game that draws its own hides the part. */
export interface GameGuardian extends GameStand {
  id: string;
  part: string;
  /** The gate it stands before; null at a settlement without a wall. */
  gate: string | null;
}

/** What a game is told of a grown settlement. */
export interface SettlementGame {
  key: string;
  name: string;
  center: Spot['direction'];
  /** What the city is known for among its neighbors, a good; null for smaller places. */
  specialty: string | null;
  founded: { year: number; kind: string; because: string };
  events: { year: number; kind: string; text: string }[];
  buildings: GameBuilding[];
  doors: GameDoor[];
  shops: GameShop[];
  spawns: GameSpawn[];
  places: GamePlace[];
  guardians: GameGuardian[];
  streets: { id: string; name: string; reason: string; role: string }[];
  quarters: { kind: string; name: string }[];
  walk: {
    /** Direction and height per node: x, y, z, height (float64: a meter is 1e-6 of the radius). */
    nodes: Float64Array;
    /** node a, node b per link. */
    links: Uint32Array;
    areas: { kind: WalkNet['areas'][number]['kind']; outline: number[]; height: number }[];
  };
}

/** The game's records of a grown plan on a planet of `radius` m. */
export function settlementGame(
  plan: Pick<SettlementPlan, 'key' | 'name' | 'center'> & Pick<GrownPlan, 'grown'>,
  radius: number,
): SettlementGame {
  const g = plan.grown;
  const frame = new SettlementFrame(plan.center, radius);
  const at = (x: number, y: number): [number, number, number] => {
    const [a, b, c] = frame.toSphere(x, y);
    return [a, b, c];
  };
  // The plan's angles run counterclockwise from east, a heading clockwise from north.
  const heading = (east: number, north: number) => exact.atan2(east, north);
  const stand = (s: Stand): GameStand => ({
    direction: at(s.x, s.y),
    height: s.z,
    heading: heading(exact.cos(s.facing), exact.sin(s.facing)),
  });
  const nodes = new Float64Array((g.walk.nodes.length / 3) * 4);
  for (let i = 0, o = 0; i < g.walk.nodes.length; i += 3, o += 4) {
    nodes.set(at(g.walk.nodes[i]!, g.walk.nodes[i + 1]!), o);
    nodes[o + 3] = g.walk.nodes[i + 2]!;
  }
  return {
    key: plan.key,
    name: plan.name,
    center: [plan.center[0], plan.center[1], plan.center[2]],
    specialty: g.specialty,
    founded: { year: g.past.founded, kind: g.past.founding, because: g.past.because },
    events: g.past.events.map((e) => ({ year: e.year, kind: e.kind, text: e.text })),
    buildings: g.houses.map((h) => ({
      id: h.id,
      type: h.type,
      state: h.state,
      name: h.name,
      reason: h.reason,
      quarter: g.quarters[h.quarter]?.name ?? null,
      wealth: h.wealth,
      trade: h.trade,
      direction: at(h.x, h.y),
      height: h.floorZ,
    })),
    doors: g.doors.map((d) => ({
      id: d.id,
      building: g.houses[d.house]!.id,
      direction: at(d.x, d.y),
      height: d.z,
      heading: heading(d.outX, d.outY),
      width: d.width,
      clearHeight: d.height,
      main: d.main,
      enters: d.enters,
    })),
    shops: g.shops.map((s) => ({
      id: s.id,
      building: g.houses[s.house]!.id,
      door: s.door,
      type: s.type,
      goods: [...s.goods],
      name: s.name,
    })),
    spawns: g.spawns.map((s) => ({ id: s.id, kind: s.kind, ...stand(s) })),
    places: g.places.map((p) => ({
      id: p.id,
      kind: p.kind,
      ...stand(p),
      building: p.house === null ? null : g.houses[p.house]!.id,
      inside: p.inside,
      keeper: p.keeper && stand(p.keeper),
      node: p.node,
    })),
    guardians: (g.guardians ?? []).map((w) => ({
      id: w.id,
      part: w.part,
      gate: w.gate,
      ...stand(w),
    })),
    streets: g.streets.map((s) => ({ id: s.id, name: s.name, reason: s.reason, role: s.role })),
    quarters: g.quarters.map((q) => ({ kind: q.kind, name: q.name })),
    walk: {
      nodes,
      links: Uint32Array.from(g.walk.links),
      areas: g.walk.areas.map((a) => {
        const outline: number[] = [];
        for (let i = 0; i + 1 < a.outline.length; i += 2)
          outline.push(...at(a.outline[i]!, a.outline[i + 1]!));
        return { kind: a.kind, outline, height: a.z };
      }),
    },
  };
}
