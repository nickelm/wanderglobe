/**
 * The water's surface of one tile as a mesh (docs/water/water-surface.md), from its cells
 * (`world/water/waterData.ts`). A vertex stands at each cell's center, at the water's level, and a
 * triangle is kept where a corner holds water or lies within the highest tide's reach. On the dry
 * side of a shore the sheet runs on at the water's level into the bank, so its depth crosses zero
 * between two vertices and the shoreline is finer than the cells.
 *
 * A tile's mesh reaches half a cell past its edges and the material cuts it there (`place.zw`),
 * so tiles meet without a gap or an overlap whatever their levels. Tiles of one level hold the
 * same vertices along a shared edge, since a cell is a pure function of its place and size.
 *
 * Texture coordinates are meters along the cube face's own axes (`place.xy`): they run on over
 * all tiles of a face, and the flow is given along them.
 */
import { CUBE_FACES } from '../../../../core/coords';
import type { TileKey } from '../../../../core/tiles';
import { Vec3d } from '../../../../core/vec3d';
import { tideShare } from '../../../../world/water/tides';
import { cellDirection, NO_WATER, WaterKind } from '../../../../world/water/waterData';
import type { WaterCells } from '../../../../world/water/waterData';
import type { FallWater } from './sheetReach';

export const SHEET = {
  /** The texture coordinates' period (m): every pattern's own period divides it. */
  period: 4096,
  /** Depth (m, negative) past the highest tide's shore that still draws: the edge's fade. */
  beyond: 0.05,
  /** Rounds in which water's kind and level spread over the dry ground beside it (cells). */
  spread: 3,
  /** Half-width of a channel in cells from which the cells show it, and all of it. */
  resolved: [1.1, 2.6] as const,
  /** Cells to each side that a channel's half-width is taken over. */
  widthReach: 3,
  /** A river's water takes on the sea's look over its last this much of fall (m). */
  salt: 0.4,
  /** A face: ground steeper than this (m/m). A dry cell there looks this far for water (cells). */
  steep: 1,
  drape: 4,
  /** Painted water this far (m) over a cell's own is another channel's. */
  lifted: 1,
  /** The most depth (m) of the water on a face. By its edge it is the distance to it. */
  thick: 4,
  /** White water at a fall's lip; at its foot it is 1. */
  brink: 0.5,
  /** A fall's heading is the mean over this many cells to each side. */
  smooth: 2,
  /** The speed of the water on a face (m/s) as the strokes on it move. */
  falling: 5,
  /** Water deeper than this (m) is drawn in squares of `open` cells. */
  deep: 8,
  open: 4,
  /** Most horizontal meters the shoreline moves per meter of tide: the flattest shore's. */
  flattest: 1000,
  /** The tide lifts no water whose half range (m) is less. */
  calm: 0.05,
  /** What the terrain's mesh has so much (m) over a line between two cells gets a vertex there. */
  missed: 0.02,
  /** The run-up on a beach (m of height) over the highest tide that the mesh leaves room for. */
  washed: 0.8,
  /** Waves run in on a shore from this far off (m); their fronts need the fine cells. */
  rows: 235,
};

/** Floats per vertex of each attribute. */
export const SHEET_ATTRIBUTES = {
  position: 3,
  normal: 3,
  /** Depth (m, negative on land), shore distance (m), white water, turbidity. */
  water: 4,
  /** The flow along the face's axes (m/s), the sea's share, standing fresh water's share. */
  flow: 4,
  /** Meters along the face's axes modulo the period, and the place in the tile (0 to 1). */
  place: 4,
  /**
   * Half the tide's range here (m), the shore's shift per meter of tide, the share drawn, and the
   * share of the shore that is the open water's and not a channel's.
   */
  tide: 4,
  /**
   * Off the shore at low, at mean and at high water (m, positive at sea), and the coast's own waves
   * (m), 0 where it has none.
   */
  waves: 4,
} as const;
export type SheetAttribute = keyof typeof SHEET_ATTRIBUTES;

export interface SheetMesh {
  key: TileKey;
  /** Where positions count from (m, planet-centered). */
  origin: Vec3d;
  vertices: number;
  attributes: Record<SheetAttribute, Float32Array>;
  index: Uint32Array;
  /**
   * The dual vectors of the face's axes at the tile's middle: a tangent vector's part along an
   * axis is its dot product with that axis's dual.
   */
  dualS: Vec3d;
  dualT: Vec3d;
  /** The cells' size (m). */
  cell: number;
  /** Farthest vertex from the origin (m), with the highest tide and the waves. */
  reach: number;
}

