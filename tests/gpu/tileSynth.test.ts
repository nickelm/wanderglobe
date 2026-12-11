import { describe, expect, it } from 'vitest';
import { neighbors8 } from '../../src/world/drainage';
import { cubeFaceUvToDirection, projectToCubeFace } from '../../src/core/coords';
import type { CubeFace } from '../../src/core/coords';
import {
  neighborTile,
  tileForDirection,
  tileKey,
  tileSampleDirection,
  tileSampleIndex,
  TILE_BORDER,
  TILE_STRIDE,
  TILE_TEXELS,
} from '../../src/core/tiles';
import type { TileKey } from '../../src/core/tiles';
import { Vec3d } from '../../src/core/vec3d';
import { finishWorld } from '../../src/world/finishWorld';
import { buildGlobalWorld } from '../../src/world/globalPipeline';
import { LayeredRock } from '../../src/world/geology/layeredRock';
import { LandformKind, LandformStamps } from '../../src/world/graph/landforms';
import {
  decodeStrata,
  HILL_COUNTRY_GENERATOR_11,
  LANDFORM_STAMPS_GENERATOR_21,
  MAX_BAKED_LEVEL,
  MICRO_RELIEF_GENERATOR_20,
  NO_LAKE,
  TILE_SYNTH_TUNING,
  TileSynthesizer,
} from '../../src/world/gpu/tileSynth';
import { Province } from '../../src/world/provinces';
import { DEFAULT_PLANET_PARAMS } from '../../src/world/params';
import { generateWorld } from '../../src/world/pipeline';
import { RIVER_SEGMENT_FIELDS, RiverIndex } from '../../src/world/riverIndex';
import { testGpu } from './device';
import { measureCrests } from './crestMeasures';

const gpu = await testGpu();

