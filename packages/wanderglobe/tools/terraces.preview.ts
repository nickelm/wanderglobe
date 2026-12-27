/**
 * The terraces' flights per seed (WP-2.64b): the plan's line, every terraced settlement's flights,
 * the review views of a grassy and a stone-faced terrace village, and (COST=1) the edits' cost on
 * the tiles that hold terraces against the same tiles without them and against tiles that hold none.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/terraces.preview.ts
 *
 * Env: SEED (1983), GRES, ALIGN (the alignment record; default
 *   tools/out/wp2133/records/align-<seed>.v8), OUT (tools/out/wp264b), TERRACES=0 (the plan
 *   switched off: its line only), COST=1 (the cost, LEVELS 7,9,11,12, REPS 5, SETTLEMENTS 4 terraced
 *   villages and CONTROL 2 portal sites of tools/bench/edits.json), TAG (the cost's label),
 *   EDGE=stone|grassy|stone,grassy (that kind's views from a village's edge, not from its road).
 *
 * Writes OUT/terraces-<seed>.md (the line and the flights per settlement), OUT/views-<seed>.json
 * (the free camera's `cam=` per view, as VIEWS=berms with BERM_VIEWS takes them: each village from
 * its road, or from its edge where no aligned road passes, from 300 m and from a kilometer) and,
 * with COST=1, OUT/cost-<seed>-<TAG>.json.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { tileForDirection, tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import {
  globalMapSampler,
  TerrainEdits,
  terrainEditsFor,
  WONDER_SITE_RADIUS,
} from '../src/world/edits';
import type { TerraceFlight } from '../src/world/edits';
import { localFrame } from '../src/world/edits/frame';
import {
  BOUNDARY_STYLE_NAMES,
  planWorldTerraces,
  settlementFields,
  terraceAvoid,
  terraceLine,
  TERRACE_PLAN,
} from '../src/world/farmland';
import { settlementKind, VILLAGE_MIN_POPULATION } from '../src/world/graph/graph';
import { builtUpRadius } from '../src/world/graph/urban';
import { TileSynthesizer } from '../src/world/gpu/tileSynth';
import { TilePagePool, TileSamplePool } from '../src/world/gpu/tilePages';
import {
  alignedPoint,
  alignmentCorridors,
  linksByLine,
  mouthTerraform,
} from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import {
  drawnGroundSampler,
  drawnTileOf,
  PROFILE_GROUND_LEVEL,
  renderDetailNoise,
} from '../src/world/networks/fineGround';
import { NETWORK } from '../src/world/networks/link';
import { boreHolds, tunnelInteriors, tunnelRecords } from '../src/world/networks/tunnels';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { GENERATOR_VERSION } from '../src/world/worldStore';
import { sitedWonders, wonderWet } from '../src/world/gpu/tileWonders';
import {
  buildTileMesh,
  dataTileFor,
  renderDetailOctaves,
} from '../src/render/common/terrain/tileMesh';
import type { MeshOptions } from '../src/render/common/terrain/tileMesh';
import { TileDetailKernel } from '../src/render/common/terrain/detailKernel';
import { SLOT_BYTES } from '../src/render/common/terrain/cutGrid';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

const env = process.env;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length === 0 ? 0 : s[Math.floor(s.length / 2)]!;
};
const latLon = (d: Readonly<Vec3d>): [number, number] => [
  Math.asin(Math.max(-1, Math.min(1, d.y))) / DEG,
  Math.atan2(d.x, d.z) / DEG,
];
function headingOf(p: Readonly<Vec3d>, t: Readonly<Vec3d>): number {
  const { east, north } = localFrame(p);
  return (Math.atan2(t.dot(east), t.dot(north)) / DEG + 360) % 360;
}

it('plans the terraces, lists them and lays out the views', { timeout: 7_200_000 }, async () => {
  const seed = Number(env.SEED ?? 1983);
  const out = env.OUT ?? join(import.meta.dirname!, 'out', 'wp264b');
  mkdirSync(out, { recursive: true });
  if (env.TERRACES === '0') TERRACE_PLAN.enabled = false;
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const R = params.radius;
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter');
  const { world, global } = await previewWorld(
    gpu,
    params,
    COARSE_RESOLUTION,
    Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
    built.graph,
  );
  const g = built.graph;
  const s = g.settlements;
  const alignFile =
    env.ALIGN ?? join(import.meta.dirname!, 'out', 'wp2133', 'records', `align-${seed}.v8`);
  const al = existsSync(alignFile) ? (deserialize(readFileSync(alignFile)) as Alignments) : null;
  const riverIndex = new RiverIndex(global.finish.rivers, {
    height: global.height,
    radius: R,
    lakeDepth: global.finish.drainage.lakeDepth,
    channels: global.finish.channels,
  });
  const base = globalMapSampler(global.height, global.n);
  const wonders = sitedWonders(g, R, base, wonderWet(global));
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
    valleyFloor: global.finish.display.valleyFloor,
    lithology: global.finish.lithology,
    geology: global.geology,
    province: global.finish.province,
    basinCell: global.finish.drainage.basinCell,
    basinLevel: global.finish.drainage.basinLevel,
    index: riverIndex,
  });
  const maps = { ...world.maps, resolution: world.info.resolution };
  const plan = await planWorldTerraces({
    graph: g,
    maps,
    radius: R,
    seed: params.seed,
    synthesize: async (keys) => (await synth.generate(keys)).map(drawnTileOf),
    rivers: riverIndex.segments,
    avoid: terraceAvoid(
      al ? mouthTerraform(al) : [],
      wonders.map((w) => ({ dir: w.dir, radius: WONDER_SITE_RADIUS[w.kind] ?? 0 })),
    ),
  });
  const line = terraceLine(plan);
  console.log(line);
  const fields = settlementFields(g, maps, R, params.seed);

  // The list per settlement.
  const by = new Map<number, TerraceFlight[]>();
  for (const f of plan.flights) {
    let l = by.get(f.settlement);
    if (!l) by.set(f.settlement, (l = []));
    l.push(f);
  }
  const md: string[] = [`# Terraces, seed ${seed}`, '', line, ''];
  md.push(
    '| # | name | kind | lat | lon | boundary | flights | rise (m) | tread at the median slope (m) | slopes (%) | risers |',
  );
  md.push('|---:|---|---|---:|---:|---|---:|---:|---:|---|---|');
  for (const [k, fl] of [...by.entries()].sort((a, b) => a[0] - b[0])) {
    const p = new Vec3d(s.points[k * 3]!, s.points[k * 3 + 1]!, s.points[k * 3 + 2]!);
    const [la, lo] = latLon(p);
    const slopes = fl.map((f) => f.slope).sort((a, b) => a - b);
    const med = slopes[Math.floor(slopes.length / 2)]!;
    md.push(
      `| ${k} | ${s.names[k]} | ${settlementKind(s.population[k]!)} | ${la.toFixed(4)} | ${lo.toFixed(4)} | ` +
        `${BOUNDARY_STYLE_NAMES[fields.boundary[k]!]} | ${fl.length} | ${fl[0]!.step.toFixed(2)} | ` +
        `${(fl[0]!.step / med).toFixed(1)} | ${(slopes[0]! * 100).toFixed(0)}–${(slopes[slopes.length - 1]! * 100).toFixed(0)} | ` +
        `${fl[0]!.stone ? 'stone' : 'grassy'} |`,
    );
  }
  writeFileSync(join(out, `terraces-${seed}.md`), md.join('\n') + '\n');

  // The views: the grassy and the stone-faced village with the most flights by a road.
  const views: { seed: string; name: string; cam: number[]; look: string }[] = [];
  if (al) {
    const roads = linksByLine(al, NETWORK.Road);
    // The drawn ground with the flights at a direction (the coarse map is meters off it).
    const noise = renderDetailNoise(params.seed);
    const stepped = new TerrainEdits({ radius: R, terraces: plan.flights });
    const drawnAt = async (d: Vec3d): Promise<number> => {
      const key = tileForDirection(d, PROFILE_GROUND_LEVEL);
      const [tile] = await synth.generate([key]);
      const ground = drawnGroundSampler(new Map([[tileKeyString(key), tile!.height]]), R, noise);
      const h = ground.height(d);
      return stepped.apply(d, h);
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
    for (const stone of [false, true]) {
      let best: { k: number; at: Vec3d; design: number; near: Vec3d[] } | null = null;
      // EDGE=stone (or grassy, or both): that kind seen from a village's edge, not its road.
      const edge = (env.EDGE ?? '').split(',').includes(stone ? 'stone' : 'grassy');
      for (const [k, fl] of edge ? [] : by) {
        if (s.population[k]! < VILLAGE_MIN_POPULATION || fl[0]!.stone !== stone) continue;
        const c = new Vec3d(s.points[k * 3]!, s.points[k * 3 + 1]!, s.points[k * 3 + 2]!);
        const centers = fl.map((f) => new Vec3d(f.center.x, f.center.y, f.center.z));
        for (const link of roads.values()) {
          const o = al.offsets[link]!;
          const e = al.offsets[link + 1]!;
          for (let q = o; q < e; q += 2) {
            const at = alignedPoint(al, link, q);
            if (at.distanceTo(c) * R > 1400) continue;
            const near = centers.filter((x) => {
              const d = x.distanceTo(at) * R;
              return d > 120 && d < 420;
            });
            if (!best || near.length > best.near.length)
              best = { k, at, design: al.design[q]!, near };
          }
        }
      }
      // No village of the kind by an aligned road: the one with the most flights near it, seen
      // from its middle (its own lanes) at walking height.
      let from = 'its road';
      if (!best || best.near.length === 0) {
        best = null;
        for (const [k, fl] of by) {
          if (s.population[k]! < VILLAGE_MIN_POPULATION || fl[0]!.stone !== stone) continue;
          const c = new Vec3d(s.points[k * 3]!, s.points[k * 3 + 1]!, s.points[k * 3 + 2]!);
          const near = fl
            .map((f) => new Vec3d(f.center.x, f.center.y, f.center.z))
            .filter((x) => x.distanceTo(c) * R < 700);
          if (!best || near.length > best.near.length) best = { k, at: c, design: 0, near };
        }
        if (best && best.near.length > 0) {
          // Step out of the village toward its nearest flight, past its built-up ground, and
          // look at the flights near that point.
          const c = best.at;
          const first = best.near.reduce((a, b) => (a.distanceTo(c) < b.distanceTo(c) ? a : b));
          const toward = first.clone().sub(c);
          toward.addScaled(c, -toward.dot(c)).normalize();
          const r = builtUpRadius(s.population[best.k]!) + 20;
          const at = c
            .clone()
            .addScaled(toward, r / R)
            .normalize();
          best.near = best.near.filter((x) => {
            const d = x.distanceTo(at) * R;
            return d > 100 && d < 500 && x.clone().sub(at).dot(toward) > 0;
          });
          best.at = at;
          best.design = Math.max(0, await drawnAt(best.at));
        }
        from = 'the edge of the village';
      }
      if (!best || best.near.length === 0) continue;
      const { k, at, design, near } = best;
      const mid = new Vec3d();
      for (const x of near) mid.add(x);
      mid.normalize();
      const g0 = Math.max(0, base(mid));
      const name = s.names[k]!;
      const kind = stone ? 'stone' : 'grassy';
      console.log(`${kind} terraces: settlement ${k} ${name}, ${near.length} flights by ${from}`);
      views.push({
        seed: String(seed),
        name: `terraces-${kind}-road`,
        cam: [...pose(at, design + 1.8, mid, g0, 60).slice(0, 4), -4, 60],
        look: `${name}'s ${kind} terraces from ${from}`,
      });
      const side = mid.clone().sub(at);
      side.addScaled(at, -side.dot(at)).normalize();
      const from300 = mid
        .clone()
        .addScaled(side, -300 / R)
        .normalize();
      views.push({
        seed: String(seed),
        name: `terraces-${kind}-300`,
        cam: pose(from300, Math.max(0, base(from300)) + 120, mid, g0, 60),
        look: `${name}'s ${kind} terraces from 300 m at a low sun`,
      });
      const from1k = mid
        .clone()
        .addScaled(side, -1000 / R)
        .normalize();
      views.push({
        seed: String(seed),
        name: `terraces-${kind}-1km`,
        cam: pose(from1k, Math.max(0, base(from1k)) + 260, mid, g0, 50),
        look: `${name}'s ${kind} terraces from a kilometer`,
      });
    }
    writeFileSync(join(out, `views-${seed}.json`), JSON.stringify(views, null, 1) + '\n');
    for (const v of views) console.log(`${v.name}: CAM=${v.cam.join(',')}  ${v.look}`);
  }

  if (env.COST !== '1' || !al) return;
  // The cost: the same tiles with the terraces, without them, and without any edit.
  const records = tunnelRecords(al);
  const parts = {
    radius: R,
    channels: riverIndex,
    corridors: alignmentCorridors(al, params.seed, global.geology ?? null),
    mouths: mouthTerraform(al),
    bores: boreHolds(records),
    interiors: tunnelInteriors(records, R),
  };
  const a0 = performance.now();
  const without = terrainEditsFor(parts);
  const a1 = performance.now();
  const withT = terrainEditsFor({ ...parts, terraces: plan.flights });
  const a2 = performance.now();
  const levels = (env.LEVELS ?? '7,9,11,12').split(',').map(Number);
  const reps = Number(env.REPS ?? 5);
  const tiles = new Map<string, { key: TileKey; site: string; terraced: boolean }>();
  const picks = [...by.entries()]
    .filter(([k]) => s.population[k]! >= VILLAGE_MIN_POPULATION)
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, Number(env.SETTLEMENTS ?? 4));
  for (const [k, fl] of picks) {
    const c = new Vec3d();
    for (const f of fl) c.add(new Vec3d(f.center.x, f.center.y, f.center.z));
    c.normalize();
    // The flight nearest the centroid.
    const f0 = fl.reduce((a, b) =>
      new Vec3d(a.center.x, a.center.y, a.center.z).distanceTo(c) <
      new Vec3d(b.center.x, b.center.y, b.center.z).distanceTo(c)
        ? a
        : b,
    );
    const d = new Vec3d(f0.center.x, f0.center.y, f0.center.z);
    for (const L of levels) {
      const t = tileForDirection(d, L);
      tiles.set(tileKeyString(t), { key: t, site: `${s.names[k]}`, terraced: true });
    }
  }
  const sites = JSON.parse(
    readFileSync(join(import.meta.dirname!, 'bench', 'edits.json'), 'utf8'),
  ) as {
    seeds: Record<string, { sites: { kind: string; name: string; lat: number; lon: number }[] }>;
  };
  for (const site of (sites.seeds[String(seed)]?.sites ?? [])
    .filter((x) => x.kind === 'portal')
    .slice(0, Number(env.CONTROL ?? 2))) {
    const d = latLonToDirection(site.lat * DEG, site.lon * DEG);
    for (const L of levels) {
      const t = tileForDirection(d, L);
      tiles.set(tileKeyString(t), { key: t, site: site.name, terraced: false });
    }
  }
  const pages = new TilePagePool(global.grid.gpu, 4, R);
  const samples = new TileSamplePool(global.grid.gpu, 4);
  const detail = new Noise3(rng(params.seed, 'render-detail'));
  const kernelOpts = {
    radius: R,
    reliefScale: params.reliefScale,
    detail,
    octaves: (level: number) => renderDetailOctaves(level, R).length,
    geology: global.geology,
    anchorGround: base,
  };
  const kT = new TileDetailKernel(global.grid.gpu, samples, pages, { ...kernelOpts, edits: withT });
  const kN = new TileDetailKernel(global.grid.gpu, samples, pages, {
    ...kernelOpts,
    edits: without,
  });
  const kP = new TileDetailKernel(global.grid.gpu, samples, pages, kernelOpts);
  const slot = global.grid.gpu.storage(SLOT_BYTES, 'terrace.cost.slot');
  const rows: Record<string, number | string | boolean>[] = [];
  for (const { key, site, terraced } of tiles.values()) {
    const dk = dataTileFor(key);
    const [res] = await synth.synthesize(
      [{ key: dk, page: null, cpu: true, samples: 0 }],
      pages,
      samples,
    );
    const data = res!.data!;
    const src = { dataKey: dk, dataSlot: 0, parentPage: null };
    const lists = withT.tileLists(key);
    const terracePieces = lists
      ? Array.from(lists.pieces).filter(
          (p) => withT.stack.opSource[withT.stack.pieceOp[p]!]!.kind === 'terrace',
        ).length
      : 0;
    // The three kernels in turns, so none gains from another's warm caches.
    const ks = [kT, kN, kP];
    for (const k of ks) await k.build(key, src, slot, 0);
    const tg: number[][] = [[], [], []];
    for (let r = 0; r < reps; r++)
      for (let j = 0; j < 3; j++) {
        const kk = (j + r) % 3;
        const t = performance.now();
        await ks[kk]!.build(key, src, slot, 0);
        tg[kk]!.push(performance.now() - t);
      }
    const meshOpts: MeshOptions = {
      radius: R,
      reliefScale: params.reliefScale,
      mode: 'biome',
      detail,
      lakeShore: true,
    };
    const os: MeshOptions[] = [
      { ...meshOpts, edits: withT },
      { ...meshOpts, edits: without },
      meshOpts,
    ];
    const tc: number[][] = [[], [], []];
    for (let r = 0; r < Math.max(2, Math.floor(reps / 2)); r++)
      for (let j = 0; j < 3; j++) {
        const kk = (j + r) % 3;
        const t = performance.now();
        buildTileMesh(key, { data, parentData: null }, os[kk]!);
        tc[kk]!.push(performance.now() - t);
      }
    const row = {
      site,
      tile: tileKeyString(key),
      level: key.level,
      terraced,
      terracePieces,
      gpuTerraces: median(tg[0]!),
      gpuWithout: median(tg[1]!),
      gpuPlain: median(tg[2]!),
      cpuTerraces: median(tc[0]!),
      cpuWithout: median(tc[1]!),
      cpuPlain: median(tc[2]!),
    };
    rows.push(row);
    console.log(
      `${site} ${row.tile} L${row.level} (${terracePieces} terrace pieces): GPU ${row.gpuTerraces.toFixed(1)} / ` +
        `${row.gpuWithout.toFixed(1)} / ${row.gpuPlain.toFixed(1)} ms, CPU ${row.cpuTerraces.toFixed(1)} / ` +
        `${row.cpuWithout.toFixed(1)} / ${row.cpuPlain.toFixed(1)} ms (terraces / without / no edits)`,
    );
  }
  slot.destroy();
  kT.dispose();
  kN.dispose();
  kP.dispose();
  const sum = (f: (r: Record<string, number | string | boolean>) => boolean, k: string) =>
    rows.filter(f).reduce((a, r) => a + (r[k] as number), 0);
  const isT = (r: Record<string, number | string | boolean>) =>
    r.terraced === true && (r.terracePieces as number) > 0;
  const isC = (r: Record<string, number | string | boolean>) => !isT(r);
  const summary = {
    seed,
    tag: env.TAG ?? `g${GENERATOR_VERSION}`,
    plan: plan.stats,
    assemblyWithoutMs: a1 - a0,
    assemblyWithMs: a2 - a1,
    terraced: {
      tiles: rows.filter(isT).length,
      gpuTerraces: sum(isT, 'gpuTerraces'),
      gpuWithout: sum(isT, 'gpuWithout'),
      gpuPlain: sum(isT, 'gpuPlain'),
      cpuTerraces: sum(isT, 'cpuTerraces'),
      cpuWithout: sum(isT, 'cpuWithout'),
      cpuPlain: sum(isT, 'cpuPlain'),
    },
    control: {
      tiles: rows.filter(isC).length,
      gpuTerraces: sum(isC, 'gpuTerraces'),
      gpuWithout: sum(isC, 'gpuWithout'),
      cpuTerraces: sum(isC, 'cpuTerraces'),
      cpuWithout: sum(isC, 'cpuWithout'),
    },
  };
  console.log(JSON.stringify(summary, null, 1));
  writeFileSync(
    join(out, `cost-${seed}-${summary.tag}.json`),
    JSON.stringify({ summary, rows }, null, 1) + '\n',
  );
});
