/**
 * Where a world's landforms are worth seeing (WP-2.85): the landforms the layered rock cuts
 * (cuestas, hogbacks, mesa edges and buttes; D-417) near the roads, each with a viewpoint on a
 * road at walking height that looks at it, and the world's highest summit with a viewpoint some
 * kilometers out. The places list (`src/app/places.ts`) reads them.
 *
 * Found from the geology record, the eroded global grid and the world graph's roads, never from
 * tiles, so the app finds them at start in a fraction of a second; deterministic per seed (no
 * randomness, a fixed cell order). The tile kernel draws the landforms the record implies
 * (`layeredRock.ts`): a riser where a hard unit caps a softer one and the ground crosses the
 * cap's foot. A global cell (about 1.5 km) is a site where:
 *
 * - the ground over the cell and its eight neighbors spans the foot of a cap whose lowering
 *   (`unitRemapTable`) is at least `LANDFORM_SITES.minCap` m, so the kernel cuts a riser there;
 * - the beds dip as the landform wants: flat for mesa edges and buttes (a butte: the cell stands
 *   over all its neighbors), gently for cuestas, steeply for hogbacks; in the geologic settings
 *   where each belongs, under a cap of bedded rock or basalt but for hogbacks;
 * - no thick cover hides the beds and no intrusion holds the cell; no lake or salt pan.
 *
 * Its score is the cap's lowering times the relief there (full from 300 m), less where forest
 * hides the ground. Per kind the best sites at least `spacing` m apart are kept, each with the
 * road point 0.6 to 3.5 km off from which it stands highest in view with a clear line of sight
 * over the global grid, out of the forest where one is. The kernel's own bounds (the local
 * floor, the mountains' share, the humid climates) are left to the score; the renders judge.
 */
import * as exact from '../../core/exact';
import { directionToCubeFace as directionToCubeFaceInto } from '../../core/coords';
import type { CubeFaceUv } from '../../core/coords';
import { TILE_STRIDE, tileForDirection, tileKeyString, tileSampleIndex } from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { DEG } from '../../core/units';
import { Vec3d } from '../../core/vec3d';
import { TILE_PART } from '../gpu/tilePart';
import { localFrame } from '../edits/frame';
import { globalMapSampler } from '../edits/samplers';
import type { RoadNetwork } from '../graph/graph';
import { coverForest, groundCover, tileHeightSampler } from '../networks/tileHeights';
import { cellCenterDirection } from '../rivers';
import { LayeredRock, UNIT_WORDS } from './layeredRock';
import { GeoSetting } from './record';
import type { GeologyRecord } from './record';
import { newRockSample } from './rockAt';
import { RockKind } from './rocks';

export const LANDFORM_KINDS = ['cuesta', 'hogback', 'mesa-edge', 'butte'] as const;
export type LandformKind = (typeof LANDFORM_KINDS)[number];

/** Tuning, chosen for look. Lengths in meters, angles in radians. */
export const LANDFORM_SITES = {
  /** Sites kept per kind, at most. */
  perKind: 6,
  /** Sites of one kind at least this far apart. */
  spacing: 25_000,
  /** The least lowering of a cap's foot (m) that makes a site. */
  minCap: 40,
  /** The least relief (m) over a cell and its neighbors for a site. */
  minRelief: 100,
  /** The relief over a cell and its neighbors at which a site scores in full. */
  fullRelief: 300,
  /** Beds flatter than this are mesas and buttes; cuestas within `cuesta`; hogbacks steeper than `hogback`. */
  flat: 1 * DEG,
  cuesta: [2 * DEG, 15 * DEG] as [number, number],
  hogback: 25 * DEG,
  /** A butte stands this much (m) over the mean of its eight neighbors. */
  butteRise: 60,
  /** A cover this thick (m) hides the beds (the kernel's `LAYERED_ROCK.cover` end). */
  cover: 12,
  /** The viewpoint: on a road this far from the site (m), the eye this high (m). */
  roadNear: 1000,
  roadFar: 3500,
  eye: 2,
  /** Roads are sampled every this many meters. */
  roadStep: 250,
  /** The line of sight may pass this close (m) over the global grid's ground. */
  clearance: 4,
  /** Forest this dense (0..1) at the eye's cell counts against a viewpoint. */
  forest: 0.5,
  /** Viewpoints kept per site for the check on the tiles, at least `eyeSpacing` m apart. */
  eyes: 8,
  eyeSpacing: 300,
};
const S = LANDFORM_SITES;

/** The settings where each landform belongs (D-417: the landform follows the dip and the setting). */
const SETTINGS: Record<LandformKind, readonly number[]> = {
  'mesa-edge': [
    GeoSetting.Plateau,
    GeoSetting.Basin,
    GeoSetting.Platform,
    GeoSetting.Rift,
    GeoSetting.Extension,
    GeoSetting.Hotspot,
  ],
  butte: [
    GeoSetting.Plateau,
    GeoSetting.Basin,
    GeoSetting.Platform,
    GeoSetting.Rift,
    GeoSetting.Extension,
    GeoSetting.Hotspot,
  ],
  cuesta: [
    GeoSetting.Basin,
    GeoSetting.Platform,
    GeoSetting.Plateau,
    GeoSetting.FoldBelt,
    GeoSetting.Extension,
  ],
  hogback: [
    GeoSetting.FoldBelt,
    GeoSetting.YoungOrogenCore,
    GeoSetting.OldOrogen,
    GeoSetting.Extension,
  ],
};
/** Caps of mesas, buttes and cuestas: the bedded rocks and basalt. */
const COVER_CAPS: ReadonlySet<number> = new Set([
  RockKind.Sandstone,
  RockKind.Limestone,
  RockKind.Dolomite,
  RockKind.Conglomerate,
  RockKind.Basalt,
]);