/** The sea's waves at a tile's cells (`shoreField.ts`). */
export interface SheetWaves {
  /** Per cell the distance (m) to the shore at low, mean and high water; null with none near. */
  distance: ArrayLike<number> | null;
  /** The waves (m) on a square lattice over the tile, row by row along u (`WaveReach.tile`). */
  strength: ArrayLike<number>;
}

/** What the terrain draws under a tile's cells, on a lattice that may reach past them. */
export interface FaceGround {
  /** The height the terrain draws (m), water included. */
  shown: ArrayLike<number>;
  /** How deep it paints a river there (m), 0 and less where it paints none. */
  painted: ArrayLike<number>;
  /** Points per side, and the place of the cells' first one along each. */
  width: number;
  off: number;
}

/**
 * The terrain's mesh itself: a vertex at the corner of every second cell. Between four cells its
 * water can come to a point that none of them sees.
 */
export interface MeshGround {
  /** The height the mesh draws at its vertices (m), and the water's depth there, less than 0 on land. */
  shown: ArrayLike<number>;
  water: ArrayLike<number>;
  /** Vertices per side, and the place of the cells' first one among those the mesh is known for. */
  corners: number;
  off: number;
}

/** What the mesh has at cell (i, j) of a lattice that starts at its first cell. */
function meshAt(f: ArrayLike<number>, corners: number, i: number, j: number): number {
  const x = (i + 0.5) / 2;
  const y = (j + 0.5) / 2;
  const [a, b] = [Math.min(corners - 2, Math.floor(x)), Math.min(corners - 2, Math.floor(y))];
  const [u, v] = [x - a, y - b];
  const o = b * corners + a;
  // Its two triangles between four vertices part along (0, 0)–(1, 1).
  const side = u >= v ? f[o + 1]! : f[o + corners]!;
  const [least, most] = u >= v ? [v, u] : [u, v];
  return (1 - most) * f[o]! + (most - least) * side + least * f[o + corners + 1]!;
}

/** Which cells near water stand on a face (`SHEET.steep`), 1 or 0. */
export function steepCells(cells: WaterCells, radius: number, ground: FaceGround): Uint8Array {
  const { stride: W, level } = cells;
  const rise = groundRise(cells, radius, ground);
  const out = new Uint8Array(W * W);
  for (let q = 0; q < out.length; q++) {
    if (level[q] === NO_WATER) continue;
    const [x, y] = rise(q % W, Math.floor(q / W));
    if (x * x + y * y >= SHEET.steep ** 2) out[q] = 1;
  }
  return out;
}

/** The rise per meter of the ground shown at a cell along the lattice's two axes. */
function groundRise(
  cells: WaterCells,
  radius: number,
  { shown, width, off }: FaceGround,
): (i: number, j: number) => [number, number] {
  const cell = ((Math.PI / 2) * radius) / (cells.size * 2 ** cells.key.level);
  const held = (x: number) => Math.min(width - 1, Math.max(0, x + off));
  const at = (i: number, j: number) => shown[held(j) * width + held(i)]!;
  return (i, j) => [
    (at(i + 1, j) - at(i - 1, j)) / (2 * cell),
    (at(i, j + 1) - at(i, j - 1)) / (2 * cell),
  ];
}

/**
 * Fits the water in `cells` to the falls the terrain paints. `steep` is `steepCells`'s and `falls`
 * says how the channels lie on those cells (`fallWater`).
 *
 * - On a face the water ends where its channel does, `falls.past` from the bank, as the paint does:
 *   the ground there falls between two of the mesh's vertices by more than the river's level, and
 *   by their levels cells come out dry behind painted water. All of it is white, more so toward the
 *   foot, and runs straight down.
 * - Where two channels lie over each other at a lip, the cells hold the nearer one's level and the
 *   terrain shows the higher one's: the cells take what is shown, or the sheet has the slopes of
 *   water that is not there.
 */
