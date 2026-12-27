/**
 * The router's view against the profile's (D-670's diagnosis): aligns a few links of a world as
 * the stage does, and traces each piece's search again — the lattice path the router chose, the
 * ground it read at every node and the grade it believed on every move, the class that found it
 * (or the last resort, forced), the corners `simplify` kept — beside the plan the link drew from
 * them (rounded, resampled, wandered), the drawn ground the profile reads along it, the design
 * and its structures. Writes a JSON per link and mode and two plots per link: the plan view (the
 * lattice path, the simplified corners, the plan, colored by the design's height over the
 * ground) and the elevation view (the router's lattice ground, the router's ground along the
 * plan, the drawn ground, the design, the arches and bores).
 *
 *   SEED=1983 LINKS=259 npx vitest run tools/routerDiag.preview.ts --config vitest.tools.config.ts
 *
 * Env: SEED, LINKS (task ids), ALIGN_TUNING and CLASS_TUNING (JSON overrides of LINK_TUNING and
 * ROUTE_CLASSES, for a prototype's run with TAG), PROFILE_WINDOW (PROFILE.window, D-550), PROTO (a
 * local patch's switch, where one exports PROTO_DEFICIT; the per-piece trace then routes without it),
 * RECORDS=dir with SEEDS and PROFILE_WINDOWS (the stored plans' profiles designed again under each
 * window, no GPU), WINDOW=a,b (km), OTHER (a trace whose lattice path
 * is priced on this run's ground; the other mode's by default), MODES (drawn,level5: the roads over the level-6 data, as
 * generator 33 routes, and over the level-5 relief, as generator 32 did), GRES, OUT
 * (tools/out/wp2112/diag), RECAPTURE=1 (route again even where the JSON is there), TAG (a suffix
 * for the files, for a prototype's run), PLOT=0 (the JSON alone).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { roundCorner, simplify, STRUCTURE } from '../src/world/networks/alignment';
import { buildAlignments } from '../src/world/networks/build';
import { PROFILE } from '../src/world/networks/profile';
import {
  drawnGroundSampler,
  drawnLakeSampler,
  drawnRouterGround,
  drawnTileOf,
  regroundPlan,
  renderDetailNoise,
  ROUTER_GROUND,
} from '../src/world/networks/fineGround';
import {
  bandFor,
  bandForTask,
  CLASS_KEYS,
  GROUND_TUNING,
  groundField,
  LINK_TUNING,
  NETWORK,
  planLink,
  profileLink,
  ROUTE_SPACING,
  UNROUTED,
} from '../src/world/networks/link';
import type {
  AlignGround,
  AlignedLink,
  ClassKey,
  LinkPlan,
  LinkTask,
} from '../src/world/networks/link';
import * as linkModule from '../src/world/networks/link';
import { gnomonic } from '../src/world/networks/pieces';
import { crossingCost, PlaneRivers, taskRivers } from '../src/world/networks/riverCrossings';
import { route, ROUTE_CLASSES } from '../src/world/networks/router';
import { linkTasks } from '../src/world/networks/tasks';
import {
  COVER_WATER,
  coverForest,
  groundCover,
  tileHeightSampler,
} from '../src/world/networks/tileHeights';
import { buildWorld } from '../src/world/worldBuild';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';
import { tileTuningFromEnv } from './tileTuning';
import { encodePng } from './png';
import { drawText } from './sheet';

const env = process.env;
const SEED = env.SEED ?? '1983';
const LINKS = (env.LINKS ?? '259').split(',').map(Number);
const MODES = (env.MODES ?? 'drawn,level5').split(',') as ('drawn' | 'level5')[];
const OUT = env.OUT ?? 'tools/out/wp2112/diag';
const TAG = env.TAG ? `-${env.TAG}` : '';
// ALIGN_TUNING='{"greed":1}' overrides LINK_TUNING (and its spacing ROUTE_SPACING), as in tools/alignment.preview.ts.
if (env.ALIGN_TUNING) {
  const t = JSON.parse(env.ALIGN_TUNING) as Record<string, unknown>;
  Object.assign(ROUTE_SPACING, t.spacing ?? {});
  delete t.spacing;
  Object.assign(LINK_TUNING, t);
}
// PROTO=1: a prototype's switch in the link stage, where a local patch exports one (never committed).
const proto = (linkModule as Record<string, unknown>).PROTO_DEFICIT as
  { on: boolean; limit: number; maxOver: number; log: string[] } | undefined;
if (proto && env.PROTO) {
  proto.on = true;
  Object.assign(proto, JSON.parse(env.PROTO === '1' ? '{}' : env.PROTO));
}
// PROFILE_WINDOW=0: the profile designs the whole link again whenever its bores change (D-550's window off).
if (env.PROFILE_WINDOW) PROFILE.window = Number(env.PROFILE_WINDOW);
// CLASS_TUNING='{"main":{"maxOver":1.5}}' overrides the route classes' figures (prototypes, D-670).
if (env.CLASS_TUNING) {
  const t = JSON.parse(env.CLASS_TUNING) as Record<string, object>;
  for (const [k, v] of Object.entries(t)) Object.assign(ROUTE_CLASSES[k as ClassKey], v);
}

/** One piece as the router saw it. */
interface PieceTrace {
  /** The classes tried in order, and whether each found a route (the last of a forced piece is the any-grade search). */
  tried: { cls: ClassKey; anyGrade: boolean; ok: boolean; expansions: number }[];
  cls: ClassKey;
  forced: boolean;
  spacing: number;
  band: number;
  /** The lattice path (unit directions, xyz) and the ground the router read at its nodes (m). */
  raw: number[];
  h: number[];
  /** The corners `simplify` kept (unit directions, xyz). */
  corners: number[];
  /** Length (m) of moves steeper than maxOver × the class's grade (the any-grade search). */
  over: number;
  /** The router's cost of the path by term, and in all (its g at the goal). */
  terms?: Record<string, number>;
  cost?: number;
  /** The other mode's lattice path for this piece priced on this mode's ground. */
  alt?: { terms: Record<string, number>; cost: number; length: number } | null;
}

interface Trace {
  seed: string;
  link: number;
  mode: string;
  cls: ClassKey;
  pieces: PieceTrace[];
  /** The plan: points (xyz), s, the router's ground at them, the drawn ground (the profile's), class codes, forced. */
  plan: {
    points: number[];
    s: number[];
    router: number[];
    drawn: number[];
    cls: number[];
    forced: number[];
  };
  /** The stored record: the plan index of each kept point, design, structure. */
  design: { i: number[]; z: number[]; structure: number[] };
}