export interface LandformSite {
  kind: LandformKind;
  /** The site (unit direction of its global cell's center) and its ground there (m). */
  at: Vec3d;
  ground: number;
  /** The highest ground (m) of the cell and its neighbors: the landform's top. */
  top: number;
  /** The altitude (m) its face is looked at: halfway from the site's ground to the top. */
  aim: number;
  /** Once checked on the tiles: how far (rad) its top rises over the foreground in view. */
  rise?: number;
  /** The cap and the softer unit under it (`RockKind`). */
  cap: RockKind;
  soft: RockKind;
  /** The beds' dip (rad) and the domain's setting (`GeoSetting`). */
  dip: number;
  setting: GeoSetting;
  /** The cap's lowering at its foot (m) and the relief over the cell and its neighbors (m). */
  capLower: number;
  relief: number;
  score: number;
  /** The viewpoint on the road (unit direction), its ground (m), the distance to the site (m). */
  eye: Vec3d;
  eyeGround: number;
  distance: number;
  /** The road points it is seen from over the global grid, best first (`eye` the first). */
  eyes: LandformEye[];
}

/** A viewpoint of a landform on a road. */
export interface LandformEye {
  eye: Vec3d;
  eyeGround: number;
  distance: number;
}

/** What the sites are found from. */
export interface LandformSiteInput {
  radius: number;
  /** The eroded global grid's heights, n × n cells per face. */
  height: Float32Array;
  n: number;
  /** Lake depth and the closed basins' pans per global cell, where known. */
  lakeDepth?: Float32Array;
  basinCell?: Uint8Array;
  /** Forest density per global cell (0..255), where known. */
  forest?: Uint8Array;
  geology: GeologyRecord;
  roads: Pick<RoadNetwork, 'count' | 'offsets' | 'points'>;
}

/** The compass heading (rad, clockwise from north) from `a` to `b` (unit directions). */
export function headingBetween(a: Readonly<Vec3d>, b: Readonly<Vec3d>): number {
  const { east, north } = localFrame(a);
  const d = b.clone().sub(a);
  return exact.atan2(d.dot(east), d.dot(north));
}

/** The arc (m) between unit directions on a sphere of radius `R`. */
const arc = (a: Readonly<Vec3d>, b: Readonly<Vec3d>, R: number) =>
  exact.acos(Math.max(-1, Math.min(1, a.dot(b)))) * R;

/**
 * Whether the line from an eye (`from`, `fromAlt` m over the sea) to a target (`to`, `toAlt`)
 * clears the ground `heightAt` by `clearance` m, sampled every `step` m and leaving out the
 * last `end` of the line (the target's own slope).
 */
export function lineOfSight(
  from: Readonly<Vec3d>,
  fromAlt: number,
  to: Readonly<Vec3d>,
  toAlt: number,
  heightAt: (d: Readonly<Vec3d>) => number,
  R: number,
  clearance: number,
  step = 150,
  end = 0.1,
): boolean {
  const len = arc(from, to, R);
  const steps = Math.max(2, Math.ceil(len / step));
  const p = new Vec3d();
  for (let k = 1; k < steps; k++) {
    const t = k / steps;
    if (t > 1 - end) break;
    p.copy(from)
      .scale(1 - t)
      .addScaled(to, t)
      .normalize();
    // The sight line's altitude, with the planet's curvature: a chord dips below the arc.
    const drop = (len * len * t * (1 - t)) / (2 * R);
    const line = fromAlt + (toAlt - fromAlt) * t - drop;
    if (Math.max(0, heightAt(p)) + clearance > line) return false;
  }
  return true;
}

/** The road points every `step` m, and a bucket of them per global cell. */
function roadPoints(
  roads: LandformSiteInput['roads'],
  R: number,
  n: number,
  step: number,
): { points: Vec3d[]; byCell: Map<number, number[]> } {
  const points: Vec3d[] = [];
  const byCell = new Map<number, number[]>();
  const cellOf = cellIndexer(n);
  const p0 = new Vec3d();
  const p1 = new Vec3d();
  for (let k = 0; k < roads.count; k++) {
    for (let q = roads.offsets[k]!; q + 1 < roads.offsets[k + 1]!; q++) {
      p0.set(roads.points[3 * q]!, roads.points[3 * q + 1]!, roads.points[3 * q + 2]!);
      p1.set(roads.points[3 * q + 3]!, roads.points[3 * q + 4]!, roads.points[3 * q + 5]!);
      const steps = Math.max(1, Math.ceil(arc(p0, p1, R) / step));
      for (let t = 0; t < steps; t++) {
        const p = p0
          .clone()
          .scale(1 - t / steps)
          .addScaled(p1, t / steps)
          .normalize();
        const c = cellOf(p);
        let list = byCell.get(c);
        if (!list) byCell.set(c, (list = []));
        list.push(points.length);
        points.push(p);
      }
    }
  }
  return { points, byCell };
}

