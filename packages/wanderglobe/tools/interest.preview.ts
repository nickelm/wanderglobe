/**
 * The interest metric on zones (P-039, section 1; D-309; WP-2.61): per seed, zones spread over
 * the ranking of road and track inside them, every road in them aligned as the app aligns it
 * and every track on its graph line, walked at the run with the chase camera's eye; features
 * from the graph's records and from the detector on the level-6 tiles
 * (src/world/graph/interest.ts). Writes a table per seed (zones.md) and each zone's reading
 * (zone-<seed>-<id>.json) to tools/out/interest/.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/interest.preview.ts
 *
 * Env: SEEDS (1983,4,6,9,14), ZONES (zones per seed: 8, from the zones with 20 km of road and
 * track or more, ranked by it, taken evenly from the busiest to the quietest; or a list of zone
 * ids, which applies to every seed), SPEED (5.5 m/s), ALIGN (0: the roads on their graph lines
 * too, without aligning; faster), CANOPY (0: the forest's canopy hides nothing from the sight
 * lines), GRES (the app's default), OUT (tools/out/interest), GLACIATED (1: only glaciated zones,
 * whose land's mean glaciation in the landform stamps' gates is 0.4 or more; WP-2.63).
 *
 * A zone's routes are the stretches of its roads and tracks inside it, of 200 m or more. The
 * tracks are the graph's two-point lines until the zone tier aligns them (D-069, D-140); the
 * roads' tunnels are walked over the hill, as their line runs.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { directionToCubeFace } from '../src/core/coords';
import { Vec3d } from '../src/core/vec3d';
import { BIOME_NAMES } from '../src/world/biomes';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import type { RoadNetwork } from '../src/world/graph/graph';
import type { InterestFeature, RouteInterest, RouteSample } from '../src/world/graph/interest';
import {
  detectAlongRoutes,
  FeatureIndex,
  graphInterestFeatures,
  INTEREST,
  routeInterest,
  routeSamples,
  summarizeInterest,
} from '../src/world/graph/interest';
import type { InterestSummary } from '../src/world/graph/interest';
import { buildStampGates } from '../src/world/graph/landforms';
import { alignedPoint } from '../src/world/networks/alignments';
import { buildAlignments } from '../src/world/networks/build';
import { alignLink, groundField } from '../src/world/networks/link';
import { taskRivers } from '../src/world/networks/riverCrossings';
import { linkTasks } from '../src/world/networks/tasks';
import { groundCover, tileHeightSampler } from '../src/world/networks/tileHeights';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { PROVINCE_NAMES } from '../src/world/provinces';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { NO_ZONE, segmentZones, zoneSettlements } from '../src/world/zones';
import { testGpu } from '../tests/gpu/device';
import { interestSynth, InterestTiles } from './interestTiles';
import { previewWorld } from './previewWorld';

const env = process.env;
const r1 = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : '—');
const pct = (x: number) => `${(100 * x).toFixed(0)}%`;

/** The summary's row cells: beats, gaps, quiet, coverage, variety. */
export function interestCells(s: InterestSummary): string[] {
  const top = Object.entries(s.kinds)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 4)
    .map(([k, v]) => `${k} ${v}`)
    .join(', ');
  return [
    (s.length / 1000).toFixed(1),
    String(s.beats),
    s.perMinute.toFixed(1),
    r1(s.g50),
    r1(s.g90),
    r1(s.gmax),
    pct(s.quiet),
    pct(s.quietExcused),
    pct(s.coverage),
    `${s.variety.kinds} (${pct(s.variety.leadShare)} lead, ${s.variety.sizeClasses.toFixed(1)} sizes, ×${r1(s.variety.sizeSpread)})`,
    top,
  ];
}

export const INTEREST_HEADER =
  '| km | beats | per min | G50 s | G90 s | Gmax s | Q | Q excused | coverage | kinds (lead, size classes per kind, spread) | most beats |';