/** Routes one piece as `routePiece` does, keeping the lattice path and the ground at its nodes. */
function rawPiece(
  a: Vec3d,
  b: Vec3d,
  height: (d: Readonly<Vec3d>) => number,
  radius: number,
  o: {
    key: ClassKey;
    band: number;
    anyGrade: boolean;
    factor?: (x: number, y: number) => number;
    extra?: (x0: number, y0: number, x1: number, y1: number) => number;
    alt?: readonly number[];
  },
) {
  const mid = new Vec3d(a.x + b.x, a.y + b.y, a.z + b.z).normalize();
  const frame = gnomonic(mid, radius);
  const pa = frame.toPlane(a);
  const pb = frame.toPlane(b);
  const scratch = new Vec3d();
  const h = (x: number, y: number) => height(frame.toSphere(x, y, scratch));
  const dx = pb[0] - pa[0];
  const dy = pb[1] - pa[1];
  const l2 = dx * dx + dy * dy;
  const allowed = (x: number, y: number) => {
    const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - pa[0]) * dx + (y - pa[1]) * dy) / l2)) : 0;
    return Math.hypot(x - pa[0] - t * dx, y - pa[1] - t * dy) <= o.band;
  };
  const spacing = ROUTE_SPACING[o.key];
  const r = route({
    height: h,
    start: pa,
    goal: pb,
    spacing,
    bounds: {
      x0: Math.min(pa[0], pb[0]) - o.band,
      y0: Math.min(pa[1], pb[1]) - o.band,
      x1: Math.max(pa[0], pb[0]) + o.band,
      y1: Math.max(pa[1], pb[1]) + o.band,
    },
    cls: ROUTE_CLASSES[o.key],
    allowed,
    maxExpansions: LINK_TUNING.maxExpansions,
    relax: LINK_TUNING.relax,
    greed: LINK_TUNING.greed,
    anyGrade: o.anyGrade,
    factor: o.factor,
    extra: o.extra,
  });
  if (!r) return null;
  // The router's heights at its nodes, as it read them (float32, its lattice array).
  const hs = r.path.map(([x, y]) => Math.fround(h(x, y)));
  const terms = pathTerms(r.path, hs, h, o.key, o.factor, o.extra, o.anyGrade);
  // Another path over the same lattice (the other mode's), priced on this ground.
  let alt: { terms: Record<string, number>; cost: number; length: number } | null = null;
  if (o.alt) {
    const ap = [] as [number, number][];
    for (let i = 0; i < o.alt.length; i += 3)
      ap.push(frame.toPlane(new Vec3d(o.alt[i]!, o.alt[i + 1]!, o.alt[i + 2]!)));
    const ah = ap.map(([x, y]) => Math.fround(h(x, y)));
    const at = pathTerms(ap, ah, h, o.key, o.factor, o.extra, o.anyGrade);
    let length = 0;
    for (let k = 1; k < ap.length; k++)
      length += Math.hypot(ap[k]![0] - ap[k - 1]![0], ap[k]![1] - ap[k - 1]![1]);
    alt = { terms: at, cost: Object.values(at).reduce((x, y) => x + y, 0), length };
  }
  const path = r.path.slice();
  path[0] = [pa[0], pa[1]];
  path[path.length - 1] = [pb[0], pb[1]];
  const corners = simplify(path, 0.75 * spacing);
  const dir = (q: readonly [number, number]) => frame.toSphere(q[0], q[1]);
  return {
    raw: r.path.flatMap((q) => {
      const d = dir(q);
      return [d.x, d.y, d.z];
    }),
    h: hs,
    corners: corners.flatMap((q) => {
      const d = dir(q);
      return [d.x, d.y, d.z];
    }),
    over: r.over,
    expansions: r.expansions,
    spacing,
    terms,
    cost: r.cost,
    alt,
  };
}

/** A lattice path's cost by the router's terms (router.ts), over heights `hs` at its nodes. */
function pathTerms(
  path: readonly (readonly [number, number])[],
  hs: readonly number[],
  h: (x: number, y: number) => number,
  key: ClassKey,
  factor?: (x: number, y: number) => number,
  extra?: (x0: number, y0: number, x1: number, y1: number) => number,
  anyGrade = false,
): Record<string, number> {
  const cls = ROUTE_CLASSES[key];
  const free = cls.maxGrade / 4;
  const terms = { ground: 0, grade: 0, steep: 0, curve: 0, earth: 0, extra: 0, overMax: 0 };
  let dirIn = NaN;
  for (let k = 1; k < path.length; k++) {
    const [x0, y0] = path[k - 1]!;
    const [x1, y1] = path[k]!;
    const L = Math.hypot(x1 - x0, y1 - y0);
    const grade = Math.abs(hs[k]! - hs[k - 1]!) / L;
    const ratio = grade / cls.maxGrade;
    const q = Math.max(0, grade - free) / (cls.maxGrade - free);
    const f = factor ? 0.5 * (factor(x0, y0) + factor(x1, y1)) : 1;
    const mz = h(0.5 * (x0 + x1), 0.5 * (y0 + y1));
    const dir = Math.atan2(y1 - y0, x1 - x0);
    if (!Number.isNaN(dirIn)) {
      let turn = Math.abs(dir - dirIn);
      if (turn > Math.PI) turn = 2 * Math.PI - turn;
      terms.curve += cls.curveWeight * cls.minRadius * turn * turn;
    }
    dirIn = dir;
    terms.ground += L * f;
    terms.grade += L * cls.gradeWeight * Math.min(q, 1) ** 2;
    terms.steep += L * 30 * Math.max(0, ratio - 1) ** 2;
    terms.earth += cls.earthWeight * Math.abs(mz - 0.5 * (hs[k]! + hs[k - 1]!)) * L;
    if (anyGrade && ratio > cls.maxOver) terms.overMax += L * 1000 * (1 + ratio - cls.maxOver);
    if (extra) terms.extra += extra(x0, y0, x1, y1);
  }
  return terms;
}