/** The global cell holding a unit direction (n per face). */
function cellIndexer(n: number): (d: Readonly<Vec3d>) => number {
  const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  return (d) => {
    directionToCubeFaceInto(d, uv);
    const i = Math.min(n - 1, Math.max(0, Math.floor(uv.u * n)));
    const j = Math.min(n - 1, Math.max(0, Math.floor(uv.v * n)));
    return (uv.face * n + j) * n + i;
  };
}

/** The landform sites of a world, kind by kind in `LANDFORM_KINDS` order, best first. */
export function findLandformSites(input: LandformSiteInput): LandformSite[] {
  const { height: h, n, radius: R, geology: rec } = input;
  const nn = n * n;
  const heightAt = globalMapSampler(h, n);
  const lr = new LayeredRock(rec);
  const rs = newRockSample();
  const { points: roadPts, byCell } = roadPoints(input.roads, R, n, S.roadStep);
  const wet = (c: number) =>
    (input.lakeDepth?.[c] ?? 0) > 0 || (input.basinCell?.[c] ?? 0) > 0 || h[c]! <= 0;
  // Cells within reach of a road: the road's cells dilated by the viewpoint's farthest reach.
  const cellSize = (Math.PI / 2) * (R / n);
  const reach = Math.ceil(S.roadFar / cellSize);
  const near = new Uint8Array(h.length);
  for (const c of byCell.keys()) {
    const f = Math.floor(c / nn);
    const r = c - f * nn;
    const j0 = Math.floor(r / n);
    const i0 = r - j0 * n;
    for (let dj = -reach; dj <= reach; dj++)
      for (let di = -reach; di <= reach; di++) {
        const i = i0 + di;
        const j = j0 + dj;
        if (i >= 0 && j >= 0 && i < n && j < n) near[f * nn + j * n + i] = 1;
      }
  }
  // The unit of a column holding depth z below its top.
  const unitAt = (start: number, len: number, z: number) => {
    let q = 0;
    for (; q + 1 < len; q++)
      if (z < lr.table[UNIT_WORDS * (start + q)]! + lr.table[UNIT_WORDS * (start + q) + 1]!) break;
    return q;
  };
  type Cand = Omit<LandformSite, 'eye' | 'eyeGround' | 'distance' | 'eyes' | 'aim'>;
  const cands: Record<LandformKind, Cand[]> = {
    cuesta: [],
    hogback: [],
    'mesa-edge': [],
    butte: [],
  };
  const d = new Vec3d();
  for (let c = 0; c < h.length; c++) {
    if (!near[c] || h[c]! < 20 || wet(c)) continue;
    const g = h[c]!;
    // The ground over the cell and its neighbors (about ±1.5 km).
    const f = Math.floor(c / nn);
    const r0 = c - f * nn;
    const j0 = Math.floor(r0 / n);
    const i0 = r0 - j0 * n;
    let lo = Infinity;
    let hi = -Infinity;
    let sum = 0;
    let count = 0;
    let highest = true;
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        const i = i0 + di;
        const j = j0 + dj;
        if (i < 0 || j < 0 || i >= n || j >= n) continue;
        const z = h[f * nn + j * n + i]!;
        lo = Math.min(lo, z);
        hi = Math.max(hi, z);
        if (di || dj) {
          sum += z;
          count++;
          if (z >= g) highest = false;
        }
      }
    // Too little relief for a riser worth a look: no rock read.
    if (hi - lo < S.minRelief) continue;
    cellCenterDirection(n, c, d);
    lr.rocks.sample(d, g, rs, g);
    if (rs.intrusion >= 0 || rs.coverDepth >= S.cover) continue;
    const k = rs.domain;
    const setting = rec.domainSetting[k]! as GeoSetting;
    if (setting === GeoSetting.Ocean) continue;
    const dip = rs.dip;
    const col = rec.domainColumn[k]!;
    const start = rec.columnStart[col]!;
    const len = rec.columnLength[col]!;
    const P = g - rs.s;
    // The cap whose foot the ground crosses there, the strongest.
    const qa = unitAt(start, len, P - hi);
    const qb = unitAt(start, len, P - lo);
    let capQ = -1;
    let capL = 0;
    for (let q = qa; q < qb; q++) {
      const L = lr.table[UNIT_WORDS * (start + q) + 2]!;
      if (L > capL) {
        capL = L;
        capQ = q;
      }
    }
    if (capQ < 0 || capL < S.minCap) continue;
    let kind: LandformKind | null = null;
    if (dip < S.flat)
      kind = highest && count > 0 && g - sum / count >= S.butteRise ? 'butte' : 'mesa-edge';
    else if (dip >= S.cuesta[0] && dip <= S.cuesta[1]) kind = 'cuesta';
    else if (dip > S.hogback) kind = 'hogback';
    if (!kind || !SETTINGS[kind].includes(setting)) continue;
    const cap = rec.unitRock[start + capQ]! as RockKind;
    if (kind !== 'hogback' && !COVER_CAPS.has(cap)) continue;
    const forest = (input.forest?.[c] ?? 0) / 255;
    const relief = hi - lo;
    cands[kind].push({
      kind,
      at: d.clone(),
      ground: g,
      top: hi,
      cap,
      soft: rec.unitRock[start + capQ + 1]! as RockKind,
      dip,
      setting,
      capLower: capL,
      relief,
      score: capL * Math.min(1, relief / S.fullRelief) * (1 - 0.7 * forest),
    });
  }
  const cellOf = cellIndexer(n);
  const out: LandformSite[] = [];
  for (const kind of LANDFORM_KINDS) {
    // Best first; ties by position, so the order never depends on the scan.
    const list = cands[kind].sort((a, b) => b.score - a.score || a.at.x - b.at.x);
    const kept: LandformSite[] = [];
    for (const x of list) {
      if (kept.length >= S.perKind) break;
      if (kept.some((y) => arc(y.at, x.at, R) < S.spacing)) continue;
      const eyes = viewpoints(x, roadPts, byCell, cellOf, n, R, heightAt, input.forest);
      if (eyes.length) kept.push({ ...x, ...eyes[0]!, eyes, aim: landformAim(x) });
    }
    out.push(...kept);
  }
  return out;
}

