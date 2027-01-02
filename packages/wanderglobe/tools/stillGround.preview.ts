/**
 * How far the terrain's level of detail moves the ground on the screen (the shiver, WP-2.228a,
 * D-574): a body walks along a road at 6 m/s and turns on the spot, the CDLOD cut of lodCut.ts is
 * run frame by frame as `TerrainRenderer.updateCut` runs it, and fixed points of the ground, edited
 * (roads' cuts and banks, pads, a village's terraces) and natural, are followed through the surface
 * its leaves draw. Whatever moves a fixed point is the morph's doing, and with `SINE` also the card's:
 * what the ground did until WP-2.228a, whose vertex shader took a builtin sine.
 *
 *   SEED=1983 GIVEN=<history> ALIGNMENTS=<record> \
 *   npx vitest run --config vitest.tools.config.ts tools/stillGround.preview.ts --disable-console-intercept
 *
 * The ground round each place is made once, with a GPU, and kept (tools/stillWorld.ts); after that
 * the measure runs in plain Node in about a minute. Pixels are those of a view `LINES` (1440) high
 * with 50° from top to bottom.
 *
 * Env: `PLACES` (road,village,walk,ramble,street), `AT` (the road's place, lat,lon), `BUILDS` (tiles
 * built a frame, 4), `LATENCY` (frames a tile takes, 2), `FPS` (30), `SINE` (steps of the
 * card's sine, 2.4e-7), `ORBIT` (how far the eye is behind the turning body, m), `TAG`, `OUT` (tools/out/still) → `still-<tag>.json` and `.md`.
 *
 * Columns: `a frame` the most a point moves in one frame, `in all` the sum of its moves, each as the
 * 95th and the 99th percentile over the points seen; `built` the tiles built on the way, `leaves` and `all`
 * the mean leaves drawn and held.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { directionToCubeFace, latLonToDirection } from '../src/core/coords';
import type { CubeFaceUv } from '../src/core/coords';
import { parentTile, tileForDirection } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { pathDuration, poseAt } from '../src/dev/bench/path';
import type { BenchPath } from '../src/dev/bench/path';
import { faceFrames, seamDirection } from '../src/render/common/terrain/cutGrid';
import {
  cutJunctionErrors,
  LodCut,
  morphSources,
  nodeId,
  vertexMorph,
} from '../src/render/common/terrain/lodCut';
import type { CutLeaf } from '../src/render/common/terrain/lodCut';
import { DEFAULT_LOD, TILE_SEGMENTS } from '../src/render/common/terrain/quadtree';
import type { LodView } from '../src/render/common/terrain/quadtree';
import type { FaceFrame } from '../src/render/common/terrain/cutGrid';
import { fitSelection } from '../src/render/common/terrain/terrainBudget';
import type { Alignments } from '../src/world/networks/alignments';
import { StillGround, stillView, stillWorlds } from './stillWorld';
import type { StillPlace } from './stillWorld';

const env = process.env;
const DEG = Math.PI / 180;
const R = 500_000;
const FPS = Number(env.FPS ?? 30);
const LINES = Number(env.LINES ?? 1440);
const BUILDS = Number(env.BUILDS ?? 4);
const LATENCY = Number(env.LATENCY ?? 2);
/** The slots a cut may hold (`TerrainRenderer.updateCut`). */
const ROOM = Number(env.ROOM ?? 744 - 16);
/**
 * The steps the graphics card's sine of a small angle is taken to come in (0: an exact sine), and how
 * far behind the turning body the eye is (m). Until WP-2.228a the vertex shader placed every vertex by
 * the sine of its angle from the eye's anchor; D-432 measured an error of 1.5e-7 on a laptop's card,
 * which steps of 2^-22 stay under. It shifts a vertex sideways by another few centimeters at every
 * step of the eye, which lifts and lowers steep ground and leaves level ground as it is.
 */
const SINE = Number(env.SINE ?? 0);
const ORBIT = Number(env.ORBIT ?? 0);
const SPEED = 6;
/** The eye over the ground (m): the chase camera's. */
const EYE = 2.7;
/** The raster of the points (m), and how far from the way they lie. */
const RASTER = 2;
const ASIDE = 130;
/** Ground the edits move by more than this (m) is edited. */
const MOVED = 0.05;

const quantile = (xs: readonly number[], q: number): number => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
};

