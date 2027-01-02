/**
 * Settlement inputs from the world: the world graph's settlements,
 * naming regions, urban extents, roads, the drawn rivers and a height
 * function. Only world data.
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import { BROOK_FIELDS, NO_SURFACE } from '../riverIndex';
import type { RiverSegments } from '../riverIndex';
import { ROAD_WIDTH, SETTLEMENT_PILES, SETTLEMENT_PORT, URBAN_VERTICES } from '../graph/graph';
import { builtUpRadius } from '../graph/urban';
import type { WorldGraph } from '../graph/graph';
import { SettlementFrame } from './frame';
import { PACKS } from './grown/packs';
import { PILE_REACH } from './grown/piles/sites';
import { simplify } from './geom';
import { specialtiesOf } from './specialties';
import { regionPacks } from './regionPacks';
import { settlementStyles } from './styles';
import { tierOf } from './tiers';
import type { SettlementInput } from './types';

/** How the generator sees the ground: height (m) and water at unit directions. */
export interface WorldGround {
  height(dir: Readonly<Vec3d>): number;
  /** True on the sea and lakes; defaults to height ≤ 0. */
  water?(dir: Readonly<Vec3d>): boolean;
}

/** The largest extent (m) a plan covers toward any bearing. */
export const MAX_EXTENT = 11_000;

/** The world facts the inputs need, built once per world (`settlementWorld`). */
export interface SettlementWorld {
  graph: WorldGraph;
  radius: number;
  /** Style per settlement. */
  styles: Uint8Array;
  /** What each city is known for, by settlement; the cities come first. */
  specialties: string[];
  /** Biome per settlement (from the caller's biome map), for the climate gates. */
  biomes: Uint8Array;
  rivers: RiverSegments | null;
  /**
   * The small streams within `reach` m of a place, `BROOK_FIELDS` values a piece: its ends'
   * directions, its width and its water's level at each end (m); absent where the world has none.
   */
  brooks?: (center: Readonly<Vec3d>, reach: number) => ArrayLike<number>;
  ground: WorldGround;
  /** Road polylines in planet directions: the aligned routes where the world has them. */
  roads: { points: Float64Array; roadClass: number }[];
}

/**
 * Which settlements' roads are bare earth, whatever they are elsewhere: those that build in earth
 * and those on posts, by their regions (`regionPacks`) and the coarse world's maps.
 */
export function earthenSettlements(
  graph: WorldGraph,
  maps: { biome: ArrayLike<number>; moisture: ArrayLike<number> },
): (i: number) => boolean {
  const { cells } = graph.settlements;
  const packs = regionPacks(
    graph,
    (i) => maps.biome[cells[i]!] ?? 0,
    (i) => maps.moisture[cells[i]!] ?? 1,
  );
  return (i) => {
    const { pack } = packs.of(i);
    return !!pack && !!(PACKS[pack]?.massive || PACKS[pack]?.damp);
  };
}

/**
 * Builds the per-world facts. `biomeOf(i)` gives settlement i's biome (the graph
 * holds none; the caller reads it from the biome map at the settlement's cell).
 */
export function settlementWorld(
  graph: WorldGraph,
  radius: number,
  ground: WorldGround,
  biomeOf: (i: number) => number,
  rivers: RiverSegments | null = null,
  roads?: { points: Float64Array; roadClass: number }[],
): SettlementWorld {
  const s = graph.settlements;
  const n = s.cells.length;
  const biomes = new Uint8Array(n);
  for (let i = 0; i < n; i++) biomes[i] = biomeOf(i);
  const styles = settlementStyles(graph, (i) => biomes[i]!);
  const roadLines =
    roads ??
    Array.from({ length: graph.roads.count }, (_, k) => ({
      points: graph.roads.points.slice(
        graph.roads.offsets[k]! * 3,
        graph.roads.offsets[k + 1]! * 3,
      ),
      roadClass: graph.roads.roadClass[k]!,
    }));
  const specialties = specialtiesOf(graph);
  return { graph, radius, styles, specialties, biomes, rivers, ground, roads: roadLines };
}