it(
  'measures the interest metric on zones',
  async () => {
    const gpu = await testGpu();
    if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
    const seeds = (env.SEEDS ?? '1983,4,6,9,14').split(',').map((s) => s.trim());
    const gres = Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
    const speed = Number(env.SPEED ?? INTEREST.speed);
    const align = env.ALIGN !== '0';
    const canopy = env.CANOPY !== '0';
    const zoneArg = env.ZONES ?? '8';
    const out = env.OUT ?? join(import.meta.dirname, 'out', 'interest');
    mkdirSync(out, { recursive: true });
    const md: string[] = [
      '# The interest metric on zones (WP-2.61)',
      '',
      `Speed ${speed} m/s, eye ${INTEREST.eye} m, samples every ${INTEREST.step} m; roads ${align ? 'aligned' : 'on their graph lines'}, ${canopy ? 'the canopy hides what stands behind it' : 'the canopy hides nothing (CANOPY=0)'}, tracks on their graph lines; level-6 tiles. Targets (D-309): G50 ≤ 12 s, G90 ≤ 20 s, Gmax ≤ 45 s, Q ≤ 15% (after the quiet-stretch exception), coverage ≥ 90%.`,
      '',
    ];
    const all: { seed: string; zone: number; summary: InterestSummary }[] = [];
    for (const seed of seeds) {
      const t0 = performance.now();
      const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
      const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
      const R = params.radius;
      const { global } = await previewWorld(gpu, params, COARSE_RESOLUTION, gres, built.graph);
      const fin = global.finish;
      const zones =
        fin.zones ??
        segmentZones(
          global.n,
          global.height,
          fin.biome,
          fin.province!,
          fin.drainage.discharge,
          R,
          params.seed,
          zoneSettlements(built.graph),
        );
      const n = global.n;
      const uv = { face: 0, u: 0, v: 0 } as ReturnType<typeof directionToCubeFace>;
      const zoneOf = (d: Readonly<Vec3d>) => {
        const p = directionToCubeFace(d, uv);
        const i = Math.min(n - 1, Math.max(0, Math.floor(p.u * n)));
        const j = Math.min(n - 1, Math.max(0, Math.floor(p.v * n)));
        return zones.zone[(p.face * n + j) * n + i]!;
      };
      // Road and track length per zone, sampled every 250 m along the graph's lines.
      const lineLength = new Map<number, number>();
      const linePoints = (net: RoadNetwork, k: number): Vec3d[] => {
        const out: Vec3d[] = [];
        for (let p = net.offsets[k]!; p < net.offsets[k + 1]!; p++)
          out.push(new Vec3d(net.points[p * 3]!, net.points[p * 3 + 1]!, net.points[p * 3 + 2]!));
        return out;
      };
      const dense = (pts: readonly Vec3d[], step: number) =>
        routeSamples(pts, R, step).map((s) => s.point);
      for (const net of [built.graph.roads, built.graph.tracks])
        for (let k = 0; k < net.count; k++)
          for (const p of dense(linePoints(net, k), 250)) {
            const z = zoneOf(p);
            if (z !== NO_ZONE) lineLength.set(z, (lineLength.get(z) ?? 0) + 250);
          }
      // Zones with 20 km of road and track or more, ranked by that length; N of them spread
      // evenly over the ranking, so the busiest, the middling and the quietest all count.
      // GLACIATED=1 (WP-2.63): only zones whose land is glaciated on the whole (the landform
      // stamps' glaciation, the mean of its cells' at 0.4 or more), where the stamps stand.
      const glaciated = new Map<number, number>();
      if (env.GLACIATED === '1') {
        const gates = buildStampGates({
          n,
          radius: R,
          biome: fin.biome,
          height: global.height,
          treeline: fin.treeline,
          lakeDepth: fin.drainage.lakeDepth,
        });
        const sum = new Map<number, [number, number]>();
        for (let c = 0; c < zones.zone.length; c++) {
          const z = zones.zone[c]!;
          if (z === NO_ZONE || global.height[c]! <= 0) continue;
          const a = sum.get(z) ?? [0, 0];
          a[0] += (gates[c * 2]! & 0xff) / 255;
          a[1]++;
          sum.set(z, a);
        }
        for (const [z, [t, k]] of sum) glaciated.set(z, t / k);
      }
      const ranked = [...lineLength.entries()]
        .filter(([, l]) => l >= 20_000)
        .filter(([z]) => env.GLACIATED !== '1' || (glaciated.get(z) ?? 0) >= 0.4)
        .sort((a, b) => b[1] - a[1] || a[0] - b[0])
        .map(([z]) => z);
      const want = Number(zoneArg);
      const chosen = /^\d+$/.test(zoneArg)
        ? [
            ...new Set(
              Array.from(
                { length: Math.min(want, ranked.length) },
                (_, i) =>
                  ranked[want > 1 ? Math.round((i * (ranked.length - 1)) / (want - 1)) : 0]!,
              ),
            ),
          ]
        : zoneArg.split(',').map(Number);
      const synth = interestSynth(global, built, params, built.world);
      const tiles = new InterestTiles(synth, global);
      const rivers = new RiverIndex(fin.rivers, {
        height: global.height,
        radius: R,
        lakeDepth: fin.drainage.lakeDepth,
        channels: fin.channels,
      });
      const allTasks = linkTasks(built.graph, R);
      md.push(`## Seed ${seed}`, '');
      md.push(`| zone | name | biome | province | ${INTEREST_HEADER.slice(2)} meets G90, Q |`);
      md.push(`| --- | --- | --- | --- |${' ---: |'.repeat(9)} --- | --- | --- |`);
      for (const z of chosen) {
        const z0 = performance.now();
        const rec = zones.records.find((r) => r.id === z);
        // The zone's routes: aligned roads (or their graph lines) and the tracks' lines.
        const polylines: Vec3d[][] = [];
        let alignMs = 0;
        let tasksAligned = 0;
        const inZone = (pts: readonly Vec3d[]) => pts.some((p) => zoneOf(p) === z);
        if (align) {
          const tasks = allTasks.filter((t) => {
            const pts: Vec3d[] = [];
            for (let i = 0; i < t.anchors.length; i += 3)
              pts.push(new Vec3d(t.anchors[i]!, t.anchors[i + 1]!, t.anchors[i + 2]!));
            return inZone(dense(pts, 1000));
          });
          tasksAligned = tasks.length;
          const a0 = performance.now();
          const field = groundField(params.seed, R);
          const al = await buildAlignments({
            tasks,
            radius: R,
            workers: 1,
            synthesize: async (keys) =>
              (await synth.generate(keys)).map((t) => ({
                height: t.height,
                cover: groundCover(t.material),
              })),
            rivers: (keys) => taskRivers(rivers, keys, R),
            run: (task, tl, rv) => {
              const ground = tileHeightSampler(new Map(tl));
              return Promise.resolve(
                alignLink(
                  task,
                  {
                    height: ground.height,
                    cover: ground.cover,
                    rivers: rv ?? undefined,
                    field,
                    seed: params.seed,
                  },
                  R,
                ),
              );
            },
          });
          alignMs = performance.now() - a0;
          for (let k = 0; k < al.count; k++) {
            const pts: Vec3d[] = [];
            for (let i = al.offsets[k]!; i < al.offsets[k + 1]!; i++)
              pts.push(alignedPoint(al, k, i));
            polylines.push(pts);
          }
        } else
          for (let k = 0; k < built.graph.roads.count; k++)
            polylines.push(linePoints(built.graph.roads, k));
        for (let k = 0; k < built.graph.tracks.count; k++)
          polylines.push(linePoints(built.graph.tracks, k));
        // Clip to the zone: runs of samples inside it, 200 m or more.
        const routes: RouteSample[][] = [];
        for (const pl of polylines) {
          if (!inZone(dense(pl, 500))) continue;
          let run: Vec3d[] = [];
          const flush = () => {
            if (run.length > 1) {
              const s = routeSamples(run, R);
              if (s.length && s[s.length - 1]!.along >= 200) routes.push(s);
            }
            run = [];
          };
          for (const s of routeSamples(pl, R, 25)) {
            if (zoneOf(s.point) === z) run.push(s.point);
            else flush();
          }
          flush();
        }
        // The tiles under the routes, to the sight rays' reach and the detector's margin.
        tiles.clear();
        const centers = routes.flatMap((r) => r.filter((s) => s.along % 2000 < INTEREST.step));
        const c0 = performance.now();
        const made = await tiles.cover(
          centers.map((s) => s.point),
          INTEREST.reveal.reach + 1000,
          R,
        );
        const tileMs = performance.now() - c0;
        const near = (() => {
          const pts = routes.flatMap((r) => r.filter((s) => s.along % 500 < INTEREST.step));
          return (p: Readonly<Vec3d>, reach: number) => {
            const c = Math.cos(reach / R);
            return pts.some((s) => s.point.dot(p) >= c);
          };
        })();
        const d0 = performance.now();
        const records = graphInterestFeatures(built.graph, tiles, near);
        const detected = detectAlongRoutes(routes, tiles, R, tiles, records);
        const features: InterestFeature[] = [...records, ...detected];
        // CANOPY=0: trees hide nothing (the sight lines see through the forest).
        const sight = canopy ? tiles : { height: (d: Readonly<Vec3d>) => tiles.height(d) };
        const detectMs = performance.now() - d0;
        const m0 = performance.now();
        const index = new FeatureIndex(features, R);
        const results: RouteInterest[] = routes.map((r) =>
          routeInterest(r, features, sight, R, { speed, index }),
        );
        const metricMs = performance.now() - m0;
        const s = summarizeInterest(results);
        all.push({ seed, zone: z, summary: s });
        const meets = s.meets.g90 && s.meets.quiet;
        md.push(
          `| ${z} | ${rec?.name ?? '—'} | ${rec ? BIOME_NAMES[rec.biome] : '—'} | ${rec ? PROVINCE_NAMES[rec.province] : '—'} | ${interestCells(s).join(' | ')} | ${meets ? 'yes' : 'no'} |`,
        );
        writeFileSync(
          join(out, `zone-${seed}-${z}.json`),
          JSON.stringify(
            {
              seed,
              zone: z,
              name: rec?.name,
              summary: s,
              features: {
                records: records.length,
                detected: detected.length,
                byKind: features.reduce<Record<string, number>>(
                  (a, f) => ((a[f.kind] = (a[f.kind] ?? 0) + 1), a),
                  {},
                ),
              },
              routes: results.map((r) => ({
                length: Math.round(r.length),
                beats: r.beats.map((b) => [Math.round(b.along), b.kind]),
              })),
            },
            null,
            1,
          ) + '\n',
        );
        console.log(
          `${seed} zone ${z} (${rec?.name}): ${routes.length} routes, ${(s.length / 1000).toFixed(1)} km, ` +
            `${tasksAligned} roads aligned, ${records.length} records, ${detected.length} detected; G50 ${r1(s.g50)} G90 ${r1(s.g90)} ` +
            `Q ${pct(s.quietExcused)} coverage ${pct(s.coverage)}; align ${(alignMs / 1000).toFixed(0)} s, ` +
            `${made} tiles ${(tileMs / 1000).toFixed(0)} s, detect ${(detectMs / 1000).toFixed(0)} s, ` +
            `metric ${(metricMs / 1000).toFixed(0)} s, all ${((performance.now() - z0) / 1000).toFixed(0)} s` +
            `${tiles.missing ? `, ${tiles.missing} lookups off the tiles` : ''}`,
        );
      }
      const mine = all.filter((a) => a.seed === seed).map((a) => a.summary);
      const ok = mine.filter((s) => s.meets.g90 && s.meets.quiet).length;
      md.push('', `Zones meeting G90 ≤ 20 s and Q ≤ 15%: ${ok} of ${mine.length}.`, '');
      console.log(
        `${seed}: ${ok} of ${mine.length} zones meet G90 and Q; ${((performance.now() - t0) / 1000).toFixed(0)} s`,
      );
      synth.dispose();
    }
    const ok = all.filter((a) => a.summary.meets.g90 && a.summary.meets.quiet).length;
    const pooled = (k: 'g50' | 'g90' | 'quietExcused' | 'coverage') => {
      const v = all.map((a) => a.summary[k]).sort((a, b) => a - b);
      return v[v.length >> 1] ?? NaN;
    };
    md.push(
      '## All seeds',
      '',
      `Zones meeting G90 ≤ 20 s and Q ≤ 15%: ${ok} of ${all.length} (${pct(ok / Math.max(1, all.length))}). Median over zones: G50 ${r1(pooled('g50'))} s, G90 ${r1(pooled('g90'))} s, Q ${pct(pooled('quietExcused'))}, coverage ${pct(pooled('coverage'))}.`,
      '',
    );
    writeFileSync(join(out, 'zones.md'), md.join('\n'));
    console.log(md.join('\n'));
  },
  24 * 3_600_000,
);