/** The pieces of `task` traced as `planLink` routes them (the same factor, crossings and fallbacks). */
function tracePieces(
  task: LinkTask,
  G: AlignGround,
  radius: number,
  alts: readonly PieceTrace[] | null = null,
): PieceTrace[] {
  const anchors: Vec3d[] = [];
  for (let i = 0; i < task.anchors.length; i += 3)
    anchors.push(new Vec3d(task.anchors[i]!, task.anchors[i + 1]!, task.anchors[i + 2]!));
  const out: PieceTrace[] = [];
  for (let p = 0; p + 1 < anchors.length; p++) {
    const a = anchors[p]!;
    const b = anchors[p + 1]!;
    const chord = a.distanceTo(b) * radius;
    if (chord < 1) continue;
    const classes = [task.cls, ...task.fallback];
    const mid = new Vec3d(a.x + b.x, a.y + b.y, a.z + b.z).normalize();
    const frame = gnomonic(mid, radius);
    const band = bandForTask(task, chord);
    const rivers =
      G.rivers && G.rivers.ids.length
        ? new PlaneRivers(G.rivers, frame, mid, 0.5 * chord + band + 2000, radius)
        : null;
    const at = new Vec3d();
    const tried: PieceTrace['tried'] = [];
    let found: PieceTrace | null = null;
    for (let c = 0; c <= classes.length && !found; c++) {
      const key = classes[Math.min(c, classes.length - 1)]!;
      const factor =
        G.cover || G.field || rivers
          ? (x: number, y: number) => {
              frame.toSphere(x, y, at);
              let f = 1;
              if (G.cover) {
                const cov = G.cover(at);
                if (cov & COVER_WATER) return 1 + GROUND_TUNING.water;
                f += GROUND_TUNING.forest[key]! * coverForest(cov);
              }
              if (rivers?.inside(x, y)) return 1 + GROUND_TUNING.water;
              if (G.field) f += GROUND_TUNING.field * G.field(at);
              return f;
            }
          : undefined;
      const extra = rivers
        ? (x0: number, y0: number, x1: number, y1: number) => {
            const cr = rivers.crossing(x0, y0, x1, y1);
            return cr ? crossingCost(key, cr) : 0;
          }
        : undefined;
      const anyGrade = c === classes.length;
      const r = rawPiece(a, b, G.height, radius, {
        key,
        band: bandFor(key, chord),
        anyGrade,
        factor,
        extra,
        // The other mode's lattice path for this piece, where it routed with the same class.
        alt:
          alts?.[out.length]?.cls === key && alts[out.length]!.forced === anyGrade
            ? alts[out.length]!.raw
            : undefined,
      });
      tried.push({ cls: key, anyGrade, ok: !!r, expansions: r?.expansions ?? 0 });
      if (r)
        found = {
          tried,
          cls: key,
          forced: anyGrade,
          spacing: r.spacing,
          band: bandFor(key, chord),
          raw: r.raw,
          h: r.h,
          corners: r.corners,
          over: r.over,
          terms: r.terms,
          cost: r.cost,
          alt: r.alt,
        };
    }
    if (found) out.push(found);
    else
      out.push({
        tried,
        cls: task.cls,
        forced: false,
        spacing: 0,
        band,
        raw: [a.x, a.y, a.z, b.x, b.y, b.z],
        h: [G.height(a), G.height(b)],
        corners: [a.x, a.y, a.z, b.x, b.y, b.z],
        over: 0,
      });
  }
  return out;
}

async function capture(): Promise<Map<string, Trace>> {
  const traces = new Map<string, Trace>();
  const files = (mode: string, link: number) =>
    join(OUT, `trace-${SEED}-${link}-${mode}${TAG}.json`);
  const need = MODES.flatMap((mode) =>
    LINKS.filter((l) => env.RECAPTURE === '1' || !existsSync(files(mode, l))).map((l) => ({
      mode,
      l,
    })),
  );
  for (const mode of MODES)
    for (const l of LINKS)
      if (existsSync(files(mode, l)) && env.RECAPTURE !== '1')
        traces.set(`${mode}/${l}`, JSON.parse(readFileSync(files(mode, l), 'utf8')) as Trace);
  if (!need.length) return traces;
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: SEED });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  // Before the graph is read: loading the world moves its settlements ashore (WP-2.202).
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const { world, global } = await previewWorld(
    gpu,
    params,
    COARSE_RESOLUTION,
    Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
    built.graph,
  );
  const R = params.radius;
  const all = linkTasks(built.graph, R, {});
  const rivers = new RiverIndex(global.finish.rivers, {
    height: global.height,
    radius: R,
    lakeDepth: global.finish.drainage.lakeDepth,
    channels: global.finish.channels,
  });
  const synth = new TileSynthesizer(global.grid, {
    seed: params.seed,
    reliefScale: params.reliefScale,
    radius: R,
    biome: global.finish.biome,
    lakeDepth: global.finish.drainage.lakeDepth,
    height: global.height,
    forest: global.finish.forest,
    treeline: global.finish.treeline,
    windEast: world.maps.windEast,
    windNorth: world.maps.windNorth,
    lithology: global.finish.lithology,
    geology: global.geology,
    province: global.finish.province,
    basinCell: global.finish.drainage.basinCell,
    basinLevel: global.finish.drainage.basinLevel,
    index: rivers,
    settlements: tileSettlements(built.graph.settlements),
    tuning: tileTuningFromEnv(),
  });
  const field = groundField(params.seed, R);
  const detail = renderDetailNoise(params.seed);
  for (const mode of MODES) {
    const ids = new Set(need.filter((n) => n.mode === mode).map((n) => n.l));
    if (!ids.size) continue;
    ROUTER_GROUND.drawn = mode === 'drawn';
    const tasks = all.filter((t) => ids.has(t.id));
    const partial = new Map<number, { trace: PieceTrace[]; plan: LinkPlan; cls: ClassKey }>();
    await buildAlignments({
      tasks,
      radius: R,
      workers: 1,
      synthesize: async (keys) =>
        (await synth.generate(keys)).map((t) => ({
          height: t.height,
          cover: groundCover(t.material),
        })),
      rivers: (keys) => taskRivers(rivers, keys, R),
      plan: (task, tiles, rv) => {
        const ground =
          ROUTER_GROUND.drawn && task.network === NETWORK.Road
            ? drawnRouterGround(new Map(tiles), R, detail)
            : tileHeightSampler(new Map(tiles));
        const G: AlignGround = {
          height: ground.height,
          cover: ground.cover,
          rivers: rv ?? undefined,
          field,
          seed: params.seed,
        };
        const plan = planLink(task, G, R);
        // The other mode's trace of this link (OTHER, or the untagged one), to price its path here.
        const otherMode = mode === 'drawn' ? 'level5' : 'drawn';
        const otherFile = env.OTHER ?? join(OUT, `trace-${SEED}-${task.id}-${otherMode}.json`);
        const other = existsSync(otherFile)
          ? (JSON.parse(readFileSync(otherFile, 'utf8')) as Trace).pieces
          : null;
        partial.set(task.id, { trace: tracePieces(task, G, R, other), plan, cls: task.cls });
        return Promise.resolve(plan);
      },
      synthesizeGround: async (keys) => (await synth.generate(keys)).map(drawnTileOf),
      profile: (planIn, tiles) => {
        const ground = drawnGroundSampler(new Map(tiles.map(([k, t]) => [k, t.height])), R, detail);
        const plan = regroundPlan(planIn, ground.height, drawnLakeSampler(new Map(tiles)));
        const link = profileLink(plan, R);
        const p = partial.get(plan.id)!;
        const t: Trace = {
          seed: SEED,
          link: plan.id,
          mode,
          cls: p.cls,
          pieces: p.trace,
          plan: {
            points: Array.from(plan.points),
            s: Array.from(plan.s),
            router: Array.from(p.plan.ground),
            drawn: Array.from(plan.ground),
            cls: Array.from(plan.cls),
            forced: Array.from(plan.forced),
          },
          design: keptDesign(plan, link),
        };
        traces.set(`${mode}/${plan.id}`, t);
        mkdirSync(OUT, { recursive: true });
        writeFileSync(files(mode, plan.id), JSON.stringify(t));
        return Promise.resolve(link);
      },
    });
  }
  ROUTER_GROUND.drawn = true;
  return traces;
}