/**
 * Clips planet polylines to the frame within `reach` m, as local polylines (pieces).
 * Segments that come near are cut into 100 m steps first, so a coarse polyline (the
 * graph's roads run between cell centers kilometers apart) keeps the piece that passes
 * through or ends in the settlement; before WP-2.4 such roads were lost, since a piece
 * needed two of its own vertices within reach.
 */
function clipLocal(
  frame: SettlementFrame,
  pts: Float64Array | number[],
  reach: number,
  stride = 3,
): number[][] {
  const out: number[][] = [];
  let cur: number[] = [];
  const R = frame.radius;
  const cos = exact.cos(reach / R);
  const flush = () => {
    if (cur.length >= 4) out.push(cur);
    cur = [];
  };
  const visit = (x: number, y: number, z: number) => {
    const l = exact.hypot(x, y, z);
    if ((x * frame.cx + y * frame.cy + z * frame.cz) / l > cos) {
      const [px, py] = frame.toPlane(x, y, z);
      cur.push(px, py);
    } else flush();
  };
  const n = Math.floor(pts.length / stride);
  for (let k = 0; k < n; k++) {
    const i = k * stride;
    const x = pts[i]!;
    const y = pts[i + 1]!;
    const z = pts[i + 2]!;
    if (k + 1 >= n) {
      visit(x, y, z);
      break;
    }
    const j = i + stride;
    const qx = pts[j]!;
    const qy = pts[j + 1]!;
    const qz = pts[j + 2]!;
    const lp = exact.hypot(x, y, z);
    const lq = exact.hypot(qx, qy, qz);
    // The segment's length and how near its ends come (rad); a segment no nearer than its
    // length past the reach cannot pass within it.
    const len = exact.acos(Math.min(1, (x * qx + y * qy + z * qz) / (lp * lq)));
    const dp = exact.acos(Math.min(1, (x * frame.cx + y * frame.cy + z * frame.cz) / lp));
    const dq = exact.acos(Math.min(1, (qx * frame.cx + qy * frame.cy + qz * frame.cz) / lq));
    if (Math.min(dp, dq) - len > reach / R) {
      flush();
      continue;
    }
    const steps = Math.max(1, Math.ceil((len * R) / 100));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      visit(x + (qx - x) * t, y + (qy - y) * t, z + (qz - z) * t);
    }
  }
  flush();
  return out;
}

/** Densifies a polyline to points at most `step` m apart. */
function densify(p: number[], step: number): number[] {
  const out: number[] = [p[0]!, p[1]!];
  for (let i = 0; i + 3 < p.length; i += 2) {
    const L = exact.hypot(p[i + 2]! - p[i]!, p[i + 3]! - p[i + 1]!);
    const n = Math.max(1, Math.ceil(L / step));
    for (let k = 1; k <= n; k++)
      out.push(
        p[i]! + ((p[i + 2]! - p[i]!) * k) / n,
        p[i + 1]! + ((p[i + 3]! - p[i + 1]!) * k) / n,
      );
  }
  return out;
}

/** Coastlines round the settlement by marching squares on the water mask (80 m lattice). */
function coastLines(ground: SettlementInput['ground'], reach: number): number[][] {
  const step = 80;
  const n = Math.ceil(reach / step);
  const w = (i: number, j: number) => (ground.water(i * step, j * step) ? 1 : 0);
  const grid = new Map<number, number>();
  const at = (i: number, j: number) => {
    const k = (i + 1000) * 4000 + j + 1000;
    let v = grid.get(k);
    if (v === undefined) grid.set(k, (v = w(i, j)));
    return v;
  };
  const out: number[][] = [];
  for (let j = -n; j < n; j++) {
    for (let i = -n; i < n; i++) {
      const a = at(i, j);
      const b = at(i + 1, j);
      const c = at(i + 1, j + 1);
      const d = at(i, j + 1);
      const s = a + b + c + d;
      if (s === 0 || s === 4) continue;
      // Midpoints of edges whose ends differ, joined pairwise.
      const mids: number[] = [];
      if (a !== b) mids.push((i + 0.5) * step, j * step);
      if (b !== c) mids.push((i + 1) * step, (j + 0.5) * step);
      if (c !== d) mids.push((i + 0.5) * step, (j + 1) * step);
      if (d !== a) mids.push(i * step, (j + 0.5) * step);
      for (let k = 0; k + 3 < mids.length; k += 4) out.push(mids.slice(k, k + 4));
    }
  }
  return out;
}

