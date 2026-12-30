/**
 * The old roads a host lays (WP-3.8b, `src/world/networks/oldWays.ts`) on a world's own ground,
 * headless: how long their pieces are, how steep and how winding, and what laying one costs.
 *
 *   GIVEN=<file> SITES=<module> npx vitest run --config vitest.tools.config.ts tools/oldWays.preview.ts
 *
 * SITES is a module that exports `sites`, `oldRoads` and `oldWayHost` (`hostOldWays.ts`). Env: SEED
 * (1983), LIMIT (40) pieces evenly out of the list, NEAR=lat,lon,km those round a place, or WAYS=0,14 those of whole
 * ways, and how far apart two that follow each other end. With
 * ALIGNMENTS, the world's record, the ruins they lead to are laid and they end at their gates. Writes
 * `tools/out/old-ways-<seed>.json`, and with SAVE=<file> the laid pieces for `OLD_WAYS` of the render
 * previews.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { it } from 'vitest';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { alignedPoint, packAlignments } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import type { AlignedLink } from '../src/world/networks/link';
import { headingTo } from '../src/render/world/camera/observerStations';
import { oldWayPieces, placedPiece } from '../src/world/networks/oldWays';
import { taskOff } from '../src/world/networks/tileHeights';
import type { OldWayHost } from '../src/render/oldWays';
import { readOldWays, siteLayerOf } from './hostOldWays';
import type { SavedOldWays } from './hostOldWays';
import { walkabilityWorld } from './walkabilityWorld';

const env = process.env;
const SEED = env.SEED ?? '1983';
const OUT = join(import.meta.dirname, 'out');

/**
 * Views along the laid pieces for `VIEWS=biomeshots BIOME_SHOTS=<SAVE>.shots.json` of the render preview:
 * from standing height at three places of each, at a named end and where the longest stretch begins
 * of which least is left, and from 30 m up at its middle.
 */
function shotsAlong({ record: al, pieces }: SavedOldWays, host: OldWayHost): object[] {
  const shots: object[] = [];
  for (let k = 0; k < al.count; k++) {
    const { ends } = pieces[al.line[k]!]!;
    const [o, n] = [al.offsets[k]!, al.offsets[k + 1]! - al.offsets[k]!];
    const view = (name: string, share: number, height: number, pitch: number, back = false) => {
      const i = Math.min(n - 3, Math.max(2, Math.round(share * (n - 1))));
      const to = alignedPoint(al, k, o + i + (back ? -2 : 2));
      shot(name, alignedPoint(al, k, o + i), to, height, pitch);
    };
    const shot = (name: string, eye: Vec3d, to: Vec3d, height: number, pitch: number) => {
      shots.push({
        id: `old-${al.line[k]!}-${name}`,
        day: 200,
        localHours: 15,
        weather: 'fair',
        pose: {
          lat: Math.asin(eye.y),
          lon: Math.atan2(eye.x, eye.z),
          // Over the finest bake's ground: `height` would count from the coarse ground drawn first.
          ground: height,
          heading: headingTo(eye, to),
          pitch,
          fov: 0.87,
        },
      });
    };
    view('a', 0.2, 1.8, -0.12);
    view('b', 0.5, 1.8, -0.12);
    view('c', 0.8, 1.8, -0.12);
    view('air', 0.5, 30, -0.35);
    const whole = Array.from({ length: n }, (_, i) => alignedPoint(al, k, o + i));
    const { points, left } = host.dress(pieces[al.line[k]!]!, whole).line;
    const at = (i: number) => new Vec3d(points[3 * i]!, points[3 * i + 1]!, points[3 * i + 2]!);
    const least = Math.min(...left);
    let [from, long] = [0, 0];
    for (let i = 0, start = 0; i < left.length; i++) {
      if (left[i]! > least + 0.05) start = i + 1;
      else if (i > start && at(i).distanceTo(at(start)) > long)
        [from, long] = [start, at(i).distanceTo(at(start))];
    }
    if (from + 2 < left.length) shot('lost', at(from), at(from + 2), 1.8, -0.12);
    if (ends[0]) view('gate', 0.04, 2.5, -0.05, true);
    if (ends[1]) view('gate', 0.96, 2.5, -0.05);
  }
  return shots;
}