export function drapeFaces(
  cells: WaterCells,
  radius: number,
  ground: FaceGround,
  steep: ArrayLike<number>,
  falls: FallWater,
): void {
  const { stride: W, kind } = cells;
  const { drape, lifted, brink, smooth } = SHEET;
  const { shown, painted, width, off } = ground;
  const cell = ((Math.PI / 2) * radius) / (cells.size * 2 ** cells.key.level);
  const rise = groundRise(cells, radius, ground);
  const { dualS, dualT } = faceAxes(cells.key, cells.size, radius);
  const river = (q: number) => kind[q] === WaterKind.River || kind[q] === WaterKind.Stream;
  const was = Uint8Array.from(kind, (_, q) => (river(q) ? 1 : 0));
  const d = new Vec3d();
  const down = new Vec3d();
  for (let j = 0, q = 0; j < W; j++)
    for (let i = 0; i < W; i++, q++) {
      const o = (j + off) * width + i + off;
      const h = shown[o]!;
      if (was[q] && painted[o]! > 0 && h - cells.level[q]! > lifted) {
        cells.level[q] = cells.surface[q] = h;
        // Over the lip the water is not the fall's yet.
        const [x, y] = rise(i, j);
        const over = Math.min(1, Math.sqrt(x * x + y * y) / SHEET.steep);
        cells.turbulence[q] = Math.min(cells.turbulence[q]!, brink + (1 - brink) * over);
      }
      // A steep bank is no fall.
      if (!steep[q] || falls.upper[q]! < falls.lower[q]!) continue;
      if (!was[q] && kind[q] !== WaterKind.Dry && kind[q] !== WaterKind.Wash) continue;
      const past = falls.past[q]!;
      if (!(past < 2 * cell)) continue;
      cells.level[q] = h;
      if (past > 0) {
        // The bank: the sheet's edge lies where the channel's does.
        kind[q] = WaterKind.Dry;
        cells.surface[q] = NO_WATER;
        cells.depth[q] = -Math.min(past, SHEET.thick);
        cells.shore[q] = -past;
        continue;
      }
      cells.surface[q] = h;
      cells.depth[q] = Math.min(-past, SHEET.thick);
      cells.shore[q] = Math.max(cells.shore[q]!, -past);
      if (!was[q]) {
        let from = -1;
        let best = Infinity;
        for (let b = Math.max(0, j - drape); b <= Math.min(W - 1, j + drape); b++)
          for (let a = Math.max(0, i - drape); a <= Math.min(W - 1, i + drape); a++) {
            const far = (a - i) ** 2 + (b - j) ** 2;
            if (was[b * W + a] && far < best) [best, from] = [far, b * W + a];
          }
        kind[q] = from < 0 ? WaterKind.River : kind[from]!;
        if (from >= 0) cells.turbidity[q] = cells.turbidity[from]!;
      }
      const drop = Math.max(falls.upper[q]! - falls.lower[q]!, 1);
      const fallen = Math.min(1, Math.max(0, (falls.upper[q]! - h) / drop));
      cells.turbulence[q] = brink + (1 - brink) * fallen;
      // Straight down the face, over the facets of the terrain's mesh.
      let hs = 0;
      let ht = 0;
      for (let b = -smooth; b <= smooth; b++)
        for (let a = -smooth; a <= smooth; a++) {
          const [x, y] = rise(i + a, j + b);
          hs += x;
          ht += y;
        }
      const count = (2 * smooth + 1) ** 2;
      down
        .set(0, 0, 0)
        .addScaled(dualS, -hs / count)
        .addScaled(dualT, -ht / count);
      const slope = down.length();
      if (!(slope > 1e-6)) continue;
      // What of the fall's speed is seen from above.
      down.scale(SHEET.falling / (slope * Math.sqrt(1 + slope * slope)));
      cellDirection(cells.key, cells.size, i - cells.border, j - cells.border, d);
      const flat = Math.hypot(d.x, d.z) || 1;
      cells.flowEast[q] = (down.x * d.z - down.z * d.x) / flat;
      cells.flowNorth[q] = down.y * flat - (d.y * (down.x * d.x + down.z * d.z)) / flat;
    }
}

/**
 * The duals of the face's axes at a tile's middle, per meter along them, for cells of `cell` m.
 */