describe.skipIf(!gpu)('tile synthesis (GPU)', async () => {
  const params = { ...DEFAULT_PLANET_PARAMS, erosionStrength: 0.3 };
  const world = generateWorld(params, { resolution: 64 });
  const g = gpu
    ? await buildGlobalWorld(gpu, params, world, {
        n: 256,
        finish: async (input) => finishWorld(input),
      })
    : null;
  const index = g
    ? new RiverIndex(g.finish.rivers, {
        height: g.height,
        radius: params.radius,
        lakeDepth: g.finish.drainage.lakeDepth,
      })
    : null;
  const synthOptions = g
    ? {
        seed: params.seed,
        reliefScale: params.reliefScale,
        radius: params.radius,
        biome: g.finish.biome,
        lakeDepth: g.finish.drainage.lakeDepth,
        height: g.height,
        forest: g.finish.forest,
        treeline: g.finish.treeline,
        // As the app builds it: rock and closed basins.
        lithology: g.finish.lithology,
        geology: g.geology,
        province: g.finish.province,
        basinCell: g.finish.drainage.basinCell,
        basinLevel: g.finish.drainage.basinLevel,
        index: index!,
      }
    : null;
  const synth = g ? new TileSynthesizer(g.grid, synthOptions!) : null;
  // A tile on the main continent.
  const main = new Vec3d(...world.info.mainContinent);

  it('adds octaves with level, none at the global grid resolution', () => {
    expect(synth!.octavesAt(0)).toBe(0);
    expect(synth!.octavesAt(5)).toBeGreaterThan(synth!.octavesAt(3));
    expect(synth!.octavesAt(7)).toBeGreaterThanOrEqual(synth!.octavesAt(6));
  });

  it('is deterministic and independent of batch order', async () => {
    const a = tileForDirection(main, 6);
    const b = neighborTile(a, 1, 0);
    const [a1] = await synth!.generate([a]);
    const [b2, a2] = await synth!.generate([b, a]);
    expect(gpu!.errors).toEqual([]);
    // On a mismatch, report how many samples differ and where, not just "false".
    const diff = (x: ArrayLike<number>, y: ArrayLike<number>) => {
      let count = 0;
      let first = -1;
      let worst = 0;
      for (let i = 0; i < x.length; i++) {
        if (!Object.is(x[i], y[i])) {
          count++;
          if (first < 0) first = i;
          worst = Math.max(worst, Math.abs(x[i]! - y[i]!));
        }
      }
      return count === 0 ? 'identical' : `${count} differ, first at ${first}, worst ${worst}`;
    };
    expect(diff(a1!.height, a2!.height)).toBe('identical');
    expect(diff(a1!.material, a2!.material)).toBe('identical');
    // Shared samples (the edge column and the borders around it) agree bit for bit.
    for (let sy = -TILE_BORDER; sy <= TILE_TEXELS + TILE_BORDER; sy++) {
      for (let s = -TILE_BORDER; s <= TILE_BORDER; s++) {
        expect(a1!.height[tileSampleIndex(TILE_TEXELS + s, sy)]).toBe(
          b2!.height[tileSampleIndex(s, sy)],
        );
      }
    }
    expect(a1!.maxHeight).toBeGreaterThan(a1!.minHeight);
  });

  it('agrees bit for bit across a cube-face seam', async () => {
    // Tiles straddling the +u edge of face 4 at level 5, at several rows. Both faces
    // compute an edge sample's direction exactly alike (tileSampleDir), so the two
    // tiles' edge heights are identical, as on an edge inside a face.
    let worst = 0;
    for (const y of [3, 11, 20, 28]) {
      const a: TileKey = tileKey(4, 5, 31, y);
      const b = neighborTile(a, 1, 0);
      expect(b.face).not.toBe(4);
      const [ta, tb] = await synth!.generate([a, b]);
      const d = new Vec3d();
      for (let sy = 0; sy <= TILE_TEXELS; sy += 4) {
        tileSampleDirection(a, TILE_TEXELS, sy, d);
        const uv = projectToCubeFace(d, b.face);
        const scale = TILE_TEXELS * (1 << b.level);
        const sx = Math.round(uv.u * scale - b.x * TILE_TEXELS);
        const sy2 = Math.round(uv.v * scale - b.y * TILE_TEXELS);
        if (sy2 < 0 || sy2 > TILE_TEXELS) continue; // the edge runs into another tile of b's face
        const ha = ta!.height[tileSampleIndex(TILE_TEXELS, sy)]!;
        const hb = tb!.height[tileSampleIndex(sx, sy2)]!;
        worst = Math.max(worst, Math.abs(ha - hb));
      }
    }
    expect(worst).toBe(0);
  });

  it('reshapes layered rock by lowering it only, and hands on the stratigraphic coordinate (WP-2.71)', async () => {
    // Land tiles of level 6 over the default world, with the layered rock's remap and without
    // the geology (no remap, no strata, no buttes).
    const n = g!.n;
    const dirOf = (c: number) =>
      cubeFaceUvToDirection(
        Math.floor(c / (n * n)) as CubeFace,
        ((c % n) + 0.5) / n,
        ((Math.floor(c / n) % n) + 0.5) / n,
      );
    const keys: TileKey[] = [];
    for (let c = 0; c < g!.height.length && keys.length < 16; c += 1499) {
      if (g!.height[c]! > 60) keys.push(tileForDirection(dirOf(c), MAX_BAKED_LEVEL));
    }
    const bare = new TileSynthesizer(g!.grid, { ...synthOptions!, geology: undefined });
    const [on, off] = [await synth!.generate(keys), await bare.generate(keys)];
    expect(gpu!.errors).toEqual([]);
    const rocks = new LayeredRock(world.info.geology!);
    const p = new Vec3d();
    let raised = 0;
    let lowered = 0;
    let deepest = 0;
    let land = 0;
    let columns = 0;
    let agree = 0;
    for (let t = 0; t < keys.length; t++)
      for (let y = 0; y <= TILE_TEXELS; y += 2)
        for (let x = 0; x <= TILE_TEXELS; x += 2) {
          const i = tileSampleIndex(x, y);
          const dh = on[t]!.height[i]! - off[t]!.height[i]!;
          // Lakes and marshes raise ground left below their level back to it: a meter or so.
          if (dh > 1.5) raised++;
          if (dh < -1) lowered++;
          deepest = Math.min(deepest, dh);
          if (off[t]!.height[i]! <= 0) continue;
          land++;
          const { domain } = decodeStrata(on[t]!.strata![i]!);
          if (domain < 0) continue;
          columns++;
          tileSampleDirection(keys[t]!, x, y, p);
          const col = world.info.geology!.domainColumn;
          if (col[rocks.domainAt(p)] === col[domain]) agree++;
        }
    // On the default world (2026-12-10): no sample raised by more than 1.5 m; the remap lowers
    // a share of the samples, by up to a few hundred meters on a scarp's foot.
    expect(raised).toBe(0);
    expect(lowered).toBeGreaterThan(0);
    expect(deepest).toBeLessThan(-20);
    // The coordinate names the rock function's domain on land, and its column but at domains' edges.
    expect(columns).toBeGreaterThan(0.9 * land);
    expect(agree).toBeGreaterThan(0.97 * columns);
    bare.dispose();
  });

  it('cuts channels along rivers', async () => {
    const rivers = g!.finish.rivers;
    // A tile at level 6 under the middle of the longest river.
    let best = 0;
    let len = 0;
    for (let k = 0; k < rivers.count; k++) {
      const n = rivers.offsets[k + 1]! - rivers.offsets[k]!;
      if (n > len) {
        len = n;
        best = k;
      }
    }
    const p = rivers.offsets[best]! + Math.floor(len / 2);
    const dir = new Vec3d(
      rivers.points[p * 3]!,
      rivers.points[p * 3 + 1]!,
      rivers.points[p * 3 + 2]!,
    );
    const [t] = await synth!.generate([tileForDirection(dir, 6)]);
    let inRiver = 0;
    let riverSum = 0;
    let landSum = 0;
    let land = 0;
    for (let i = 0; i < t!.height.length; i++) {
      const cover = (t!.material[i]! >> 8) & 0xff;
      if (t!.height[i]! <= 0) continue;
      land++;
      landSum += t!.height[i]!;
      if (cover > 128) {
        inRiver++;
        riverSum += t!.height[i]!;
      }
    }
    expect(inRiver).toBeGreaterThan(0);
    expect(riverSum / inRiver).toBeLessThan(landSum / land);
  });

  it('lets river beds fall downstream without humps', async () => {
    // The longest river's channel, walked every 40 m along the index's segments.
    const rivers = g!.finish.rivers;
    let best = 0;
    for (let k = 0; k < rivers.count; k++) {
      const n = rivers.offsets[k + 1]! - rivers.offsets[k]!;
      if (n > rivers.offsets[best + 1]! - rivers.offsets[best]!) best = k;
    }
    const F = RIVER_SEGMENT_FIELDS;
    const seg = index!.segments.data;
    const o0 = rivers.offsets[best]! * 3;
    let s0 = 0;
    while (
      Math.hypot(
        seg[s0 * F]! - rivers.points[o0]!,
        seg[s0 * F + 1]! - rivers.points[o0 + 1]!,
        seg[s0 * F + 2]! - rivers.points[o0 + 2]!,
      ) > 1e-12
    )
      s0++;
    const R = params.radius;
    const pts: Vec3d[] = [];
    for (let s = s0; s < index!.segments.count && pts.length < 400; s++) {
      if (s > s0) {
        const gap = Math.hypot(
          seg[(s - 1) * F + 3]! - seg[s * F]!,
          seg[(s - 1) * F + 4]! - seg[s * F + 1]!,
          seg[(s - 1) * F + 5]! - seg[s * F + 2]!,
        );
        if (gap > 1e-12) break;
      }
      const a = new Vec3d(seg[s * F]!, seg[s * F + 1]!, seg[s * F + 2]!);
      const b = new Vec3d(seg[s * F + 3]!, seg[s * F + 4]!, seg[s * F + 5]!);
      const steps = Math.max(1, Math.ceil((Math.acos(Math.min(1, a.dot(b))) * R) / 40));
      for (let i = 0; i < steps; i++) {
        const f = i / steps;
        pts.push(
          new Vec3d(
            a.x + (b.x - a.x) * f,
            a.y + (b.y - a.y) * f,
            a.z + (b.z - a.z) * f,
          ).normalize(),
        );
      }
    }
    expect(pts.length).toBeGreaterThan(20);
    const level = 6;
    const keys = new Map<string, TileKey>();
    for (const d of pts) {
      const k = tileForDirection(d, level);
      keys.set(`${k.face}/${k.x}/${k.y}`, k);
    }
    const tiles = new Map<string, Awaited<ReturnType<TileSynthesizer['generate']>>[number]>();
    for (const t of await synth!.generate([...keys.values()]))
      tiles.set(`${t.key.face}/${t.key.x}/${t.key.y}`, t);
    let low = Infinity;
    let worst = 0;
    for (const d of pts) {
      const k = tileForDirection(d, level);
      const t = tiles.get(`${k.face}/${k.x}/${k.y}`)!;
      const uv = projectToCubeFace(d, k.face);
      const size = TILE_TEXELS * (1 << level);
      const fx = uv.u * size - k.x * TILE_TEXELS + TILE_BORDER;
      const fy = uv.v * size - k.y * TILE_TEXELS + TILE_BORDER;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const tx = fx - x0;
      const ty = fy - y0;
      // The water's floor: the bed, or a lake's level where the river crosses a lake.
      const at = (x: number, y: number) =>
        Math.max(t.height[y * TILE_STRIDE + x]!, t.lake[y * TILE_STRIDE + x]!);
      const h =
        (at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) +
        (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty;
      low = Math.min(low, h);
      worst = Math.max(worst, h - low);
    }
    // Bilinear sampling of a channel narrower than the samples leaves a meter or two.
    expect(worst).toBeLessThan(4);
  });

  it('floods lakes to their level with a shoreline from the fine terrain', async () => {
    // The deepest lake cell of the global grid on a shore (a dry cell beside it), so
    // the tile holds both water and a margin: closed basins' salt lakes can be wider
    // than a tile.
    const n = g!.n;
    const depth = g!.finish.drainage.lakeDepth;
    const nb = new Int32Array(8);
    const shore = (c: number) => {
      neighbors8(n, c, nb);
      for (const m of nb) if (m >= 0 && depth[m]! <= 0 && g!.height[m]! > 0) return true;
      return false;
    };
    let best = -1;
    for (let c = 0; c < depth.length; c++)
      if (depth[c]! > (best < 0 ? 0 : depth[best]!) && shore(c)) best = c;
    expect(best).toBeGreaterThanOrEqual(0);
    const dir = cubeFaceUvToDirection(
      Math.floor(best / (n * n)) as CubeFace,
      ((best % n) + 0.5) / n,
      ((Math.floor(best / n) % n) + 0.5) / n,
    );
    const [tile] = await synth!.generate([tileForDirection(dir, 6)]);
    let wet = 0;
    let dryNear = 0;
    // The lake's level is the most common one among the wet samples: a kettle pond (WP-2.63)
    // may stand in the same tile at a level of its own.
    const levels = new Map<number, number>();
    for (let i = 0; i < tile!.lake.length; i++) {
      const l = tile!.lake[i]!;
      if (l <= NO_LAKE / 2) continue;
      if (l > tile!.height[i]!) {
        wet++;
        levels.set(l, (levels.get(l) ?? 0) + 1);
      } else dryNear++;
    }
    let level = NO_LAKE;
    let most = 0;
    for (const [l, count] of levels)
      if (count > most) {
        most = count;
        level = l;
      }
    // Water where the terrain lies below the level, and a dry margin with the level
    // defined, so the shoreline is a zero crossing.
    expect(wet).toBeGreaterThan(10);
    expect(dryNear).toBeGreaterThan(0);
    // The global table stores levels as half floats (about 1 m at these heights).
    expect(Math.abs(level - (g!.height[best]! + depth[best]!))).toBeLessThan(1);
  });

  it('grows forest on land below the treeline, none at sea', async () => {
    // A densely forested global cell (forest biome) and its tile.
    const n = g!.n;
    const forestMap = g!.finish.forest;
    let cell = -1;
    for (let c = 0; c < forestMap.length && cell < 0; c++) {
      if (forestMap[c]! > 200 && g!.height[c]! > 20 && g!.finish.drainage.lakeDepth[c] === 0) {
        cell = c;
      }
    }
    expect(cell).toBeGreaterThanOrEqual(0);
    const dir = cubeFaceUvToDirection(
      Math.floor(cell / (n * n)) as CubeFace,
      ((cell % n) + 0.5) / n,
      ((Math.floor(cell / n) % n) + 0.5) / n,
    );
    const [tile] = await synth!.generate([tileForDirection(dir, 4)]);
    let forested = 0;
    let land = 0;
    for (let i = 0; i < tile!.material.length; i++) {
      const forest = tile!.material[i]! >>> 24;
      if (tile!.height[i]! <= 0) expect(forest).toBe(0);
      else land++;
      if (forest > 0) forested++;
    }
    expect(land).toBeGreaterThan(0);
    expect(forested).toBeGreaterThan(100);
  });

  it('keeps lowland forest where it was before the tree line took its shape', async () => {
    // WP-2.80's shaped tree line (exposure, noise, rag, a wider band) belongs on a mountain's
    // flanks; on low ground near a cold climate's line it moved the forest's edge by kilometers
    // (the follow-up of 2026-12-08). Tiles whose ground is all low (uplift well under
    // TREE_LINE.uplift) are the same bit for bit with and without the shape.
    const n = g!.n;
    const options = { ...synthOptions!, valleyFloor: g!.finish.display.valleyFloor };
    const shaped = new TileSynthesizer(g!.grid, options);
    const contour = new TileSynthesizer(g!.grid, { ...options, tuning: { treelineShape: 0 } });
    const level = 6;
    const per = n >> level; // global cells across a tile
    const keys: TileKey[] = [];
    const mountains: TileKey[] = [];
    for (let face = 0; face < 6 && (keys.length < 12 || mountains.length < 4); face++) {
      for (let y = 0; y < 1 << level; y++) {
        for (let x = 0; x < 1 << level; x++) {
          // The tile's cells and a margin of two: their uplift, and land near the tree line.
          let upMax = 0;
          let upMin = Infinity;
          let near = 0;
          for (let j = y * per - 2; j < (y + 1) * per + 2; j++) {
            for (let i = x * per - 2; i < (x + 1) * per + 2; i++) {
              if (i < 0 || j < 0 || i >= n || j >= n) continue;
              const c = (face * n + j) * n + i;
              upMax = Math.max(upMax, g!.uplift[c]!);
              upMin = Math.min(upMin, g!.uplift[c]!);
              const h = g!.height[c]!;
              if (
                h > 0 &&
                g!.finish.forest[c]! > 100 &&
                Math.abs(h - g!.finish.treeline[c]!) < 150
              ) {
                near++;
              }
            }
          }
          if (near < 2) continue;
          const k = tileKey(face as CubeFace, level, x, y);
          if (upMax < 350 && keys.length < 12) keys.push(k);
          if (upMin > 1200 && mountains.length < 4) mountains.push(k);
        }
      }
    }
    expect(keys.length).toBeGreaterThan(0);
    const a = await shaped.generate(keys);
    const b = await contour.generate(keys);
    expect(gpu!.errors).toEqual([]);
    let edge = 0;
    for (let t = 0; t < keys.length; t++) {
      for (let s = 0; s < a[t]!.material.length; s++) {
        const f = b[t]!.material[s]! >>> 24;
        if (f > 0 && f < 150 && a[t]!.height[s]! > 0) edge++;
      }
      expect(Array.from(a[t]!.material)).toEqual(Array.from(b[t]!.material));
    }
    // The tiles hold forest thinning toward its line: the comparison is not vacuous.
    expect(edge).toBeGreaterThan(100);
    // On a range's flanks the line keeps its shape.
    expect(mountains.length).toBeGreaterThan(0);
    {
      const ma = await shaped.generate(mountains);
      const mb = await contour.generate(mountains);
      let changed = 0;
      for (let t = 0; t < mountains.length; t++) {
        for (let s = 0; s < ma[t]!.material.length; s++) {
          if (ma[t]!.material[s]! >>> 24 !== mb[t]!.material[s]! >>> 24) changed++;
        }
      }
      expect(changed).toBeGreaterThan(0);
    }
    shaped.dispose();
    contour.dispose();
  });

  it('shapes a tepui and a caldera with its crater lake', async () => {
    const tepuiAt = main.clone();
    const calderaAt = new Vec3d(main.x + 0.05, main.y, main.z).normalize();
    const shaped = new TileSynthesizer(g!.grid, {
      seed: params.seed,
      reliefScale: params.reliefScale,
      radius: params.radius,
      biome: g!.finish.biome,
      lakeDepth: g!.finish.drainage.lakeDepth,
      height: g!.height,
      forest: g!.finish.forest,
      treeline: g!.finish.treeline,
      index: index!,
      wonders: [
        { dir: [tepuiAt.x, tepuiAt.y, tepuiAt.z], kind: 0, base: 400 },
        { dir: [calderaAt.x, calderaAt.y, calderaAt.z], kind: 6, base: 400 },
      ],
    });
    const [t, c] = await shaped.generate([
      tileForDirection(tepuiAt, MAX_BAKED_LEVEL),
      tileForDirection(calderaAt, MAX_BAKED_LEVEL),
    ]);
    expect(gpu!.errors).toEqual([]);
    expect(t!.maxHeight).toBeGreaterThan(400 + 850);
    // The caldera's bowl holds water at its lake level.
    let wet = 0;
    for (let i = 0; i < c!.lake.length; i++) {
      if (c!.lake[i]! > NO_LAKE * 0.5 && c!.height[i]! < c!.lake[i]!) wet++;
    }
    expect(wet).toBeGreaterThan(100);
    expect(c!.maxHeight).toBeGreaterThan(400 + 300);
  });

  it('rounds the crests of high mountains: no sawtooth, no summit of one sample (WP-2.40)', async () => {
    // The highest dry cell's level-6 tile, the finest bake, as drawn at the finer levels too.
    const n = g!.n;
    let best = 0;
    for (let c = 0; c < g!.height.length; c++)
      if (g!.height[c]! > g!.height[best]! && g!.finish.drainage.lakeDepth[c]! <= 0) best = c;
    const top = cubeFaceUvToDirection(
      Math.floor(best / (n * n)) as CubeFace,
      ((best % n) + 0.5) / n,
      ((Math.floor(best / n) % n) + 0.5) / n,
    );
    const key = tileForDirection(top, MAX_BAKED_LEVEL);
    const window = (t: { height: Float32Array }) => {
      const h = new Float32Array(TILE_TEXELS * TILE_TEXELS);
      for (let y = 0; y < TILE_TEXELS; y++)
        for (let x = 0; x < TILE_TEXELS; x++)
          h[y * TILE_TEXELS + x] = t.height[(y + TILE_BORDER) * TILE_STRIDE + x + TILE_BORDER]!;
      return measureCrests(h, TILE_TEXELS);
    };
    // The same ground as a young collision range and as old mountains (WP-2.40c): the crests'
    // rounding follows the range's age, read from the province.
    const as = (p: number, tuning?: Partial<typeof TILE_SYNTH_TUNING>) =>
      new TileSynthesizer(g!.grid, {
        ...synthOptions!,
        province: new Uint8Array(g!.height.length).fill(p),
        tuning,
      });
    const [young] = await as(Province.YoungCollision).generate([key]);
    const [old] = await as(Province.OldMountains).generate([key]);
    // The control: the kernel before WP-2.40, its creases of no width and every octave in full.
    const [before] = await as(Province.YoungCollision, {
      crestRound: [0, 0],
      crestSamples: [0, 0],
      octaveResolve: [0, 0],
      gullyAlpineRound: 0,
      alpineRelief: [900, 900],
    }).generate([key]);
    expect(gpu!.errors).toEqual([]);
    const y = window(young!);
    const o = window(old!);
    const c = window(before!);
    // On the default world (2026-12-02): before, 256 spikes up to 97 m and a p99 of 121 m, the
    // peak at 10,858 m; as young 9 up to 28 m and 41.5 m, a mean rise of 20.0 m and the peak at
    // 11,149 m; as old 10 up to 34 m and 40.2 m, 17.1 m and 10,771 m. Its alpine wavelengths
    // (a global grid of 256) are twice the app's, so the crests' rounding changes less here
    // than on the app's worlds (tools/ridges.preview.ts: 75 against 57 m on seed 1983), and
    // old and young differ most in how much the ground rises from sample to sample.
    expect(c.spikes, 'the control').toBeGreaterThan(100);
    expect(c.sharpP99, 'the control').toBeGreaterThan(90);
    expect(y.spikes).toBeLessThan(30);
    expect(y.spikeMax).toBeLessThan(60);
    expect(y.sharpP99).toBeLessThan(80);
    // Old crests are rounder than young ones: they bend less and the ground rises less from
    // sample to sample.
    expect(o.sharpP99).toBeLessThan(y.sharpP99);
    expect(o.rise).toBeLessThan(y.rise);
    // The ranges keep their height, and young ones stand taller.
    expect(o.peak).toBeGreaterThan(c.peak - 300);
    expect(y.peak).toBeGreaterThan(o.peak);
  });

  it('raises hill country in the lowlands, folds the settlements and keeps its seams (WP-2.41)', async () => {
    // Dry lowland cells' level-6 tiles, with the hill country and without it.
    const n = g!.n;
    const dirOf = (c: number) =>
      cubeFaceUvToDirection(
        Math.floor(c / (n * n)) as CubeFace,
        ((c % n) + 0.5) / n,
        ((Math.floor(c / n) % n) + 0.5) / n,
      );
    const keys: TileKey[] = [];
    for (let c = 0; c < g!.height.length && keys.length < 12; c += 997) {
      const h = g!.height[c]!;
      if (h > 40 && h < 600 && g!.finish.drainage.lakeDepth[c]! <= 0)
        keys.push(tileForDirection(dirOf(c), MAX_BAKED_LEVEL));
    }
    expect(keys.length).toBeGreaterThan(6);
    const off = new TileSynthesizer(g!.grid, { ...synthOptions!, tuning: { hillRelief: 0 } });
    const on = await synth!.generate(keys);
    const flat = await off.generate(keys);
    expect(gpu!.errors).toEqual([]);
    const p95s: number[] = [];
    let most = 0;
    for (let t = 0; t < keys.length; t++) {
      const d: number[] = [];
      for (let y = 0; y < TILE_TEXELS; y += 2)
        for (let x = 0; x < TILE_TEXELS; x += 2) {
          const i = tileSampleIndex(x, y);
          d.push(Math.abs(on[t]!.height[i]! - flat[t]!.height[i]!));
        }
      d.sort((a, b) => a - b);
      p95s.push(d[Math.floor(d.length * 0.95)]!);
      most = Math.max(most, d[d.length - 1]!);
    }
    p95s.sort((a, b) => a - b);
    // On the default world (2026-12-02): the hills' 95th percentile per tile from 0 (plains,
    // the coast) to 87 m, 15.5 m the median of twelve tiles; the largest change 214 m (a scarp).
    // Since WP-2.63 (2026-12-11) the knolls are clusters of stamps, not fields over every patch
    // of bare hard rock, and the median is 7.6 m.
    expect(p95s[Math.floor(p95s.length / 2)]!).toBeGreaterThan(6);
    expect(most).toBeLessThan(700);

    // A settlement on the seam between two tiles: inside its built-up radius the ground is the
    // ground without hills, bit for bit, and both tiles agree on their shared edge.
    const a = keys.find((k) => neighborTile(k, 1, 0).face === k.face)!;
    const b = neighborTile(a, 1, 0);
    const mid = new Vec3d();
    tileSampleDirection(a, TILE_TEXELS, TILE_TEXELS / 2, mid);
    const radius = 900;
    const folded = new TileSynthesizer(g!.grid, {
      ...synthOptions!,
      settlements: [{ dir: [mid.x, mid.y, mid.z], radius }],
    });
    const [fa, fb] = await folded.generate([a, b]);
    const [oa] = await off.generate([a]);
    let seam = 0;
    for (let y = 0; y <= TILE_TEXELS; y++)
      seam = Math.max(
        seam,
        Math.abs(fa!.height[tileSampleIndex(TILE_TEXELS, y)]! - fb!.height[tileSampleIndex(0, y)]!),
      );
    expect(seam).toBe(0);
    const p = new Vec3d();
    let inside = 0;
    let differs = 0;
    for (let y = 0; y <= TILE_TEXELS; y++)
      for (let x = 0; x <= TILE_TEXELS; x++) {
        tileSampleDirection(a, x, y, p);
        if (Math.acos(Math.min(1, p.dot(mid))) * params.radius > radius * 0.98) continue;
        inside++;
        const i = tileSampleIndex(x, y);
        if (fa!.height[i] !== oa!.height[i]) differs++;
      }
    expect(inside).toBeGreaterThan(50);
    expect(differs).toBe(0);
  });
  it('steepens the hill country so it reads in a low sun (WP-2.41c)', async () => {
    // Lowland tiles of the default world with generator 11's hills and today's: the slope's
    // 95th percentile on each tile (central differences), compared tile by tile.
    const n = g!.n;
    const dirOf = (c: number) =>
      cubeFaceUvToDirection(
        Math.floor(c / (n * n)) as CubeFace,
        ((c % n) + 0.5) / n,
        ((Math.floor(c / n) % n) + 0.5) / n,
      );
    const keys: TileKey[] = [];
    for (let c = 0; c < g!.height.length && keys.length < 12; c += 997) {
      const h = g!.height[c]!;
      if (h > 40 && h < 600 && g!.finish.drainage.lakeDepth[c]! <= 0)
        keys.push(tileForDirection(dirOf(c), MAX_BAKED_LEVEL));
    }
    const older = new TileSynthesizer(g!.grid, {
      ...synthOptions!,
      // The tors are out (D-407): compare the hills without generator 11's tors.
      tuning: { ...HILL_COUNTRY_GENERATOR_11, torHeight: 0 },
    });
    const [now, before] = [await synth!.generate(keys), await older.generate(keys)];
    expect(gpu!.errors).toEqual([]);
    const spacing = ((Math.PI / 2) * params.radius) / (TILE_TEXELS << MAX_BAKED_LEVEL);
    const p95 = (h: Float32Array) => {
      const v: number[] = [];
      for (let y = 1; y < TILE_TEXELS - 1; y += 2)
        for (let x = 1; x < TILE_TEXELS - 1; x += 2) {
          const gx = h[tileSampleIndex(x + 1, y)]! - h[tileSampleIndex(x - 1, y)]!;
          const gy = h[tileSampleIndex(x, y + 1)]! - h[tileSampleIndex(x, y - 1)]!;
          v.push(Math.hypot(gx, gy) / (2 * spacing));
        }
      v.sort((a, b) => a - b);
      return v[Math.floor(v.length * 0.95)]!;
    };
    let steeper = 0;
    let gentler = 0;
    for (let t = 0; t < keys.length; t++) {
      const a = p95(before[t]!.height);
      const b = p95(now[t]!.height);
      if (b > a * 1.2 + 0.005) steeper++;
      if (b < a * 0.9 - 0.005) gentler++;
    }
    // On the default world (2026-12-03): 5 of 12 tiles steeper by a fifth or more, one gentler
    // (an open district, where the swells stand lower than generator 11's), the rest plains,
    // coasts or ground the rivers calm. Without the tors (D-407, 2026-12-09), on both sides:
    // 3 of 12 steeper by 1.4 to 3.4 times, two more 1.3 times, just short of the bar.
    expect(steeper).toBeGreaterThanOrEqual(Math.ceil(keys.length / 4));
    expect(gentler).toBeLessThanOrEqual(1);
    older.dispose();
  });
  it('adds relief at 50 to 500 m within its limits (WP-2.62)', async () => {
    // Lowland tiles of the default world with the band-pass gain and the hollows, and without.
    const n = g!.n;
    const dirOf = (c: number) =>
      cubeFaceUvToDirection(
        Math.floor(c / (n * n)) as CubeFace,
        ((c % n) + 0.5) / n,
        ((Math.floor(c / n) % n) + 0.5) / n,
      );
    const keys: TileKey[] = [];
    for (let c = 0; c < g!.height.length && keys.length < 12; c += 997) {
      const h = g!.height[c]!;
      if (h > 40 && h < 600 && g!.finish.drainage.lakeDepth[c]! <= 0)
        keys.push(tileForDirection(dirOf(c), MAX_BAKED_LEVEL));
    }
    const older = new TileSynthesizer(g!.grid, {
      ...synthOptions!,
      tuning: MICRO_RELIEF_GENERATOR_20,
    });
    const [now, before] = [await synth!.generate(keys), await older.generate(keys)];
    expect(gpu!.errors).toEqual([]);
    const spacing = ((Math.PI / 2) * params.radius) / (TILE_TEXELS << MAX_BAKED_LEVEL);
    const slopes = (h: Float32Array) => {
      const v: number[] = [];
      for (let y = 1; y < TILE_TEXELS - 1; y++)
        for (let x = 1; x < TILE_TEXELS - 1; x++) {
          const gx = h[tileSampleIndex(x + 1, y)]! - h[tileSampleIndex(x - 1, y)]!;
          const gy = h[tileSampleIndex(x, y + 1)]! - h[tileSampleIndex(x, y - 1)]!;
          v.push(Math.hypot(gx, gy) / (2 * spacing));
        }
      return v.sort((a, b) => a - b);
    };
    let steeper = 0;
    let newlySteep = 0;
    const changes: number[] = [];
    for (let t = 0; t < keys.length; t++) {
      const a = slopes(before[t]!.height);
      const b = slopes(now[t]!.height);
      const p95 = (v: number[]) => v[Math.floor(v.length * 0.95)]!;
      if (p95(b) > p95(a) * 1.1 + 0.002) steeper++;
      // No slope over 45° where there was none.
      if (b[b.length - 1]! > 1 && a[a.length - 1]! <= 1) newlySteep++;
      for (let i = 0; i < TILE_STRIDE * TILE_STRIDE; i++)
        changes.push(Math.abs(now[t]!.height[i]! - before[t]!.height[i]!));
    }
    changes.sort((a, b) => a - b);
    // P-039's limit: at most 25 m at the 95th percentile.
    expect(changes[Math.floor(changes.length * 0.95)]!).toBeLessThanOrEqual(25);
    expect(steeper).toBeGreaterThanOrEqual(Math.ceil(keys.length / 4));
    expect(newlySteep).toBe(0);
    older.dispose();
  });
  it('draws the landform stamps the CPU enumerates, within the relief limits (WP-2.63)', async () => {
    // Level-6 tiles over glacial ground and old hard rock, with the stamps and without.
    const n = g!.n;
    const gates = synth!.stampGates!;
    expect(gates).not.toBeNull();
    const dirOf = (c: number) =>
      cubeFaceUvToDirection(
        Math.floor(c / (n * n)) as CubeFace,
        ((c % n) + 0.5) / n,
        ((Math.floor(c / n) % n) + 0.5) / n,
      );
    const keys: TileKey[] = [];
    const seen = new Set<string>();
    for (const bits of [1, 4, 2])
      for (
        let c = 0;
        c < g!.height.length && keys.length < 4 * (bits === 2 ? 6 : bits === 4 ? 5 : 1);
        c += 211
      ) {
        if (((gates[c * 2 + 1]! >>> 24) & bits) === 0 || g!.height[c]! <= 20) continue;
        const k = tileForDirection(dirOf(c), MAX_BAKED_LEVEL);
        const s = `${k.face}/${k.x}/${k.y}`;
        if (!seen.has(s)) {
          seen.add(s);
          keys.push(k);
        }
      }
    expect(keys.length).toBeGreaterThan(0);
    const older = new TileSynthesizer(g!.grid, {
      ...synthOptions!,
      tuning: LANDFORM_STAMPS_GENERATOR_21,
    });
    const [now, before] = [await synth!.generate(keys), await older.generate(keys)];
    expect(gpu!.errors).toEqual([]);
    const spacing = ((Math.PI / 2) * params.radius) / (TILE_TEXELS << MAX_BAKED_LEVEL);
    const changes: number[] = [];
    let newlySteep = 0;
    let ponds = 0;
    for (let t = 0; t < keys.length; t++) {
      const a = before[t]!;
      const b = now[t]!;
      for (let y = 1; y < TILE_TEXELS - 1; y++)
        for (let x = 1; x < TILE_TEXELS - 1; x++) {
          const i = tileSampleIndex(x, y);
          changes.push(Math.abs(b.height[i]! - a.height[i]!));
          const sl = (h: Float32Array) =>
            Math.hypot(
              h[tileSampleIndex(x + 1, y)]! - h[tileSampleIndex(x - 1, y)]!,
              h[tileSampleIndex(x, y + 1)]! - h[tileSampleIndex(x, y - 1)]!,
            ) /
            (2 * spacing);
          // No slope over 45° on soft ground where there was none (the gates' hardness byte); a
          // slope already at 45° that a far stamp's fall line moves by less than 0.002 is a tie.
          const d = tileSampleDirection(keys[t]!, x, y);
          const uv = projectToCubeFace(d, keys[t]!.face);
          const cell =
            (keys[t]!.face * n + Math.min(n - 1, Math.floor(uv.v * n))) * n +
            Math.min(n - 1, Math.floor(uv.u * n));
          const soft = ((gates[cell * 2]! >>> 8) & 0xff) < 140;
          if (soft && sl(b.height) > Math.max(1, sl(a.height) + 0.002) && sl(a.height) <= 1)
            newlySteep++;
          // Newly under water: the kettles' ponds (and marsh pools the new ground makes).
          if (b.lake[i]! > b.height[i]! && !(a.lake[i]! > a.height[i]!)) ponds++;
        }
    }
    changes.sort((p, q) => p - q);
    expect(changes[Math.floor(changes.length * 0.95)]!).toBeLessThanOrEqual(25);
    expect(newlySteep).toBe(0);
    // The CPU's records stand in the GPU's tiles: most of the larger rises are there.
    const cpu = new LandformStamps(params.seed, { ...synthOptions!, n }, undefined, gates);
    let checked = 0;
    let found = 0;
    let kettles = 0;
    let wet = 0;
    for (let t = 0; t < keys.length; t++) {
      const center = tileSampleDirection(keys[t]!, TILE_TEXELS / 2, TILE_TEXELS / 2);
      for (const rec of cpu.near(center, 5000)) {
        if (rec.kind === LandformKind.Kettle) {
          if (rec.width < 1.5 * spacing) continue;
          const p = new Vec3d(...rec.point);
          const uv = projectToCubeFace(p, keys[t]!.face);
          const x = Math.round(uv.u * (TILE_TEXELS << keys[t]!.level) - keys[t]!.x * TILE_TEXELS);
          const y = Math.round(uv.v * (TILE_TEXELS << keys[t]!.level) - keys[t]!.y * TILE_TEXELS);
          if (x < 0 || y < 0 || x > TILE_TEXELS || y > TILE_TEXELS) continue;
          const i = tileSampleIndex(x, y);
          kettles++;
          if (now[t]!.lake[i]! > now[t]!.height[i]!) wet++;
          continue;
        }
        if (rec.height < 6 || rec.width < 2.5 * spacing) continue;
        const p = new Vec3d(...rec.point);
        const uv = projectToCubeFace(p, keys[t]!.face);
        const x = Math.round(uv.u * (TILE_TEXELS << keys[t]!.level) - keys[t]!.x * TILE_TEXELS);
        const y = Math.round(uv.v * (TILE_TEXELS << keys[t]!.level) - keys[t]!.y * TILE_TEXELS);
        if (x < 0 || y < 0 || x > TILE_TEXELS || y > TILE_TEXELS) continue;
        const i = tileSampleIndex(x, y);
        checked++;
        if (now[t]!.height[i]! - before[t]!.height[i]! > 0.25 * rec.height) found++;
      }
    }
    console.log(
      `WP-2.63 test: ${keys.length} tiles, ${checked} rises checked, ${found} risen, ` +
        `${kettles} kettles, ${wet} under water, ${ponds} samples newly under water, ` +
        `change p95 ${changes[Math.floor(changes.length * 0.95)]!.toFixed(2)} m`,
    );
    expect(checked).toBeGreaterThan(0);
    expect(found / checked).toBeGreaterThan(0.6);
    if (kettles > 0) expect(wet / kettles).toBeGreaterThan(0.5);
    older.dispose();
  });
});
