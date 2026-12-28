/**
 * The more-forest scenes for WP-2.60 (P-038): a steppe with its groves, a mountain valley
 * below the treeline, the treeline seen from the valley and a dry river's gallery, found in a
 * world from its global maps and its level-6 bake, and laid out in the format of
 * tools/geologyStations.preview.ts's file, so the render preview draws each from walking
 * height, from 300 m and from 2 km (`VIEWS=geology`, `GEOLOGY_VIEWS=<file>`, files
 * `render-<seed>-geo-<kind>-<shot>[-low].png`).
 *
 *   npx vitest run --config vitest.tools.config.ts tools/forestMoreViews.preview.ts
 *
 * Env: SEED (1983), GRES (the app's default), OUT (tools/out/wp260; the file is
 * OUT/forest-views.json, written only when it does not exist yet, so before and after frames
 * keep their poses).
 *
 * - `steppe`: an open biome's cell (grassland, shrubland, savanna), flat and far from towns,
 *   its land open but not bare, the eye on open ground looking across the flattest heading.
 * - `valley`: a cell the mountain rule woods (D-302), the eye inside the stands it grew on
 *   the valley floor, looking along the flattest heading.
 * - `treeline`: the woods' edge in the same kind of cell, looking up the wall at the line,
 *   where the forest thins and its trees shorten.
 * - `dryriver`: a modest river through grassland or shrubland too dry for the corridor before
 *   this package (aridity at most 0.2 at the eye), the eye on its bank looking along it, the
 *   gallery woods in frame.
 *
 * The scenes are chosen from the geometry, the cell maps and — for the valley, treeline and
 * dry river's standing points — this world's bake (the woods themselves, the bake's aridity
 * mask), never from anything else the package changes, so the same poses serve the world
 * before and after: the valley and treeline points stand where the after world woods and the
 * before world provably leaves bare (the class's own base is 0.02–0.12), the steppe's eye
 * asks for open ground, which the raised world opens further, so a point open now was open
 * before. The placement here ignores towns and roads; picks keep 3 km from the graph's
 * settlements.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { directionToCubeFace } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { tileKey, tileKeyString, TILE_BORDER, TILE_STRIDE, TILE_TEXELS } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { hamletStart } from '../src/world/graph/graph';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { offsetPoint } from '../src/world/edits/frame';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { Biome } from '../src/world/biomes';
import { cellCenterDirection } from '../src/world/rivers';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

const env = process.env;
const LEVEL = 6;

it('finds the more-forest scenes and lays out their poses', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const outDir = env.OUT ?? join(import.meta.dirname, 'out', 'wp260');
  mkdirSync(outDir, { recursive: true });
  const file = join(outDir, 'forest-views.json');
  if (existsSync(file)) {
    console.log(`${file} exists: the views keep their poses`);
    return;
  }
  const seedName = env.SEED ?? '1983';
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: seedName });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const R = params.radius;
  const { world, global } = await previewWorld(
    gpu,
    params,
    COARSE_RESOLUTION,
    Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
    built.graph,
  );
  const n = global.n;
  const h = global.height;
  const lake = global.finish.drainage.lakeDepth;
  const forest = global.finish.forest;
  const treeline = global.finish.treeline;
  const biome = global.finish.biome;
  const index = new RiverIndex(global.finish.rivers, {
    height: h,
    radius: R,
    lakeDepth: lake,
    channels: global.finish.channels,
  });
  const synth = new TileSynthesizer(global.grid, {
    seed: params.seed,
    reliefScale: params.reliefScale,
    radius: R,
    biome: global.finish.biome,
    lakeDepth: lake,
    height: h,
    forest,
    treeline,
    lithology: global.finish.lithology!,
    geology: global.geology,
    province: global.finish.province!,
    basinCell: global.finish.drainage.basinCell,
    basinLevel: global.finish.drainage.basinLevel,
    index,
    settlements: tileSettlements(built.graph.settlements),
  });
  const sp = built.graph.settlements.points;
  const towns = Array.from(
    { length: hamletStart(built.graph.settlements) },
    (_, i) => new Vec3d(sp[i * 3]!, sp[i * 3 + 1]!, sp[i * 3 + 2]!),
  );
  const dist = (a: Readonly<Vec3d>, b: Readonly<Vec3d>) => Math.acos(Math.min(1, a.dot(b))) * R;
  const farFromTowns = (d: Readonly<Vec3d>) => towns.every((t) => dist(t, d) > 3000);
  const mainNorth = world.info.mainContinent[1] >= 0;

  // The level-6 bake, tile by tile as asked.
  const tiles = new Map<string, TileData>();
  const keyOf = (d: Readonly<Vec3d>): TileKey => {
    const uv = directionToCubeFace(d);
    const s = 1 << LEVEL;
    return tileKey(
      uv.face as CubeFace,
      LEVEL,
      Math.min(s - 1, Math.floor(uv.u * s)),
      Math.min(s - 1, Math.floor(uv.v * s)),
    );
  };
  const load = async (ds: Readonly<Vec3d>[]) => {
    const want = new Map<string, TileKey>();
    for (const d of ds) {
      const k = keyOf(d);
      if (!tiles.has(tileKeyString(k))) want.set(tileKeyString(k), k);
    }
    if (want.size === 0) return;
    for (const t of await synth.generate([...want.values()])) tiles.set(tileKeyString(t.key), t);
  };
  /** The nearest bake sample's index and tile, or null off the loaded bake. */
  const sampleOf = (d: Readonly<Vec3d>): [TileData, number] | null => {
    const k = keyOf(d);
    const t = tiles.get(tileKeyString(k));
    if (!t) return null;
    const uv = directionToCubeFace(d);
    const size = TILE_TEXELS << LEVEL;
    const sx = Math.round(uv.u * size - k.x * TILE_TEXELS);
    const sy = Math.round(uv.v * size - k.y * TILE_TEXELS);
    return [t, (sy + TILE_BORDER) * TILE_STRIDE + sx + TILE_BORDER];
  };
  const groundAt = (d: Readonly<Vec3d>) => {
    const s = sampleOf(d);
    return s ? s[0].height[s[1]]! : NaN;
  };
  const densityAt = (d: Readonly<Vec3d>) => {
    const s = sampleOf(d);
    return s ? (s[0].material[s[1]]! >>> 24) / 255 : NaN;
  };
  /** Aridity at the sample, the mask nibble the kernel packs in bits 17–20 (0 wet, 1 dry). */
  const aridityAt = (d: Readonly<Vec3d>) => {
    const s = sampleOf(d);
    return s ? ((s[0].material[s[1]]! >> 17) & 0xf) / 15 : NaN;
  };
  const ll = (d: Readonly<Vec3d>) => ({ lat: Math.asin(d.y), lon: Math.atan2(d.x, d.z) });
  /** Points round `c` at radii `rs` (m) on `k` headings. */
  const ring = (c: Readonly<Vec3d>, rs: number[], k = 16) =>
    rs.flatMap((r) =>
      Array.from({ length: k }, (_, i) => offsetPoint(c, (i / k) * 2 * Math.PI, r, 0, R)),
    );
  /** The bearing (rad) from `a` toward `b`, both unit directions. */
  const bearing = (a: Readonly<Vec3d>, b: Readonly<Vec3d>) => {
    const e = new Vec3d(0, 1, 0).cross(a).normalize();
    const nn = a.clone().cross(e);
    return Math.atan2(b.dot(nn), b.dot(e));
  };

  /** Global cells, scored, best first, spread at least 40 km apart and kept from towns. */
  const pick = (score: (c: number, d: Vec3d) => number, count = 10): number[] => {
    const list: { c: number; s: number }[] = [];
    for (let c = 0; c < h.length; c++) {
      if (lake[c]! > 0 || h[c]! < 20) continue;
      const d = cellCenterDirection(n, c);
      if (d.y >= 0 !== mainNorth) continue;
      const s = score(c, d);
      if (s > 0) list.push({ c, s });
    }
    list.sort((a, b) => b.s - a.s);
    const picked: number[] = [];
    for (const { c } of list) {
      const d = cellCenterDirection(n, c);
      if (picked.some((p) => dist(cellCenterDirection(n, p), d) < 40_000)) continue;
      if (!farFromTowns(d)) continue;
      picked.push(c);
      if (picked.length >= count) break;
    }
    return picked;
  };
  const nn = n * n;
  /** Mean of `f` over the cells within ±k of `c` on its face. */
  const around = (c: number, k: number, f: (g: number) => number) => {
    const face = Math.floor(c / nn);
    const j = Math.floor((c - face * nn) / n);
    const i = c - face * nn - j * n;
    let sum = 0;
    let count = 0;
    for (let dj = -k; dj <= k; dj++)
      for (let di = -k; di <= k; di++) {
        const ii = i + di;
        const jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
        sum += f(face * nn + jj * n + ii);
        count++;
      }
    return sum / Math.max(count, 1);
  };
  /** The global cell holding `d`. */
  const cellOf = (d: Readonly<Vec3d>): number => {
    const uv = directionToCubeFace(d);
    const i = Math.min(n - 1, Math.floor(uv.u * n));
    const j = Math.min(n - 1, Math.floor(uv.v * n));
    return uv.face * nn + j * n + i;
  };

  const views: unknown[] = [];
  /** One scene: the walk at `eye`, `near` 300 m back and 60 m up, `far` 2 km back and `farUp`
   * m up, each looking back at the walk's ground point along the same heading. */
  const scene = (
    kind: string,
    eye: Vec3d,
    heading: number,
    pitch: number,
    lowSun: boolean,
    farUp = 350,
  ) => {
    const g = groundAt(eye);
    const aim = (back: number, up: number) => {
      const p = offsetPoint(eye, heading, -back, 0, R).normalize();
      const pg = groundAt(p);
      const pitchBack =
        Number.isFinite(pg) && Number.isFinite(g)
          ? Math.max(-25 * DEG, Math.min(15 * DEG, Math.atan2(g - (pg + up), back)))
          : 0;
      return { ...ll(p), heading, pitch: pitchBack, ground: up };
    };
    views.push({
      seed: seedName,
      kind,
      lowSun,
      walk: { ...ll(eye), heading, pitch, height: 1.7 },
      near: aim(300, 60),
      far: aim(2000, farUp),
    });
  };

  // The steppe: an open biome's cell, flat, its land open but not bare.
  const open = (c: number) => 1 - forest[c]! / 255;
  for (const c of pick((c) => {
    const b = biome[c] as Biome;
    if (b !== Biome.TemperateGrassland && b !== Biome.Shrubland && b !== Biome.Savanna) return -1;
    if (h[c]! > 1400) return -1;
    const o = around(c, 3, open);
    if (o < 0.5 || o > 0.92) return -1;
    const mean = around(c, 2, (g) => h[g]!);
    const drop = around(c, 2, (g) => Math.abs(h[g]! - mean));
    return o - drop / 300;
  }, 12)) {
    const center = cellCenterDirection(n, c);
    const probes = [center, ...ring(center, [200, 400], 8)];
    await load([center, ...probes, ...ring(center, [600, 1500, 3000], 12)]);
    let best: { eye: Vec3d; heading: number; rise: number } | null = null;
    for (const p of probes) {
      if (!(densityAt(p) < 0.2)) continue;
      const g = groundAt(p);
      if (!Number.isFinite(g)) continue;
      // The flattest heading: the least rise over 300 m.
      let heading = 0;
      let least = Infinity;
      for (let a = 0; a < 16; a++) {
        const rise = Math.abs(groundAt(offsetPoint(p, (a / 16) * 2 * Math.PI, 300, 0, R)) - g);
        if (rise < least) {
          least = rise;
          heading = (a / 16) * 2 * Math.PI;
        }
      }
      if (!best || least < best.rise) best = { eye: p, heading, rise: least };
    }
    if (best) {
      console.log(`steppe: cell ${c}, eye ${JSON.stringify(ll(best.eye))}`);
      scene('steppe', best.eye, best.heading, 0, false);
    }
    break;
  }

  // The valley and the treeline: a cell the mountain rule fired for (D-302 — its forest byte
  // carries the substitution, 0.75 or 0.85, against the class's own 0.02–0.12), with a
  // standing spot on ground the rule woods — in such a cell, under its line — so the before
  // and after frames differ by the valley's forest, and the wall crosses the line in the
  // treeline frame.
  const fired = (c: number): number | null => {
    const b = biome[c] as Biome;
    if (b !== Biome.Alpine && b !== Biome.Tundra && b !== Biome.Moorland) return null;
    if (forest[c]! < 150) return null;
    const tl = treeline[c]!;
    return tl > 0 && h[c]! < tl ? tl : null;
  };
  /** True when the woods reach at least half the 120 m ring round `p`. */
  const standRound = async (p: Vec3d): Promise<boolean> => {
    const rs = ring(p, [120], 8);
    await load(rs);
    let wooded = 0;
    for (const q of rs) {
      const d = densityAt(q);
      if (Number.isFinite(d) && d >= 0.5) wooded++;
    }
    return wooded >= 4;
  };
  /** A wall heading from `p` on ground `g`: the ground passes the line `tl` between 300 and
   * 2600 m out, from ground that is not a cliff at the eye's feet, so the frame holds the
   * thinning woods rather than a rock face. */
  const wallHeading = (p: Vec3d, g: number, tl: number): number | null => {
    for (let a = 0; a < 24; a++) {
      const t = (a / 24) * 2 * Math.PI;
      const r200 = groundAt(offsetPoint(p, t, 200, 0, R)) - g;
      const r300 = groundAt(offsetPoint(p, t, 300, 0, R)) - g;
      const r2600 = groundAt(offsetPoint(p, t, 2600, 0, R)) - g;
      if (![r200, r300, r2600].every(Number.isFinite)) continue;
      if (r200 < 260 && r300 < tl - g - 30 && r2600 > tl - g + 40) return t;
    }
    return null;
  };
  const pickedCells = pick((c) => {
    const tl = fired(c);
    if (tl === null) return -1;
    // The highest fired ground first, among cells whose band is deep enough to read
    // (200 m under the line): a mountain valley carries the scene; a low moor plain
    // under a high line does not, whatever its headroom.
    const headroom = tl - h[c]!;
    return headroom >= 200 ? h[c]! : -1;
  }, 8);
  let valley: { eye: Vec3d; along: number; tl: number } | null = null;
  let lineScene: { eye: Vec3d; hd: number; h: number; tl: number } | null = null;
  for (const c of pickedCells) {
    if (valley && treeline) break;
    const center = cellCenterDirection(n, c);
    await load([center, ...ring(center, [8000, 15000], 8)]);
    // One pass over the cell (cells are tens of km across, so scan to the corner) for the
    // standing spots, read from this world's bake: the stand's lowest ground, the open
    // glades under the line and the woods' open edge with a wall that crosses the line.
    // The before world leaves the same points bare — the class's own base is 0.02–0.12 —
    // which is the change the pair shows.
    const east = new Vec3d(0, 1, 0).cross(center).normalize();
    const north = center.clone().cross(east);
    let stand: { p: Vec3d; h: number; tl: number } | null = null;
    const glades: { p: Vec3d; h: number; tl: number }[] = [];
    let edgeHere: { p: Vec3d; h: number; tl: number; hd: number } | null = null;
    for (let y = -13800; y <= 13800; y += 150)
      for (let x = -13800; x <= 13800; x += 150) {
        const p = center
          .clone()
          .addScaled(east, x / R)
          .addScaled(north, y / R)
          .normalize();
        const ptl = fired(cellOf(p));
        if (ptl === null) continue;
        const g = groundAt(p);
        if (!Number.isFinite(g) || g > ptl - 100) continue;
        const den = densityAt(p);
        if (!Number.isFinite(den)) continue;
        if (den >= 0.5) {
          if (!stand || g < stand.h) stand = { p, h: g, tl: ptl };
        } else {
          if (g <= ptl - 150 && glades.length < 400) glades.push({ p, h: g, tl: ptl });
          if (!edgeHere && den <= 0.35) {
            const hd = wallHeading(p, g, ptl);
            if (hd !== null) edgeHere = { p, h: g, tl: ptl, hd };
          }
        }
      }
    if (stand && !valley) {
      // The valley's eye: a glade the stand grew round, lowest first and the woods thick
      // within 120 m, so the frame holds woods round an open eye; without one, the stand's
      // lowest point itself. Then the flattest heading over 300 m from the eye.
      const order = glades.sort((a, b) => a.h - b.h).slice(0, 12);
      let eye: Vec3d | null = null;
      for (const gl of order) {
        if (await standRound(gl.p)) {
          eye = gl.p;
          break;
        }
      }
      const at = eye ?? stand.p;
      const ag = groundAt(at)!;
      let along = 0;
      let least = Infinity;
      for (let a = 0; a < 16; a++) {
        const t = (a / 16) * 2 * Math.PI;
        const rise = Math.abs(groundAt(offsetPoint(at, t, 300, 0, R)) - ag);
        if (Number.isFinite(rise) && rise < least) {
          least = rise;
          along = t;
        }
      }
      valley = { eye: at, along, tl: stand.tl };
      console.log(
        `valley: cell ${c}, floor ${JSON.stringify(ll(at))}, ${ag.toFixed(0)} m, line ${stand.tl.toFixed(0)} m`,
      );
    }
    if (edgeHere && !lineScene) {
      lineScene = { eye: edgeHere.p, hd: edgeHere.hd, h: edgeHere.h, tl: edgeHere.tl };
      console.log(
        `treeline: cell ${c}, edge ${JSON.stringify(ll(edgeHere.p))}, ${edgeHere.h.toFixed(0)} m, line ${edgeHere.tl.toFixed(0)} m`,
      );
    }
  }
  if (valley) scene('valley', valley.eye, valley.along, 0, true, 700);
  if (lineScene)
    scene(
      'treeline',
      lineScene.eye,
      lineScene.hd,
      Math.max(6 * DEG, Math.min(26 * DEG, Math.atan2(0.6 * (lineScene.tl - lineScene.h), 800))),
      true,
      700,
    );
  else if (valley) {
    // No open edge in any candidate: look up the steepest heading away from the valley's
    // own glade, the wall and its band in frame.
    const ag = groundAt(valley.eye)!;
    let up = 0;
    let steepest = -Infinity;
    for (let a = 0; a < 24; a++) {
      const t = (a / 24) * 2 * Math.PI;
      const rise = groundAt(offsetPoint(valley.eye, t, 1600, 0, R)) - ag;
      if (Number.isFinite(rise) && rise > steepest) {
        steepest = rise;
        up = t;
      }
    }
    scene(
      'treeline',
      valley.eye,
      up,
      Math.max(6 * DEG, Math.min(26 * DEG, Math.atan2(0.6 * (valley.tl - ag), 800))),
      true,
      700,
    );
  }

  // The dry river: the gallery's new ground (D-303) — a modest river through grassland or
  // shrubland too dry for the corridor before WP-2.60 (aridity at most 0.2 at the eye), the
  // eye on its bank looking along it, so the before and after frames differ by the woods.
  const segs = index.segments;
  const candidates: { eye: Vec3d; heading: number; width: number }[] = [];
  for (let s = 0; s < segs.count; s++) {
    const o = s * 12;
    const a = new Vec3d(segs.data[o]!, segs.data[o + 1]!, segs.data[o + 2]!);
    const b = new Vec3d(segs.data[o + 3]!, segs.data[o + 4]!, segs.data[o + 5]!);
    const mid = a.clone().add(b).normalize();
    const c = cellOf(mid);
    const cb = biome[c] as Biome;
    if (cb !== Biome.TemperateGrassland && cb !== Biome.Shrubland) continue;
    if (lake[c]! > 0) continue;
    const width = (segs.data[o + 6]! + segs.data[o + 7]!) / 2;
    if (width < 5 || width > 25) continue;
    if (!farFromTowns(mid)) continue;
    const tangent = b.clone().sub(a).normalize();
    const side = mid.clone().cross(tangent).normalize();
    const eye = mid
      .clone()
      .addScaled(side, (width / 2 + 8) / R)
      .normalize();
    const ahead = eye
      .clone()
      .addScaled(tangent, 400 / R)
      .normalize();
    candidates.push({ eye, heading: bearing(eye, ahead), width });
    if (candidates.length > 4000) break;
  }
  candidates.sort((x, y) => y.width - x.width);
  for (const v of candidates) {
    await load([v.eye, ...ring(v.eye, [400, 1200, 2600, 4000], 12)]);
    const g = groundAt(v.eye);
    if (!Number.isFinite(g)) continue;
    const arid = aridityAt(v.eye);
    if (!(arid <= 0.2)) continue;
    console.log(
      `dryriver: eye ${JSON.stringify(ll(v.eye))}, width ${v.width.toFixed(1)} m, aridity ${arid.toFixed(2)}`,
    );
    scene('dryriver', v.eye, v.heading, -1 * DEG, true);
    break;
  }

  synth.dispose();
  writeFileSync(file, JSON.stringify(views, null, 1));
  console.log(`wrote ${file}: ${views.length} views`);
}, 3_600_000);