/**
 * The road points from which a site stands highest in view with a clear line of sight over
 * the global grid, best first, at most `LANDFORM_SITES.eyes` of them `eyeSpacing` m apart.
 */
function viewpoints(
  site: Omit<LandformSite, 'eye' | 'eyeGround' | 'distance' | 'eyes' | 'aim'>,
  roadPts: readonly Vec3d[],
  byCell: ReadonlyMap<number, number[]>,
  cellOf: (d: Readonly<Vec3d>) => number,
  n: number,
  R: number,
  heightAt: (d: Readonly<Vec3d>) => number,
  forest: Uint8Array | undefined,
): LandformEye[] {
  const nn = n * n;
  const c = cellOf(site.at);
  const f = Math.floor(c / nn);
  const r0 = c - f * nn;
  const j0 = Math.floor(r0 / n);
  const i0 = r0 - j0 * n;
  const reach = Math.ceil(S.roadFar / ((Math.PI / 2) * (R / n))) + 1;
  const aim = landformAim(site);
  const all: (LandformEye & { score: number })[] = [];
  for (let dj = -reach; dj <= reach; dj++)
    for (let di = -reach; di <= reach; di++) {
      const i = i0 + di;
      const j = j0 + dj;
      if (i < 0 || j < 0 || i >= n || j >= n) continue;
      const list = byCell.get(f * nn + j * n + i);
      if (!list) continue;
      for (const k of list) {
        const p = roadPts[k]!;
        const dist = arc(p, site.at, R);
        if (dist < S.roadNear || dist > S.roadFar) continue;
        const g = heightAt(p);
        if (g <= 1) continue;
        const eyeAlt = g + S.eye;
        if (!lineOfSight(p, eyeAlt, site.at, aim, heightAt, R, S.clearance)) continue;
        // Looking up at the face, from a middling distance, out of the forest.
        const angle = exact.atan2(site.top - eyeAlt, dist);
        const wood = (forest?.[cellOf(p)] ?? 0) / 255;
        const score = angle - 0.05 * Math.abs(exact.log(dist / 1500)) - (wood > S.forest ? 0.1 : 0);
        all.push({ eye: p, eyeGround: g, distance: dist, score });
      }
    }
  // Best first; ties by position, so the order never depends on the scan.
  all.sort((a, b) => b.score - a.score || a.eye.x - b.eye.x);
  const out: LandformEye[] = [];
  for (const e of all) {
    if (out.length >= S.eyes) break;
    if (out.some((o) => arc(o.eye, e.eye, R) < S.eyeSpacing)) continue;
    out.push({ eye: e.eye.clone(), eyeGround: e.eyeGround, distance: e.distance });
  }
  return out;
}

/** The altitude (m) a landform is looked at: its face, halfway from the site's ground to its top. */
export function landformAim(site: Pick<LandformSite, 'ground' | 'top'>): number {
  return (site.ground + site.top) / 2;
}

/** A synthesizer of tiles: the app's and the tools' `TileSynthesizer`. */
export interface SightTiles {
  generate(
    keys: readonly TileKey[],
  ): Promise<readonly { key: TileKey; height: Float32Array; material?: Uint32Array }[]>;
  /** Awaited between the steps of a search, so that who draws beside it gets a turn. */
  breathe?(): Promise<void> | void;
}

/** The ground and its forest (0..1) of the tiles of `level` round the points, read in one batch. */
async function tileGround(
  synth: SightTiles,
  points: readonly Readonly<Vec3d>[],
  level: number,
): Promise<{ height: (d: Readonly<Vec3d>) => number; forest: (d: Readonly<Vec3d>) => number }> {
  const keys = new Map<string, TileKey>();
  for (const p of points) {
    const k = tileForDirection(p, level);
    keys.set(tileKeyString(k), k);
  }
  const tiles = new Map<string, { height: Float32Array; cover?: ReturnType<typeof groundCover> }>();
  for (const t of await synth.generate([...keys.values()])) {
    await synth.breathe?.();
    const cover = t.material ? groundCover(t.material) : undefined;
    tiles.set(tileKeyString(t.key), { height: t.height, cover });
  }
  const ground = tileHeightSampler(tiles, level);
  return { height: (d) => ground.height(d), forest: (d) => coverForest(ground.cover(d)) };
}

/** Points every `step` m on the great circle from `a` to `b`. */
function pointsAlong(a: Readonly<Vec3d>, b: Readonly<Vec3d>, R: number, step: number): Vec3d[] {
  const steps = Math.max(1, Math.ceil(arc(a, b, R) / step));
  const out: Vec3d[] = [];
  for (let k = 0; k <= steps; k++)
    out.push(
      a
        .clone()
        .scale(1 - k / steps)
        .addScaled(b, k / steps)
        .normalize(),
    );
  return out;
}