/** Settlement `i`'s radii: the urban extent's, else the built-up radius (D-142). */
function outlineOf({ graph, radius }: SettlementWorld, i: number): number[] {
  const s = graph.settlements;
  const center = [s.points[i * 3]!, s.points[i * 3 + 1]!, s.points[i * 3 + 2]!] as const;
  const outline: number[] = [];
  const u = graph.urban?.points;
  const r0 = builtUpRadius(s.population[i]!);
  for (let k = 0; k < URBAN_VERTICES; k++) {
    if (u && u.length >= (i + 1) * URBAN_VERTICES * 3) {
      const o = (i * URBAN_VERTICES + k) * 3;
      const dot = center[0] * u[o]! + center[1] * u[o + 1]! + center[2] * u[o + 2]!;
      outline.push(Math.min(exact.acos(Math.min(1, dot)) * radius, 1.5 * r0, MAX_EXTENT));
    } else outline.push(r0);
  }
  return outline;
}

const reachOf = (outline: readonly number[]): number => Math.max(...outline) * 1.3 + 600;

/** How far (m) from settlement `i` its plan reads the ground. */
export const settlementReach = (w: SettlementWorld, i: number): number => reachOf(outlineOf(w, i));

/** Where the nearest road or path to a village on piles ends: on its shore (`ashoreGraph.ts`). */
function landingOf(
  graph: SettlementWorld['graph'],
  frame: SettlementFrame,
): { landing?: [number, number] } {
  let best = PILE_REACH;
  let landing: [number, number] | null = null;
  const cos = exact.cos(best / frame.radius);
  for (const net of [graph.roads, graph.paths]) {
    if (!net) continue;
    const p = net.points;
    for (let k = 0; k < net.count; k++)
      for (const v of [net.offsets[k]!, net.offsets[k + 1]! - 1]) {
        const [x, y, z] = [p[3 * v]!, p[3 * v + 1]!, p[3 * v + 2]!];
        if (x * frame.cx + y * frame.cy + z * frame.cz < cos) continue;
        const at = frame.toPlane(x, y, z);
        const d = exact.hypot(at[0], at[1]);
        if (d >= best) continue;
        best = d;
        landing = [at[0], at[1]];
      }
  }
  return landing ? { landing } : {};
}

/**
 * The input for settlement `i`. `water` tells where its ground lies under water as the terrain
 * draws it (`shore.ts`); without it `w.ground` does.
 */