/** The stored record's points as plan indices (the thinned points are a subset of the plan's). */
function keptDesign(plan: LinkPlan, link: AlignedLink): Trace['design'] {
  const out: Trace['design'] = { i: [], z: [], structure: [] };
  let j = 0;
  for (let k = 0; k < link.design.length; k++) {
    while (
      j < plan.s.length &&
      (plan.points[j * 3] !== link.points[k * 3] ||
        plan.points[j * 3 + 1] !== link.points[k * 3 + 1] ||
        plan.points[j * 3 + 2] !== link.points[k * 3 + 2])
    )
      j++;
    out.i.push(j);
    out.z.push(link.design[k]!);
    out.structure.push(link.structure[k]!);
  }
  return out;
}

// ---- Analysis --------------------------------------------------------------------------------

const R = DEFAULT_PLANET_PARAMS.radius;
const v3 = (a: readonly number[], i: number) => new Vec3d(a[i * 3]!, a[i * 3 + 1]!, a[i * 3 + 2]!);
function lengthOf(a: readonly number[]): number {
  let L = 0;
  for (let i = 1; i < a.length / 3; i++) L += v3(a, i).distanceTo(v3(a, i - 1)) * R;
  return L;
}

/** The design at every plan sample, from the kept points (linear between them). */
function denseDesign(t: Trace): { z: Float64Array; st: Uint8Array } {
  const n = t.plan.s.length;
  const z = new Float64Array(n);
  const st = new Uint8Array(n);
  const { i: idx, z: dz, structure } = t.design;
  for (let k = 0; k + 1 < idx.length; k++) {
    const a = idx[k]!;
    const b = idx[k + 1]!;
    for (let i = a; i <= b; i++) {
      const f = b > a ? (t.plan.s[i]! - t.plan.s[a]!) / (t.plan.s[b]! - t.plan.s[a]!) : 0;
      z[i] = dz[k]! + (dz[k + 1]! - dz[k]!) * f;
      st[i] = i === a ? structure[k]! : structure[k + 1]!;
    }
  }
  return { z, st };
}

