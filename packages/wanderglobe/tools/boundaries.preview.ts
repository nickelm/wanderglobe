/**
 * The fields' boundaries per seed (WP-2.64c): walls, hedges, gates, stiles and cairns round the
 * settlements of enclosed and small walled fields, counted, and the review views laid out.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/boundaries.preview.ts
 *
 * Env: SEED (1983), OUT (tools/out/wp264c), ALIGN (an alignment record with the paths, default
 * tools/out/wp26f/align-<seed>.v8), LIMIT (settlements counted, default all of the walled and hedged
 * villages), TIMING=1 (the world function's time per cell).
 *
 * Writes `boundaries-<seed>.md` (per style: the bounded cells, the length of wall or hedge, the
 * gates, stiles and cairns, and the paths' crossings without one) and `views-<seed>.json` (the
 * poses `VIEWS=berms BERM_VIEWS=…` renders; a pose with `ground` stands that high over the finest
 * bake's ground): a walled and a hedged village each from its road and from 300 m, the open-field
 * village of WP-2.64a's views from its road and from 300 m, a path meeting a boundary at a gate or a
 * stile, and a stone-faced terrace close (from WP-2.64b's Brikberg view).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { directionToCubeFace } from '../src/core/coords';
import type { CubeFaceUv } from '../src/core/coords';
import {
  TILE_BORDER,
  TILE_STRIDE,
  TILE_TEXELS,
  tileForDirection,
  tileKeyString,
} from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { TileSynthesizer } from '../src/world/gpu/tileSynth';
import { PROFILE_GROUND_LEVEL } from '../src/world/networks/fineGround';
import { RiverIndex } from '../src/world/riverIndex';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { habitabilityAt } from '../src/render/common/habitabilityTexture';
import { InfraScene } from '../src/render/world/infra/infraScene';
import { canopySeed, FIELD_CELL, SEED_FIELD, voronoi } from '../src/world/canopy';
import { globalMapSampler } from '../src/world/edits';
import { localFrame } from '../src/world/edits/frame';
import {
  BOUNDARY_STYLE_NAMES,
  BoundaryMarkKind,
  BoundaryStyle,
  FarmlandWorld,
  FieldSystem,
  cellBoundaries,
  cellKey,
} from '../src/world/farmland';
import type { BoundedCell, CellBoundaries } from '../src/world/farmland';
import { settlementKind } from '../src/world/graph/graph';
import { alignedPoint, linksByLine } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { NETWORK } from '../src/world/networks/link';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { DEFAULT_GLOBAL_RESOLUTION } from '../src/world/params';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';
import { buildWorld } from '../src/world/worldBuild';

const latLon = (d: Readonly<Vec3d>): [number, number] => [
  Math.asin(Math.max(-1, Math.min(1, d.y))) / DEG,
  Math.atan2(d.x, d.z) / DEG,
];

function headingOf(p: Readonly<Vec3d>, t: Readonly<Vec3d>): number {
  const { east, north } = localFrame(p);
  return (Math.atan2(t.dot(east), t.dot(north)) / DEG + 360) % 360;
}

/** A view's boundaries count where the world's forest density is under this. */
const OPEN_FOREST = 0.3;

interface View {
  seed: string;
  name: string;
  cam: number[];
  ground?: number;
  look: string;
}

