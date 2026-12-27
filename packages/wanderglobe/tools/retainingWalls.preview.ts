/**
 * The retaining walls over the tunnel mouths of a world (WP-2.134, D-742): every wall the
 * edits find on an alignment record, built as the app builds its edits (src/app/main.ts,
 * `editsOf`), listed with its portal, its road, its length and height, the finder's time,
 * and two poses per site for the render preview's `VIEWS=berms` (`BERM_VIEWS=`): its face
 * from the cut ground and the site from above.
 *
 *   npx vitest run tools/retainingWalls.preview.ts --config vitest.tools.config.ts
 *
 * Env: SEEDS (1983,4,7,27), ALIGN_DIR (tools/out/wp2133/records: align-<seed>.v8), GRES,
 *   OUT (tools/out/wp2134), CARVE=0 (the plain banks).
 *
 * Output: OUT/walls.md, OUT/walls.json and OUT/wall-views.json.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { RETAIN, terrainEditsFor } from '../src/world/edits';
import type { RetainingWall } from '../src/world/edits';
import { alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { organicSwitchesFromEnv } from '../src/world/networks/organicRoads';
import { boreHolds, tunnelRecords } from '../src/world/networks/tunnels';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { GENERATOR_VERSION } from '../src/world/worldStore';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

const env = process.env;
const DEG = Math.PI / 180;

const at = (a: Float64Array, i: number): Vec3d =>
  new Vec3d(a[i * 3]!, a[i * 3 + 1]!, a[i * 3 + 2]!);
const latLon = (d: Vec3d): [number, number] => [Math.asin(d.y) / DEG, Math.atan2(d.x, d.z) / DEG];

/** A pose at `p` (unit), `alt` m, looking along the level vector `w` pitched `pitch`°. */
function pose(p: Vec3d, alt: number, w: Vec3d, pitch: number, fov: number): number[] {
  const north = new Vec3d(0, 1, 0).addScaled(p, -p.y).normalize();
  const east = north.clone().cross(p).normalize().scale(-1);
  const [lat, lon] = latLon(p);
  const heading = Math.atan2(w.dot(east), w.dot(north)) / DEG;
  return [
    Number(lat.toFixed(6)),
    Number(lon.toFixed(6)),
    Number(alt.toFixed(2)),
    Number(heading.toFixed(2)),
    Number(pitch.toFixed(2)),
    fov,
  ];
}

/** The wall's face pose (from the cut, 22 m out, 5 m up) and the pose above it. */
function views(w: RetainingWall, R: number): { face: number[]; above: number[] } {
  const n = w.top.length;
  const m = Math.floor(n / 2);
  const p = at(w.points, m);
  const o = at(w.out, m);
  if (n % 2 === 0 && n > 1) {
    p.add(at(w.points, m - 1)).normalize();
    o.add(at(w.out, m - 1));
  }
  o.addScaled(p, -o.dot(p)).normalize();
  // Stand out on the cut, look back at the face's middle.
  const standOff = RETAIN.thickness + 16;
  const top = w.top[m]!;
  const foot = w.foot[m]!;
  const eye = p
    .clone()
    .addScaled(o, standOff / R)
    .normalize();
  const eyeAlt = foot + 5;
  const look = o.clone().scale(-1);
  const pitch = (Math.atan2((top + foot) / 2 - eyeAlt, standOff - RETAIN.thickness) / DEG) * 0.6;
  const face = pose(eye, eyeAlt, look, pitch, 50);
  const high = p
    .clone()
    .addScaled(o, 45 / R)
    .normalize();
  const above = pose(high, top + 40, look, -38, 50);
  return { face, above };
}

it('lists the retaining walls over the mouths', async () => {
  const seeds = (env.SEEDS ?? '1983,4,7,27').split(',');
  const out = env.OUT ?? join(import.meta.dirname!, 'out', 'wp2134');
  const alignDir = env.ALIGN_DIR ?? join(import.meta.dirname!, 'out', 'wp2133', 'records');
  mkdirSync(out, { recursive: true });
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter');
  const md = [
    '# The retaining walls over the tunnel mouths (WP-2.134)',
    '',
    `Generator ${GENERATOR_VERSION}; records \`${alignDir}\`. Written by \`tools/retainingWalls.preview.ts\`.`,
    '',
    '| seed | wall | portal | road (link) | side | length | height, most | at | finder |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  const json: Record<string, unknown[]> = {};
  const camList: { seed: string; name: string; cam: number[] }[] = [];
  for (const seed of seeds) {
    const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
    const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
    const R = params.radius;
    const { global } = await previewWorld(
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
    const corridors = alignmentCorridors(al, params.seed, geology, organicSwitchesFromEnv(env));
    const parts = {
      radius: R,
      channels: riverIndex,
      corridors,
      mouths: mouthTerraform(al),
      bores: boreHolds(records),
    };
    // The assembly without the walls and with them, in turns (the second of each counts).
    const time = (walls: boolean): { ms: number; walls: readonly RetainingWall[] } => {
      let ms = 0;
      let found: readonly RetainingWall[] = [];
      for (let k = 0; k < 2; k++) {
        const t0 = performance.now();
        const e = terrainEditsFor(walls ? parts : { ...parts, walls: [] });
        ms = performance.now() - t0;
        found = e.walls;
      }
      return { ms, walls: found };
    };
    const plain = time(false);
    const withWalls = time(true);
    const walls = withWalls.walls;
    const finder = withWalls.ms - plain.ms;
    console.log(
      `seed ${seed}: ${walls.length} walls; the edits' assembly ${plain.ms.toFixed(0)} ms without, ${withWalls.ms.toFixed(0)} ms with`,
    );
    json[seed] = [];
    walls.forEach((w, i) => {
      const n = w.top.length;
      let len = 0;
      let high = 0;
      for (let k = 0; k < n; k++) {
        high = Math.max(high, w.top[k]! - w.foot[k]!);
        if (k > 0) len += at(w.points, k).distanceTo(at(w.points, k - 1)) * R;
      }
      const mid = at(w.points, Math.floor(n / 2));
      const [lat, lon] = latLon(mid);
      const portal = w.bore * 2 + w.face;
      const link = corridors[w.corridor]!.source?.link ?? -1;
      const side = w.side === 0 ? 'across' : w.side < 0 ? 'left' : 'right';
      const v = views(w, R);
      const name = `wall${i}-p${portal}`;
      camList.push({ seed, name: `${name}-face`, cam: v.face });
      camList.push({ seed, name: `${name}-above`, cam: v.above });
      json[seed]!.push({
        wall: i,
        portal,
        link,
        side,
        length: len,
        height: high,
        lat,
        lon,
        views: v,
      });
      md.push(
        `| ${seed} | ${i} | ${portal} | ${link} | ${side} | ${len.toFixed(1)} m | ${high.toFixed(1)} m | ${lat.toFixed(5)}, ${lon.toFixed(5)} | ${i === 0 ? `${finder.toFixed(0)} ms` : ''} |`,
      );
      console.log(
        `  wall ${i}: portal ${portal}, link ${link}, ${side}, ${len.toFixed(1)} m long, to ${high.toFixed(1)} m, at ${lat.toFixed(6)}, ${lon.toFixed(6)}`,
      );
    });
    if (walls.length === 0) md.push(`| ${seed} | none | | | | | | | ${finder.toFixed(0)} ms |`);
  }
  md.push('');
  writeFileSync(join(out, 'walls.md'), md.join('\n'));
  writeFileSync(join(out, 'walls.json'), JSON.stringify(json, null, 1));
  writeFileSync(join(out, 'wall-views.json'), JSON.stringify(camList, null, 1));
});
