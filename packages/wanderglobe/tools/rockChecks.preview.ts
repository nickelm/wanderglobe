/**
 * P-040's dip and continuity checks for the rock paint (WP-2.74), on the CPU's tile meshes
 * (`buildTileMesh`, the twin of the detail kernel) round the layered stations of WP-2.71
 * (tools/out/wp271/layered-views.json: a mesa edge, a cuesta and a hogback).
 *
 *   npx vitest run --config vitest.tools.config.ts tools/rockChecks.preview.ts
 *
 * Env: VIEWS_FILE (tools/out/wp271/layered-views.json), LEVEL (10: about 12 m between
 * vertices), RING (2: tiles each way round the station's), STEEP (30: the least slope, deg, of a
 * face the dip check reads), GRES (512), OUT (tools/out/wp274; `checks.md`, appended), BED=0 (the
 * strata read with level beds, as without a record).
 *
 * - dip: every mesh triangle steeper than STEEP whose vertices share a column and a domain: the
 *   bands' direction on the face (the face normal × the gradient of s over the triangle) against
 *   the bed plane's trace on it (the face normal × the bed plane's normal, from the rock
 *   function's `planeAt`), and, for comparison, the trace of a level plane (the old bands,
 *   which followed the height). The angle's median, 90th percentile and the share within 5°.
 * - continuity: s − h (the bands' place relative to the beds, which the ground moves through)
 *   at vertices two meshes share: the same level across a tile edge (also across a data tile's
 *   edge) and a child against its parent (its even vertices); the largest difference (m).
 */
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { latLonToDirection } from '../src/core/coords';
import { neighborTile, parentTile, tileForDirection, tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { offsetPoint } from '../src/world/edits/frame';
import { bedSlopeTable } from '../src/world/geology/layeredRock';
import { RockFunction } from '../src/world/geology/rockAt';
import { decodeStrata, TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { buildTileMesh, dataTileFor } from '../src/render/common/terrain/tileMesh';
import type { TileMeshData } from '../src/render/common/terrain/tileMesh';
import { TILE_SEGMENTS } from '../src/render/common/terrain/quadtree';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

type Pose = { lat: number; lon: number; heading: number };
type View = { seed: string; kind: string; changed?: string; roadDistance?: number; walk: Pose };

const V = TILE_SEGMENTS + 1;

function pct(a: number[], q: number): number {
  if (a.length === 0) return NaN;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
}

it('checks the bands against the beds and across tiles', async () => {
  const env = process.env;
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'wp274');
  mkdirSync(out, { recursive: true });
  const views = JSON.parse(
    readFileSync(
      env.VIEWS_FILE ?? join(import.meta.dirname, 'out', 'wp271', 'layered-views.json'),
      'utf8',
    ),
  ) as View[];
  const level = Number(env.LEVEL ?? 10);
  const ring = Number(env.RING ?? 2);
  const steep = Number(env.STEEP ?? 30) * DEG;
  const gres = Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
  const lines: string[] = [
    `\n## ${new Date().toISOString().slice(0, 16)}: level ${level}, ring ${ring}, faces over ${(steep / DEG).toFixed(0)}°\n`,
    '| station | faces | dip (record) | bands vs bed trace: median, p90, within 5° | level trace vs bed trace: median, p90 | edge Δ(s−h) max (m) | parent Δ(s−h) max (m) |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  ];
  const seeds = [...new Set(views.map((v) => v.seed))];
  for (const name of seeds) {
    const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: name });
    const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
    const R = params.radius;
    const { world, global } = await previewWorld(gpu, params, COARSE_RESOLUTION, gres, built.graph);
    const index = new RiverIndex(global.finish.rivers, {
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
    });
    const rocks = new RockFunction(global.geology!);
    const detail = new Noise3(rng(params.seed, 'render-detail'));
    const bed = { table: bedSlopeTable(global.geology!), radius: R };
    const dataCache = new Map<string, TileData>();
    const dataOf = async (k: TileKey) => {
      const key = tileKeyString(k);
      let d = dataCache.get(key);
      if (!d) {
        d = (await synth.generate([k]))[0]!;
        dataCache.set(key, d);
      }
      return d;
    };
    const meshOf = async (t: TileKey): Promise<TileMeshData> => {
      const data = await dataOf(dataTileFor(t));
      const p = parentTile(t);
      const parentData = p ? await dataOf(dataTileFor(p)) : null;
      return buildTileMesh(
        t,
        { data, parentData },
        {
          radius: R,
          reliefScale: params.reliefScale,
          mode: 'biome',
          detail,
          lakeShore: true,
          bedSlopes: env.BED === '0' ? null : bed,
        },
      );
    };
    const pos = (m: TileMeshData, v: number, o = new Vec3d()) =>
      o.set(
        m.origin.x + m.base[3 * v]! + m.up[3 * v]! * m.height[v]!,
        m.origin.y + m.base[3 * v + 1]! + m.up[3 * v + 1]! * m.height[v]!,
        m.origin.z + m.base[3 * v + 2]! + m.up[3 * v + 2]! * m.height[v]!,
      );
    const sMinusH = (m: TileMeshData, v: number) => decodeStrata(m.strata[v]!).s - m.height[v]!;

    for (const view of views.filter((v) => v.seed === name)) {
      const walk = latLonToDirection(view.walk.lat, view.walk.lon);
      const station = offsetPoint(
        walk,
        view.walk.heading,
        view.roadDistance ?? 0,
        0,
        R,
      ).normalize();
      const center = tileForDirection(station, level);
      const meshes = new Map<string, TileMeshData>();
      const tiles: TileKey[] = [];
      for (let dy = -ring; dy <= ring; dy++)
        for (let dx = -ring; dx <= ring; dx++) {
          const t = neighborTile(center, dx, dy);
          if (t.face !== center.face) continue;
          tiles.push(t);
          meshes.set(tileKeyString(t), await meshOf(t));
        }
      // ---- dip
      const angles: number[] = [];
      const level0: number[] = [];
      const a = new Vec3d();
      const b = new Vec3d();
      const c = new Vec3d();
      const e1 = new Vec3d();
      const e2 = new Vec3d();
      const n = new Vec3d();
      const up = new Vec3d();
      const grad = new Vec3d();
      const tmp = new Vec3d();
      const d = new Vec3d();
      const nb = new Vec3d();
      const east = new Vec3d();
      const north = new Vec3d();
      const angleOf = (u: Vec3d, w: Vec3d) => {
        const cos = Math.abs(u.dot(w)) / Math.max(1e-12, u.length() * w.length());
        return Math.acos(Math.min(1, cos)) / DEG;
      };
      let dipSum = 0;
      let dipCount = 0;
      for (const t of tiles) {
        const m = meshes.get(tileKeyString(t))!;
        for (let j = 0; j < TILE_SEGMENTS; j++)
          for (let i = 0; i < TILE_SEGMENTS; i++)
            for (const tri of [
              [j * V + i, j * V + i + 1, (j + 1) * V + i],
              [(j + 1) * V + i + 1, (j + 1) * V + i, j * V + i + 1],
            ]) {
              const [va, vb, vc] = tri as [number, number, number];
              const sa = decodeStrata(m.strata[va]!);
              const sb = decodeStrata(m.strata[vb]!);
              const sc = decodeStrata(m.strata[vc]!);
              if (sa.domain < 0 || sa.code !== sb.code || sa.code !== sc.code) continue;
              pos(m, va, a);
              pos(m, vb, b);
              pos(m, vc, c);
              up.copy(a).add(b).add(c).normalize();
              e1.copy(b).sub(a);
              e2.copy(c).sub(a);
              n.copy(e1).cross(e2).normalize();
              if (n.dot(up) < 0) n.scale(-1);
              if (n.dot(up) > Math.cos(steep)) continue;
              // The domain at the triangle's corners.
              const k = rocks.domainAt(a.clone().normalize());
              if (rocks.domainAt(b.clone().normalize()) !== k) continue;
              if (rocks.domainAt(c.clone().normalize()) !== k) continue;
              // The gradient of s in the triangle's plane: solve over its two edges.
              const ds1 = sb.s - sa.s;
              const ds2 = sc.s - sa.s;
              const g11 = e1.dot(e1);
              const g12 = e1.dot(e2);
              const g22 = e2.dot(e2);
              const det = g11 * g22 - g12 * g12;
              const x1 = (ds1 * g22 - ds2 * g12) / det;
              const x2 = (ds2 * g11 - ds1 * g12) / det;
              grad.copy(e1).scale(x1).addScaled(e2, x2);
              if (grad.length() < 1e-3) continue;
              const band = tmp.copy(n).cross(grad);
              // The bed plane's normal: its height's gradient over 10 m east and north.
              d.copy(up);
              east.set(0, 1, 0).cross(d).normalize();
              north.copy(d).cross(east).normalize();
              const p0 = rocks.planeAt(k, d);
              const step = 10;
              const pe = rocks.planeAt(
                k,
                d
                  .clone()
                  .addScaled(east, step / R)
                  .normalize(),
              );
              const pn = rocks.planeAt(
                k,
                d
                  .clone()
                  .addScaled(north, step / R)
                  .normalize(),
              );
              const ge = (pe - p0) / step;
              const gn = (pn - p0) / step;
              nb.copy(d).addScaled(east, -ge).addScaled(north, -gn).normalize();
              const trace = n.clone().cross(nb);
              const flat = n.clone().cross(d);
              // A face parallel to the beds has no trace; skip faces within 10° of it.
              if (trace.length() < Math.sin(10 * DEG)) continue;
              angles.push(angleOf(band, trace));
              level0.push(angleOf(flat, trace));
              dipSum += Math.atan(Math.hypot(ge, gn)) / DEG;
              dipCount++;
            }
      }
      // ---- continuity: same level across tile edges, child against parent.
      let edge = 0;
      for (const t of tiles) {
        const m = meshes.get(tileKeyString(t))!;
        const right = meshes.get(tileKeyString(neighborTile(t, 1, 0)));
        const below = meshes.get(tileKeyString(neighborTile(t, 0, 1)));
        for (let q = 0; q < V; q++) {
          if (right)
            edge = Math.max(
              edge,
              Math.abs(sMinusH(m, q * V + TILE_SEGMENTS) - sMinusH(right, q * V)),
            );
          if (below)
            edge = Math.max(edge, Math.abs(sMinusH(m, TILE_SEGMENTS * V + q) - sMinusH(below, q)));
        }
      }
      let parentMax = 0;
      const pk = parentTile(center)!;
      const pm = await meshOf(pk);
      const ox = (center.x & 1) * (TILE_SEGMENTS / 2);
      const oy = (center.y & 1) * (TILE_SEGMENTS / 2);
      const cm = meshes.get(tileKeyString(center))!;
      for (let j = 0; j < V; j += 2)
        for (let i = 0; i < V; i += 2) {
          const cv = j * V + i;
          const pv = (oy + j / 2) * V + ox + i / 2;
          if (decodeStrata(cm.strata[cv]!).code !== decodeStrata(pm.strata[pv]!).code) continue;
          parentMax = Math.max(parentMax, Math.abs(sMinusH(cm, cv) - sMinusH(pm, pv)));
        }
      const within = angles.filter((x) => x <= 5).length / Math.max(1, angles.length);
      lines.push(
        `| ${name} ${view.kind} | ${angles.length} | ${(dipSum / Math.max(1, dipCount)).toFixed(1)}° | ` +
          `${pct(angles, 0.5).toFixed(2)}°, ${pct(angles, 0.9).toFixed(2)}°, ${(100 * within).toFixed(1)}% | ` +
          `${pct(level0, 0.5).toFixed(1)}°, ${pct(level0, 0.9).toFixed(1)}° | ${edge.toFixed(3)} | ${parentMax.toFixed(3)} |`,
      );
      console.log(lines[lines.length - 1]);
    }
  }
  appendFileSync(join(out, 'checks.md'), lines.join('\n') + '\n');
}, 7_200_000);