/** A road of the record as unit directions, from `back` m before the place nearest `at` to `on` m past it. */
function roadPast(al: Alignments, at: Vec3d, back: number, on: number): Vec3d[] {
  let best = { link: -1, point: -1, dot: -2 };
  const point = (k: number, i: number) =>
    new Vec3d(
      al.origin[k * 3]! + al.offset[i * 3]!,
      al.origin[k * 3 + 1]! + al.offset[i * 3 + 1]!,
      al.origin[k * 3 + 2]! + al.offset[i * 3 + 2]!,
    ).normalize();
  for (let k = 0; k < al.count; k++)
    for (let i = al.offsets[k]!; i < al.offsets[k + 1]!; i++) {
      const dot = point(k, i).dot(at);
      if (dot > best.dot) best = { link: k, point: i, dot };
    }
  const from = al.offsets[best.link]!;
  const to = al.offsets[best.link + 1]! - 1;
  const walk = (step: 1 | -1, length: number): Vec3d[] => {
    const out: Vec3d[] = [];
    let gone = 0;
    for (let i = best.point; i + step >= from && i + step <= to && gone < length; i += step) {
      const q = point(best.link, i + step);
      gone += q.distanceTo(point(best.link, i)) * R;
      out.push(q);
    }
    return out;
  };
  const way = [...walk(-1, back).reverse(), point(best.link, best.point), ...walk(1, on)];
  console.log(
    `link ${best.link}, ${(Math.acos(Math.min(1, best.dot)) * R).toFixed(0)} m from the place: ${way.length} points`,
  );
  return way;
}

/** Where the eye is `s` m along `way`, and the way's direction there, smoothed over 10 m. */
function along(way: readonly Vec3d[], s: number): { d: Vec3d; gone: number } {
  let gone = 0;
  for (let i = 0; i + 1 < way.length; i++) {
    const l = way[i]!.distanceTo(way[i + 1]!) * R;
    if (gone + l >= s && l > 0)
      return {
        d: way[i]!.clone()
          .scale(1 - (s - gone) / l)
          .addScaled(way[i + 1]!, (s - gone) / l)
          .normalize(),
        gone: s,
      };
    gone += l;
  }
  return { d: way[way.length - 1]!.clone(), gone };
}

interface Pose {
  d: Vec3d;
  height: number;
  heading: number;
  pitch: number;
  /** 0 walking, 1 standing, 2 turning. */
  part: number;
}

const facing = (d: Readonly<Vec3d>, heading: number, pitch: number): Vec3d => {
  const east = new Vec3d(0, 1, 0).cross(d).normalize();
  const north = d.clone().cross(east);
  return north
    .scale(Math.cos(heading) * Math.cos(pitch))
    .addScaled(east, Math.sin(heading) * Math.cos(pitch))
    .addScaled(d, Math.sin(pitch))
    .normalize();
};

const headingTo = (a: Readonly<Vec3d>, b: Readonly<Vec3d>): number => {
  const east = new Vec3d(0, 1, 0).cross(a).normalize();
  const north = a.clone().cross(east);
  const v = b.clone().sub(a);
  return Math.atan2(v.dot(east), v.dot(north));
};

/** A walk along `way`, then a stand of a second and a full turn each way at 90° a second. */
function walkPoses(way: readonly Vec3d[], from: number, length: number): Pose[] {
  const out: Pose[] = [];
  const n = Math.round((length / SPEED) * FPS);
  for (let k = 0; k <= n; k++) {
    const s = from + (k * SPEED) / FPS;
    const d = along(way, s).d;
    const heading = headingTo(d, along(way, s + 15).d);
    out.push({ d, height: EYE, heading, pitch: -0.08, part: 0 });
  }
  const end = out[out.length - 1]!;
  // The eye goes round the body it follows: a point ORBIT m ahead of where the walk ended.
  const body = end.d
    .clone()
    .addScaled(facing(end.d, end.heading, 0), ORBIT / R)
    .normalize();
  const behind = (heading: number): Vec3d =>
    ORBIT > 0
      ? body
          .clone()
          .addScaled(facing(body, heading, 0), -ORBIT / R)
          .normalize()
      : end.d;
  for (let k = 0; k < FPS; k++) out.push({ ...end, part: 1 });
  for (const way of [1, -1])
    for (let k = 1; k <= 4 * FPS; k++) {
      const heading = end.heading + (way * k * 90 * DEG) / FPS;
      out.push({ ...end, d: behind(heading), heading, part: 2 });
    }
  return out;
}