export function settlementInput(
  w: SettlementWorld,
  i: number,
  anchors: SettlementInput['anchors'] = [],
  water: WorldGround['water'] = w.ground.water?.bind(w.ground),
): SettlementInput {
  const { graph, radius } = w;
  const s = graph.settlements;
  const center: [number, number, number] = [
    s.points[i * 3]!,
    s.points[i * 3 + 1]!,
    s.points[i * 3 + 2]!,
  ];
  const frame = new SettlementFrame(center, radius);
  const population = s.population[i]!;
  const outline = outlineOf(w, i);
  const reach = reachOf(outline);
  const arterials: SettlementInput['arterials'] = [];
  const laid: NonNullable<SettlementInput['laid']> = [];
  for (const r of w.roads) {
    for (const piece of clipLocal(frame, r.points, reach)) {
      arterials.push({ points: simplify(densify(piece, 40), 2), roadClass: r.roadClass });
      laid.push({ points: piece, half: ROAD_WIDTH[r.roadClass]! / 2 });
    }
  }
  const rivers: SettlementInput['rivers'] = [];
  const seg = w.rivers;
  if (seg) {
    const F = seg.fields ?? 12;
    const cos = exact.cos(reach / radius);
    for (let k = 0; k < seg.count; k++) {
      const o = k * F;
      const ax = seg.data[o]!;
      const ay = seg.data[o + 1]!;
      const az = seg.data[o + 2]!;
      if (ax * frame.cx + ay * frame.cy + az * frame.cz < cos) continue;
      const a = frame.toPlane(ax, ay, az);
      const b = frame.toPlane(seg.data[o + 3]!, seg.data[o + 4]!, seg.data[o + 5]!);
      const level = F > 11 ? Math.max(seg.data[o + 10]!, seg.data[o + 11]!) : NO_SURFACE;
      rivers.push({
        points: [a[0], a[1], b[0], b[1]],
        halfWidth: Math.max(seg.data[o + 6]!, seg.data[o + 7]!),
        ...(level < NO_SURFACE * 0.5
          ? { level, levels: [seg.data[o + 10]!, seg.data[o + 11]!] as [number, number] }
          : {}),
      });
    }
  }
  const brooks: NonNullable<SettlementInput['brooks']> = [];
  const small = w.brooks?.(new Vec3d(...center), Math.max(...outline) * 1.1) ?? [];
  for (let o = 0; o + BROOK_FIELDS <= small.length; o += BROOK_FIELDS) {
    const a = frame.toPlane(small[o]!, small[o + 1]!, small[o + 2]!);
    const b = frame.toPlane(small[o + 3]!, small[o + 4]!, small[o + 5]!);
    const wet = Math.max(small[o + 7]!, small[o + 8]!) < NO_SURFACE * 0.5;
    brooks.push({
      points: [a[0], a[1], b[0], b[1]],
      halfWidth: 0.5 * small[o + 6]!,
      ...(wet ? { levels: [small[o + 7]!, small[o + 8]!] as [number, number] } : {}),
    });
  }
  const dir = new Vec3d();
  const tmp: [number, number, number] = [0, 0, 0];
  const toDir = (x: number, y: number) => {
    frame.toSphere(x, y, tmp);
    dir.x = tmp[0];
    dir.y = tmp[1];
    dir.z = tmp[2];
    return dir;
  };
  const ground: SettlementInput['ground'] = {
    height: (x, y) => w.ground.height(toDir(x, y)),
    water: (x, y) => {
      const d = toDir(x, y);
      return water ? water(d) : w.ground.height(d) <= 0;
    },
  };
  // Bearings of the tracks that leave it (two-point local roads, D-140).
  const ways: number[] = [];
  const tr = graph.tracks;
  if (tr) {
    const near = exact.cos(150 / radius);
    for (let k = 0; k < tr.count; k++) {
      const a = tr.offsets[k]!;
      const b = tr.offsets[k + 1]! - 1;
      if (b <= a) continue;
      for (const [from, to] of [
        [a, b],
        [b, a],
      ] as const) {
        const dot =
          tr.points[from * 3]! * center[0] +
          tr.points[from * 3 + 1]! * center[1] +
          tr.points[from * 3 + 2]! * center[2];
        if (dot < near) continue;
        const [x, y] = frame.toPlane(
          tr.points[to * 3]!,
          tr.points[to * 3 + 1]!,
          tr.points[to * 3 + 2]!,
        );
        if (exact.hypot(x, y) > 1) ways.push(exact.atan2(y, x));
      }
    }
  }
  const node = graph.nodes[s.node[i]!];
  return {
    key: `s${i}`,
    name: s.names[i] ?? `Settlement ${i}`,
    center,
    population,
    tier: tierOf(population),
    style: w.styles[i] as SettlementInput['style'],
    flavor: node?.flavor ?? 4,
    outline,
    arterials,
    laid,
    ways,
    rivers,
    ...(brooks.length > 0 ? { brooks } : {}),
    coasts: coastLines(ground, reach).map((points) => ({ points })),
    port: (s.flags[i]! & SETTLEMENT_PORT) !== 0,
    ...(s.flags[i]! & SETTLEMENT_PILES ? { piles: true, ...landingOf(graph, frame) } : {}),
    ...(w.specialties[i] ? { specialty: w.specialties[i] } : {}),
    anchors,
    ground,
  };
}