/** Tuning for the landforms' check on the tiles (m). */
export const LANDFORM_TILES = {
  level: 6,
  /** Forest this dense (0..1) on the sight line stands `trees` m tall; none within `open` m of the eye. */
  forest: 0.2,
  trees: 25,
  open: 120,
  /** Not even a lone tree within `bare` m of the eye (forest over `lone`). */
  bare: 40,
  lone: 0.01,
  /** The landform's top and foot are read within `reach` m of the site; it needs `relief` m between them. */
  reach: 800,
  relief: 40,
  /** The top rises at least `rise` rad over the foreground, short of the last `near` of the line. */
  rise: 1.5 * DEG,
  near: 0.1,
  /** A rise counts up to `fullRise` (rad); the eye is best about `distance` m off. */
  fullRise: 8 * DEG,
  distance: 2000,
  /** The sight line is sampled every `step` m and clears the ground by `clearance` m. */
  step: 30,
  clearance: 1,
};

/**
 * The landforms' viewpoints checked on the tiles (the global grid misses a road's sidehill and
 * the forest along it): per site, the first of its eyes whose line of sight to the face clears
 * the level-6 tiles' ground and their forest (`LANDFORM_TILES`), the one over whose foreground
 * its top rises most; a site that rises less than `LANDFORM_TILES.rise` from every eye, or whose
 * relief on the tiles is under `relief`, is left out. Kind by kind, the sites that rise most come
 * first. One batch of tiles per site, a few dozen tiles in all, read once at start.
 */
export async function landformsOnTiles(
  synth: SightTiles,
  sites: readonly LandformSite[],
  R: number,
): Promise<LandformSite[]> {
  const T = LANDFORM_TILES;
  const out: LandformSite[] = [];
  for (const site of sites) {
    const lines = site.eyes.map((e) => pointsAlong(e.eye, site.at, R, 500));
    const { east, north } = localFrame(site.at);
    const disc: Vec3d[] = [];
    for (let y = -T.reach; y <= T.reach; y += T.reach / 4)
      for (let x = -T.reach; x <= T.reach; x += T.reach / 4)
        disc.push(
          site.at
            .clone()
            .addScaled(north, y / R)
            .addScaled(east, x / R)
            .normalize(),
        );
    const ground = await tileGround(synth, [...lines.flat(), ...disc], T.level);
    // The landform on the tiles: its top and foot round the site; the face halfway up.
    let top = -Infinity;
    let foot = Infinity;
    for (const p of disc) {
      const z = ground.height(p);
      top = Math.max(top, z);
      foot = Math.min(foot, z);
    }
    if (top - foot < T.relief) continue;
    const face = (ground.height(site.at) + top) / 2;
    const tall = (d: Readonly<Vec3d>) =>
      ground.height(d) + (ground.forest(d) > T.forest ? T.trees : 0);
    // Of the eyes that see the face, the one over whose foreground the top rises most (up to
    // `T.fullRise`: steeper is a wall at the eye's feet), from about `T.distance` m.
    let seen: LandformEye | null = null;
    let bestRise = 0;
    let bestScore = -Infinity;
    for (const e of site.eyes) {
      await synth.breathe?.();
      const g = ground.height(e.eye);
      // No tree beside the eye: the forest within `T.open` m of it toward the site.
      let open = true;
      for (let d = 0; d <= T.open && open; d += 10) {
        const t = d / Math.max(1, e.distance);
        const p = e.eye
          .clone()
          .scale(1 - t)
          .addScaled(site.at, t)
          .normalize();
        if (ground.forest(p) > (d <= T.bare ? T.lone : T.forest)) open = false;
      }
      if (!open) continue;
      if (!lineOfSight(e.eye, g + S.eye, site.at, face, tall, R, T.clearance, T.step, 0.08))
        continue;
      // The top's elevation angle over the foreground's (its ground and trees short of the site).
      const eyeAlt = g + S.eye;
      const up = exact.atan2(top - eyeAlt, e.distance);
      let fore = -Math.PI / 2;
      for (let d = T.step; d < e.distance * (1 - T.near); d += T.step) {
        const t = d / e.distance;
        const p = e.eye
          .clone()
          .scale(1 - t)
          .addScaled(site.at, t)
          .normalize();
        fore = Math.max(fore, exact.atan2(tall(p) - eyeAlt - (d * d) / (2 * R), d));
      }
      const rise = up - fore;
      if (rise < T.rise) continue;
      const score = viewScore(rise, e.distance);
      if (score > bestScore) {
        bestScore = score;
        bestRise = rise;
        seen = e;
      }
    }
    if (seen)
      out.push({
        ...site,
        ...seen,
        eyeGround: ground.height(seen.eye),
        aim: face,
        top,
        ground: ground.height(site.at),
        rise: bestRise,
      });
  }
  // Kind by kind, the landform best in its view first.
  const kindOrder = (k: LandformKind) => LANDFORM_KINDS.indexOf(k);
  const score = (x: LandformSite) => viewScore(x.rise ?? 0, x.distance);
  return out.sort((a, b) => kindOrder(a.kind) - kindOrder(b.kind) || score(b) - score(a));
}

/** How well a landform shows from an eye: its rise over the foreground, capped, at a middling distance. */
function viewScore(rise: number, distance: number): number {
  const T = LANDFORM_TILES;
  return Math.min(rise, T.fullRise) - 0.03 * Math.abs(exact.log(distance / T.distance));
}