function benchPoses(name: string, most = Infinity): Pose[] {
  const file = join(import.meta.dirname!, 'bench', 'paths', `${name}.json`);
  const p = JSON.parse(readFileSync(file, 'utf8')) as BenchPath;
  const out: Pose[] = [];
  const n = Math.round(Math.min(most, pathDuration(p)) * FPS);
  for (let k = 0; k <= n; k++) {
    const q = poseAt(p, k / FPS);
    out.push({ d: q.dir, height: q.height, heading: q.heading, pitch: q.pitch, part: 0 });
  }
  return out;
}

interface Place {
  place: StillPlace;
  poses: Pose[];
}

interface Point {
  d: Vec3d;
  edited: boolean;
  height: number;
  /** The frame it was last drawn in and seen. */
  seen: number;
  /** Per part: the most in a frame and the sum (px), and whether it was seen at all. */
  most: [number, number, number];
  sum: [number, number, number];
  on: [boolean, boolean, boolean];
  /** Per level: the triangle's vertices, weights, own and parent heights. */
  at: (Facet | undefined)[];
}

interface Facet {
  i: [number, number, number];
  j: [number, number, number];
  w: [number, number, number];
  own: [number, number, number];
  parent: [number, number, number];
}

const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };

function facetOf(g: StillGround, p: Point, t: TileKey): Facet {
  const kept = p.at[t.level];
  if (kept) return kept;
  directionToCubeFace(p.d, uv);
  const n = TILE_SEGMENTS * (1 << t.level);
  const fx = uv.u * n - t.x * TILE_SEGMENTS;
  const fy = uv.v * n - t.y * TILE_SEGMENTS;
  const i = Math.min(TILE_SEGMENTS - 1, Math.max(0, Math.floor(fx)));
  const j = Math.min(TILE_SEGMENTS - 1, Math.max(0, Math.floor(fy)));
  const a = fx - i;
  const b = fy - j;
  const f: Facet =
    a >= b
      ? {
          i: [i, i + 1, i + 1],
          j: [j, j, j + 1],
          w: [1 - a, a - b, b],
          own: [0, 0, 0],
          parent: [0, 0, 0],
        }
      : {
          i: [i, i, i + 1],
          j: [j, j + 1, j + 1],
          w: [1 - b, b - a, a],
          own: [0, 0, 0],
          parent: [0, 0, 0],
        };
  const up = parentTile(t)!;
  const dir = ([x, y]: readonly [number, number]) =>
    seamDirection(t.face, t.x * TILE_SEGMENTS + x, t.y * TILE_SEGMENTS + y, n);
  for (let k = 0; k < 3; k++) {
    f.own[k] = g.drawnOn(t, dir([f.i[k]!, f.j[k]!]));
    const [q, r] = morphSources(t, f.i[k]!, f.j[k]!);
    f.parent[k] = (g.drawnOn(up, dir(q)) + g.drawnOn(up, dir(r))) / 2;
  }
  p.at[t.level] = f;
  return f;
}

/** How far (in angle) a sine in steps of SINE puts a vertex off, `s` along a face from anchor `a`. */
const sineSlip = (s: number, a: number): number => {
  const sine = Math.sin((Math.PI / 2) * (s - a));
  return Math.round(sine / SINE) * SINE - sine;
};

function heightIn(
  g: StillGround,
  p: Point,
  leaf: CutLeaf,
  anchors: readonly FaceFrame[] | null,
): number {
  const t = leaf.tile;
  const f = facetOf(g, p, t);
  const at = [0, 0, 0];
  let h = 0;
  for (let k = 0; k < 3; k++) {
    const m = vertexMorph(leaf, f.i[k]!, f.j[k]!);
    at[k] = f.parent[k]! + (f.own[k]! - f.parent[k]!) * m;
    h += f.w[k]! * at[k]!;
  }
  if (!anchors) return h;
  // The corners slip sideways by a share of the grid's spacing: the height at the point changes by
  // the triangle's slope times the slip there.
  const n = TILE_SEGMENTS * (1 << t.level);
  const { u, v } = anchors[t.face]!;
  let x = 0;
  let y = 0;
  for (let k = 0; k < 3; k++) {
    x += f.w[k]! * sineSlip((t.x * TILE_SEGMENTS + f.i[k]!) / n, u);
    y += f.w[k]! * sineSlip((t.y * TILE_SEGMENTS + f.j[k]!) / n, v);
  }
  const first = at[1]! - at[0]!;
  const second = at[2]! - at[1]!;
  const alongX = f.j[0] === f.j[1];
  const per = n / (Math.PI / 2);
  return h - per * (x * (alongX ? first : second) + y * (alongX ? second : first));
}

