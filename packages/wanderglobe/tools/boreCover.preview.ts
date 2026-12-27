/**
 * The drawn surface's cover over every bore (WP-2.89): where the renderer's
 * drawn ground — the baked synthesis of the pages, the render-detail octaves
 * and the analytic edits, exactly as `surfaceSampler` composes them for the
 * meshes — stands below a bore's shell, the tube shows as a dark streak. For
 * each tunnel record, this walks the bore and, at each station, sweeps a
 * lateral comb round the axis at the crown's and the floor's altitude: how far
 * the drawn ground within the bore's width stands below each is the breach.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/boreCover.preview.ts
 *   env: ALIGNMENTS (required), SEED (1983), TRES, GRES, MLEVEL (9), STEP (10),
 *        FADE (60), MARGIN (0.5), TUNNEL (one bore only)
 *
 * Output: a table on the console and tools/out/bore-cover-<seed>.md.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { testGpu } from '../tests/gpu/device';
import { buildWorld } from '../src/world/worldBuild';
import { DEFAULT_PLANET_PARAMS, DEFAULT_GLOBAL_RESOLUTION } from '../src/world/params';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { previewWorld } from './previewWorld';
import { RiverIndex } from '../src/world/riverIndex';
import { TileSynthesizer, TILE_SYNTH_TUNING } from '../src/world/gpu/tileSynth';
import {
  boreHolds,
  crownHeight,
  tunnelInteriors,
  tunnelPoint,
  tunnelRecords,
} from '../src/world/networks/tunnels';
import type { TileData } from '../src/world/gpu/tileSynth';
import { alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import { terrainEditsFor } from '../src/world/edits';
import { dataTileFor, surfaceSampler } from '../src/render/common/terrain/tileMesh';
import type { SurfaceSampler } from '../src/render/common/terrain/tileMesh';
import { directionToCubeFace } from '../src/core/coords';
import { tileForDirection, tileKeyString, TILE_TEXELS } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { Vec3d } from '../src/core/vec3d';
import type { Alignments } from '../src/world/networks/alignments';

it('measures the drawn cover over every bore', async () => {
  const file = process.env.ALIGNMENTS;
  if (!file) throw new Error('ALIGNMENTS=path to a saved record is required');
  const seed = process.env.SEED ?? '1983';
  const tres = Number(process.env.TRES ?? String(COARSE_RESOLUTION));
  const gres = Number(process.env.GRES ?? String(DEFAULT_GLOBAL_RESOLUTION));
  const mlevel = Number(process.env.MLEVEL ?? 9);
  const step = Number(process.env.STEP ?? 10);
  const fade = Number(process.env.FADE ?? 60);
  const margin = Number(process.env.MARGIN ?? 0.5);
  const only = process.env.TUNNEL !== undefined ? Number(process.env.TUNNEL) : null;

  if (process.env.SYNTH)
    Object.assign(TILE_SYNTH_TUNING, JSON.parse(process.env.SYNTH) as Record<string, number>);

  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const gpu = await testGpu();
  if (!gpu) return;
  const { world, global } = await previewWorld(gpu, params, tres, gres, built.graph);
  const al = deserialize(readFileSync(file)) as Alignments;
  const R = params.radius;
  const riverIndex = new RiverIndex(global.finish.rivers, {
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
    lithology: global.finish.lithology,
    geology: global.geology,
    province: global.finish.province,
    basinCell: global.finish.drainage.basinCell,
    basinLevel: global.finish.drainage.basinLevel,
    index: riverIndex,
  });
  const edits = terrainEditsFor({
    radius: R,
    channels: riverIndex,
    corridors: alignmentCorridors(al, params.seed),
    mouths: mouthTerraform(al),
    bores: boreHolds(tunnelRecords(al)),
    interiors: tunnelInteriors(tunnelRecords(al), R),
  });
  const opts = {
    radius: R,
    reliefScale: params.reliefScale,
    mode: 'height' as const,
    detail: new Noise3(rng(params.seed, 'render-detail')),
    edits,
  };

  const tunnels = tunnelRecords(al).filter((_, k) => only === null || k === only);

  // The drawn surface through the renderer's own CPU twin: the data tile at the
  // finest baked level, the render-detail octaves, then the edits.
  const dataTiles = new Map<string, TileData>();
  const samplers = new Map<string, SurfaceSampler>();
  const t9ByKey = new Map<string, TileKey>();
  const dataByKey = new Map<string, TileKey>();
  const uv = { face: 0 as never, u: 0, v: 0 };

  const samplerFor = (t9: TileKey): SurfaceSampler => {
    const ks = tileKeyString(t9);
    let s = samplers.get(ks);
    if (s) return s;
    const dk = dataTileFor(t9);
    const data = dataTiles.get(tileKeyString(dk));
    if (!data) throw new Error(`data tile ${tileKeyString(dk)} not generated`);
    s = surfaceSampler(t9, mlevel, data, opts);
    samplers.set(ks, s);
    return s;
  };

  /** Collects every tile the scan reads; call `resolve` once after collecting. */
  const collect = (dir: Vec3d): void => {
    const t9 = tileForDirection(dir, mlevel);
    const ks = tileKeyString(t9);
    t9ByKey.set(ks, t9);
    const dk = dataTileFor(t9);
    dataByKey.set(tileKeyString(dk), dk);
  };

  interface Station {
    bore: number;
    s: number;
    axisAlt: number;
    dirs: Float64Array;
  }
  const stations: Station[] = [];
  for (let k = 0; k < tunnels.length; k++) {
    const t = tunnels[k]!;
    const crown = crownHeight(t.halfWidth);
    const reach = t.halfWidth + 5;
    for (let s = t.s[0]!; s <= t.s[t.s.length - 1]! + 1e-9; s += step) {
      // The mouths' own shaping reaches this far in; the bore's cover is the question beyond it.
      if (s < t.portals[0]! + fade || s > t.portals[1]! - fade) continue;
      const a = tunnelPoint(t, s - 2, R, crown / 2);
      const b = tunnelPoint(t, s + 2, R, crown / 2);
      const axis = b.clone().sub(a).normalize();
      const mid = tunnelPoint(t, s, R, crown / 2);
      const up = mid.clone().scale(1 / mid.length());
      const upPerp = up.clone().addScaled(axis, -up.dot(axis)).normalize();
      const right = axis.clone().cross(upPerp).normalize();
      const list: number[] = [];
      for (let l = -reach; l <= reach + 1e-9; l += 2) {
        const p = mid.clone().addScaled(right, l);
        list.push(p.x, p.y, p.z);
        collect(p);
      }
      stations.push({ bore: k, s, axisAlt: mid.length() - R, dirs: new Float64Array(list) });
    }
  }

  // Generate the data tiles in batches, then build the samplers.
  const keys = [...dataByKey.values()];
  console.log(`${stations.length} stations on ${tunnels.length} bores, ${keys.length} data tiles`);
  const batch = 16;
  for (let i = 0; i < keys.length; i += batch) {
    const part = keys.slice(i, i + batch);
    const data = await synth.generate(part);
    data.forEach((t, j) => dataTiles.set(tileKeyString(part[j]!), t));
  }
  if (gpu.errors.length) throw new Error(gpu.errors.join(' | '));
  for (const t9 of t9ByKey.values()) samplerFor(t9);

  /** The drawn height at a direction. */
  const drawnAt = (dir: Vec3d): number => {
    const t9 = tileForDirection(dir, mlevel);
    directionToCubeFace(dir, uv);
    const d = TILE_TEXELS * (1 << mlevel);
    const sx = uv.u * d - t9.x * TILE_TEXELS;
    const sy = uv.v * d - t9.y * TILE_TEXELS;
    return samplerFor(t9)(sx, sy, dir);
  };

  // The breaches: how far the drawn ground within the bore's width stands below
  // the crown's and the floor's altitude.
  interface Stretch {
    bore: number;
    s0: number;
    s1: number;
    worst: number;
    at: number;
    kind: string;
  }
  const stretches: Stretch[] = [];
  let open: Stretch | null = null;
  let worstBore = 0;
  let worstDepth = 0;
  let exposedM = 0;
  const lines: string[] = [];
  const p = new Vec3d();
  for (const st of stations) {
    const t = tunnels[st.bore]!;
    const crown = crownHeight(t.halfWidth);
    const crownAlt = st.axisAlt + crown / 2;
    const floorAlt = st.axisAlt - crown / 2;
    let worstCrown = -Infinity;
    let worstFloor = -Infinity;
    const n = st.dirs.length / 3;
    for (let q = 0; q < n; q++) {
      p.set(st.dirs[q * 3]!, st.dirs[q * 3 + 1]!, st.dirs[q * 3 + 2]!).normalize();
      const h = drawnAt(p);
      if (crownAlt - h > worstCrown) worstCrown = crownAlt - h;
      if (floorAlt - h > worstFloor) worstFloor = floorAlt - h;
    }
    const breach = Math.max(worstCrown, worstFloor);
    const kind = worstFloor >= worstCrown - 1e-9 ? 'floor' : 'crown';
    if (breach > margin) {
      exposedM += step;
      if (breach > worstDepth) {
        worstDepth = breach;
        worstBore = st.bore;
      }
      if (open && open.bore === st.bore) open.s1 = st.s;
      else {
        if (open) stretches.push(open);
        open = { bore: st.bore, s0: st.s, s1: st.s, worst: breach, at: st.s, kind };
      }
      if (breach > open.worst) {
        open.worst = breach;
        open.at = st.s;
        open.kind = kind;
      }
      if (st.bore === 0)
        lines.push(
          `  s ${st.s.toFixed(0).padStart(5)}: drawn ground ${worstCrown.toFixed(1)} m below the crown, ` +
            `${worstFloor.toFixed(1)} m below the floor`,
        );
    } else if (open) {
      stretches.push(open);
      open = null;
    }
  }
  if (open) stretches.push(open);

  console.log(
    `drawn cover below the bore's shell (mesh level ${mlevel}, margin ${margin} m): ` +
      `${stretches.length} stretches, ${exposedM.toFixed(0)} m exposed, worst ${worstDepth.toFixed(1)} m on bore ${worstBore}`,
  );
  const rows: string[] = [];
  for (const g of stretches) {
    const t = tunnels[g.bore]!;
    rows.push(
      `| ${g.bore} | ${t.link} | ${t.length.toFixed(0)} | ${g.s0.toFixed(0)}–${g.s1.toFixed(0)} | ` +
        `${(g.s1 - g.s0 + step).toFixed(0)} | ${g.kind} | ${g.worst.toFixed(1)} at s ${g.at.toFixed(0)} |`,
    );
    console.log(
      `  bore ${String(g.bore).padStart(3)} (link ${String(t.link).padStart(4)}): s ${g.s0.toFixed(0)}–${g.s1.toFixed(0)} m, ` +
        `${g.kind} breached ${g.worst.toFixed(1)} m at s ${g.at.toFixed(0)}`,
    );
  }
  const md =
    `# Drawn cover over the bores, seed ${seed} (record ${file})\n\n` +
    `The renderer's own surface (level-${mlevel} mesh samples through the edits); ` +
    `breach deeper than ${margin} m, ${fade} m clear of each face.\n\n` +
    `| bore | link | length (m) | s range (m) | exposed (m) | at | worst breach (m) |\n` +
    `| --- | --- | --- | --- | --- | --- | --- |\n` +
    rows.join('\n') +
    `\n\n${stretches.length} stretches, ${exposedM.toFixed(0)} m exposed, worst ${worstDepth.toFixed(1)} m on bore ${worstBore}.\n`;
  const outDir = join(import.meta.dirname!, 'out');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, `bore-cover-${seed}.md`), md);
  if (lines.length) console.log(`bore 0 in full:\n${lines.join('\n')}`);
  synth.dispose();
  global.grid.dispose();
}, 3_600_000);