/** The world's highest summit as the global grid has it, and a viewpoint on it. */
export interface Summit {
  /** The highest global cell's center (unit direction) and its height (m). */
  at: Vec3d;
  height: number;
  /** Its named peak's name (WP-2.87), where the world names its summits. */
  name?: string;
  /** Where the tiles were read: the highest sample there and its height, once known. */
  tile?: { at: Vec3d; height: number };
  /** The viewpoint (unit direction), its ground (m), how high over it the eye stands (m). */
  eye: Vec3d;
  eyeGround: number;
  eyeHeight: number;
  distance: number;
  /** A walk's start below the top on its gentlest side (unit direction). */
  walk: Vec3d;
}

/** Tuning for the summit's viewpoint, chosen for look (m, rad). */
export const SUMMIT_VIEW = {
  /** Distances and bearings tried. */
  distances: [8000, 10_000, 12_000, 15_000, 18_000],
  bearings: 16,
  /** The eye this high over the ground. */
  eye: 150,
  /** The summit no steeper above the eye than this. */
  maxAngle: 22 * DEG,
  /** The walk starts this far from the top. */
  walk: 1500,
};

/**
 * The highest global cell, and the viewpoint from which it rises most over the eye with a clear
 * line of sight over the global grid, no steeper than `SUMMIT_VIEW.maxAngle` above it: across
 * a valley, the whole mountain in view. Null for a world without land.
 */
export function highestSummit(height: Float32Array, n: number, R: number): Summit | null {
  let top = -1;
  for (let c = 0; c < height.length; c++)
    if (height[c]! > 0 && (top < 0 || height[c]! > height[top]!)) top = c;
  if (top < 0) return null;
  const at = cellCenterDirection(n, top);
  const z = height[top]!;
  return { at, height: z, ...summitView(at, z, height, n, R) };
}

/**
 * The world's highest summit as its highest named peak (WP-2.87): the peak's top on the tiles
 * (`peaksOnTiles`), its name, and the viewpoint over the global grid as `highestSummit`'s.
 */
export function peakSummit(
  peak: { at: Readonly<Vec3d>; height: number; name: string },
  height: Float32Array,
  n: number,
  R: number,
): Summit {
  const at = peak.at.clone();
  return {
    at,
    height: peak.height,
    name: peak.name,
    tile: { at: at.clone(), height: peak.height },
    ...summitView(at, peak.height, height, n, R),
  };
}

/** The viewpoint and walk of a summit at `at`, `z` m high. */
export function summitView(
  at: Readonly<Vec3d>,
  z: number,
  height: Float32Array,
  n: number,
  R: number,
): Pick<Summit, 'eye' | 'eyeGround' | 'eyeHeight' | 'distance' | 'walk'> {
  const heightAt = globalMapSampler(height, n);
  const V = SUMMIT_VIEW;
  const { east, north } = localFrame(at);
  const out = (b: number, dist: number) =>
    at
      .clone()
      .addScaled(north, (exact.cos(b) * dist) / R)
      .addScaled(east, (exact.sin(b) * dist) / R)
      .normalize();
  let best: { eye: Vec3d; g: number; dist: number; rise: number } | null = null;
  let fallback: { eye: Vec3d; g: number; dist: number; rise: number } | null = null;
  for (const dist of V.distances)
    for (let k = 0; k < V.bearings; k++) {
      const b = (k / V.bearings) * 2 * Math.PI;
      const eye = out(b, dist);
      const g = Math.max(0, heightAt(eye));
      const eyeAlt = g + V.eye;
      const rise = z - eyeAlt;
      if (!fallback || rise > fallback.rise) fallback = { eye, g, dist, rise };
      if (exact.atan2(rise, dist) > V.maxAngle) continue;
      if (!lineOfSight(eye, eyeAlt, at, z, heightAt, R, 10, 200, 0.05)) continue;
      if (!best || rise > best.rise) best = { eye, g, dist, rise };
    }
  const pick = best ?? fallback!;
  // The walk: on the side the ground falls least, below the top.
  let walk = out(0, V.walk);
  let gentlest = -Infinity;
  for (let k = 0; k < V.bearings; k++) {
    const p = out((k / V.bearings) * 2 * Math.PI, V.walk);
    const g = heightAt(p);
    if (g > gentlest) {
      gentlest = g;
      walk = p;
    }
  }
  return { eye: pick.eye, eyeGround: pick.g, eyeHeight: V.eye, distance: pick.dist, walk };
}

/**
 * Where the tiles are read for the summit: its top on level `level` within `reach` m of the
 * highest cell on a grid of `step` m (then a fifth of it round the best); the walk's start `walk` m below the top on the gentlest of
 * `bearings`; the viewpoint's lines of sight over level `viewLevel`, with the eye `eyes` m over
 * the ground (the lowest that sees the top), sampled every `sightStep` m, clearing the ground by
 * `clearance` m.
 */
export const SUMMIT_TILES = {
  level: 6,
  reach: 2000,
  step: 50,
  walk: 500,
  bearings: 32,
  viewLevel: 5,
  /** The viewpoint's distances (m) on `SUMMIT_VIEW.bearings`, its eye over the ground (m). */
  distances: [12_000, 16_000, 20_000, 25_000, 30_000],
  /**
   * The eye this many m under the top (a griffin's height: at the summit's own level every
   * other mountain falls below it), at least `least` m over the ground.
   */
  below: [1000, 1500, 2000, 3000],
  least: 150,
  sightStep: 100,
  clearance: 20,
  /**
   * The skyline round the top: the ground's highest elevation angle within `skylineAz` (rad)
   * of it to either side, out to `skyline` m behind it, sampled every `skylineStep` m.
   */
  skylineAz: [3 * DEG, 6 * DEG, 10 * DEG, 15 * DEG, 22 * DEG, 30 * DEG, 40 * DEG],
  skyline: 6000,
  skylineStep: 400,
};