/** Each lattice node's arc length along the plan: the nearest plan sample, searched forward. */
function nodeS(
  t: Trace,
  raw: readonly number[],
  from: number,
): { s: number[]; off: number[]; next: number } {
  const s: number[] = [];
  const off: number[] = [];
  const n = t.plan.s.length;
  let j = from;
  for (let k = 0; k < raw.length / 3; k++) {
    const p = v3(raw, k);
    let best = j;
    let bd = Infinity;
    // Search a window ahead (the lattice path and the plan run the same way).
    for (let i = Math.max(0, j - 50); i < Math.min(n, j + 400); i++) {
      const d = p.distanceTo(v3(t.plan.points, i));
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    j = best;
    s.push(t.plan.s[best]!);
    off.push(bd * R);
  }
  return { s, off, next: j };
}

/** The steepest mean climb over any window of at least `w` m (m/m) along (s, z). */
function sustained(s: readonly number[], z: readonly number[], w: number): number {
  let best = 0;
  let j = 0;
  for (let i = 0; i < s.length; i++) {
    while (j < s.length && s[j]! - s[i]! < w) j++;
    if (j >= s.length) break;
    best = Math.max(best, Math.abs(z[j]! - z[i]!) / (s[j]! - s[i]!));
  }
  return best;
}

/**
 * The deficit of a line (s, z) against grade `g`: the most by which the ground between two of
 * its points climbs (or falls) more than `g` allows, which a profile held to `g` between them
 * must take up as fill below and cut above (m), and where (the two arc lengths).
 */
function deficit(s: ArrayLike<number>, z: ArrayLike<number>, g: number, i0 = 0, i1 = s.length - 1) {
  let best = { d: 0, from: s[i0]!, to: s[i0]! };
  let lowUp = Infinity;
  let lowAt = i0;
  let highDown = -Infinity;
  let highAt = i0;
  for (let j = i0; j <= i1; j++) {
    const up = z[j]! - g * s[j]!;
    const down = z[j]! + g * s[j]!;
    if (up - lowUp > best.d) best = { d: up - lowUp, from: s[lowAt]!, to: s[j]! };
    if (highDown - down > best.d) best = { d: highDown - down, from: s[highAt]!, to: s[j]! };
    if (up < lowUp) {
      lowUp = up;
      lowAt = j;
    }
    if (down > highDown) {
      highDown = down;
      highAt = j;
    }
  }
  return best;
}

/**
 * The plan's length before the wander: the pieces' corners rounded as `planLink` rounds them
 * (each corner at the tighter class's minimum radius, in a frame at it), and the corners lost.
 */
function roundedLength(t: Trace): { length: number; violations: number } {
  const verts: Vec3d[] = [];
  const vcls: ClassKey[] = [];
  t.pieces.forEach((p, k) => {
    for (let i = k === 0 ? 0 : 1; i < p.corners.length / 3; i++) {
      verts.push(v3(p.corners, i));
      vcls.push(p.cls);
    }
  });
  const dense: Vec3d[] = [verts[0]!];
  let used = 0;
  let violations = 0;
  for (let i = 1; i + 1 < verts.length; i++) {
    const frame = gnomonic(verts[i]!, R);
    const r = Math.min(ROUTE_CLASSES[vcls[i]!].minRadius, ROUTE_CLASSES[vcls[i + 1]!].minRadius);
    const c = roundCorner(
      frame.toPlane(verts[i - 1]!),
      [0, 0],
      frame.toPlane(verts[i + 1]!),
      r,
      used,
      10,
    );
    if (!c) {
      dense.push(verts[i]!);
      used = 0;
      continue;
    }
    for (const q of c.points) dense.push(frame.toSphere(q[0], q[1]));
    if (c.violation !== null) violations++;
    used = c.tangent;
  }
  dense.push(verts[verts.length - 1]!);
  let length = 0;
  for (let i = 1; i < dense.length; i++) length += dense[i]!.distanceTo(dense[i - 1]!) * R;
  return { length, violations };
}

function analyze(t: Trace) {
  const n = t.plan.s.length;
  const { z: design, st } = denseDesign(t);
  const total = t.plan.s[n - 1]!;
  const rise = (g: readonly number[]) => {
    let up = 0;
    let down = 0;
    for (let i = 1; i < g.length; i++) {
      const d = g[i]! - g[i - 1]!;
      if (d > 0) up += d;
      else down -= d;
    }
    return { up, down };
  };
  let from = 0;
  const pieces = t.pieces.map((p) => {
    const cls = ROUTE_CLASSES[p.cls];
    const ns = nodeS(t, p.raw, from);
    from = ns.next;
    const s0 = ns.s[0]!;
    const s1 = ns.s[ns.s.length - 1]!;
    let i0 = 0;
    while (i0 < n - 1 && t.plan.s[i0]! < s0) i0++;
    let i1 = i0;
    while (i1 < n - 1 && t.plan.s[i1]! < s1) i1++;
    const g = cls.maxGrade * 0.99;
    const L: number[] = [];
    const grades: number[] = [];
    for (let k = 1; k < p.h.length; k++) {
      const l = v3(p.raw, k).distanceTo(v3(p.raw, k - 1)) * R;
      L.push(l);
      grades.push(Math.abs(p.h[k]! - p.h[k - 1]!) / l);
    }
    const rawLen = L.reduce((a, b) => a + b, 0);
    const bins = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.2, Infinity];
    const hist = bins.map(() => 0);
    grades.forEach((g, k) => {
      const r = g / cls.maxGrade;
      hist[bins.findIndex((b) => r <= b)]! += L[k]!;
    });
    const sRaw = [0];
    for (const l of L) sRaw.push(sRaw[sRaw.length - 1]! + l);
    return {
      cls: p.cls,
      forced: p.forced,
      tried: p.tried.map(
        (q) => `${q.cls}${q.anyGrade ? '(any grade)' : ''}:${q.ok ? 'ok' : 'none'}`,
      ),
      rawLen,
      cornersLen: lengthOf(p.corners),
      nodes: p.h.length,
      corners: p.corners.length / 3,
      rise: p.h[p.h.length - 1]! - p.h[0]!,
      riseGross: rise(p.h),
      meanGrade: Math.abs(p.h[p.h.length - 1]! - p.h[0]!) / rawLen,
      overGradeKm: grades.reduce((a, g, k) => a + (g > cls.maxGrade ? L[k]! : 0), 0) / 1000,
      hist: Object.fromEntries(bins.map((b, k) => [`≤${b}×`, Math.round(hist[k]!)])),
      sRange: [s0, s1],
      planLen: s1 - s0,
      deficit: {
        lattice: deficit(sRaw, p.h, g),
        router: deficit(t.plan.s, t.plan.router, g, i0, i1),
        drawn: deficit(t.plan.s, t.plan.drawn, g, i0, i1),
      },
      sustained1k: sustained(sRaw, p.h, 1000),
      sustained2k: sustained(sRaw, p.h, 2000),
      over: p.over,
      terms: p.terms,
      cost: p.cost,
      alt: p.alt,
    };
  });
  // Arc length of the plan, the drawn ground, the design; where the design leaves the ground.
  const runs: { from: number; to: number; kind: string; worst: number }[] = [];
  for (let i = 1; i < n; i++) {
    const k = st[i]!;
    if (k === STRUCTURE.Corridor) continue;
    const name = k === STRUCTURE.Arches ? 'arches' : k === STRUCTURE.Tunnel ? 'tunnel' : 'bridge';
    const last = runs[runs.length - 1];
    const e = design[i]! - t.plan.drawn[i]!;
    if (last && last.kind === name && t.plan.s[i - 1]! <= last.to + 1) {
      last.to = t.plan.s[i]!;
      last.worst = name === 'tunnel' ? Math.min(last.worst, e) : Math.max(last.worst, e);
    } else runs.push({ from: t.plan.s[i - 1]!, to: t.plan.s[i]!, kind: name, worst: e });
  }
  const dGap = t.plan.router.map((r, i) => t.plan.drawn[i]! - r);
  const absGap = dGap.map(Math.abs).sort((a, b) => a - b);
  return {
    link: t.link,
    mode: t.mode,
    cls: t.cls,
    planLen: total,
    rounded: roundedLength(t),
    rawLen: pieces.reduce((a, p) => a + p.rawLen, 0),
    cornersLen: pieces.reduce((a, p) => a + p.cornersLen, 0),
    rise: {
      router: rise(t.plan.router),
      drawn: rise(t.plan.drawn),
      lattice: pieces.reduce((a, p) => a + p.riseGross.up, 0),
    },
    groundGap: {
      median: absGap[Math.floor(absGap.length / 2)]!,
      p95: absGap[Math.floor(absGap.length * 0.95)]!,
      max: absGap[absGap.length - 1]!,
    },
    sustained: {
      router1k: sustained(t.plan.s, t.plan.router, 1000),
      drawn1k: sustained(t.plan.s, t.plan.drawn, 1000),
      drawn2k: sustained(t.plan.s, t.plan.drawn, 2000),
    },
    pieces,
    runs: runs.filter((r) => r.to - r.from > 100 || Math.abs(r.worst) > 25),
  };
}