function faceAxes(k: TileKey, n: number, radius: number): { dualS: Vec3d; dualT: Vec3d } {
  const cell = ((Math.PI / 2) * radius) / (n * 2 ** k.level);
  const along = cellDirection(k, n, n / 2 + 0.5, n / 2 - 0.5)
    .sub(cellDirection(k, n, n / 2 - 1.5, n / 2 - 0.5))
    .scale(radius / (2 * cell));
  const across = cellDirection(k, n, n / 2 - 0.5, n / 2 + 0.5)
    .sub(cellDirection(k, n, n / 2 - 0.5, n / 2 - 1.5))
    .scale(radius / (2 * cell));
  const ss = along.dot(along);
  const tt = across.dot(across);
  const st = along.dot(across);
  const det = ss * tt - st * st;
  const dualS = along
    .clone()
    .scale(tt / det)
    .addScaled(across, -st / det);
  const dualT = across
    .clone()
    .scale(ss / det)
    .addScaled(along, -st / det);
  return { dualS, dualT };
}

/** A tile with no shore near has the farthest distance the fields tell (m). */
const OFFSHORE = [1e4, 1e4, 1e4] as const;

const wrap = (x: number) => ((x % SHEET.period) + SHEET.period) % SHEET.period;

/**
 * The sheet over `cells`; null where the tile holds no water. `shown` is the height (m) the
 * terrain draws at each cell, water included: the sheet never lies under it where it is wet.
 * `open` is `openShore`'s; without it all shores are open. `halves` holds the channel's half-width
 * (m) at the cells of a fall's face, 0 elsewhere. With `mesh` the sheet takes more vertices halfway
 * between cells where the terrain's mesh has water that the cells round it miss, or a ridge that
 * stands higher than they do: without them a river's painted water shows beside the corners of its
 * banks and bars. `waves` are the sea's; without them none break.
 */