/**
 * The highest elevation angle (rad) of the ground seen from an eye beside the line to a top
 * `dist` m off: on rays `SUMMIT_TILES.skylineAz` to either side, from 1.6 km out to
 * `skyline` m behind the top.
 */
function skyline(
  eye: Readonly<Vec3d>,
  eyeAlt: number,
  top: Readonly<Vec3d>,
  dist: number,
  ground: (d: Readonly<Vec3d>) => number,
  R: number,
): number {
  const T = SUMMIT_TILES;
  const { east, north } = localFrame(eye);
  const to = top.clone().sub(eye);
  const b0 = exact.atan2(to.dot(east), to.dot(north));
  let most = -Math.PI / 2;
  for (const az of T.skylineAz)
    for (const side of [-1, 1]) {
      const b = b0 + side * az;
      for (let r = T.skylineStep * 4; r <= dist + T.skyline; r += T.skylineStep) {
        const p = eye
          .clone()
          .addScaled(north, (exact.cos(b) * r) / R)
          .addScaled(east, (exact.sin(b) * r) / R)
          .normalize();
        const z = ground(p) - (r * r) / (2 * R);
        most = Math.max(most, exact.atan2(z - eyeAlt, r));
      }
    }
  return most;
}

/** A point `dist` m from `c` toward heading `b` (rad, clockwise from north). */
function aroundPoint(c: Readonly<Vec3d>, b: number, dist: number, R: number): Vec3d {
  const { east, north } = localFrame(c);
  return c
    .clone()
    .addScaled(north, (exact.cos(b) * dist) / R)
    .addScaled(east, (exact.sin(b) * dist) / R)
    .normalize();
}

/**
 * The highest ground within `SUMMIT_TILES.reach` of `c` on a grid of `SUMMIT_TILES.step` m,
 * then on a grid of a fifth of that within a step of the best.
 */
function topIn(
  ground: (d: Readonly<Vec3d>) => number,
  c: Readonly<Vec3d>,
  R: number,
): { at: Vec3d; height: number } {
  const T = SUMMIT_TILES;
  let at = c.clone();
  let height = -Infinity;
  const scan = (center: Readonly<Vec3d>, reach: number, step: number) => {
    const from = center.clone();
    for (let y = -reach; y <= reach; y += step)
      for (let x = -reach; x <= reach; x += step) {
        const r = exact.hypot(x, y);
        if (r > reach) continue;
        const p = r > 0 ? aroundPoint(from, exact.atan2(x, y), r, R) : from.clone();
        const z = ground(p);
        if (z > height) {
          height = z;
          at = p;
        }
      }
  };
  scan(c, T.reach, T.step);
  scan(at, T.step, T.step / 5);
  return { at, height };
}

/**
 * The top as the level-`SUMMIT_TILES.level` tiles draw it within `SUMMIT_TILES.reach` m of `at`
 * (a named peak's, WP-2.87; the summit's of `summitOnTiles`): one batch of tiles.
 */
export async function topOnTiles(
  synth: SightTiles,
  at: Readonly<Vec3d>,
  R: number,
): Promise<{ at: Vec3d; height: number }> {
  const ground = (await tileGround(synth, topPoints(at, R), SUMMIT_TILES.level)).height;
  return topIn(ground, at, R);
}

/** The points whose tiles `topOnTiles` reads. */
function topPoints(at: Readonly<Vec3d>, R: number): Vec3d[] {
  const T = SUMMIT_TILES;
  const pts: Vec3d[] = [];
  const step = Math.min(T.reach, 500);
  for (let y = -T.reach; y <= T.reach; y += step)
    for (let x = -T.reach; x <= T.reach; x += step)
      pts.push(aroundPoint(at, exact.atan2(x, y), exact.hypot(x, y), R));
  return pts;
}

/** What gives the bare ground of parts of tiles (`TileSynthesizer.bareParts`). */
export interface PartTiles {
  bareParts(
    parts: readonly TileKey[],
    level: number,
  ): Promise<{ key: TileKey; height: Float32Array }[]>;
}

/** Peaks whose ground `topsOnParts` asks for at once: some 6,000 parts, 7 MB. */
const TOPS_AT_ONCE = 48;

/**
 * `topOnTiles` round many places, to the bit, from the parts of the tiles that lie in reach alone
 * (`TILE_PART`), less than half the ground, and many places' in one call. Null for a place that needs
 * more of its tiles than those: the caller reads them whole.
 */