function summary(a: ReturnType<typeof analyze>): string {
  const f = (v: number) => v.toFixed(0);
  const lines = [
    `${a.cls}: plan ${f(a.planLen)} m, lattice ${f(a.rawLen)} m, corners ${f(a.cornersLen)} m, rounded ${f(a.rounded.length)} m (${a.rounded.violations} tight); ` +
      `rise up: lattice ${f(a.rise.lattice)}, router along the plan ${f(a.rise.router.up)}, drawn ${f(a.rise.drawn.up)} m; ` +
      `|drawn - router| median ${a.groundGap.median.toFixed(1)}, p95 ${a.groundGap.p95.toFixed(1)}, max ${f(a.groundGap.max)} m; ` +
      `steepest 1 km: router ${(100 * a.sustained.router1k).toFixed(1)}%, drawn ${(100 * a.sustained.drawn1k).toFixed(1)}%`,
  ];
  a.pieces.forEach((p, i) =>
    lines.push(
      `  piece ${i} ${p.cls}${p.forced ? ' FORCED' : ''} [${p.tried.join(' ')}]: lattice ${f(p.rawLen)} m, corners ${f(p.cornersLen)} m, ` +
        `rise ${f(p.rise)} (up ${f(p.riseGross.up)}), over grade ${p.overGradeKm.toFixed(2)} km, over maxOver ${f(p.over)} m, ` +
        `steepest 1 km ${(100 * p.sustained1k).toFixed(1)}%, 2 km ${(100 * p.sustained2k).toFixed(1)}%; m by grade/max ${JSON.stringify(p.hist)}\n` +
        `    router cost ${f(p.cost ?? 0)}: ${Object.entries(p.terms ?? {})
          .map(([k, v]) => `${k} ${f(v)}`)
          .join(', ')}` +
        (p.alt
          ? `; the other mode's path (${f(p.alt.length)} m) here costs ${f(p.alt.cost)}: ${Object.entries(
              p.alt.terms,
            )
              .map(([k, v]) => `${k} ${f(v)}`)
              .join(', ')}`
          : '') +
        `\n    on the plan ${f(p.sRange[0])}-${f(p.sRange[1])} m (${f(p.planLen)} m); deficit at the class grade: ` +
        (['lattice', 'router', 'drawn'] as const)
          .map((k) => `${k} ${f(p.deficit[k].d)} m (${f(p.deficit[k].from)}-${f(p.deficit[k].to)})`)
          .join(', '),
    ),
  );
  for (const r of a.runs)
    if (r.to - r.from > 150)
      lines.push(
        `  ${r.kind} ${f(r.from)}-${f(r.to)} m (${f(r.to - r.from)} m), worst ${f(r.worst)} m`,
      );
  return lines.join('\n');
}

// ---- Plots --------------------------------------------------------------------------------

type RGB = readonly [number, number, number];
function canvas(W: number, H: number) {
  const rgb = new Uint8Array(W * H * 3).fill(24);
  const px = (x: number, y: number, c: RGB) => {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    rgb.set(c, (y * W + x) * 3);
  };
  const seg = (xa: number, ya: number, xb: number, yb: number, c: RGB, thick = 1) => {
    const n = Math.max(Math.abs(xb - xa), Math.abs(yb - ya), 1);
    for (let t = 0; t <= n; t++) {
      const x = xa + ((xb - xa) * t) / n;
      const y = ya + ((yb - ya) * t) / n;
      for (let d = 0; d < thick; d++)
        for (let e = 0; e < thick; e++) px(x + d - (thick >> 1), y + e - (thick >> 1), c);
    }
  };
  return { rgb, px, seg, W, H };
}

const C = {
  grid: [48, 48, 48] as RGB,
  lattice: [255, 120, 60] as RGB,
  latticeOver: [255, 40, 200] as RGB,
  corners: [90, 170, 255] as RGB,
  plan: [240, 240, 240] as RGB,
  arches: [140, 100, 70] as RGB,
  tunnel: [120, 120, 220] as RGB,
  router: [255, 200, 60] as RGB,
  drawn: [150, 200, 110] as RGB,
  design: [240, 240, 240] as RGB,
};

function plotPlan(t: Trace, a: ReturnType<typeof analyze>, window: [number, number] | null) {
  const { rgb, px, seg, W, H } = canvas(1400, 1400);
  const n = t.plan.s.length;
  const { z: design, st } = denseDesign(t);
  const lo = window ? window[0] : 0;
  const hi = window ? window[1] : t.plan.s[n - 1]!;
  const inW = (i: number) => t.plan.s[i]! >= lo && t.plan.s[i]! <= hi;
  // A frame at the window's middle.
  let mi = 0;
  while (mi < n - 1 && t.plan.s[mi]! < 0.5 * (lo + hi)) mi++;
  const frame = gnomonic(v3(t.plan.points, mi), R);
  const P: [number, number][] = [];
  for (let i = 0; i < n; i++) P.push(frame.toPlane(v3(t.plan.points, i)));
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < n; i++)
    if (inW(i)) {
      x0 = Math.min(x0, P[i]![0]);
      x1 = Math.max(x1, P[i]![0]);
      y0 = Math.min(y0, P[i]![1]);
      y1 = Math.max(y1, P[i]![1]);
    }
  const span = Math.max(x1 - x0, y1 - y0) * 1.08 + 200;
  const cx = 0.5 * (x0 + x1);
  const cy = 0.5 * (y0 + y1);
  const T = 110;
  const S = Math.min(W - 40, H - T - 20) / span;
  const X = (x: number) => W / 2 + (x - cx) * S;
  const Y = (y: number) => T + (H - T - 20) / 2 - (y - cy) * S;
  // Grid every 500 m.
  for (let g = Math.floor((cx - span) / 500) * 500; g < cx + span; g += 500)
    for (let y = T; y < H; y++) px(X(g), y, C.grid);
  for (let g = Math.floor((cy - span) / 500) * 500; g < cy + span; g += 500)
    for (let x = 0; x < W; x++) px(x, Y(g), C.grid);
  // The lattice paths, a move over the class's grade in magenta.
  for (const p of t.pieces) {
    const m = ROUTE_CLASSES[p.cls].maxGrade;
    for (let k = 1; k < p.h.length; k++) {
      const [ax, ay] = frame.toPlane(v3(p.raw, k - 1));
      const [bx, by] = frame.toPlane(v3(p.raw, k));
      const L = v3(p.raw, k).distanceTo(v3(p.raw, k - 1)) * R;
      const g = Math.abs(p.h[k]! - p.h[k - 1]!) / L;
      seg(X(ax), Y(ay), X(bx), Y(by), g > m ? C.latticeOver : C.lattice, 3);
    }
    for (let k = 0; k < p.corners.length / 3; k++) {
      const [qx, qy] = frame.toPlane(v3(p.corners, k));
      for (let d = -4; d <= 4; d++) {
        px(X(qx) + d, Y(qy), C.corners);
        px(X(qx), Y(qy) + d, C.corners);
      }
    }
  }
  // The plan, colored by the design's structure: white on the ground, brown on arches, blue in a bore.
  for (let i = 1; i < n; i++) {
    const c =
      st[i] === STRUCTURE.Arches ? C.arches : st[i] === STRUCTURE.Tunnel ? C.tunnel : C.plan;
    seg(
      X(P[i - 1]![0]),
      Y(P[i - 1]![1]),
      X(P[i]![0]),
      Y(P[i]![1]),
      c,
      st[i] === STRUCTURE.Corridor ? 1 : 3,
    );
  }
  // Every km along the plan.
  for (let km = 0; km * 1000 <= t.plan.s[n - 1]!; km++) {
    let i = 0;
    while (i < n - 1 && t.plan.s[i]! < km * 1000) i++;
    if (!inW(i)) continue;
    drawText(rgb, W, H, Math.round(X(P[i]![0]) + 6), Math.round(Y(P[i]![1]) - 6), `${km}`);
  }
  void design;
  drawText(
    rgb,
    W,
    H,
    10,
    10,
    `SEED ${t.seed} LINK ${t.link} (${t.cls}), ROUTER ON ${t.mode === 'drawn' ? 'THE LEVEL-6 DATA (GEN 33)' : 'THE LEVEL-5 RELIEF (GEN 32)'}${window ? `, ${(lo / 1000).toFixed(1)} TO ${(hi / 1000).toFixed(1)} KM` : ''}`,
  );
  drawText(
    rgb,
    W,
    H,
    10,
    30,
    'ORANGE THE ROUTER LATTICE PATH, MAGENTA ITS MOVES OVER THE CLASS GRADE, BLUE + THE CORNERS SIMPLIFY KEPT',
  );
  drawText(
    rgb,
    W,
    H,
    10,
    50,
    'WHITE THE PLAN ON THE GROUND, BROWN ON ARCHES, VIOLET IN A BORE; KM ALONG THE PLAN; GRID 500 M',
  );
  drawText(
    rgb,
    W,
    H,
    10,
    70,
    `LATTICE ${(a.rawLen / 1000).toFixed(2)} KM, CORNERS ${(a.cornersLen / 1000).toFixed(2)} KM, PLAN ${(a.planLen / 1000).toFixed(2)} KM; PIECES ${a.pieces.map((p) => `${p.cls}${p.forced ? ' FORCED' : ''}`).join(', ')}`,
  );
  return encodePng(W, H, rgb);
}