export function buildSheet(
  cells: WaterCells,
  radius: number,
  shown?: ArrayLike<number>,
  open?: ArrayLike<number>,
  halves?: ArrayLike<number>,
  mesh?: MeshGround,
  waves?: SheetWaves | null,
): SheetMesh | null {
  const { key: k, size: n, stride: W } = cells;
  const count = W * W;
  const cell = ((Math.PI / 2) * radius) / (n * 2 ** k.level);

  // The water's kind, spread over the ground beside it. Ground far from any water borders a sheet
  // only where the highest tide reaches: there the water is the sea's.
  const sea = new Float32Array(count);
  const still = new Float32Array(count);
  const far = (q: number) => cells.level[q] === NO_WATER;
  const level = cells.level.map((l) => (l === NO_WATER ? 0 : l));
  const depths = cells.depth.map((d, q) => (far(q) && shown ? -Math.max(0.05, shown[q]!) : d));
  const known = new Uint8Array(count);
  for (let q = 0; q < count; q++) {
    const kind = cells.kind[q]!;
    if (kind === WaterKind.Dry || kind === WaterKind.Wash) continue;
    known[q] = 1;
    if (kind === WaterKind.Sea || kind === WaterKind.Intertidal) sea[q] = 1;
    else if (kind === WaterKind.Lake || kind === WaterKind.Pool || kind === WaterKind.Oxbow)
      still[q] = 1;
    // A river turns into the sea over its last reach, not at the line where its plan ends.
    else sea[q] = Math.max(0, 1 - Math.max(0, level[q]!) / SHEET.salt) ** 2;
  }
  for (let round = 1; round <= SHEET.spread; round++)
    for (let j = 0, q = 0; j < W; j++)
      for (let i = 0; i < W; i++, q++) {
        if (known[q]) continue;
        let w = 0;
        let s = 0;
        let l = 0;
        for (let b = Math.max(0, j - 1); b <= Math.min(W - 1, j + 1); b++)
          for (let a = Math.max(0, i - 1); a <= Math.min(W - 1, i + 1); a++) {
            const o = b * W + a;
            if (!known[o] || known[o] > round) continue;
            w++;
            s += sea[o]!;
            l += still[o]!;
          }
        if (w === 0) continue;
        known[q] = round + 1;
        sea[q] = s / w;
        still[q] = l / w;
      }

  // Half the range the tide moves each cell's water by.
  const amplitude = new Float32Array(count);
  const even = (f: ArrayLike<number>, u: number, v: number) =>
    (f[0]! * (1 - u) + f[1]! * u) * (1 - v) + (f[2]! * (1 - u) + f[3]! * u) * v;
  /** The same on a lattice of any size. */
  const over = (f: ArrayLike<number>, u: number, v: number) => {
    const m = Math.round(Math.sqrt(f.length)) - 1;
    const [i, j] = [u, v].map((x) => Math.min(m - 1, Math.max(0, Math.floor(x * m))));
    const o = j! * (m + 1) + i!;
    return even([f[o]!, f[o + 1]!, f[o + m + 1]!, f[o + m + 2]!], u * m - i!, v * m - j!);
  };
  let wet = false;
  /** Only where a shore is near do rows of waves break on it. */
  const rows = waves?.distance;
  const draws = new Uint8Array(count);
  /** Ground past the highest tide that a wave's tongue may still reach. */
  const beach = new Uint8Array(count);
  for (let j = 0, q = 0; j < W; j++)
    for (let i = 0; i < W; i++, q++) {
      const u = (i - cells.border + 0.5) / n;
      const v = (j - cells.border + 0.5) / n;
      const range = even(cells.range, u, v);
      amplitude[q] = 0.5 * Math.max(0, range) * tideShare(level[q]!, range) * (1 - still[q]!);
      if (far(q)) {
        // The cells know no water here, but the sea's is beside it.
        if (rows && shown && known[q] && sea[q]! > 0.5)
          beach[q] = draws[q] = depths[q]! + amplitude[q]! > -SHEET.washed ? 1 : 0;
        continue;
      }
      const over = cells.depth[q]! + amplitude[q]!;
      if (over > -SHEET.beyond) {
        draws[q] = 1;
        wet = true;
      } else if (rows && over > -SHEET.washed && Math.abs(level[q]!) < 0.05) {
        // A beach over the highest tide, where the waves still run up.
        draws[q] = 1;
        if (!known[q]) sea[q] = 1;
      }
    }
  if (!wet) return null;

  /** Ground without a depth under the water beside it. */
  const bare = (q: number) => far(q) && !beach[q];

  // Heights: the water's level, at least what the terrain shows of it. The ground beside takes the
  // same rule where no tide lifts the sheet: the shoreline lies between a wet and a dry vertex.
  const height = new Float64Array(count);
  for (let q = 0; q < count; q++) {
    height[q] = level[q]!;
    if (shown && (cells.surface[q] !== NO_WATER || (known[q]! > 0 && amplitude[q]! < SHEET.calm)))
      height[q] = Math.max(height[q]!, shown[q]!);
  }

  // The triangles, over the cells' own square and half a cell round it.
  const slot = new Int32Array(count).fill(-1);
  const used: number[] = [];
  const index: number[] = [];
  const vertex = (q: number): number => {
    if (slot[q]! < 0) {
      slot[q] = used.length;
      used.push(q);
    }
    return slot[q]!;
  };
  // A vertex halfway between cells, numbered from −1 down until the cells' own are counted; 0 where
  // there is none.
  const halfway: { parents: readonly number[]; depth: number; height: number }[] = [];
  /** What the mesh has `i`, `j` cells on from cell `q`. */
  const meshBy = (f: ArrayLike<number>, q: number, i: number, j: number): number =>
    meshAt(f, mesh!.corners, (q % W) + mesh!.off + i, Math.floor(q / W) + mesh!.off + j);
  /** Whether the sheet beside the water takes the ground's height here: only where no tide lifts it. */
  const climbs = (parents: readonly number[]) => parents.every((o) => amplitude[o]! < SHEET.calm);
  /** The vertex between `parents`, `i`, `j` cells on from the first. */
  const between = (parents: readonly number[], i: number, j: number): number => {
    if (parents.some((o) => cells.kind[o] === WaterKind.Wash || halves?.[o])) return 0;
    if (!parents.some((o) => known[o]! > 0 && !far(o))) return 0;
    parents.forEach(vertex);
    const [depth, high] = [mesh!.water, mesh!.shown].map((f) => meshBy(f, parents[0]!, i, j));
    halfway.push({ parents, depth: depth!, height: depth! > 0 || climbs(parents) ? high! : 0 });
    return -halfway.length;
  };
  /**
   * Whether a straight line from cell `a` to cell `b` runs under what the mesh has halfway, `i`,
   * `j` cells on from `a`: under its water where one of them is dry, or under its height, where a
   * ridge runs down from a bank into the water and would stand out of the sheet.
   */
  const misses = (a: number, b: number, i: number, j: number): boolean =>
    (Math.min(cells.depth[a]!, cells.depth[b]!) <= 0 &&
      meshBy(mesh!.water, a, i, j) > 0.5 * (cells.depth[a]! + cells.depth[b]!) + SHEET.missed) ||
    (climbs([a, b]) &&
      meshBy(mesh!.shown, a, i, j) > 0.5 * (height[a]! + height[b]!) + SHEET.missed);
  // Two quads share an edge and its vertex, which either's water asks for.
  const edges = new Map<number, number>();
  const edge = (a: number, b: number): number => {
    const across = b === a + 1;
    const id = 2 * a + (across ? 0 : 1);
    let v = edges.get(id);
    if (v === undefined) {
      const [i, j] = across ? [0.5, 0] : [0, 0.5];
      const wet =
        cells.depth[a]! > 0 ||
        cells.depth[b]! > 0 ||
        meshBy(mesh!.water, a, i, j) > 0 ||
        meshBy(mesh!.water, a, i + j, i + j) > 0 ||
        meshBy(mesh!.water, a, i - j, j - i) > 0;
      v = wet && misses(a, b, i, j) ? between([a, b], i, j) : 0;
      edges.set(id, v);
    }
    return v;
  };
  // Out in the water nothing is missed, nor far from any.
  const plain = (q: number) => cells.depth[q]! > 0 && height[q]! < level[q]! + 0.5 * SHEET.missed;
  const beside = (a: number, b: number, c: number, d: number) =>
    (known[a]! > 0 || known[b]! > 0 || known[c]! > 0 || known[d]! > 0) &&
    !(plain(a) && plain(b) && plain(c) && plain(d));
  const quad = (q: number, step: number) => {
    const [a, b, c, d] = [q, q + step, q + step * (W + 1), q + step * W] as const;
    if (mesh && step === 1 && beside(a, b, c, d)) {
      const middles = [edge(a, b), edge(b, c), edge(d, c), edge(a, d)];
      const wet =
        [a, b, c, d].some((o) => cells.depth[o]! > 0) || meshBy(mesh.water, a, 0.5, 0.5) > 0;
      const center =
        middles.some((v) => v < 0) || (wet && misses(a, c, 0.5, 0.5))
          ? between([a, b, c, d], 0.5, 0.5)
          : 0;
      if (center < 0) {
        const rim = [a, b, c, d].flatMap((o, r) =>
          middles[r]! < 0 ? [vertex(o), middles[r]!] : [vertex(o)],
        );
        rim.forEach((v, r) => index.push(v, rim[(r + 1) % rim.length]!, center));
        return;
      }
    }
    if (draws[a] || draws[b] || draws[c]) index.push(vertex(a), vertex(b), vertex(c));
    if (draws[a] || draws[c] || draws[d]) index.push(vertex(a), vertex(c), vertex(d));
  };
  // Open water takes one square for `open` cells each way: nothing there is as small as a cell but
  // the fronts of the waves that run in on a shore.
  const deep = (q: number, step: number) => {
    for (let b = 0; b <= step; b++)
      for (let a = 0; a <= step; a++) {
        const o = q + b * W + a;
        if (!(cells.depth[o]! > SHEET.deep)) return false;
        if (rows && Math.min(rows[3 * o]!, rows[3 * o + 1]!) < SHEET.rows) return false;
      }
    return true;
  };
  const { open: wide } = SHEET;
  const { border } = cells;
  const merged = new Uint8Array(count);
  const squares: number[] = [];
  for (let y = 0; y < n; y += wide)
    for (let x = 0; x < n; x += wide) {
      const q = (y + border) * W + x + border;
      if (!deep(q, wide)) continue;
      for (let b = 0; b < wide; b++) merged.fill(1, q + b * W, q + b * W + wide);
      squares.push(q);
    }
  // Beside single cells, and along the tile's edge, where another level may follow, a wide square
  // has the cells' own vertices, or the swell would open cracks there: over 12 m a wave's crest
  // stands 0.4 m over a straight line.
  const fan = (q: number) => {
    const row = Math.floor(q / W) - border;
    const column = (q % W) - border;
    const last = n - wide;
    const single = [
      row === 0 || !merged[q - W],
      column === last || !merged[q + wide],
      row === last || !merged[q + wide * W],
      column === 0 || !merged[q - 1],
    ];
    if (!single.includes(true)) return quad(q, wide);
    const corners = [q, q + wide, q + wide * (W + 1), q + wide * W];
    const rim = corners.flatMap((corner, side) => {
      const by = (corners[(side + 1) % 4]! - corner) / wide;
      return Array.from({ length: single[side] ? wide : 1 }, (_, o) => vertex(corner + o * by));
    });
    const center = vertex(q + (wide / 2) * (W + 1));
    rim.forEach((v, r) => index.push(v, rim[(r + 1) % rim.length]!, center));
  };
  squares.forEach(fan);
  for (let j = border - 1; j < border + n; j++)
    for (let i = border - 1; i < border + n; i++) if (!merged[j * W + i]) quad(j * W + i, 1);
  if (index.length === 0) return null;

  const middle = cellDirection(k, n, n / 2 - 0.5, n / 2 - 0.5);
  let mean = 0;
  for (const q of used) mean += height[q]! / used.length;
  const origin = middle.clone().scale(radius + mean);

  const { dualS, dualT } = faceAxes(k, n, radius);

  const own = used.length;
  const V = own + halfway.length;
  const attributes = Object.fromEntries(
    Object.entries(SHEET_ATTRIBUTES).map(([name, size]) => [name, new Float32Array(V * size)]),
  ) as Record<SheetAttribute, Float32Array>;
  const face = CUBE_FACES[k.face]!;
  const total = n * 2 ** k.level;
  const tan = (g: number) => Math.tan((Math.PI / 4) * ((2 * g + 1) / total - 1));
  const tu = Float64Array.from({ length: W }, (_, i) => tan(k.x * n + i - cells.border));
  const tv = Float64Array.from({ length: W }, (_, j) => tan(k.y * n + j - cells.border));
  const s0 = wrap(k.x * n * cell);
  const t0 = wrap(k.y * n * cell);
  const d = new Vec3d();
  const east = new Vec3d();
  let reach2 = 0;
  for (let v = 0; v < own; v++) {
    const q = used[v]!;
    const i = q % W;
    const j = (q - i) / W;
    d.copy(face.normal).addScaled(face.uAxis, tu[i]!).addScaled(face.vAxis, tv[j]!).normalize();
    const r = radius + height[q]!;
    const x = d.x * r - origin.x;
    const y = d.y * r - origin.y;
    const z = d.z * r - origin.z;
    attributes.position.set([x, y, z], 3 * v);
    reach2 = Math.max(reach2, x * x + y * y + z * z);

    // The slope of the water's own level, from the cells to each side: where the sheet only climbs
    // a bank with the terrain's mesh, the water on it is level.
    const side = (o: number, m: number, f: ArrayLike<number>): number =>
      far(o) || far(m) ? 0 : f[o]! - f[m]!;
    const e = i < W - 1 ? q + 1 : q;
    const w = i > 0 ? q - 1 : q;
    const u = j < W - 1 ? q + W : q;
    const s = j > 0 ? q - W : q;
    const hs = side(e, w, level) / ((i < W - 1 && i > 0 ? 2 : 1) * cell);
    const ht = side(u, s, level) / ((j < W - 1 && j > 0 ? 2 : 1) * cell);
    d.addScaled(dualS, -hs).addScaled(dualT, -ht);
    const nl = Math.sqrt(d.x * d.x + d.y * d.y + d.z * d.z);
    attributes.normal.set([d.x / nl, d.y / nl, d.z / nl], 3 * v);
    d.addScaled(dualS, hs).addScaled(dualT, ht);

    const depth = Math.max(-20, depths[q]!);
    attributes.water.set(
      [depth, cells.shore[q]!, cells.turbulence[q]!, cells.turbidity[q]!],
      4 * v,
    );
    const fe = cells.flowEast[q]!;
    const fn = cells.flowNorth[q]!;
    let fs = 0;
    let ft = 0;
    if (fe !== 0 || fn !== 0) {
      const flat = Math.hypot(d.x, d.z) || 1;
      east.set(d.z / flat, 0, -d.x / flat);
      const fx = fe * east.x - (fn * d.y * d.x) / flat;
      const fy = fn * flat;
      const fz = fe * east.z - (fn * d.y * d.z) / flat;
      fs = fx * dualS.x + fy * dualS.y + fz * dualS.z;
      ft = fx * dualT.x + fy * dualT.y + fz * dualT.z;
    }
    attributes.flow.set([fs, ft, sea[q]!, still[q]!], 4 * v);
    const ci = i - cells.border + 0.5;
    const cj = j - cells.border + 0.5;
    attributes.place.set([s0 + ci * cell, t0 + cj * cell, ci / n, cj / n], 4 * v);
    // Where the water's level is known on one side alone, from that side.
    const rise = (o: number, m: number, row: number): number => {
      const [a, b] = [bare(o) ? q : o, bare(m) ? q : m];
      return a === b ? 0 : (depths[a]! - depths[b]!) / (((a - b) / row) * cell);
    };
    const slope = bare(q) ? 0 : Math.hypot(rise(e, w, 1), rise(u, s, W));
    const run = 1 / Math.max(slope, 1 / SHEET.flattest);
    attributes.tide.set(
      [
        amplitude[q]!,
        run,
        shownShare(cells, i, j, sea[q]! + still[q]!, cell, halves?.[q] ?? 0),
        open?.[q] ?? 1,
      ],
      4 * v,
    );
    if (waves) {
      const strength = Math.max(0, over(waves.strength, ci / n, cj / n)) * (open?.[q] ?? 1);
      const [a, b, c] = rows ? [rows[3 * q]!, rows[3 * q + 1]!, rows[3 * q + 2]!] : OFFSHORE;
      attributes.waves.set([a, b, c, strength], 4 * v);
    }
  }
  /** The mean flow of the water round cell `q`: the dry cells' own is none. */
  const flowBy = (q: number): [number, number] => {
    const { flow } = attributes;
    const [i, j] = [q % W, Math.floor(q / W)];
    let [fs, ft, count] = [0, 0, 0];
    for (let b = Math.max(0, j - SHEET.spread); b <= Math.min(W - 1, j + SHEET.spread); b++)
      for (let a = Math.max(0, i - SHEET.spread); a <= Math.min(W - 1, i + SHEET.spread); a++) {
        const o = 4 * slot[b * W + a]!;
        if (o < 0 || (flow[o] === 0 && flow[o + 1] === 0)) continue;
        fs += flow[o]!;
        ft += flow[o + 1]!;
        count++;
      }
    return count > 0 ? [fs / count, ft / count] : [0, 0];
  };
  // Those between take the mean of the cells they lie between, but the mesh's own depth and height.
  halfway.forEach(({ parents, depth, height: shows }, h) => {
    const v = own + h;
    const near = parents.filter((o) => !far(o));
    for (const [name, size] of Object.entries(SHEET_ATTRIBUTES) as [SheetAttribute, number][]) {
      const from = name === 'position' || name === 'place' ? parents : near;
      for (let c = 0; c < size; c++) {
        let sum = 0;
        for (const o of from) sum += attributes[name][size * slot[o]! + c]!;
        attributes[name][size * v + c] = sum / from.length;
      }
    }
    const { position, normal, water } = attributes;
    d.set(position[3 * v]!, position[3 * v + 1]!, position[3 * v + 2]!).add(origin);
    const surface = near.reduce((a, o) => a + level[o]!, 0) / near.length;
    d.scale((radius + Math.max(surface, shows)) / d.length()).sub(origin);
    position.set([d.x, d.y, d.z], 3 * v);
    d.set(normal[3 * v]!, normal[3 * v + 1]!, normal[3 * v + 2]!).normalize();
    normal.set([d.x, d.y, d.z], 3 * v);
    water[4 * v] = depth;
    if (!(depth > 0)) return;
    water[4 * v + 1] = Math.max(0, water[4 * v + 1]!);
    attributes.flow.set(flowBy(parents[0]!), 4 * v);
  });
  return {
    key: k,
    origin,
    vertices: V,
    attributes,
    index: Uint32Array.from(index, (v) => (v < 0 ? own - v - 1 : v)),
    dualS,
    dualT,
    cell,
    reach: Math.sqrt(reach2) + 14,
  };
}

/**
 * The share of the sheet drawn over a channel: none where it is too narrow for the cells, which
 * would show it as a row of puddles. The terrain's painted water stays there.
 */
function shownShare(
  cells: WaterCells,
  i: number,
  j: number,
  standing: number,
  cell: number,
  half: number,
): number {
  if (standing >= 1) return 1;
  const { stride: W, shore } = cells;
  const r = SHEET.widthReach;
  for (let b = Math.max(0, j - r); b <= Math.min(W - 1, j + r); b++)
    for (let a = Math.max(0, i - r); a <= Math.min(W - 1, i + r); a++) {
      const v = shore[b * W + a]!;
      if (v > half) half = v;
    }
  const [lo, hi] = SHEET.resolved;
  const t = Math.min(1, Math.max(0, (half / cell - lo) / (hi - lo)));
  return Math.max(standing, t * t * (3 - 2 * t));
}
