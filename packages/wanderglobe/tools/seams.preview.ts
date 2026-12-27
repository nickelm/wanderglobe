/**
 * The portals' seams of a world (WP-2.96a, D-498, P-042's _Volumetric cutters_): every tunnel
 * portal's bore cutter (`boreCutter`) met with the final surface — the drawn ground's CPU twin
 * at the finest level (tools/editsTwin.ts: the level-6 data, the render detail, the edits, as
 * the edits report reads it) — traced into a seam (`traceSeam`), stored (`encodeSeams`), read
 * back and measured against the done-when of WP-2.96: closed, each vertex within 1 cm of the
 * surface and of the cutter's zero set.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/seams.preview.ts
 *
 * Env: SEEDS (1983,4,7,27), ALIGN_DIR (tools/out/wp293a/after: align-<seed>.v8, WP-2.93a's
 *   records, as WP-2.95's reports read), GRES, OUT (tools/out/wp296/seams), PORTALS (a list of
 *   portal numbers, 2 × tunnel + end; all by default), CARVE=0 (the plain banks), BERMS=1 (the
 *   roads' berms, WP-2.103; off by default, D-721).
 *
 * Measured per portal, after the storage round trip (float32 offsets in the anchor's frame):
 * - the surface: |height of the vertex − the final surface under it| (m);
 * - the cutter: |C(vertex)| (m), the cutter's signed distance there (exact on its zero set and
 *   near it an upper bound of the distance to it, `cutters.ts`);
 * - each edge's stray from the true contour at its middle (`seamEdgeStray`; ≤ 2 cm by design);
 * - the drawn ground of levels 12 and 9 (the facets at morph 1) at each vertex: how far today's
 *   mesh, which the seam's vertices are not yet inserted into, stands off the seam (WP-2.97);
 * - the hole's reach into the hill and its area, the vertices, the loops, the trace's cost.
 *
 * Output: OUT/seams-<seed>.md (the table and the worst portals), OUT/seams-<seed>.json (per
 * portal), OUT/seams-<seed>.bin (the stored seams, `decodeSeams`; `SEAMS_FILE=` in
 * tools/render.preview.ts draws them).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { terrainEditsFor } from '../src/world/edits';
import {
  decodeSeams,
  encodeSeams,
  SEAM,
  seamEdgeStray,
  seamLoops,
  seamPoint,
} from '../src/world/edits/seams';
import type { Seam } from '../src/world/edits/seams';
import { TileSynthesizer } from '../src/world/gpu/tileSynth';
import { alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import { organicSwitchesFromEnv } from '../src/world/networks/organicRoads';
import type { Alignments } from '../src/world/networks/alignments';
import { alignmentBerms, bermsWanted } from '../src/world/networks/berms';
import {
  boreHolds,
  portalSeam,
  tunnelFrame,
  tunnelInteriors,
  tunnelPoint,
  tunnelRecords,
} from '../src/world/networks/tunnels';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { EditsTwin, squareAround } from './editsTwin';
import { previewWorld } from './previewWorld';

const env = process.env;
const DEG = Math.PI / 180;

interface PortalResult {
  portal: number;
  tunnel: number;
  end: 0 | 1;
  lat: number;
  lon: number;
  /** Whether a road on the ground meets the mouth (a cutting before it). */
  cutting: boolean;
  hole: boolean;
  closed: boolean;
  loops: number;
  vertices: number;
  perimeter: number;
  /** Raster points inside (× 0.0625 m² an area). */
  area: number;
  /** The hole's reach along the bore from the face (m): its nearest and furthest vertex. */
  from: number;
  to: number;
  surface: number;
  cutter: number;
  stray: number;
  /** The drawn facets of levels 12 and 9 (at morph 1) against the seam's vertices: what WP-2.97's patches close (m). */
  drawn12: number;
  drawn9: number;
  longest: number;
  evaluations: number;
  ms: number;
}