it('lays the old ways', async () => {
  const { sites, oldRoads, oldWayHost } = await readOldWays(env.SITES!);
  const w = await walkabilityWorld(SEED, { kept: true });
  const R = w.params.radius;
  const { drainage } = w.global.finish;
  const land = {
    n: w.global.n,
    height: w.global.height,
    discharge: drainage.discharge,
    lakeDepth: drainage.lakeDepth,
  };
  let t = performance.now();
  const pieces = oldWayPieces(oldRoads, land, w.built.graph, R);
  const chord = ({ task: { anchors: a } }: (typeof pieces)[number]) =>
    R * new Vec3d(a[0]!, a[1]!, a[2]!).distanceTo(new Vec3d(a[3]!, a[4]!, a[5]!));
  const long = pieces.map(chord).sort((a, b) => a - b);
  const missing = oldRoads.filter((_, i) => !pieces.some((p) => p.way === i)).length;
  console.log(
    `${oldRoads.length} ways, ${missing} without a line; ${pieces.length} pieces in ` +
      `${(performance.now() - t).toFixed(0)} ms, ${(long.reduce((a, b) => a + b, 0) / 1000).toFixed(0)} km of chords; ` +
      `a piece ${[0.02, 0.5, 0.98].map((q) => (long[Math.floor(q * long.length)]! / 1000).toFixed(1)).join(' / ')} km`,
  );
  const record = env.ALIGNMENTS && (deserialize(readFileSync(env.ALIGNMENTS)) as Alignments);
  const laySite = record ? siteLayerOf(w, record, await w.whole(record)) : null;
  const host = oldWayHost(async (key) => {
    const site = sites.find((x) => x.key === key);
    return site && laySite ? (await laySite(site)).got : null;
  });
  const limit = Number(env.LIMIT ?? 40);
  const [lat, lon, reach] = (env.NEAR ?? '').split(',').map(Number) as [number, number, number];
  const c = Math.cos(lat * DEG);
  const center = new Vec3d(c * Math.sin(lon * DEG), Math.sin(lat * DEG), c * Math.cos(lon * DEG));
  const step = Math.max(1, pieces.length / limit);
  const whole = env.WAYS?.split(',').map(Number);
  const chosen = whole
    ? pieces.filter((p) => whole.includes(p.way))
    : env.NEAR
      ? pieces.filter((p) => taskOff(p.task, center, R) < reach * 1000)
      : pieces.filter((_, i) => Math.floor(i / step) !== Math.floor((i - 1) / step));
  const rows = [];
  const laid: AlignedLink[] = [];
  for (const p of chosen) {
    t = performance.now();
    const task = await placedPiece(p, (key, toward) => host.endAt(key, toward));
    const placeMs = performance.now() - t;
    t = performance.now();
    const al = await w.lay([task], (l) => laid.push({ ...l, id: p.task.id }));
    const ms = performance.now() - t;
    const pts = Array.from(al.design, (_, i) => alignedPoint(al, 0, i));
    let run = 0;
    const grades: number[] = [];
    for (let i = 1; i < pts.length; i++) {
      const d = pts[i]!.distanceTo(pts[i - 1]!) * R;
      run += d;
      if (d > 1) grades.push(Math.abs(al.ground[i]! - al.ground[i - 1]!) / d);
    }
    grades.sort((a, b) => a - b);
    const at = pts[pts.length >> 1]!;
    rows.push({
      piece: p.task.id,
      way: p.way,
      ends: p.ends,
      lat: Number((Math.asin(at.y) / DEG).toFixed(4)),
      lon: Number((Math.atan2(at.x, at.z) / DEG).toFixed(4)),
      chord: Math.round(chord(p)),
      length: Math.round(run),
      steepest: Number(grades.at(-1)!.toFixed(2)),
      grade: Number(grades[Math.floor(0.9 * grades.length)]!.toFixed(2)),
      unrouted: al.unrouted[0]!,
      crossings: al.crossingLink.length,
      points: pts.length,
      ms: Math.round(ms),
      placeMs: Math.round(placeMs),
    });
    console.log(JSON.stringify(rows.at(-1)));
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, `old-ways-${SEED}.json`), JSON.stringify(rows, null, 1));
  if (env.SAVE) {
    const saved: SavedOldWays = { pieces, record: packAlignments(laid, R, { ms: 0, tiles: 0 }) };
    writeFileSync(env.SAVE, serialize(saved));
    const shots = laid.length === 0 ? [] : shotsAlong(saved, host);
    writeFileSync(`${env.SAVE}.shots.json`, JSON.stringify({ seed: SEED, shots }, null, 1));
  }
  // Pieces that follow each other meet at their common anchor.
  const endOf = (l: AlignedLink, last: boolean) =>
    new Vec3d(...l.points.slice(last ? -3 : 0, last ? undefined : 3));
  const gaps = laid.flatMap((l, i) => {
    const [a, b] = [pieces[l.id]!, laid[i + 1] && pieces[laid[i + 1]!.id]!];
    if (!b || b.way !== a.way || b.piece !== a.piece + 1) return [];
    if (a.task.anchors.slice(3).join() !== b.task.anchors.slice(0, 3).join()) return [];
    return [endOf(l, true).distanceTo(endOf(laid[i + 1]!, false)) * R];
  });
  if (gaps.length > 0)
    console.log(`${gaps.length} joints, at most ${Math.max(...gaps).toFixed(2)} m apart`);
  console.log(
    `laid ${rows.length}: ${rows.filter((r) => r.unrouted).length} without a route; ` +
      `${(rows.reduce((a, r) => a + r.length / r.chord, 0) / rows.length).toFixed(2)} of its chord on average; ` +
      `${Math.round(rows.reduce((a, r) => a + r.ms, 0) / rows.length)} ms each, tiles included`,
  );
}, 1_800_000);