interface Row {
  name: string;
  edited: { points: number; most: number[]; sum: number[]; turnMost: number[]; turnSum: number[] };
  natural: { points: number; most: number[]; sum: number[]; turnMost: number[]; turnSum: number[] };
  built: number;
  start: number;
  turned: number;
  leaves: number;
  held: number;
  peak: number;
  junctions: number;
  ms: number;
}

/** The points round a way: a raster `RASTER` m wide within `ASIDE` m of it. */
function pointsRound(g: StillGround, poses: readonly Pose[], ahead: readonly Vec3d[]): Point[] {
  const c = poses[0]!.d.clone();
  const e = new Vec3d(0, 1, 0).cross(c).normalize();
  const n = c.clone().cross(e);
  const cells = new Set<string>();
  const every = [...poses.filter((_, k) => k % FPS === 0).map((p) => p.d), ...ahead];
  const m = Math.ceil(ASIDE / RASTER);
  for (const d of every) {
    const x = Math.round((d.dot(e) * R) / d.dot(c) / RASTER);
    const y = Math.round((d.dot(n) * R) / d.dot(c) / RASTER);
    for (let b = -m; b <= m; b++)
      for (let a = -m; a <= m; a++) if (a * a + b * b <= m * m) cells.add(`${x + a},${y + b}`);
  }
  const out: Point[] = [];
  for (const cell of cells) {
    const [x, y] = cell.split(',').map(Number) as [number, number];
    const d = c
      .clone()
      .addScaled(e, (x * RASTER) / R)
      .addScaled(n, (y * RASTER) / R)
      .normalize();
    if (!g.data(tileForDirection(d, 12))) continue;
    const edited =
      g.edited(tileForDirection(d, 12)) && Math.abs(g.drawn(d, 12) - g.drawn(d, 12, true)) > MOVED;
    // The natural ground is plenty: one in four.
    if (!edited && (x & 1) + (y & 1) > 0) continue;
    out.push({
      d,
      edited,
      height: 0,
      seen: -9,
      most: [0, 0, 0],
      sum: [0, 0, 0],
      on: [false, false, false],
      at: [],
    });
  }
  return out;
}