it('counts the fields boundaries and lays out the views', { timeout: 3_600_000 }, async () => {
  const seed = Number(process.env.SEED ?? 1983);
  const out = process.env.OUT ?? join(import.meta.dirname!, 'out', 'wp264c');
  mkdirSync(out, { recursive: true });
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
  const R = DEFAULT_PLANET_PARAMS.radius;
  // Before the graph is read: loading the world moves its settlements ashore (WP-2.202).
  const gpu = await testGpu();
  if (!gpu) throw new Error('the views need a GPU (or lavapipe) for the drawn forest');
  const { world: tw, global } = await previewWorld(
    gpu,
    { ...DEFAULT_PLANET_PARAMS, seed },
    COARSE_RESOLUTION,
    DEFAULT_GLOBAL_RESOLUTION,
    built.graph,
  );
  const g = built.graph;
  const s = g.settlements;
  const maps = { ...built.world.maps, resolution: built.world.info.resolution };
  const alignFile =
    process.env.ALIGN ?? join(import.meta.dirname!, 'out', 'wp26f', `align-${seed}.v8`);
  const al = existsSync(alignFile) ? (deserialize(readFileSync(alignFile)) as Alignments) : null;
  const infra = new InfraScene(g, R, al);
  const ground = globalMapSampler(built.world.maps.height, built.world.info.resolution);
  const farm = new FarmlandWorld({
    graph: g,
    maps,
    radius: R,
    seed,
    fieldSeed: canopySeed(seed),
    paths: infra.pathSegments,
    roads: infra.segments,
    habitability: (d) => habitabilityAt(g.habitability, g.resolution, d),
  });
  farm.ground = (d) => ground(d);
  const f = farm.fields;
  const n = s.cells.length;
  const cache = new Map<string, BoundedCell | null>();
  const memo = new Map<string, CellBoundaries>();
  let cellMs = 0;
  let cellCount = 0;
  const boundariesOf = (cell: [number, number, number]): CellBoundaries => {
    const k = cellKey(cell);
    let b = memo.get(k);
    if (!b) {
      const t0 = performance.now();
      b = cellBoundaries(cell, farm, cache);
      cellMs += performance.now() - t0;
      cellCount++;
      memo.set(k, b);
    }
    return b;
  };
  /** The cells round a point within `reach` m. */
  const cellsNear = (c: Readonly<Vec3d>, reach: number): [number, number, number][] => {
    const { east, north } = localFrame(c);
    const seen = new Map<string, [number, number, number]>();
    const q = new Vec3d();
    for (let e = -reach; e <= reach; e += 48)
      for (let m = -reach; m <= reach; m += 48) {
        if (Math.hypot(e, m) > reach) continue;
        q.copy(c)
          .addScaled(east, e / R)
          .addScaled(north, m / R)
          .normalize();
        const v = voronoi(q.x * R, q.y * R, q.z * R, FIELD_CELL, farm.fieldSeed ^ SEED_FIELD);
        seen.set(cellKey(v.cell), v.cell);
      }
    return [...seen.values()];
  };
  const lengthOf = (p: Float64Array) => {
    let l = 0;
    for (let k = 3; k < p.length; k += 3)
      l += Math.hypot(p[k]! - p[k - 3]!, p[k + 1]! - p[k - 2]!, p[k + 2]! - p[k - 1]!) * R;
    return l;
  };

  // Counts per style over the walled and hedged villages (or LIMIT of them).
  const limit = Number(process.env.LIMIT ?? Infinity);
  const tally = new Map<
    number,
    {
      towns: number;
      cells: Set<string>;
      edge: number;
      beside: number;
      gates: number;
      stiles: number;
      cairns: number;
    }
  >();
  let counted = 0;
  const crossings: { dir: Vec3d; along: Vec3d; kind: number; town: string; style: number }[] = [];
  for (let i = 0; i < n && counted < limit; i++) {
    const kind = settlementKind(s.population[i]!);
    if (kind === 'hamlet') continue;
    const sys = f.system[i]!;
    const style = f.boundary[i]!;
    if (sys !== FieldSystem.Enclosed && sys !== FieldSystem.SmallWalled) continue;
    if (style !== BoundaryStyle.Wall && style !== BoundaryStyle.Hedge) continue;
    counted++;
    let t = tally.get(style);
    if (!t)
      tally.set(
        style,
        (t = { towns: 0, cells: new Set(), edge: 0, beside: 0, gates: 0, stiles: 0, cairns: 0 }),
      );
    t.towns++;
    const c = new Vec3d(s.points[i * 3]!, s.points[i * 3 + 1]!, s.points[i * 3 + 2]!);
    for (const cell of cellsNear(c, 1500)) {
      const k = cellKey(cell);
      if (t.cells.has(k)) continue;
      const b = boundariesOf(cell);
      if (b.lines.length === 0 && b.marks.length === 0) continue;
      t.cells.add(k);
      for (const l of b.lines) {
        if (l.beside) t.beside += lengthOf(l.points);
        else t.edge += lengthOf(l.points);
      }
      for (const m of b.marks) {
        if (m.kind !== BoundaryMarkKind.Cairn) crossings.push({ ...m, town: s.names[i]!, style });
        if (m.kind === BoundaryMarkKind.Gate) t.gates++;
        else if (m.kind === BoundaryMarkKind.Stile) t.stiles++;
        else t.cairns++;
      }
    }
  }
  const md: string[] = [`# Field boundaries, seed ${seed}`, ''];
  md.push(
    `Generated by \`tools/boundaries.preview.ts\` (WP-2.64c) over ${counted} walled or hedged villages, towns and cities ` +
      `(enclosed and small walled fields), their cells within 1.5 km; paths from ${al ? alignFile : 'none'}. ` +
      `The world function: ${cellCount} cells in ${cellMs.toFixed(0)} ms (${(cellMs / Math.max(1, cellCount)).toFixed(2)} ms a cell).`,
    '',
    '| style | settlements | bounded cells | edges (km) | beside paths (km) | gates | stiles | cairns |',
    '|---|---:|---:|---:|---:|---:|---:|---:|',
  );
  for (const [style, t] of tally)
    md.push(
      `| ${BOUNDARY_STYLE_NAMES[style]} | ${t.towns} | ${t.cells.size} | ${(t.edge / 1000).toFixed(1)} | ${(t.beside / 1000).toFixed(1)} | ${t.gates} | ${t.stiles} | ${t.cairns} |`,
    );
  writeFileSync(join(out, `boundaries-${seed}.md`), md.join('\n') + '\n');
  console.log(md.join('\n'));
  if (!al) return;

  // Road points of a settlement's aligned roads 250 to 450 m out.
  const roads = linksByLine(al, NETWORK.Road);
  const roadPoints = (i: number) => {
    const c = new Vec3d(s.points[i * 3]!, s.points[i * 3 + 1]!, s.points[i * 3 + 2]!);
    const got: { at: Vec3d; design: number }[] = [];
    for (const link of roads.values()) {
      const o = al.offsets[link]!;
      const e = al.offsets[link + 1]!;
      const a = alignedPoint(al, link, o);
      const b = alignedPoint(al, link, e - 1);
      if (Math.min(a.distanceTo(c), b.distanceTo(c)) * R > 1500) continue;
      for (let k = o + 1; k + 1 < e; k += 3) {
        const at = alignedPoint(al, link, k);
        const d = at.distanceTo(c) * R;
        if (d < 250 || d > 450) continue;
        // On land: no causeway or ford, the ground a few meters over the sea.
        if (al.design[k]! < 3 || ground(at) < 3) continue;
        got.push({ at, design: al.design[k]! });
      }
    }
    return got;
  };
  const pose = (from: Vec3d, alt: number, target: Vec3d, targetAlt: number, fov = 60) => {
    const look = target.clone().sub(from);
    look.addScaled(from, -look.dot(from)).normalize();
    const dist = from.distanceTo(target) * R;
    const pitch = Math.atan2(targetAlt - alt, dist) / DEG;
    const [la, lo] = latLon(from);
    return [
      +la.toFixed(6),
      +lo.toFixed(6),
      +alt.toFixed(1),
      +headingOf(from, look).toFixed(1),
      +pitch.toFixed(1),
      fov,
    ];
  };
  const views: View[] = [];
  // Open country: the forest density of the level-6 data tiles (the render preview's cached
  // world, synthesized on the GPU as the terraces' plan reads them) under the layer's wood test;
  // the walls stop where the trees stand.
  const synth = new TileSynthesizer(global.grid, {
    seed,
    reliefScale: DEFAULT_PLANET_PARAMS.reliefScale,
    radius: R,
    biome: global.finish.biome,
    lakeDepth: global.finish.drainage.lakeDepth,
    height: global.height,
    forest: global.finish.forest,
    treeline: global.finish.treeline,
    windEast: tw.maps.windEast,
    windNorth: tw.maps.windNorth,
    valleyFloor: global.finish.display.valleyFloor,
    lithology: global.finish.lithology,
    geology: global.geology,
    province: global.finish.province,
    basinCell: global.finish.drainage.basinCell,
    basinLevel: global.finish.drainage.basinLevel,
    index: new RiverIndex(global.finish.rivers, {
      height: global.height,
      radius: R,
      lakeDepth: global.finish.drainage.lakeDepth,
      channels: global.finish.channels,
    }),
  });
  const forestTiles = new Map<string, Uint32Array>();
  const tileOf = (p: Readonly<Vec3d>) => tileForDirection(p, PROFILE_GROUND_LEVEL);
  /** Synthesizes the data tiles under these directions, once each. */
  const ensure = async (dirs: readonly Readonly<Vec3d>[]) => {
    const keys = new Map<string, TileKey>();
    for (const d of dirs) {
      const t = tileOf(d);
      const k = tileKeyString(t);
      if (!forestTiles.has(k)) keys.set(k, t);
    }
    const list = [...keys.values()];
    for (let a = 0; a < list.length; a += 16) {
      const got = await synth.generate(list.slice(a, a + 16));
      got.forEach((t, b) => forestTiles.set(tileKeyString(list[a + b]!), t.material));
    }
  };
  const uvOpen: CubeFaceUv = { face: 0, u: 0, v: 0 };
  const size = TILE_TEXELS << PROFILE_GROUND_LEVEL;
  const open = (p: Readonly<Vec3d>) => {
    const t = tileOf(p);
    const m = forestTiles.get(tileKeyString(t));
    if (!m) return false;
    directionToCubeFace(p, uvOpen);
    const x = Math.min(
      TILE_STRIDE - 1,
      Math.max(0, Math.round(uvOpen.u * size - t.x * TILE_TEXELS) + TILE_BORDER),
    );
    const y = Math.min(
      TILE_STRIDE - 1,
      Math.max(0, Math.round(uvOpen.v * size - t.y * TILE_TEXELS) + TILE_BORDER),
    );
    return (m[y * TILE_STRIDE + x]! >>> 24) / 255 < OPEN_FOREST;
  };
  // The tiles under the candidate villages and under the gates and stiles.
  await ensure([
    ...crossings.map((c) => c.dir),
    ...[...Array(n).keys()]
      .filter(
        (i) =>
          settlementKind(s.population[i]!) === 'village' &&
          (f.system[i] === FieldSystem.Enclosed || f.system[i] === FieldSystem.SmallWalled) &&
          (f.boundary[i] === BoundaryStyle.Wall || f.boundary[i] === BoundaryStyle.Hedge),
      )
      .map((i) => new Vec3d(s.points[i * 3]!, s.points[i * 3 + 1]!, s.points[i * 3 + 2]!)),
  ]);
  const tag = String(seed);
  /** The boundary points within `reach` m of `at` (unit directions), and the marks. */
  const near = (at: Vec3d, reach: number) => {
    const pts: Vec3d[] = [];
    const marks: { dir: Vec3d; along: Vec3d; kind: number }[] = [];
    for (const cell of cellsNear(at, reach + 200)) {
      const b = boundariesOf(cell);
      for (const l of b.lines)
        for (let k = 0; k < l.points.length; k += 3) {
          const p = new Vec3d(l.points[k]!, l.points[k + 1]!, l.points[k + 2]!);
          if (p.distanceTo(at) * R < reach) pts.push(p);
        }
      for (const m of b.marks) if (m.dir.distanceTo(at) * R < reach) marks.push(m);
    }
    return { pts, marks };
  };
  for (const style of [BoundaryStyle.Wall, BoundaryStyle.Hedge]) {
    let best: { i: number; at: Vec3d; design: number; score: number } | null = null;
    let tried = 0;
    for (let i = 0; i < n && tried < 60; i++) {
      if (settlementKind(s.population[i]!) !== 'village') continue;
      const sys = f.system[i]!;
      if (sys !== FieldSystem.Enclosed && sys !== FieldSystem.SmallWalled) continue;
      if (f.boundary[i] !== style) continue;
      const pts = roadPoints(i);
      if (pts.length === 0) continue;
      tried++;
      for (const r of pts.filter((_, k) => k % 5 === 0)) {
        const found = near(r.at, 250).pts;
        // Over land toward the boundaries' middle: a view of the fields, not of the sea.
        const m0 = new Vec3d();
        for (const p of found) m0.add(p);
        if (found.length === 0) continue;
        m0.normalize();
        let wet = false;
        for (let q = 1; q <= 8 && !wet; q++)
          wet =
            ground(
              r.at
                .clone()
                .scale(1 - q / 8)
                .addScaled(m0, q / 8)
                .normalize(),
            ) < 2;
        if (wet) continue;
        const score = found.filter(open).length;
        if (!best || score > best.score) best = { i, ...r, score };
      }
    }
    if (!best || best.score === 0) continue;
    const { i, at, design } = best;
    const { pts, marks } = near(at, 250);
    const mid = new Vec3d();
    for (const p of pts.filter(open)) mid.add(p);
    mid.normalize();
    const g0 = Math.max(0, ground(mid));
    const name = s.names[i]!;
    const kind = BOUNDARY_STYLE_NAMES[style]!;
    console.log(
      `${kind} village ${i} ${name}: ${pts.length} boundary points within 250 m of its road, ${marks.length} marks`,
    );
    // From the road toward the open boundaries nearest it (within 150 m), so they fill the frame.
    const close = near(at, 150).pts.filter(open);
    const aim = new Vec3d();
    for (const p of close) aim.add(p);
    if (close.length === 0) aim.copy(mid);
    aim.normalize();
    views.push({
      seed: tag,
      name: `bound-${kind}-road`,
      cam: [...pose(at, design + 1.8, aim, g0, 60).slice(0, 4), -4, 60],
      ground: 1.8,
      look: `${name}'s ${kind}s from its road at a low sun`,
    });
    // From 300 m out over land: of twelve bearings round the boundaries' middle, the one whose
    // ground stands highest above the sea (never over water), 120 m over the drawn ground.
    const { east: e0, north: n0 } = localFrame(mid);
    let from300 = mid;
    let high = 0;
    let score300 = -Infinity;
    for (let b = 0; b < 12; b++) {
      const a = (b / 12) * 2 * Math.PI;
      const p = mid
        .clone()
        .addScaled(n0, (Math.cos(a) * 300) / R)
        .addScaled(e0, (Math.sin(a) * 300) / R)
        .normalize();
      let h = ground(p);
      for (let q = 1; q < 6; q++)
        h = Math.min(
          h,
          ground(
            p
              .clone()
              .scale(1 - q / 6)
              .addScaled(mid, q / 6)
              .normalize(),
          ) + 50,
        );
      if (h > score300) {
        score300 = h;
        high = ground(p);
        from300 = p;
      }
    }
    views.push({
      seed: tag,
      name: `bound-${kind}-300`,
      cam: pose(from300, Math.max(0, high) + 120, mid, g0, 60),
      ground: 120,
      look: `${name}'s ${kind}s from 300 m at a low sun`,
    });
  }
  // A path meeting a boundary: the first gate and the first stile counted, from 12 m along the path.
  // The first three in open country (each round another settlement), so a tree on the spot can be
  // passed over; `-close` is the first.
  const closeView = (m: (typeof crossings)[number], name: string) => {
    const across = m.along.clone().cross(m.dir).normalize();
    // On the path itself, 12 m out: the walls beside it stand a meter or two either side.
    const eye = m.dir
      .clone()
      .addScaled(across, 12 / R)
      .normalize();
    const word = m.kind === BoundaryMarkKind.Gate ? 'gate' : 'stile';
    views.push({
      seed: tag,
      name,
      cam: pose(eye, 1.7, m.dir, 0.9, 60),
      ground: 1.7,
      look: `a footpath meeting ${m.town}'s ${BOUNDARY_STYLE_NAMES[m.style]} at a ${word}, from 12 m`,
    });
  };
  // A hedge's gate in open country.
  const hedgeGate =
    crossings.find(
      (c) => c.kind === BoundaryMarkKind.Gate && c.style === BoundaryStyle.Hedge && open(c.dir),
    ) ?? crossings.find((c) => c.kind === BoundaryMarkKind.Gate && c.style === BoundaryStyle.Hedge);
  if (hedgeGate) closeView(hedgeGate, 'bound-hedge-gate');
  for (const want of [BoundaryMarkKind.Gate, BoundaryMarkKind.Stile]) {
    const towns = new Set<string>();
    const picks = crossings.filter((c) => {
      if (c.kind !== want || c.style !== BoundaryStyle.Wall || !open(c.dir) || towns.has(c.town))
        return false;
      towns.add(c.town);
      return true;
    });
    const word = want === BoundaryMarkKind.Gate ? 'gate' : 'stile';
    picks
      .slice(0, 3)
      .forEach((m, n) => closeView(m, `bound-${word}-close${n ? '-' + 'abc'[n] : ''}`));
  }
  // The open-field village and the stone terraces from the earlier packages' views.
  const old = (file: string) =>
    existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as View[]) : [];
  for (const v of old(join(import.meta.dirname!, 'out', 'wp264a', `views-${seed}.json`))) {
    if (v.name === 'openfield-road' || v.name === 'openfield-300')
      views.push({ ...v, name: v.name.replace('openfield', 'bound-open') });
  }
  for (const v of old(join(import.meta.dirname!, 'out', 'wp264b', `views-${seed}.json`))) {
    if (v.name !== 'terraces-stone-road') continue;
    // Closer: 160 m on along the view, 25 m over the ground, looking down onto the flights.
    const [la, lo, , hd] = v.cam as [number, number, number, number];
    const d = new Vec3d(
      Math.cos(la * DEG) * Math.sin(lo * DEG),
      Math.sin(la * DEG),
      Math.cos(la * DEG) * Math.cos(lo * DEG),
    );
    const { east, north } = localFrame(d);
    const fwd = north
      .clone()
      .scale(Math.cos(hd * DEG))
      .addScaled(east, Math.sin(hd * DEG));
    const at = d
      .clone()
      .addScaled(fwd, 160 / R)
      .normalize();
    const [a2, o2] = latLon(at);
    views.push({
      seed: tag,
      name: 'bound-terrace-close',
      cam: [+a2.toFixed(6), +o2.toFixed(6), 0, hd, -16, 60],
      ground: 25,
      look: "Brikberg's stone-faced terraces close, from 25 m over the ground",
    });
  }
  writeFileSync(join(out, `views-${seed}.json`), JSON.stringify(views, null, 1) + '\n');
  for (const v of views) console.log(`${v.name}: CAM=${v.cam.join(',')}  ${v.look}`);
});