it(
  'traces and measures every portal’s seam',
  async () => {
    const seeds = (env.SEEDS ?? '1983,4,7,27').split(',');
    const alignDir = env.ALIGN_DIR ?? join(import.meta.dirname!, 'out', 'wp293a', 'after');
    const outDir = env.OUT ?? join(import.meta.dirname!, 'out', 'wp296', 'seams');
    mkdirSync(outDir, { recursive: true });
    const gpu = await testGpu();
    if (!gpu) throw new Error('No WebGPU adapter');
    for (const seed of seeds) {
      const log: string[] = [];
      const say = (s: string) => {
        log.push(s);
        console.log(s);
        writeFileSync(join(outDir, `seams-${seed}.log`), log.join('\n') + '\n');
      };
      const t0 = performance.now();
      const lap = () => ((performance.now() - t0) / 1000).toFixed(0);
      const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
      const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
      const R = params.radius;
      const { world, global } = await previewWorld(
        gpu,
        params,
        COARSE_RESOLUTION,
        Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
        built.graph,
      );
      const al = deserialize(readFileSync(join(alignDir, `align-${seed}.v8`))) as Alignments;
      const riverIndex = new RiverIndex(global.finish.rivers, {
        height: global.height,
        radius: R,
        lakeDepth: global.finish.drainage.lakeDepth,
        channels: global.finish.channels,
      });
      const records = tunnelRecords(al);
      const geology = env.CARVE === '0' ? null : (global.geology ?? null);
      // The one height function as the app builds it (src/app/main.ts, `editsOf`).
      const corridors = alignmentCorridors(al, params.seed, geology, organicSwitchesFromEnv(env));
      const edits = terrainEditsFor({
        radius: R,
        channels: riverIndex,
        corridors,
        // The roads' berms (WP-2.103): off by default (D-721), BERMS=1 draws them.
        berms: bermsWanted(env.BERMS) ? alignmentBerms(al, corridors, geology).berms : [],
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
        windEast: world.maps.windEast,
        windNorth: world.maps.windNorth,
        lithology: global.finish.lithology,
        geology: global.geology,
        province: global.finish.province,
        basinCell: global.finish.drainage.basinCell,
        basinLevel: global.finish.drainage.basinLevel,
        index: riverIndex,
      });
      const twin = new EditsTwin(synth, edits, params);
      const height = (d: Readonly<Vec3d>) => twin.final(d);
      const only = env.PORTALS ? new Set(env.PORTALS.split(',').map(Number)) : null;
      say(`seed ${seed}: ${records.length} tunnels, ${2 * records.length} portals (${lap()} s)`);
      const results: PortalResult[] = [];
      const seams: Seam[] = [];
      for (const [k, t] of records.entries())
        for (const end of [0, 1] as const) {
          const portal = 2 * k + end;
          if (only && !only.has(portal)) continue;
          const face = tunnelPoint(t, t.portals[end], R);
          const at = face.clone().normalize();
          await twin.load(squareAround(at, SEAM.reach + 20, R, 60));
          const a = performance.now();
          const got = portalSeam(t, k, end, R, height);
          const ms = performance.now() - a;
          const base: PortalResult = {
            portal,
            tunnel: k,
            end,
            lat: Math.asin(at.y) / DEG,
            lon: Math.atan2(at.x, at.z) / DEG,
            cutting: t.approaches[end] !== null,
            hole: got !== null,
            closed: false,
            loops: 0,
            vertices: 0,
            perimeter: 0,
            area: 0,
            from: 0,
            to: 0,
            surface: 0,
            cutter: 0,
            stray: 0,
            drawn12: 0,
            drawn9: 0,
            longest: 0,
            evaluations: 0,
            ms,
          };
          if (!got) {
            results.push(base);
            continue;
          }
          seams.push(got.seam);
          // Back from storage, as a reader would have it.
          const back = decodeSeams(encodeSeams([got.seam]))[0]!;
          const { f } = tunnelFrame(t, t.portals[end]);
          const inward = f.scale(end === 0 ? 1 : -1);
          let surface = 0;
          let cutter = 0;
          let drawn12 = 0;
          let drawn9 = 0;
          let perimeter = 0;
          let longest = 0;
          let from = Infinity;
          let to = -Infinity;
          const loops: Vec3d[][] = [];
          for (const [i0, i1] of seamLoops(back)) {
            const loop: Vec3d[] = [];
            for (let q = i0; q < i1; q++) {
              const p = seamPoint(back, q);
              const d = p.clone().normalize();
              surface = Math.max(surface, Math.abs(p.length() - R - height(d)));
              cutter = Math.max(cutter, Math.abs(got.cutter.sdf(p)));
              drawn12 = Math.max(drawn12, Math.abs(p.length() - R - twin.drawn(d, 12)));
              drawn9 = Math.max(drawn9, Math.abs(p.length() - R - twin.drawn(d, 9)));
              const along = p.clone().sub(face).dot(inward);
              from = Math.min(from, along);
              to = Math.max(to, along);
              loop.push(p);
            }
            for (let q = 0; q < loop.length; q++) {
              const e = loop[q]!.distanceTo(loop[(q + 1) % loop.length]!);
              perimeter += e;
              longest = Math.max(longest, e);
            }
            loops.push(loop);
          }
          const stray = seamEdgeStray(got.cutter, height, got.start, R, loops);
          results.push({
            ...base,
            closed: back.closed,
            loops: loops.length,
            vertices: back.vertices.length / 3,
            perimeter,
            area: got.trace.inside * SEAM.raster * SEAM.raster,
            from,
            to,
            surface,
            cutter,
            stray,
            drawn12,
            drawn9,
            longest,
            evaluations: got.trace.evaluations,
          });
          if (results.length % 20 === 0)
            say(`  ${results.length} portals, ${twin.tiles} data tiles (${lap()} s)`);
        }
      const buf = encodeSeams(seams);
      writeFileSync(join(outDir, `seams-${seed}.bin`), new Uint8Array(buf));
      writeFileSync(join(outDir, `seams-${seed}.json`), JSON.stringify(results, null, 1));
      // The summary.
      const holes = results.filter((r) => r.hole);
      const closed = holes.filter((r) => r.closed);
      const max = (xs: number[]) => (xs.length ? Math.max(...xs) : 0);
      const med = (xs: number[]) => {
        const s = [...xs].sort((a, b) => a - b);
        return s.length ? s[Math.floor(s.length / 2)]! : 0;
      };
      const mm = (x: number) => (x * 1000).toFixed(3);
      const within = holes.filter((r) => r.closed && r.surface <= 0.01 && r.cutter <= 0.01);
      const md: string[] = [
        `# Seams, seed ${seed} (WP-2.96a)`,
        '',
        `Every portal of WP-2.93a's record (${records.length} tunnels), its bore's cutter met with the final surface of the drawn ground's CPU twin at level 12 (the level-6 data, the render detail, the edits as the app builds them${geology ? ', the banks carved by the ground' : ', plain banks'}); measured after the storage round trip. ${lap()} s on this machine.`,
        '',
        '| | |',
        '| --- | --- |',
        `| portals | ${results.length} (${results.filter((r) => r.cutting).length} with a cutting) |`,
        `| with a hole | ${holes.length} |`,
        `| closed | ${closed.length} |`,
        `| closed, every vertex within 1 cm of the surface and the cutter | ${within.length} |`,
        `| loops (more than one: ground standing inside the hole) | ${holes.filter((r) => r.loops > 1).length} portals |`,
        `| worst vertex off the surface (mm) | ${mm(max(holes.map((r) => r.surface)))} |`,
        `| worst vertex off the cutter's zero set (mm) | ${mm(max(holes.map((r) => r.cutter)))} (median of the portals' worst ${mm(med(holes.map((r) => r.cutter)))}) |`,
        `| worst edge's stray from the contour (mm) | ${mm(max(holes.map((r) => r.stray)))} |`,
        `| the drawn ground at the seam's vertices, level 12 and level 9: the worst portal's worst, the median portal's (m) | ${max(holes.map((r) => r.drawn12)).toFixed(2)}, ${med(holes.map((r) => r.drawn12)).toFixed(2)}; ${max(holes.map((r) => r.drawn9)).toFixed(2)}, ${med(holes.map((r) => r.drawn9)).toFixed(2)} |`,
        `| longest edge (m) | ${max(holes.map((r) => r.longest)).toFixed(3)} |`,
        `| vertices a seam, median and most | ${med(holes.map((r) => r.vertices))}, ${max(holes.map((r) => r.vertices))} |`,
        `| the hole's reach into the hill, median and most (m) | ${med(holes.map((r) => r.to)).toFixed(1)}, ${max(holes.map((r) => r.to)).toFixed(1)} |`,
        `| the seam's nearest vertex to the face, least and most (m) | ${Math.min(...holes.map((r) => r.from)).toFixed(2)}, ${max(holes.map((r) => r.from)).toFixed(2)} |`,
        `| the hole's area, median and most (m²) | ${med(holes.map((r) => r.area)).toFixed(1)}, ${max(holes.map((r) => r.area)).toFixed(1)} |`,
        `| stored | ${buf.byteLength} bytes (${(buf.byteLength / Math.max(1, seams.length)).toFixed(0)} a seam) |`,
        `| trace, median and most (ms; evaluations) | ${med(results.map((r) => r.ms)).toFixed(0)}, ${max(results.map((r) => r.ms)).toFixed(0)}; ${med(holes.map((r) => r.evaluations))} |`,
        '',
      ];
      const odd = results.filter(
        (r) => !r.hole || !r.closed || r.surface > 0.01 || r.cutter > 0.01 || r.loops > 1,
      );
      if (odd.length) {
        md.push('Portals outside the done-when, or with more than one loop:', '');
        md.push(
          '| portal | lat, lon | cutting | hole | closed | loops | vertices | reach (m) | surface (mm) | cutter (mm) |',
        );
        md.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
        for (const r of odd)
          md.push(
            `| ${r.portal} | ${r.lat.toFixed(5)}, ${r.lon.toFixed(5)} | ${r.cutting ? 'yes' : 'no'} | ${r.hole ? 'yes' : 'no'} | ${r.closed ? 'yes' : 'no'} | ${r.loops} | ${r.vertices} | ${r.from.toFixed(1)} to ${r.to.toFixed(1)} | ${mm(r.surface)} | ${mm(r.cutter)} |`,
          );
        md.push('');
      }
      writeFileSync(join(outDir, `seams-${seed}.md`), md.join('\n'));
      say(md.join('\n'));
    }
  },
  6 * 3600_000,
);