function measure(
  name: string,
  g: StillGround,
  poses: readonly Pose[],
  ahead: readonly Vec3d[],
): Row {
  const t0 = performance.now();
  const points = pointsRound(g, poses, ahead);
  const byTile = new Map<number, Point[]>();
  for (const p of points)
    for (let l = 7; l <= 12; l++) {
      const id = nodeId(tileForDirection(p.d, l));
      const list = byTile.get(id);
      if (list) list.push(p);
      else byTile.set(id, [p]);
    }
  const cut = new LodCut();
  const lod = { ...DEFAULT_LOD };
  const built = new Set<number>();
  const due: { id: number; frame: number }[] = [];
  const asked = new Set<number>();
  const viewOf = (p: Pose): LodView =>
    stillView(
      p.d,
      g.drawn(p.d, 12) + p.height,
      facing(p.d, p.heading, p.pitch),
      R,
      g.w.highest,
      LINES,
    );
  const ready = (t: TileKey) => t.level === 0 || built.has(nodeId(t));
  const range = (t: TileKey) => g.heightRange(t);
  const error = (t: TileKey) => g.nodeError(t);
  const first = viewOf(poses[0]!);
  for (let k = 0; k < 40; k++) {
    const r = cut.update(first, lod, ready, 0, range, error);
    if (r.wanted.length === 0) break;
    for (const w of r.wanted) built.add(nodeId(w.tile));
  }
  const start = built.size;
  let atTurn = start;
  let fit = 1;
  const fits: number[] = [];
  const needs: number[] = [];
  let leaves = 0;
  let held = 0;
  let peak = 0;
  let junctions = 0;
  let walked = 0;
  let before = new Map<number, CutLeaf>();
  const px = LINES / (2 * Math.tan(25 * DEG));
  const rel = new Vec3d();
  const side = new Vec3d();
  const top = new Vec3d();
  poses.forEach((pose, frame) => {
    const view = viewOf(pose);
    while (due.length && due[0]!.frame <= frame) built.add(due.shift()!.id);
    const r = cut.update(
      view,
      fit > 1 ? { ...lod, sseThreshold: lod.sseThreshold * fit } : lod,
      ready,
      1 / FPS,
      range,
      error,
    );
    const needed = r.keep.length + r.held.length + r.wanted.length;
    fit = fitSelection(fit, needed, ROOM);
    fits.push(fit);
    needs.push(needed);
    let n = 0;
    for (const w of [...r.wanted].sort((a, b) => b.priority - a.priority)) {
      const id = nodeId(w.tile);
      if (asked.has(id)) continue;
      if (n++ >= BUILDS) break;
      asked.add(id);
      due.push({ id, frame: frame + LATENCY });
    }
    if (pose.part === 0) {
      leaves += r.draw.length;
      held += r.keep.length;
      walked++;
      atTurn = start + asked.size;
    }
    peak = Math.max(peak, r.keep.length);
    if (frame % (5 * FPS) === 0) junctions += cutJunctionErrors(cut.leaves(), r.draw);
    const now = new Map(r.draw.map((l) => [nodeId(l.tile), l]));
    side.copy(view.forward).cross(view.up).normalize();
    top.copy(side).cross(view.forward);
    const tanY = Math.tan(view.fovY / 2);
    const tanX = tanY * view.aspect;
    const anchors = SINE > 0 ? faceFrames(view.eye as Vec3d, R, 4096) : null;
    for (const [id, leaf] of now) {
      const list = byTile.get(id);
      if (!list) continue;
      const same = !anchors && before.get(id) === leaf;
      for (const p of list) {
        rel.copy(p.d).scale(R + (p.seen >= 0 ? p.height : view.eye.length() - R - EYE));
        rel.sub(view.eye as Vec3d);
        const z = rel.dot(view.forward);
        if (z < 2 || Math.abs(rel.dot(side)) > z * tanX) continue;
        const h = same && p.seen === frame - 1 ? p.height : heightIn(g, p, leaf, anchors);
        // In view up or down, generously: what lies under the feet does not morph.
        rel.copy(p.d).scale(R + h);
        rel.sub(view.eye as Vec3d);
        if (Math.abs(rel.dot(top)) > rel.dot(view.forward) * tanY) continue;
        if (p.seen === frame - 1) {
          const move =
            ((Math.abs(h - p.height) * px) / rel.dot(view.forward)) *
            Math.sqrt(1 - view.forward.dot(view.up) ** 2);
          p.most[pose.part] = Math.max(p.most[pose.part]!, move);
          p.sum[pose.part]! += move;
        }
        p.on[pose.part] = true;
        p.height = h;
        p.seen = frame;
      }
    }
    before = now;
  });
  if (env.TRACE) {
    const at = (xs: number[]) => xs.filter((_, k) => k % FPS === 0).map((x) => x.toFixed(2));
    console.log(`${name}: needed ${needs.filter((_, k) => k % FPS === 0).join(' ')}`);
    console.log(`${name}: fit ${at(fits).join(' ')}`);
    for (let k = 0; k < poses.length; k += 10 * FPS) {
      const q = poses[k]!;
      const lat = Math.asin(q.d.y);
      const lon = Math.atan2(q.d.x, q.d.z);
      console.log(
        `${name}: ${k / FPS} s, ${(lat / DEG).toFixed(6)}, ${(lon / DEG).toFixed(6)}, heading ${(q.heading / DEG).toFixed(0)}`,
      );
    }
  }
  const of = (edited: boolean) => {
    const some = points.filter((p) => p.edited === edited);
    const q = (part: number, kind: 'most' | 'sum') => {
      const xs = some.filter((p) => p.on[part]).map((p) => p[kind][part]!);
      return [quantile(xs, 0.5), quantile(xs, 0.95), quantile(xs, 0.99), quantile(xs, 1)];
    };
    return {
      points: some.filter((p) => p.on[0]).length,
      most: q(0, 'most'),
      sum: q(0, 'sum'),
      turnMost: q(2, 'most'),
      turnSum: q(2, 'sum'),
    };
  };
  return {
    name,
    edited: of(true),
    natural: of(false),
    built: atTurn - start,
    start,
    turned: start + asked.size - atTurn,
    leaves: leaves / walked,
    held: held / walked,
    peak,
    junctions,
    ms: performance.now() - t0,
  };
}

