/**
 * The layered rock in the tile kernel (WP-2.71): its checks, its stations and the summit's
 * figure, generator 17's kernel (`LAYERED_ROCK_GENERATOR_17`: the cuestas, buttes and 75 m
 * strata) against today's (the stratigraphic remap), on the same worlds.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/layeredRock.preview.ts
 *
 * Env: SEEDS (1983,4,6,9,14), GRES (512), OUT (tools/out/wp271), MODES (spikes,cost,stations,
 * summit; also dump and paths), TILES (300: land tiles of level 6 per seed for the spike check),
 * FLAG (0.1), DUMP (seed:face/level/x/y,...).
 *
 * - spikes: per seed, TILES level-6 land tiles (a fixed stride over the land cells), before and
 *   after: the highest sample, the 99th percentile, the tile's relief (max − min), the local
 *   relief (the 95th percentile of max − min in windows of 8 × 8 samples, about 380 m) and the
 *   needles (samples that are the highest within 3 samples and stand 40 m over that window's
 *   mean); every tile where one grows by more than FLAG (and 5 m) is listed. `spikes.md`.
 * - cost: D-391's 16 land tiles of seed 1983, the kernel's time per tile, before and after.
 * - stations: a mesa edge, a cuesta and a hogback within 2.5 km of a road, over the seeds, as
 *   views in the geology stations' format (`layered-views.json`, for `VIEWS=geology` with
 *   GEOLOGY_VIEWS): global cells where the ground crosses the foot of a cap (`unitRemapTable`)
 *   with flat beds (dip under 1°), gently dipping beds (2° to 15°) or steep ones (over 25°), in
 *   the settings where each belongs (mesas and cuestas under caps of bedded rock or basalt), the
 *   CANDIDATES (12) best candidates' level-6 tiles synthesized before and after; of them the one
 *   with the most riser samples within 2.5 km of the road (steeper than 0.6 after, steepened by
 *   0.3 and lowered 10 m or more), the station its sample whose slope the remap steepens most; `walk` stands on the nearest road point facing it, `near` 300 m and
 *   `far` 3 km off, 60 m and 500 m up. Written only when the file does not exist.
 * - summit: seed 1983's highest global cell and the level-6 ground round it, with the alpine
 *   ridges and the detail octaves off in turn, to split the summit's height (`summit.md`).
 * - dump: the DUMP tiles as `dump-<seed>-<face>-<level>-<x>-<y>.png`: hillshades before and
 *   after, the change (red lowered, blue raised, full at 200 m), the domain (hashed colors, black
 *   none, white an intrusion) and the stratigraphic coordinate in 50 m bands; with the domains
 *   on a grid of samples in `domains-<seed>.txt`.
 * - agree: AGREE_TILES (40) level-6 land tiles, before and after: the largest difference between
 *   a tile's last column and its right neighbor's first (the same directions), and between a
 *   tile's even samples and its parent's at level 5 (median, p99, max; `agree.md`, appended).
 * - paths: the ground under the benchmark paths (`tools/bench/paths/`, their keys and every
 *   25 m between them) and the saga's stills (`tools/bench/saga.json`), the largest change per
 *   path or still set (`paths.md`, appended).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { directionToCubeFace } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import {
  tileForDirection,
  tileKey,
  neighborTile,
  parentTile,
  tileKeyString,
  tileSampleDirection,
  tileSampleIndex,
  TILE_TEXELS,
} from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { bearing } from '../src/dev/bench/path';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { offsetPoint } from '../src/world/edits/frame';
import { LayeredRock, UNIT_WORDS } from '../src/world/geology/layeredRock';
import { newRockSample } from '../src/world/geology/rockAt';
import { ROCK_KIND_NAMES } from '../src/world/geology/rocks';
import { GEO_SETTING_NAMES } from '../src/world/geology/record';
import {
  decodeStrata,
  STRATA_INTRUSION,
  LAYERED_ROCK_GENERATOR_17,
  sampleSpacing,
  TILE_SYNTH_TUNING,
  TileSynthesizer,
  tileSettlements,
} from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { cellCenterDirection } from '../src/world/rivers';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { encodePng } from './png';
import { previewWorld } from './previewWorld';

const env = process.env;

interface TileStats {
  max: number;
  p99: number;
  relief: number;
  local: number;
  needles: number;
}

function stats(t: TileData): TileStats {
  const v: number[] = [];
  const h = (x: number, y: number) => t.height[tileSampleIndex(x, y)]!;
  for (let y = 0; y < TILE_TEXELS; y++) for (let x = 0; x < TILE_TEXELS; x++) v.push(h(x, y));
  const sorted = [...v].sort((a, b) => a - b);
  const W = 8;
  const locals: number[] = [];
  for (let y = 0; y + W <= TILE_TEXELS; y += W)
    for (let x = 0; x + W <= TILE_TEXELS; x += W) {
      let lo = Infinity;
      let hi = -Infinity;
      for (let j = 0; j < W; j++)
        for (let i = 0; i < W; i++) {
          const z = h(x + i, y + j);
          lo = Math.min(lo, z);
          hi = Math.max(hi, z);
        }
      locals.push(hi - lo);
    }
  locals.sort((a, b) => a - b);
  let needles = 0;
  for (let y = 3; y < TILE_TEXELS - 3; y++)
    for (let x = 3; x < TILE_TEXELS - 3; x++) {
      const c = h(x, y);
      if (c <= 0) continue;
      let top = true;
      let sum = 0;
      for (let j = -3; j <= 3 && top; j++)
        for (let i = -3; i <= 3; i++) {
          if (i === 0 && j === 0) continue;
          const z = h(x + i, y + j);
          if (z >= c) {
            top = false;
            break;
          }
          sum += z;
        }
      if (top && c - sum / 48 > 40) needles++;
    }
  return {
    max: sorted[sorted.length - 1]!,
    p99: sorted[Math.floor(sorted.length * 0.99)]!,
    relief: sorted[sorted.length - 1]! - sorted[0]!,
    local: locals[Math.floor(locals.length * 0.95)]!,
    needles,
  };
}

it('checks the layered rock (WP-2.71)', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'wp271');
  mkdirSync(out, { recursive: true });
  const seeds = (env.SEEDS ?? '1983,4,6,9,14').split(',');
  const modes = (env.MODES ?? 'spikes,cost,stations,summit').split(',');
  const gres = Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
  const flag = Number(env.FLAG ?? 0.1);
  const spikeLines: string[] = [];
  const spikeSummary: string[] = [];
  type Cand = {
    seed: string;
    kind: 'mesa-edge' | 'cuesta' | 'hogback';
    score: number;
    d: Vec3d;
    dip: number;
    setting: string;
    cap: string;
    soft: string;
    capL: number;
    road: Vec3d;
  };
  const cands: Cand[] = [];
  const synthsBySeed = new Map<
    string,
    { before: TileSynthesizer; after: TileSynthesizer; R: number }
  >();
  const lines: string[] = [];

  for (const name of seeds) {
    const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: name });
    const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
    const R = params.radius;
    const { world, global } = await previewWorld(gpu, params, COARSE_RESOLUTION, gres, built.graph);
    const h = global.height;
    const n = global.n;
    const index = new RiverIndex(global.finish.rivers, {
      height: h,
      radius: R,
      lakeDepth: global.finish.drainage.lakeDepth,
      channels: global.finish.channels,
    });
    const base = {
      seed: params.seed,
      reliefScale: params.reliefScale,
      radius: R,
      biome: global.finish.biome,
      lakeDepth: global.finish.drainage.lakeDepth,
      height: h,
      forest: global.finish.forest,
      treeline: global.finish.treeline,
      // The prevailing wind of the climate stage, for the tree line's lee shelter (WP-2.108, D-559).
      windEast: world.maps.windEast,
      windNorth: world.maps.windNorth,
      valleyFloor: global.finish.display.valleyFloor,
      lithology: global.finish.lithology,
      geology: global.geology,
      province: global.finish.province,
      basinCell: global.finish.drainage.basinCell,
      basinLevel: global.finish.drainage.basinLevel,
      index,
      settlements: tileSettlements(built.graph.settlements),
    };
    const before = new TileSynthesizer(global.grid, { ...base, tuning: LAYERED_ROCK_GENERATOR_17 });
    const after = new TileSynthesizer(global.grid, base);
    synthsBySeed.set(name, { before, after, R });
    const d = new Vec3d();
    const keyOf = (c: number) => tileForDirection(cellCenterDirection(n, c, d), 6);

    // ---- spikes
    if (modes.includes('spikes')) {
      const want = Number(env.TILES ?? 300);
      let land = 0;
      for (let c = 0; c < h.length; c++) if (h[c]! > 20) land++;
      const stride = Math.max(1, Math.floor(land / want));
      const keys = new Map<string, TileKey>();
      let seen = 0;
      for (let c = 0; c < h.length && keys.size < want; c++) {
        if (h[c]! <= 20) continue;
        if (seen++ % stride !== 0) continue;
        const k = keyOf(c);
        keys.set(tileKeyString(k), k);
      }
      const list = [...keys.values()];
      const grow = { max: 0, p99: 0, relief: 0, local: 0, needles: 0 };
      let flagged = 0;
      const deltas: number[] = [];
      let lowerMax = 0;
      let raiseMax = 0;
      const growth: number[] = [];
      for (let i = 0; i < list.length; i += 24) {
        const batch = list.slice(i, i + 24);
        const [a, b] = [await before.generate(batch), await after.generate(batch)];
        batch.forEach((k, t) => {
          const sa = stats(a[t]!);
          const sb = stats(b[t]!);
          for (let s = 0; s < a[t]!.height.length; s += 7) {
            const dh = b[t]!.height[s]! - a[t]!.height[s]!;
            deltas.push(dh);
            lowerMax = Math.min(lowerMax, dh);
            raiseMax = Math.max(raiseMax, dh);
          }
          const g = (x: number, y: number) => (y - x) / Math.max(Math.abs(x), 1);
          const bad: string[] = [];
          for (const f of ['max', 'p99', 'relief', 'local'] as const) {
            const r = g(sa[f], sb[f]);
            if (r > flag && sb[f] - sa[f] > 5) {
              grow[f]++;
              bad.push(
                `${f} ${sa[f].toFixed(0)} → ${sb[f].toFixed(0)} m (+${(100 * r).toFixed(0)}%)`,
              );
            }
          }
          growth.push(g(sa.local, sb.local));
          if (sb.needles > sa.needles) {
            grow.needles++;
            bad.push(`needles ${sa.needles} → ${sb.needles}`);
          }
          if (bad.length) {
            flagged++;
            const c = tileSampleDirection(k, TILE_TEXELS / 2, TILE_TEXELS / 2);
            spikeLines.push(
              `| ${name} | ${tileKeyString(k)} | ${(Math.asin(c.y) / DEG).toFixed(2)}°, ${(Math.atan2(c.x, c.z) / DEG).toFixed(2)}° | ${bad.join('; ')} |`,
            );
          }
        });
      }
      deltas.sort((x, y) => x - y);
      growth.sort((x, y) => x - y);
      const q = (p: number) => deltas[Math.floor(p * (deltas.length - 1))]!;
      spikeSummary.push(
        `| ${name} | ${list.length} | ${grow.max} | ${grow.p99} | ${grow.relief} | ${grow.local} | ${grow.needles} | ${flagged} | ${q(0.01).toFixed(0)} / ${q(0.5).toFixed(1)} / ${q(0.99).toFixed(1)} | ${lowerMax.toFixed(0)} / +${raiseMax.toFixed(1)} | ${(100 * growth[Math.floor(growth.length / 2)]!).toFixed(1)}% / ${(100 * growth[Math.floor(growth.length * 0.9)]!).toFixed(1)}% |`,
      );
      console.log(spikeSummary[spikeSummary.length - 1]);
    }

    // ---- dump: hillshades of chosen tiles before and after, with the remap's lowering.
    if (modes.includes('dump') && env.DUMP) {
      for (const spec of env.DUMP.split(',')) {
        if (!spec.startsWith(name + ':')) continue;
        const [f, l, x, y] = spec
          .slice(name.length + 1)
          .split('/')
          .map(Number);
        const key = tileKey(f! as CubeFace, l!, x!, y!);
        const [tb] = await before.generate([key]);
        const [ta] = await after.generate([key]);
        const W = TILE_TEXELS;
        const rgb = new Uint8Array(3 * W * 5 * W);
        const sp = sampleSpacing(l!, R);
        const shade = (t: TileData, px: number, py: number) => {
          const at = (i: number, j: number) =>
            t.height[
              tileSampleIndex(Math.min(W - 1, Math.max(0, i)), Math.min(W - 1, Math.max(0, j)))
            ]!;
          const dx = (at(px + 1, py) - at(px - 1, py)) / (2 * sp);
          const dy = (at(px, py + 1) - at(px, py - 1)) / (2 * sp);
          const nz = 1 / Math.hypot(dx, dy, 1);
          return Math.max(0, Math.min(1, (-dx * 0.6 - dy * 0.6 + 0.55) * nz));
        };
        for (let py = 0; py < W; py++)
          for (let px = 0; px < W; px++) {
            const o = 3 * (py * 5 * W + px);
            const a = Math.round(255 * shade(tb!, px, py));
            const b = Math.round(255 * shade(ta!, px, py));
            rgb.set([a, a, a], o);
            rgb.set([b, b, b], o + 3 * W);
            const dl = ta!.height[tileSampleIndex(px, py)]! - tb!.height[tileSampleIndex(px, py)]!;
            const v = Math.min(1, Math.abs(dl) / 200);
            rgb.set(
              dl < 0
                ? [255, Math.round(255 * (1 - v)), Math.round(255 * (1 - v))]
                : [Math.round(255 * (1 - v)), Math.round(255 * (1 - v)), 255],
              o + 6 * W,
            );
            // The domain (hashed to a color; black none, white an intrusion).
            const col = decodeStrata(ta!.strata?.[tileSampleIndex(px, py)] ?? 0).code;
            const hc = Math.imul(col, 2654435761) >>> 0;
            rgb.set(
              col === 0
                ? [0, 0, 0]
                : col >= STRATA_INTRUSION
                  ? [255, 255, 255]
                  : [hc & 255, (hc >>> 8) & 255, (hc >>> 16) & 255],
              o + 9 * W,
            );
            // The stratigraphic coordinate in 50 m bands.
            const sv = decodeStrata(ta!.strata?.[tileSampleIndex(px, py)] ?? 0).s;
            const g = Math.round(255 * (sv / 50 - Math.floor(sv / 50)));
            rgb.set([g, g, g], o + 12 * W);
          }
        if (global.geology) {
          const lr = new LayeredRock(global.geology);
          const row: string[] = [];
          for (let py = 0; py < W; py += 32)
            for (let px = 0; px < W; px += 16) {
              const dd = tileSampleDirection(key, px, py);
              const k = lr.domainAt(dd);
              row.push(`${px},${py}:${k}/${global.geology.domainColumn[k]}`);
            }
          writeFileSync(join(out, `domains-${name}.txt`), `${spec}: ${row.join(' ')}\n`, {
            flag: 'a',
          });
        }
        writeFileSync(join(out, `dump-${name}-${f}-${l}-${x}-${y}.png`), encodePng(5 * W, W, rgb));
      }
    }

    // ---- cost: D-391's sixteen land tiles.
    if (modes.includes('cost') && name === '1983') {
      const keys: TileKey[] = [];
      const seen = new Set<string>();
      const size = TILE_TEXELS * 64;
      for (let c = 0; c < h.length && keys.length < 16; c += 9973) {
        if (h[c]! <= 50) continue;
        cellCenterDirection(n, c, d);
        const uv = directionToCubeFace(d);
        const k = tileKey(
          uv.face,
          6,
          Math.floor((uv.u * size) / TILE_TEXELS),
          Math.floor((uv.v * size) / TILE_TEXELS),
        );
        const s = tileKeyString(k);
        if (seen.has(s)) continue;
        seen.add(s);
        keys.push(k);
      }
      const time = async (s: TileSynthesizer) => {
        const times: number[] = [];
        for (let round = 0; round < 4; round++) {
          const t0 = performance.now();
          await s.generate(keys);
          if (round > 0) times.push((performance.now() - t0) / keys.length);
        }
        return times.sort((a, b) => a - b)[1]!;
      };
      const t1 = await time(before);
      const t2 = await time(after);
      const t3 = await time(before);
      const t4 = await time(after);
      const tb = (t1 + t3) / 2;
      const ta = (t2 + t4) / 2;
      lines.push(
        `Kernel cost (D-391's 16 land tiles of seed 1983, level 6, lavapipe, median of 3 batches, twice interleaved): generator 17 ${tb.toFixed(1)} ms a tile, the remap ${ta.toFixed(1)} ms (${(100 * (ta / tb - 1)).toFixed(1)}%).`,
      );
      console.log(lines[lines.length - 1]);
    }

    // ---- stations: candidate cells where the ground crosses a cap's foot near a road.
    if (modes.includes('stations') && global.geology) {
      const lr = new LayeredRock(global.geology);
      const rec = global.geology;
      const rs = newRockSample();
      const nn = n * n;
      const roads = built.graph.roads;
      const roadPts: Vec3d[] = [];
      const nearRoad = new Int32Array(h.length).fill(-1);
      for (let k = 0; k < roads.count; k++) {
        for (let q = roads.offsets[k]!; q + 1 < roads.offsets[k + 1]!; q++) {
          const p0 = new Vec3d(
            roads.points[3 * q]!,
            roads.points[3 * q + 1]!,
            roads.points[3 * q + 2]!,
          );
          const p1 = new Vec3d(
            roads.points[3 * q + 3]!,
            roads.points[3 * q + 4]!,
            roads.points[3 * q + 5]!,
          );
          const len = Math.acos(Math.min(1, p0.dot(p1))) * R;
          const steps = Math.max(1, Math.ceil(len / 400));
          for (let t = 0; t <= steps; t++) {
            const p = p0
              .clone()
              .scale(1 - t / steps)
              .addScaled(p1, t / steps)
              .normalize();
            roadPts.push(p);
            const uv = directionToCubeFace(p);
            const i = Math.min(n - 1, Math.floor(uv.u * n));
            const j = Math.min(n - 1, Math.floor(uv.v * n));
            for (let dj = -1; dj <= 1; dj++)
              for (let di = -1; di <= 1; di++) {
                const ii = i + di;
                const jj = j + dj;
                if (ii >= 0 && jj >= 0 && ii < n && jj < n)
                  nearRoad[uv.face * nn + jj * n + ii] = roadPts.length - 1;
              }
          }
        }
      }
      const wet = (c: number) =>
        global.finish.drainage.lakeDepth[c]! > 0 ||
        (global.finish.drainage.basinCell?.[c] ?? 0) > 0;
      const unitAt = (col: number, z: number) => {
        const start = rec.columnStart[col]!;
        const len = rec.columnLength[col]!;
        let q = 0;
        for (; q + 1 < len; q++)
          if (z < lr.table[UNIT_WORDS * (start + q)]! + lr.table[UNIT_WORDS * (start + q) + 1]!)
            break;
        return q;
      };
      const best = new Map<string, Cand[]>();
      for (let c = 0; c < h.length; c++) {
        if (nearRoad[c]! < 0 || h[c]! < 20 || wet(c)) continue;
        cellCenterDirection(n, c, d);
        const k = lr.domainAt(d);
        if (rec.domainSetting[k] === 0) continue;
        const col = rec.domainColumn[k]!;
        const start = rec.columnStart[col]!;
        const P = lr.rocks.planeAt(k, d, rs);
        const dip = rs.dip / DEG;
        // The units the ground spans over the cell and its neighbors (±1.5 km).
        const f = Math.floor(c / nn);
        const r0 = c - f * nn;
        const j0 = Math.floor(r0 / n);
        const i0 = r0 - j0 * n;
        let lo = Infinity;
        let hi = -Infinity;
        for (let dj = -1; dj <= 1; dj++)
          for (let di = -1; di <= 1; di++) {
            const ii = i0 + di;
            const jj = j0 + dj;
            if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
            const z = h[f * nn + jj * n + ii]!;
            lo = Math.min(lo, z);
            hi = Math.max(hi, z);
          }
        const qa = unitAt(col, P - hi);
        const qb = unitAt(col, P - lo);
        let capQ = -1;
        let capL = 0;
        for (let q = qa; q < qb; q++) {
          const L = lr.table[UNIT_WORDS * (start + q) + 2]!;
          if (L > capL) {
            capL = L;
            capQ = q;
          }
        }
        if (capQ < 0 || capL < 40) continue;
        const kind =
          dip < 1 ? 'mesa-edge' : dip >= 2 && dip <= 15 ? 'cuesta' : dip > 25 ? 'hogback' : null;
        if (!kind) continue;
        // Each landform where it belongs: mesas on flat-lying cover (plateaus, basins,
        // platforms, rifts, flood basalts), cuestas on gently tilted cover, hogbacks in fold
        // belts and orogens; caps of bedded rock or basalt for mesas and cuestas.
        const setting = GEO_SETTING_NAMES[rec.domainSetting[k]!]!;
        const capRock = ROCK_KIND_NAMES[rec.unitRock[start + capQ]!]!;
        const settings: Record<string, string[]> = {
          'mesa-edge': ['plateau', 'basin', 'platform', 'rift', 'extension', 'hotspot'],
          cuesta: ['basin', 'platform', 'plateau', 'fold belt', 'extension'],
          hogback: ['fold belt', 'young orogen core', 'old orogen', 'extension'],
        };
        if (!settings[kind]!.includes(setting)) continue;
        const coverRock = ['sandstone', 'limestone', 'dolomite', 'conglomerate', 'basalt'];
        if (kind !== 'hogback' && !coverRock.includes(capRock)) continue;
        const forest = global.finish.forest[c]! / 255;
        const score = capL * Math.min(1, (hi - lo) / 300) * (1 - 0.7 * forest);
        const list = best.get(kind) ?? [];
        list.push({
          seed: name,
          kind,
          score,
          d: d.clone(),
          dip,
          setting: GEO_SETTING_NAMES[rec.domainSetting[k]!]!,
          cap: ROCK_KIND_NAMES[rec.unitRock[start + capQ]!]!,
          soft: ROCK_KIND_NAMES[rec.unitRock[start + capQ + 1]!]!,
          capL,
          road: roadPts[nearRoad[c]!]!.clone(),
        });
        best.set(kind, list);
      }
      for (const [kind, list] of best) {
        list.sort((a, b) => b.score - a.score);
        // Keep a few, spread apart.
        const kept: Cand[] = [];
        for (const x of list) {
          if (kept.length >= 4) break;
          if (kept.some((y) => y.d.dot(x.d) > Math.cos(30_000 / R))) continue;
          kept.push(x);
        }
        cands.push(...kept);
        console.log(
          `seed ${name} ${kind}: ${list.length} cells, kept ${kept.map((x) => `${x.cap}/${x.soft} ${x.capL.toFixed(0)} m dip ${x.dip.toFixed(1)}° (${x.setting})`).join('; ')}`,
        );
      }
    }

    // ---- paths: the ground under the benchmark paths and the saga's stills, before and after.
    if (modes.includes('paths')) {
      const dir = join(import.meta.dirname, 'bench');
      const files = [...readdirSync(join(dir, 'paths')).map((f) => join('paths', f)), 'saga.json'];
      const ll = (lat: number, lon: number) =>
        new Vec3d(Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon));
      const groundAt = async (s: TileSynthesizer, q: Vec3d) => {
        const k = tileForDirection(q, 6);
        const [t] = await s.generate([k]);
        const uv = directionToCubeFace(q);
        const size = TILE_TEXELS * 64;
        const x = Math.min(TILE_TEXELS, Math.max(0, Math.round(uv.u * size - k.x * TILE_TEXELS)));
        const y = Math.min(TILE_TEXELS, Math.max(0, Math.round(uv.v * size - k.y * TILE_TEXELS)));
        return t!.height[tileSampleIndex(x, y)]!;
      };
      for (const f of files) {
        const json = JSON.parse(readFileSync(join(dir, f), 'utf8')) as unknown;
        const entries = (Array.isArray(json) ? json : [json]) as Record<string, unknown>[];
        for (const e of entries) {
          if (String(e.seed) !== name) continue;
          // Every object with a lat and lon; a path's keys also between them every 25 m.
          const pts: { label: string; q: Vec3d }[] = [];
          const walkObj = (o: unknown, label: string) => {
            if (!o || typeof o !== 'object') return;
            const r = o as Record<string, unknown>;
            if (typeof r.lat === 'number' && typeof r.lon === 'number')
              pts.push({ label, q: ll(r.lat, r.lon) });
            for (const [kk, v] of Object.entries(r))
              if (kk !== 'keys') walkObj(v, label ? `${label}.${kk}` : kk);
          };
          walkObj(e, '');
          const keysArr = e.keys as { lat: number; lon: number }[] | undefined;
          if (keysArr)
            for (let i = 0; i + 1 < keysArr.length; i++) {
              const a = ll(keysArr[i]!.lat, keysArr[i]!.lon);
              const b = ll(keysArr[i + 1]!.lat, keysArr[i + 1]!.lon);
              const len = Math.acos(Math.min(1, a.dot(b))) * R;
              const steps = Math.max(1, Math.ceil(len / 25));
              for (let t = 0; t <= steps; t++)
                pts.push({
                  label: `key ${i}`,
                  q: a
                    .clone()
                    .scale(1 - t / steps)
                    .addScaled(b, t / steps)
                    .normalize(),
                });
            }
          let worst = 0;
          let where = '';
          for (const p of pts) {
            const dh = (await groundAt(after, p.q)) - (await groundAt(before, p.q));
            if (Math.abs(dh) > Math.abs(worst)) {
              worst = dh;
              where = p.label;
            }
          }
          const line = `| ${f} | ${String(e.name ?? e.seed)} | ${pts.length} | ${worst.toFixed(2)} | ${where} |`;
          writeFileSync(join(out, 'paths.md'), line + '\n', { flag: 'a' });
        }
      }
    }

    // ---- agree: shared edge samples of neighbors, and a tile against its parent, before and after.
    if (modes.includes('agree')) {
      const want = Number(env.AGREE_TILES ?? 40);
      const keys: TileKey[] = [];
      const seen = new Set<string>();
      for (let c = 0; c < h.length && keys.length < want; c += 7919) {
        if (h[c]! <= 50) continue;
        const k = keyOf(c);
        const ks = tileKeyString(k);
        if (seen.has(ks) || k.x + 1 >= 64) continue;
        seen.add(ks);
        keys.push(k);
      }
      const W = TILE_TEXELS;
      const res: string[] = [];
      for (const [label, s] of [
        ['before', before],
        ['after', after],
      ] as const) {
        let edge = 0;
        const lv: number[] = [];
        for (const k of keys) {
          const right = neighborTile(k, 1, 0);
          const parent = parentTile(k)!;
          const [t, r, pt] = await s.generate([k, right, parent]);
          for (let y = 0; y <= W; y++)
            edge = Math.max(
              edge,
              Math.abs(t!.height[tileSampleIndex(W, y)]! - r!.height[tileSampleIndex(0, y)]!),
            );
          const cx = k.x & 1;
          const cy = k.y & 1;
          for (let y = 0; y <= W; y += 2)
            for (let x = 0; x <= W; x += 2)
              lv.push(
                Math.abs(
                  t!.height[tileSampleIndex(x, y)]! -
                    pt!.height[tileSampleIndex((cx * W + x) / 2, (cy * W + y) / 2)]!,
                ),
              );
        }
        lv.sort((a, b) => a - b);
        const q = (f: number) => lv[Math.floor(f * (lv.length - 1))]!;
        res.push(
          `| ${name} | ${label} | ${keys.length} | ${edge.toFixed(3)} | ${q(0.5).toFixed(1)} / ${q(0.99).toFixed(1)} / ${q(1).toFixed(1)} |`,
        );
      }
      writeFileSync(join(out, 'agree.md'), res.join('\n') + '\n', { flag: 'a' });
    }

    // ---- summit
    if (modes.includes('summit') && name === '1983') {
      let top = 0;
      for (let c = 0; c < h.length; c++) if (h[c]! > h[top]!) top = c;
      const topDir = cellCenterDirection(n, top);
      const sum = new Vec3d(
        Math.cos(-58.24 * DEG) * Math.sin(-157.52 * DEG),
        Math.sin(-58.24 * DEG),
        Math.cos(-58.24 * DEG) * Math.cos(-157.52 * DEG),
      );
      const keys = new Map<string, TileKey>();
      for (let a = 0; a < 16; a++)
        for (let r = 0; r <= 3000; r += 300) {
          const k = tileForDirection(
            offsetPoint(topDir, (a * Math.PI) / 8, r, 0, R).normalize(),
            6,
          );
          keys.set(tileKeyString(k), k);
        }
      const list = [...keys.values()];
      const variants: [string, Partial<typeof TILE_SYNTH_TUNING>][] = [
        ['today', {}],
        ['no alpine summit boost', { alpineSummit: 0 }],
        ['no alpine ridges', { alpineRelief: [0, 0] }],
        ['no detail octaves', { detailPlains: 0, detailPerUplift: 0 }],
        [
          'no alpine ridges, no detail',
          { alpineRelief: [0, 0], detailPlains: 0, detailPerUplift: 0 },
        ],
      ];
      // The global grid's own highest cell and its neighbors.
      let gmax = -Infinity;
      for (let c = 0; c < h.length; c++) gmax = Math.max(gmax, h[c]!);
      const ls: string[] = [
        `Seed 1983's highest global cell ${top}: ${h[top]!.toFixed(0)} m at ${(Math.asin(topDir.y) / DEG).toFixed(2)}°, ${(Math.atan2(topDir.x, topDir.z) / DEG).toFixed(2)}°; the summit path's peak at −58.24°, −157.52° lies ${((Math.acos(Math.min(1, sum.dot(topDir))) * R) / 1000).toFixed(2)} km from it.`,
        '',
        '| Kernel | highest sample within 3 km (m) | where |',
        '| --- | ---: | --- |',
      ];
      for (const [label, tuning] of variants) {
        const s = new TileSynthesizer(global.grid, { ...base, tuning });
        const tiles = await s.generate(list);
        let hiH = -Infinity;
        let at = new Vec3d();
        const p = new Vec3d();
        for (const t of tiles)
          for (let y = 0; y <= TILE_TEXELS; y++)
            for (let x = 0; x <= TILE_TEXELS; x++) {
              tileSampleDirection(t.key, x, y, p);
              if (Math.acos(Math.min(1, p.dot(topDir))) * R > 3000) continue;
              const z = t.height[tileSampleIndex(x, y)]!;
              if (z > hiH) {
                hiH = z;
                at = p.clone();
              }
            }
        ls.push(
          `| ${label} | ${hiH.toFixed(0)} | ${(Math.asin(at.y) / DEG).toFixed(3)}°, ${(Math.atan2(at.x, at.z) / DEG).toFixed(3)}° |`,
        );
        s.dispose();
      }
      writeFileSync(
        join(out, 'summit.md'),
        `# The summit's height (WP-2.71)\n\n${ls.join('\n')}\n`,
      );
      console.log(ls.join('\n'));
    }
  }

  if (modes.includes('spikes')) {
    const md = [
      `# Spike check (WP-2.71): generator 17's kernel against the layered rock's remap`,
      '',
      `Per seed, level-6 land tiles at a fixed stride over the land; a tile counts where a figure grows by more than ${(flag * 100).toFixed(0)}% and 5 m. Local relief: the 95th percentile of max − min in 8 × 8-sample windows (about 380 m). Needles: samples the highest within 3 samples, 40 m over that window's mean. Δh: after − before over every 7th sample.`,
      '',
      '| Seed | Tiles | max grows | p99 grows | relief grows | local relief grows | more needles | tiles flagged | Δh p1 / p50 / p99 (m) | Δh least / most (m) | local relief change, median / p90 |',
      '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- | --- |',
      ...spikeSummary,
      '',
      '## Tiles flagged',
      '',
      '| Seed | Tile | Center | Growth |',
      '| --- | --- | --- | --- |',
      ...spikeLines,
      '',
      ...lines,
      '',
    ];
    writeFileSync(join(out, 'spikes.md'), md.join('\n'));
  } else if (lines.length) writeFileSync(join(out, 'cost.md'), lines.join('\n') + '\n');

  if (modes.includes('stations')) {
    const file = join(out, 'layered-views.json');
    if (existsSync(file)) {
      console.log(`${file} exists: the views keep their poses`);
      return;
    }
    const views: unknown[] = [];
    const report: string[] = [];
    for (const kind of ['mesa-edge', 'cuesta', 'hogback'] as const) {
      const list = cands
        .filter((c) => c.kind === kind)
        .sort((a, b) => b.score - a.score)
        .slice(0, Number(env.CANDIDATES ?? 12));
      let pick: { c: Cand; station: Vec3d; gain: number; drop: number; risers: number } | null =
        null;
      for (const c of list) {
        const s = synthsBySeed.get(c.seed)!;
        const R = s.R;
        // The level-6 tiles within 2 km of the cell.
        const keys = new Map<string, TileKey>();
        for (let a = 0; a < 12; a++)
          for (let r = 0; r <= 2000; r += 250) {
            const k = tileForDirection(offsetPoint(c.d, (a * Math.PI) / 6, r, 0, R).normalize(), 6);
            keys.set(tileKeyString(k), k);
          }
        const list6 = [...keys.values()];
        const [a, b] = [await s.before.generate(list6), await s.after.generate(list6)];
        const spacing = ((Math.PI / 2) * R) / (TILE_TEXELS << 6);
        let bestGain = 0;
        let bestDrop = 0;
        // Riser samples: steep after, steepened by the remap, lowered 10 m or more.
        let risers = 0;
        let station: Vec3d | null = null;
        const p = new Vec3d();
        for (let t = 0; t < list6.length; t++)
          for (let y = 1; y < TILE_TEXELS - 1; y++)
            for (let x = 1; x < TILE_TEXELS - 1; x++) {
              const slope = (hh: Float32Array) =>
                Math.hypot(
                  hh[tileSampleIndex(x + 1, y)]! - hh[tileSampleIndex(x - 1, y)]!,
                  hh[tileSampleIndex(x, y + 1)]! - hh[tileSampleIndex(x, y - 1)]!,
                ) /
                (2 * spacing);
              const sb = slope(b[t]!.height);
              const sa = slope(a[t]!.height);
              if (b[t]!.height[tileSampleIndex(x, y)]! <= 2) continue;
              if (
                sb > 0.6 &&
                sb - sa > 0.3 &&
                a[t]!.height[tileSampleIndex(x, y)]! - b[t]!.height[tileSampleIndex(x, y)]! > 10
              ) {
                tileSampleDirection(list6[t]!, x, y, p);
                if (Math.acos(Math.min(1, p.dot(c.road))) * R < 2500) risers++;
              }
              if (sb > 0.8 && sb - sa > bestGain) {
                tileSampleDirection(list6[t]!, x, y, p);
                if (Math.acos(Math.min(1, p.dot(c.d))) * R > 2000) continue;
                if (Math.acos(Math.min(1, p.dot(c.road))) * R > 2500) continue;
                bestGain = sb - sa;
                bestDrop =
                  a[t]!.height[tileSampleIndex(x, y)]! - b[t]!.height[tileSampleIndex(x, y)]!;
                station = p.clone();
              }
            }
        console.log(
          `${kind} ${c.seed} ${c.cap}/${c.soft}: slope gain ${bestGain.toFixed(2)}, ${risers} riser samples`,
        );
        if (station && (!pick || risers > pick.risers))
          pick = { c, station, gain: bestGain, drop: bestDrop, risers };
      }
      if (!pick) {
        report.push(`${kind}: none found`);
        continue;
      }
      const { c, station } = pick;
      const s = synthsBySeed.get(c.seed)!;
      const R = s.R;
      const sampler = async (q: Vec3d) => {
        const k = tileForDirection(q, 6);
        const [t] = await s.after.generate([k]);
        const uv = directionToCubeFace(q);
        const size = TILE_TEXELS * 64;
        const x = Math.round(uv.u * size - k.x * TILE_TEXELS);
        const y = Math.round(uv.v * size - k.y * TILE_TEXELS);
        return Math.max(
          0,
          t!.height[
            tileSampleIndex(
              Math.min(TILE_TEXELS, Math.max(0, x)),
              Math.min(TILE_TEXELS, Math.max(0, y)),
            )
          ]!,
        );
      };
      const target = await sampler(station);
      const ll = (q: Vec3d) => ({ lat: Math.asin(q.y), lon: Math.atan2(q.x, q.z) });
      const fromRoad = c.road.dot(station) < Math.cos(150 / R) ? bearing(c.road, station) : 0;
      const pose = async (eye: Vec3d, up: number) => {
        const g = await sampler(eye);
        const dist = Math.max(1, Math.acos(Math.min(1, eye.dot(station))) * R);
        return {
          ...ll(eye),
          heading: bearing(eye, station),
          pitch: Math.max(-25 * DEG, Math.min(15 * DEG, Math.atan2(target - (g + up), dist))),
        };
      };
      const walk = await pose(c.road, 1.7);
      const near = offsetPoint(station, fromRoad, -300, 0, R).normalize();
      const far = offsetPoint(station, fromRoad, -3000, 0, R).normalize();
      const roadDist = Math.acos(Math.min(1, c.road.dot(station))) * R;
      views.push({
        seed: c.seed,
        kind,
        lowSun: true,
        changed: `${c.cap} over ${c.soft}, dip ${c.dip.toFixed(1)}°, ${c.setting}`,
        capLowering: Math.round(c.capL),
        roadDistance: Math.round(roadDist),
        walk: { ...walk, pitch: walk.pitch / 2, height: 1.7 },
        near: { ...(await pose(near, 60)), ground: 60 },
        far: { ...(await pose(far, 500)), ground: 500 },
      });
      report.push(
        `${kind}: seed ${c.seed} at ${(Math.asin(station.y) / DEG).toFixed(3)}°, ${(Math.atan2(station.x, station.z) / DEG).toFixed(3)}°, ${c.cap} over ${c.soft} (the cap's lowering ${c.capL.toFixed(0)} m), dip ${c.dip.toFixed(1)}°, ${c.setting}; the road ${roadDist.toFixed(0)} m off; slope +${pick.gain.toFixed(2)} at the station, lowered ${pick.drop.toFixed(0)} m; ${pick.risers} riser samples within 2.5 km of the road`,
      );
    }
    writeFileSync(file, JSON.stringify(views, null, 2) + '\n');
    writeFileSync(
      join(out, 'stations.md'),
      `# The layered rock's stations (WP-2.71)\n\n${report.map((r) => `- ${r}`).join('\n')}\n`,
    );
    console.log(report.join('\n'));
  }
}, 14_400_000);