function plotProfile(t: Trace, a: ReturnType<typeof analyze>, window: [number, number] | null) {
  const { rgb, px, seg, W, H } = canvas(1800, 820);
  const n = t.plan.s.length;
  const { z: design, st } = denseDesign(t);
  const lo = window ? window[0] : 0;
  const hi = window ? window[1] : t.plan.s[n - 1]!;
  // The lattice nodes along the plan.
  const nodes: { s: number; h: number; over: boolean }[] = [];
  let from = 0;
  for (const p of t.pieces) {
    const ns = nodeS(t, p.raw, from);
    from = ns.next;
    const m = ROUTE_CLASSES[p.cls].maxGrade;
    for (let k = 0; k < p.h.length; k++) {
      const L = k > 0 ? v3(p.raw, k).distanceTo(v3(p.raw, k - 1)) * R : 1;
      const g = k > 0 ? Math.abs(p.h[k]! - p.h[k - 1]!) / L : 0;
      nodes.push({ s: ns.s[k]!, h: p.h[k]!, over: g > m });
    }
  }
  let zMin = Infinity;
  let zMax = -Infinity;
  for (let i = 0; i < n; i++) {
    if (t.plan.s[i]! < lo || t.plan.s[i]! > hi) continue;
    zMin = Math.min(zMin, t.plan.drawn[i]!, t.plan.router[i]!, design[i]!);
    zMax = Math.max(zMax, t.plan.drawn[i]!, t.plan.router[i]!, design[i]!);
  }
  zMin -= 20;
  zMax += 30;
  const L = 70;
  const T = 110;
  const X = (x: number) => L + ((x - lo) / (hi - lo)) * (W - L - 20);
  const Y = (z: number) => H - 40 - ((z - zMin) / (zMax - zMin)) * (H - 40 - T);
  const stepZ = zMax - zMin > 1200 ? 100 : 50;
  for (let z = Math.ceil(zMin / stepZ) * stepZ; z <= zMax; z += stepZ) {
    for (let x = L; x < W - 20; x++) px(x, Y(z), C.grid);
    drawText(rgb, W, H, 8, Math.round(Y(z) - 6), `${z}`);
  }
  const stepS =
    [250, 500, 1000, 2000, 5000].find((v) => (v / (hi - lo)) * (W - L - 20) >= 110) ?? 10000;
  for (let x = Math.ceil(lo / stepS) * stepS; x <= hi; x += stepS) {
    for (let y = T; y < H - 40; y++) px(X(x), y, C.grid);
    drawText(rgb, W, H, Math.round(X(x) - 20), H - 30, `${(x / 1000).toFixed(1)} KM`);
  }
  // Arches and bores.
  for (let i = 1; i < n; i++) {
    if (t.plan.s[i]! < lo || t.plan.s[i - 1]! > hi) continue;
    if (st[i] !== STRUCTURE.Arches && st[i] !== STRUCTURE.Tunnel) continue;
    const c = st[i] === STRUCTURE.Arches ? C.arches : C.tunnel;
    const xa = Math.round(X(t.plan.s[i - 1]!));
    const xb = Math.round(X(t.plan.s[i]!));
    for (let x = xa; x <= xb; x++) {
      const yd = Y(design[i]!);
      const yg = Y(t.plan.drawn[i]!);
      for (let y = Math.min(yd, yg); y <= Math.max(yd, yg); y++) px(x, y, c);
    }
  }
  const curve = (z: ArrayLike<number>, c: RGB, thick: number) => {
    for (let i = 1; i < n; i++) {
      if (t.plan.s[i]! < lo || t.plan.s[i - 1]! > hi) continue;
      seg(X(t.plan.s[i - 1]!), Y(z[i - 1]!), X(t.plan.s[i]!), Y(z[i]!), c, thick);
    }
  };
  curve(t.plan.drawn, C.drawn, 3);
  curve(t.plan.router, C.router, 1);
  curve(design, C.design, 2);
  for (const q of nodes) {
    if (q.s < lo || q.s > hi) continue;
    const c = q.over ? C.latticeOver : C.lattice;
    for (let d = -2; d <= 2; d++) {
      px(X(q.s) + d, Y(q.h), c);
      px(X(q.s), Y(q.h) + d, c);
    }
  }
  // The forced stretches: a bar along the bottom.
  for (let i = 1; i < n; i++)
    if (t.plan.forced[i])
      seg(X(t.plan.s[i - 1]!), H - 44, X(t.plan.s[i]!), H - 44, [255, 60, 60], 3);
  drawText(
    rgb,
    W,
    H,
    10,
    10,
    `SEED ${t.seed} LINK ${t.link} (${t.cls}), ROUTER ON ${t.mode === 'drawn' ? 'THE LEVEL-6 DATA (GEN 33)' : 'THE LEVEL-5 RELIEF (GEN 32)'}: ELEVATION ALONG THE PLAN`,
  );
  drawText(
    rgb,
    W,
    H,
    10,
    30,
    'GREEN THE DRAWN GROUND (THE PROFILE), GOLD THE ROUTER GROUND ALONG THE PLAN, WHITE THE DESIGN, BROWN ARCHES, VIOLET BORES',
  );
  drawText(
    rgb,
    W,
    H,
    10,
    50,
    'ORANGE + THE LATTICE NODES AS THE ROUTER READ THEM (AT THEIR NEAREST PLAN POINT), MAGENTA AFTER A MOVE OVER THE CLASS GRADE; RED BAR FORCED',
  );
  drawText(
    rgb,
    W,
    H,
    10,
    70,
    `RISE: LATTICE ${a.rise.lattice.toFixed(0)} M, ROUTER ALONG THE PLAN ${a.rise.router.up.toFixed(0)} M, DRAWN ${a.rise.drawn.up.toFixed(0)} M; STEEPEST 1 KM: ROUTER ${(100 * a.sustained.router1k).toFixed(1)}%, DRAWN ${(100 * a.sustained.drawn1k).toFixed(1)}%; GROUND GAP MEDIAN ${a.groundGap.median.toFixed(1)} M, MAX ${a.groundGap.max.toFixed(0)} M`,
  );
  return encodePng(W, H, rgb);
}

