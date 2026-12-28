/**
 * Named relief on the final world (WP-2.87) per seed: the coarse pass's peaks against the final
 * grid's, the top ten of each, the highest named peak against the world's highest summit
 * (`highestSummit`, `summitOnTiles`), what changed kind or went, and what it costs.
 *
 *   npx vitest run tools/finalRelief.preview.ts --config vitest.tools.config.ts
 *
 * Env: SEEDS (1983,4,9), GRES (the app's default), OUT (tools/out/wp287; writes relief.md).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { globalMapSampler } from '../src/world/edits/samplers';
import {
  finalReliefOf,
  finalReliefSurface,
  highestPeak,
  peaksOnTiles,
} from '../src/world/geography/finalRelief';
import { coarseSurface, reliefClassesOf } from '../src/world/geography/relief';
import type { ReliefSurface } from '../src/world/geography/relief';
import { highestSummit, summitOnTiles } from '../src/world/geology/landformSites';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import { FEATURE_KIND_NAMES, FeatureKind } from '../src/world/graph/graph';
import type { FeatureList } from '../src/world/graph/graph';
import { sitedWonders, tileWonders, wonderWet } from '../src/world/gpu/tileWonders';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

const ll = (p: Readonly<Vec3d>) =>
  `${(Math.asin(p.y) / DEG).toFixed(2)}°, ${(Math.atan2(p.x, p.z) / DEG).toFixed(2)}°`;
const anchor = (f: FeatureList, i: number) =>
  new Vec3d(f.anchor[3 * i]!, f.anchor[3 * i + 1]!, f.anchor[3 * i + 2]!);
const m = (x: number) => `${Math.round(x).toLocaleString('en-US')} m`;
const RELIEF = [
  FeatureKind.Range,
  FeatureKind.Peak,
  FeatureKind.Hills,
  FeatureKind.Plain,
  FeatureKind.Plateau,
] as number[];

interface Snapshot {
  kind: number;
  name: string;
  at: Vec3d;
  height: number;
  measure: number;
  size: number;
  parent: string;
}

function snapshot(f: FeatureList): Snapshot[] {
  const out: Snapshot[] = [];
  for (let i = 0; i < f.count; i++)
    out.push({
      kind: f.kind[i]!,
      name: f.names[i] ?? '',
      at: anchor(f, i),
      height: f.height[i]!,
      measure: f.measure[i]!,
      size: f.size[i]!,
      parent: f.parent[i]! >= 0 ? (f.names[f.parent[i]!] ?? '') : '',
    });
  return out;
}

/** Heights in bands of a kilometer: "0–1 km 12, 1–2 km 30, …". */
function distribution(peaks: readonly Snapshot[]): string {
  const bins = new Map<number, number>();
  for (const p of peaks) {
    const b = Math.floor(p.height / 1000);
    bins.set(b, (bins.get(b) ?? 0) + 1);
  }
  return [...bins]
    .sort((a, b) => a[0] - b[0])
    .map(([b, c]) => `${b}–${b + 1} km: ${c}`)
    .join(', ');
}

const quantiles = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const q = (t: number) => s[Math.min(s.length - 1, Math.floor(t * (s.length - 1)))] ?? 0;
  return `min ${m(q(0))}, median ${m(q(0.5))}, max ${m(q(1))}`;
};

