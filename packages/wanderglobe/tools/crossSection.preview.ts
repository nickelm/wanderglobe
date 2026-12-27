/**
 * A road's cross-sections on the drawn ground (WP-2.93): at stations along a link near a point,
 * the ground before the edits (the base) and after them (the final surface) across the road,
 * with the cut and fill each section holds, so a road that seems to favor fill can be measured.
 *
 *   npx vitest run tools/crossSection.preview.ts --config vitest.tools.config.ts
 *
 * Env: ALIGNMENTS (required: a record of tools/alignment.preview.ts, SAVE), SEED (1983), GRES,
 *   AT=lat,lon (degrees: the station nearest it is 0), LINK (the link; the nearest by default),
 *   FROM, TO, EVERY (stations along the road from its point nearest AT, m: -100, 300, 20),
 *   HALF (half the section's width, 40 m), STEP (2 m across), OUT (tools/out/wp293), TAG.
 *
 * SAMPLE=n also compares the drawn ground with the ground the aligner read at n points of road.
 * The ground is synthesized with the settlements' folds, as the app draws it (WP-2.93a);
 * SETTLEMENTS=0 leaves them out, as the tool did before.
 *
 * Output: OUT/cross-<seed>-<TAG>.md, a line per station: the design and the centerline's base
 * and final, the cut and fill areas across the section (m²), the side the ground falls to and
 * the section's samples.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { Vec3d } from '../src/core/vec3d';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { terrainEditsFor } from '../src/world/edits';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import { alignedPoint, alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { boreHolds, tunnelInteriors, tunnelRecords } from '../src/world/networks/tunnels';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { EditsTwin } from './editsTwin';
import { previewWorld } from './previewWorld';

const env = process.env;
const DEG = Math.PI / 180;

it('measures a road’s cross-sections', async () => {
  if (!env.ALIGNMENTS) throw new Error('ALIGNMENTS=path to a saved record is required');
  if (!env.AT) throw new Error('AT=lat,lon is required');
  const seed = env.SEED ?? '1983';
  const tag = env.TAG ?? 'cross';
  const outDir = env.OUT ?? join(import.meta.dirname!, 'out', 'wp293');
  const half = Number(env.HALF ?? 40);
  const step = Number(env.STEP ?? 2);
  const [from, to, every] = [
    Number(env.FROM ?? -100),
    Number(env.TO ?? 300),
    Number(env.EVERY ?? 20),
  ];
  mkdirSync(outDir, { recursive: true });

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
  const al = deserialize(readFileSync(env.ALIGNMENTS)) as Alignments;
  const riverIndex = new RiverIndex(global.finish.rivers, {
    height: global.height,
    radius: R,
    lakeDepth: global.finish.drainage.lakeDepth,
    channels: global.finish.channels,
  });
  const records = tunnelRecords(al);
  const edits = terrainEditsFor({
    radius: R,
    channels: riverIndex,
    corridors: alignmentCorridors(al, params.seed),
    mouths: mouthTerraform(al),
    bores: boreHolds(records),
    interiors: tunnelInteriors(records, R),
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
    // The settlements' folds, as the app and the alignment stage synthesize the ground (WP-2.93a).
    settlements: env.SETTLEMENTS === '0' ? undefined : tileSettlements(built.graph.settlements),
  });
  const twin = new EditsTwin(synth, edits, params);

  // The link's point nearest AT, and the road's arc length at each of its points.
  const [lat, lon] = env.AT.split(',').map(Number) as [number, number];
  const target = latLonToDirection(lat * DEG, lon * DEG);
  const p = new Vec3d();
  let best = Infinity;
  let link = env.LINK ? Number(env.LINK) : -1;
  let at = -1;
  for (let k = 0; k < al.count; k++) {
    if (env.LINK && k !== link) continue;
    for (let i = al.offsets[k]!; i < al.offsets[k + 1]!; i++) {
      const d = alignedPoint(al, k, i, p).distanceTo(target) * R;
      if (d < best) [best, link, at] = [d, k, i];
    }
  }
  const o = al.offsets[link]!;
  const e = al.offsets[link + 1]!;
  const s: number[] = [0];
  const pts = Array.from({ length: e - o }, (_, j) => alignedPoint(al, link, o + j));
  for (let j = 1; j < pts.length; j++) s.push(s[j - 1]! + pts[j]!.distanceTo(pts[j - 1]!) * R);
  const s0 = s[at - o]!;

  const lines: string[] = [
    `# Cross-sections: seed ${seed}, ${tag}`,
    '',
    `Record ${env.ALIGNMENTS}, link ${link}, its point ${at - o} (${best.toFixed(1)} m from ${lat}, ${lon}); stations every ${every} m, ${half} m to each side every ${step} m. Cut and fill: the base above and under the final surface, over the section (m²). Left and right as one walks the record's way.`,
    '',
    '| station (m) | design | base at the centerline | final at the centerline | cut (m²) | fill (m²) | ground falls to | final − base, left to right (m) |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  let cutAll = 0;
  let fillAll = 0;
  for (let st = from; st <= to + 1e-9; st += every) {
    const want = s0 + st;
    if (want < 0 || want > s[s.length - 1]!) continue;
    let j = 1;
    while (j < s.length - 1 && s[j]! < want) j++;
    const t = (want - s[j - 1]!) / Math.max(1e-9, s[j]! - s[j - 1]!);
    const c = pts[j - 1]!.clone()
      .addScaled(pts[j]!.clone().sub(pts[j - 1]!), t)
      .normalize();
    const design = al.design[o + j - 1]! * (1 - t) + al.design[o + j]! * t;
    const along = pts[j]!.clone().sub(pts[j - 1]!);
    const left = c.clone().cross(along).normalize();
    const across: Vec3d[] = [];
    for (let x = -half; x <= half + 1e-9; x += step)
      across.push(
        c
          .clone()
          .addScaled(left, -x / R)
          .normalize(),
      );
    await twin.load(across);
    let cut = 0;
    let fill = 0;
    const diffs: string[] = [];
    const base = across.map((d) => twin.base(d));
    const fin = across.map((d) => twin.final(d));
    base.forEach((b, i) => {
      const dz = fin[i]! - b;
      if (dz > 0) fill += dz * step;
      else cut -= dz * step;
      if (i % 5 === 0) diffs.push(dz.toFixed(1));
    });
    cutAll += cut;
    fillAll += fill;
    const mid = (base.length - 1) / 2;
    const falls = base[0]! < base[base.length - 1]! ? 'left' : 'right';
    lines.push(
      `| ${st} | ${design.toFixed(1)} | ${base[mid]!.toFixed(1)} | ${fin[mid]!.toFixed(1)} | ${cut.toFixed(0)} | ${fill.toFixed(0)} | ${falls} | ${diffs.join(' ')} |`,
    );
  }
  lines.push('', `All stations: cut ${cutAll.toFixed(0)} m², fill ${fillAll.toFixed(0)} m².`);

  // SAMPLE=n: the drawn ground before the edits against the ground the aligner read, at n
  // points of road on the ground spread evenly over the record.
  const n = Number(env.SAMPLE ?? 0);
  if (n > 0) {
    const open: number[] = [];
    for (let k = 0; k < al.count; k++)
      for (let i = al.offsets[k]!; i < al.offsets[k + 1]!; i++)
        if (al.structure[i] === 0 && al.cls[i] !== 255) open.push(k, i);
    const diffs: number[] = [];
    const stride = Math.max(1, Math.floor(open.length / 2 / n));
    for (let q = 0; q < open.length / 2 && diffs.length < n; q += stride) {
      const [k, i] = [open[q * 2]!, open[q * 2 + 1]!];
      const d = alignedPoint(al, k, i);
      await twin.load([d]);
      diffs.push(twin.base(d) - al.ground[i]!);
    }
    diffs.sort((x, y) => x - y);
    const at = (f: number) => diffs[Math.min(diffs.length - 1, Math.floor(f * diffs.length))]!;
    const mean = diffs.reduce((a, v) => a + v, 0) / diffs.length;
    lines.push(
      '',
      `The drawn ground (level 12, before the edits) less the ground the aligner read, at ${diffs.length} points of road on the ground: mean ${mean.toFixed(2)} m; 5%, 25%, 50%, 75%, 95%: ${[0.05, 0.25, 0.5, 0.75, 0.95].map((f) => at(f).toFixed(2)).join(', ')} m; under −4 m: ${diffs.filter((v) => v < -4).length}, over 4 m: ${diffs.filter((v) => v > 4).length}.`,
    );
  }
  writeFileSync(join(outDir, `cross-${seed}-${tag}.md`), lines.join('\n') + '\n');
  console.log(lines.slice(-2).join('\n'));
}, 3_600_000);