export async function topsOnParts(
  synth: PartTiles,
  places: readonly Readonly<Vec3d>[],
  R: number,
): Promise<({ at: Vec3d; height: number } | null)[]> {
  const T = SUMMIT_TILES;
  const { deeper, texels, samples } = TILE_PART;
  const out: ({ at: Vec3d; height: number } | null)[] = [];
  for (let first = 0; first < places.length; first += TOPS_AT_ONCE) {
    const some = places.slice(first, first + TOPS_AT_ONCE);
    const parts = new Map<string, TileKey>();
    /** Each place's tiles, as `topOnTiles` has them: past them the ground reads 0. */
    const tiles = some.map(
      (at) => new Set(topPoints(at, R).map((p) => tileKeyString(tileForDirection(p, T.level)))),
    );
    some.forEach((at, i) => {
      const reach = T.reach + 2 * T.step;
      const step = 2 * T.step;
      for (let y = -reach; y <= reach; y += step)
        for (let x = -reach; x <= reach; x += step) {
          const p = aroundPoint(at, exact.atan2(x, y), exact.hypot(x, y), R);
          const k = tileForDirection(p, T.level + deeper);
          const of = { face: k.face, level: T.level, x: k.x >> deeper, y: k.y >> deeper };
          if (tiles[i]!.has(tileKeyString(of))) parts.set(tileKeyString(k), k);
        }
    });
    const whole = new Map<string, { height: Float32Array }>();
    for (const { key, height } of await synth.bareParts([...parts.values()], T.level)) {
      const [x, y] = [key.x >> deeper, key.y >> deeper];
      const name = tileKeyString({ face: key.face, level: T.level, x, y });
      let t = whole.get(name);
      if (!t)
        whole.set(name, (t = { height: new Float32Array(TILE_STRIDE * TILE_STRIDE).fill(NaN) }));
      const [i0, j0] = [(key.x - (x << deeper)) * texels, (key.y - (y << deeper)) * texels];
      for (let j = 0; j < samples; j++)
        t.height.set(height.subarray(j * samples, (j + 1) * samples), tileSampleIndex(i0, j0 + j));
    }
    some.forEach((at, i) => {
      const mine = new Map([...whole].filter(([name]) => tiles[i]!.has(name)));
      const sample = tileHeightSampler(mine, T.level);
      let lacks = mine.size < tiles[i]!.size;
      const top = topIn(
        (d) => {
          const z = sample.height(d);
          if (Number.isNaN(z)) lacks = true;
          return z;
        },
        at,
        R,
      );
      out.push(lacks ? null : top);
    });
  }
  return out;
}

/**
 * The summit as the tiles draw it (D-420: the kernel's alpine relief stands up to about 1.8 km
 * over the global grid's compressed crest): the highest sample of the level-6 tiles within
 * `SUMMIT_TILES.reach` of the highest global cell; the walk's start below it on its gentlest
 * side; and the viewpoint, of `SUMMIT_TILES.distances` on `SUMMIT_VIEW.bearings` with the eye
 * `SUMMIT_TILES.below` m under the top, with a clear line of sight over the level-5 tiles (the
 * global grid's misses the kernel's ridges) from which the top stands highest over the skyline
 * round it (`skyline`): a griffin's view in which the summit reads as the tallest mountain.
 * A few dozen tiles, read once the synthesizer is up.
 */
export async function summitOnTiles(synth: SightTiles, s: Summit, R: number): Promise<Summit> {
  const T = SUMMIT_TILES;
  const V = SUMMIT_VIEW;
  const around = (c: Readonly<Vec3d>, b: number, dist: number) => {
    const { east, north } = localFrame(c);
    return c
      .clone()
      .addScaled(north, (exact.cos(b) * dist) / R)
      .addScaled(east, (exact.sin(b) * dist) / R)
      .normalize();
  };
  const disc = (c: Readonly<Vec3d>, reach: number) => {
    const pts: Vec3d[] = [];
    const step = Math.min(reach, 1000);
    for (let y = -reach; y <= reach; y += step)
      for (let x = -reach; x <= reach; x += step)
        pts.push(around(c, exact.atan2(x, y), exact.hypot(x, y)));
    return pts;
  };
  const near = (await tileGround(synth, disc(s.at, T.reach + T.walk), T.level)).height;
  // The top: a named peak's is known (`peakSummit`).
  const { at, height } = s.tile ?? topIn(near, s.at, R);
  // The walk: where the ground falls least, below the top.
  let walk = around(at, 0, T.walk);
  let gentlest = -Infinity;
  for (let k = 0; k < T.bearings; k++) {
    const p = around(at, (k / T.bearings) * 2 * Math.PI, T.walk);
    const z = near(p);
    if (z > gentlest) {
      gentlest = z;
      walk = p;
    }
  }
  // The viewpoint: where the top stands highest on the skyline round it.
  const far = Math.max(...T.distances) + T.skyline;
  const ground = (await tileGround(synth, disc(at, far), T.viewLevel)).height;
  let best: Pick<Summit, 'eye' | 'eyeGround' | 'eyeHeight' | 'distance'> | null = null;
  let bestScore = -Infinity;
  for (const dist of T.distances)
    for (let k = 0; k < V.bearings; k++) {
      await synth.breathe?.();
      const eye = around(at, (k / V.bearings) * 2 * Math.PI, dist);
      const g = Math.max(0, ground(eye));
      for (const below of T.below) {
        // The eye `below` m under the top, at least `T.least` m over the ground.
        const eyeAlt = height - below;
        const up = eyeAlt - g;
        if (up < T.least) continue;
        const angle = exact.atan2(below, dist);
        if (!lineOfSight(eye, eyeAlt, at, height, ground, R, T.clearance, T.sightStep, 0.03))
          continue;
        const margin = angle - skyline(eye, eyeAlt, at, dist, ground, R);
        const score = margin + 0.25 * angle;
        if (score > bestScore) {
          bestScore = score;
          best = { eye, eyeGround: g, eyeHeight: up, distance: dist };
        }
      }
    }
  return {
    ...s,
    ...(best ?? {}),
    walk,
    tile: { at, height },
  };
}