it('finds the named relief on the final world (WP-2.87)', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const env = process.env;
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'wp287');
  mkdirSync(out, { recursive: true });
  const gres = Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
  const lines: string[] = ['# Named relief on the final world (WP-2.87)', ''];
  for (const seed of (env.SEEDS ?? '1983,4,9').split(',')) {
    const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
    const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
    const R = params.radius;
    const { world, global } = await previewWorld(gpu, params, COARSE_RESOLUTION, gres, built.graph);
    const before = snapshot(built.graph.features);
    // Land per relief class (cells of the coarse grid): before and after.
    const shares = (surface: ReliefSurface) => {
      const cls = reliefClassesOf(surface);
      const n = [0, 0, 0, 0, 0];
      let land = 0;
      for (let c = 0; c < cls.length; c++)
        if (surface.land(c)) {
          land++;
          n[cls[c]!]!++;
        }
      return ['none', 'plain', 'hills', 'mountain', 'plateau']
        .map((k, i) => `${k} ${((100 * n[i]!) / land).toFixed(0)}%`)
        .join(', ');
    };
    const classesBefore = shares(coarseSurface({ ctx: built.build.ctx } as never));
    const classesAfter = shares(
      finalReliefSurface(
        {
          graph: built.graph,
          n: global.n,
          height: global.height,
          uplift: global.uplift,
          valleyFloor: global.finish.display.valleyFloor,
          reliefScale: params.reliefScale,
          radius: R,
          seed: params.seed,
        },
        built.build.ctx.grid,
      ).surface,
    );
    const otherBefore = before.filter((s) => !RELIEF.includes(s.kind));
    // As the app: the relief swapped before the synthesizer, which shapes the wonders.
    let t0 = performance.now();
    const fr = finalReliefOf(built.graph, global, params);
    const cpuMs = performance.now() - t0;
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
      index: new RiverIndex(global.finish.rivers, {
        height: global.height,
        radius: R,
        lakeDepth: global.finish.drainage.lakeDepth,
        channels: global.finish.channels,
      }),
      wonders: tileWonders(
        sitedWonders(built.graph, R, globalMapSampler(global.height, global.n), wonderWet(global)),
      ),
      settlements: tileSettlements(built.graph.settlements),
    });
    t0 = performance.now();
    const lift = await peaksOnTiles(built.graph, synth, R);
    const tileMs = performance.now() - t0;
    const f = built.graph.features;
    const after = snapshot(f);
    const otherAfter = after.filter((s) => !RELIEF.includes(s.kind));
    // The world's highest summit as WP-2.85 finds it.
    const summit = highestSummit(global.height, global.n, R)!;
    const top = await summitOnTiles(synth, summit, R);
    const hp = highestPeak(f);
    const hpAt = anchor(f, hp);
    const offKm = (Math.acos(Math.min(1, hpAt.dot(top.tile!.at))) * R) / 1000;
    const range = f.parent[hp]!;
    const peaksBefore = before.filter((s) => s.kind === FeatureKind.Peak);
    const peaksAfter = after.filter((s) => s.kind === FeatureKind.Peak);
    const count = (list: Snapshot[], k: number) => list.filter((s) => s.kind === k).length;
    const lifts = [...lift.values()];
    // Other features untouched: the same names, kinds and anchors in the same order.
    const same =
      otherBefore.length === otherAfter.length &&
      otherBefore.every(
        (s, i) =>
          s.name === otherAfter[i]!.name &&
          s.kind === otherAfter[i]!.kind &&
          s.at.equals(otherAfter[i]!.at),
      );
    lines.push(`## Seed ${seed}`, '');
    lines.push(
      `- The world's highest summit (WP-2.85): the global grid's highest cell ${m(summit.height)} at ${ll(summit.at)}; on the level-6 tiles ${m(top.tile!.height)} at ${ll(top.tile!.at)}.`,
      `- The highest named peak: ${f.names[hp]} ${m(f.height[hp]!)} at ${ll(hpAt)}, ${offKm.toFixed(2)} km from the summit's top on the tiles, ${m(f.height[hp]! - top.tile!.height)} from its height; its global cell ${m(f.height[hp]! - (lift.get(hp) ?? 0))}; in ${range >= 0 ? `${f.names[range]} (its label's anchor at ${ll(anchor(f, range))})` : 'no range'}.`,
      `- Kinds before → after: ${RELIEF.map((k) => `${FEATURE_KIND_NAMES[k]} ${count(before, k)} → ${count(after, k)}`).join(', ')}; the other ${otherAfter.length} features ${same ? 'unchanged (names, kinds, anchors)' : 'CHANGED'}.`,
      `- Land by relief class (coarse cells): before ${classesBefore}; after ${classesAfter}.`,
      `- Peaks before (the coarse grid): ${peaksBefore.length}, ${quantiles(peaksBefore.map((p) => p.height))}; ${distribution(peaksBefore)}.`,
      `- Peaks after (the final grid, the tiles' heights): ${peaksAfter.length}, ${quantiles(peaksAfter.map((p) => p.height))}; ${distribution(peaksAfter)}.`,
      `- The tiles over the global grid at the peaks: ${quantiles(lifts)}.`,
      `- Peaks in a range: ${peaksAfter.filter((p) => p.parent).length} of ${peaksAfter.length} (before ${peaksBefore.filter((p) => p.parent).length} of ${peaksBefore.length}).`,
      `- Cost: the final relief on the CPU ${cpuMs.toFixed(0)} ms (${fr.timings.map((t) => `${t.stage.replace('final relief: ', '')} ${t.ms.toFixed(0)}`).join(', ')}); the peaks on the tiles ${tileMs.toFixed(0)} ms for ${peaksAfter.length} peaks (lavapipe).`,
      '',
    );
    const top10 = (list: Snapshot[]) =>
      [...list].sort((a, b) => b.height - a.height || a.name.localeCompare(b.name)).slice(0, 10);
    const b10 = top10(peaksBefore);
    const a10 = top10(peaksAfter);
    lines.push(
      '| # | before: peak | height | range | after: peak | height | prominence | range | at |',
      '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
      ...a10.map((a, i) => {
        const b = b10[i];
        return `| ${i + 1} | ${b?.name ?? ''} | ${b ? m(b.height) : ''} | ${b?.parent ?? ''} | ${a.name} | ${m(a.height)} | ${m(a.measure)} | ${a.parent} | ${ll(a.at)} |`;
      }),
      '',
    );
    // Ranges, plateaus, hills and plains: before and after, the largest first.
    for (const k of [
      FeatureKind.Range,
      FeatureKind.Plateau,
      FeatureKind.Hills,
      FeatureKind.Plain,
    ]) {
      const big = (list: Snapshot[]) =>
        list
          .filter((s) => s.kind === k)
          .sort((a, b) => b.size - a.size)
          .slice(0, 5)
          .map((s) => `${s.name} (${(s.size / 1e9).toFixed(1)}k km², top ${m(s.height)})`)
          .join('; ');
      lines.push(
        `- ${FEATURE_KIND_NAMES[k]}, the largest five: before ${big(before) || 'none'}; after ${big(after) || 'none'}.`,
      );
    }
    lines.push('');
    console.log(lines.slice(-24).join('\n'));
  }
  writeFileSync(join(out, 'relief.md'), lines.join('\n') + '\n');
}, 3_600_000);