it(
  'measures how far the ground moves on the screen',
  async () => {
    const seed = env.SEED ?? '1983';
    if (!env.ALIGNMENTS) throw new Error('ALIGNMENTS=path to a saved record is required');
    const al = deserialize(readFileSync(env.ALIGNMENTS)) as Alignments;
    const outDir = env.OUT ?? join(import.meta.dirname!, 'out', 'still');
    mkdirSync(outDir, { recursive: true });
    const [lat, lon] = (env.AT ?? '51.377386,113.883107').split(',').map(Number) as [
      number,
      number,
    ];
    const village = 2403;
    const places: Record<string, () => Place & { ahead: Vec3d[] }> = {
      road: () => {
        const way = roadPast(al, latLonToDirection(lat * DEG, lon * DEG), 300, 700);
        return {
          place: { name: 'road', settlements: [], way, reach: 2500 },
          poses: walkPoses(way, 100, 360),
          ahead: way,
        };
      },
      village: () => {
        const c = latLonToDirection(51.3231 * DEG, 113.8414 * DEG);
        const way = roadPast(al, c, 800, 200);
        return {
          place: { name: 'village', settlements: [village], way, reach: 2500 },
          poses: walkPoses(way, 200, 360),
          ahead: way,
        };
      },
    };
    for (const [name, path, settlements] of [
      ['street', 'village', [village]],
      ['walk', 'walk', []],
      ['ramble', 'ramble', []],
      ['oldroad', 'oldroad', []],
      ['gorge', 'gorge', []],
      ['summit', 'summit', []],
      ['glide', 'glide', []],
    ] as const)
      places[name] = () => {
        const poses = benchPoses(path);
        const way = poses.filter((_, k) => k % FPS === 0).map((p) => p.d);
        return {
          place: { name, settlements: [...settlements], way, reach: 2500 },
          poses,
          ahead: [],
        };
      };
    const asked = (env.PLACES ?? 'road,village').split(',').map((n) => places[n]!());
    const worlds = await stillWorlds(
      seed,
      asked.map((p) => p.place),
      env.ALIGNMENTS,
    );
    const rows = asked.map((p, k) =>
      measure(p.place.name, new StillGround(worlds[k]!), p.poses, p.ahead),
    );
    const f = (x: number) => (x < 0.095 ? x.toFixed(2) : x < 10 ? x.toFixed(1) : x.toFixed(0));
    const c = (xs: number[]) => xs.map(f).join(' / ');
    const md = [
      '| place | ground | points | a frame, walking (px: 50 / 95 / 99 / 100%) | in all, walking | a frame, turning | in all, turning |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      ...rows.flatMap((r) =>
        (['edited', 'natural'] as const).map(
          (k) =>
            `| ${r.name} | ${k} | ${r[k].points} | ${c(r[k].most)} | ${c(r[k].sum)} | ${c(r[k].turnMost)} | ${c(r[k].turnSum)} |`,
        ),
      ),
      '',
      '| place | tiles at the start | built on the way | built turning | leaves drawn | triangles (M) | nodes held | most held | junctions broken | s |',
      '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
      ...rows.map(
        (r) =>
          `| ${r.name} | ${r.start} | ${r.built} | ${r.turned} | ${r.leaves.toFixed(1)} | ${((r.leaves * 2 * TILE_SEGMENTS ** 2) / 1e6).toFixed(2)} | ${r.held.toFixed(0)} | ${r.peak} | ${r.junctions} | ${(r.ms / 1000).toFixed(0)} |`,
      ),
    ];
    console.log(md.join('\n'));
    const tag = env.TAG ?? 'now';
    writeFileSync(join(outDir, `still-${tag}.json`), JSON.stringify(rows, null, 1));
    writeFileSync(join(outDir, `still-${tag}.md`), md.join('\n') + '\n');
  },
  3 * 3600 * 1000,
);