it.runIf(!env.RECORDS)(
  'traces the router against the profile on a few links',
  async () => {
    const traces = await capture();
    mkdirSync(OUT, { recursive: true });
    const report: unknown[] = [];
    for (const [key, t] of traces) {
      const a = analyze(t);
      report.push(a);
      console.log(`\n== seed ${t.seed} link ${t.link} ${t.mode}${TAG}`);
      console.log(summary(a));
      if (proto?.on) console.log(proto.log.join('\n'));
      if (env.PLOT === '0') continue;
      const name = `${t.seed}-${t.link}-${t.mode}${TAG}`;
      // The whole link, and a window round its longest arches (or WINDOW=a,b in km).
      writeFileSync(join(OUT, `plan-${name}.png`), plotPlan(t, a, null));
      writeFileSync(join(OUT, `profile-${name}.png`), plotProfile(t, a, null));
      const longest = a.runs
        .filter((r) => r.kind === 'arches')
        .sort((x, y) => y.to - y.from - (x.to - x.from))[0];
      const end = t.plan.s[t.plan.s.length - 1]!;
      const w: [number, number] | null = env.WINDOW
        ? (env.WINDOW.split(',').map((v) => Number(v) * 1000) as [number, number])
        : longest
          ? [Math.max(0, longest.from - 3000), Math.min(end, longest.to + 3000)]
          : null;
      if (w) {
        writeFileSync(join(OUT, `plan-${name}-window.png`), plotPlan(t, a, w));
        writeFileSync(join(OUT, `profile-${name}-window.png`), plotProfile(t, a, w));
      }
      void key;
    }
    writeFileSync(join(OUT, `report-${SEED}${TAG}.json`), JSON.stringify(report, null, 1));
  },
  3 * 3600_000,
);

/**
 * RECORDS=dir (plans-<seed>.bin from tools/alignment.preview.ts with PLANS): every link's profile
 * designed again from its stored plan under each of PROFILE_WINDOWS (D-550's window; 0 designs
 * the whole link again whenever a bore changes), and the valley bridges and bores counted.
 */
it.runIf(!!env.RECORDS)('designs whole records again under profile windows', () => {
  const lengths = (l: AlignedLink) => {
    const s = [0];
    for (let i = 1; i < l.design.length; i++)
      s.push(
        s[i - 1]! +
          v3(l.points as unknown as number[], i).distanceTo(
            v3(l.points as unknown as number[], i - 1),
          ) *
            R,
      );
    return s;
  };
  for (const seed of (env.SEEDS ?? '1983,4,7,27').split(',')) {
    const plans = deserialize(readFileSync(join(env.RECORDS!, `plans-${seed}.bin`))) as LinkPlan[];
    for (const win of (env.PROFILE_WINDOWS ?? '3000,0').split(',').map(Number)) {
      PROFILE.window = win;
      const t0 = performance.now();
      let archKm = 0;
      let boreKm = 0;
      let tall = 0;
      const long: string[] = [];
      for (const plan of plans) {
        const l = profileLink(plan, R);
        const s = lengths(l);
        for (let k = 0; k < l.design.length;) {
          const st = l.structure[k]!;
          if (st !== STRUCTURE.Arches && st !== STRUCTURE.Tunnel) {
            k++;
            continue;
          }
          let j = k;
          let worst = 0;
          while (j < l.design.length && l.structure[j] === st) {
            worst = Math.max(worst, Math.abs(l.design[j]! - l.ground[j]!));
            j++;
          }
          const len = s[Math.min(j, s.length - 1)]! - s[Math.max(0, k - 1)]!;
          if (st === STRUCTURE.Tunnel) boreKm += len / 1000;
          else {
            archKm += len / 1000;
            if (worst > 60) tall++;
            if (len >= 1000)
              long.push(`link ${plan.id} ${(len / 1000).toFixed(1)} km ${worst.toFixed(0)} m`);
          }
          k = j;
        }
      }
      console.log(
        `seed ${seed}, window ${win} m: arches ${archKm.toFixed(1)} km, ${tall} runs over 60 m high, ` +
          `runs of 1 km or more: ${long.join(', ') || 'none'}; bores ${boreKm.toFixed(1)} km; ` +
          `profiles in ${((performance.now() - t0) / 1000).toFixed(1)} s on one core`,
      );
    }
  }
});

void UNROUTED;
void CLASS_KEYS;
