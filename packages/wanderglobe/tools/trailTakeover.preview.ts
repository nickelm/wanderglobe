/**
 * What it takes to bring newly laid trails up the peaks into the world view (WP-2.124a): the view
 * at the foot of a trail as the app draws it (tools/benchScene.ts), settled without the trails near
 * `PLACE`, takes them by `WorldScene.addWalks`; the same view then sets its whole world again
 * (`terrain.setWorld`), the way there was before. For each the call's time, the main thread's time in
 * the `FRAMES` (50) frames after it at the app's own build budget, with what stands near the eye
 * then, and the frames and the time until nothing is pending; the room the trails take; and how far the two pictures differ. Env: `SEED` (1983), `PLACE`
 * (Kyklivets), `ALONG` (m along the nearest trail, 60), `W`, `H` (640 × 320); with `ALIGNMENTS` (a
 * whole record of `timings.preview.ts`) and `AT=lat,lon,heading` (degrees) the view stands there, the
 * world has its roads alone and takes the footpaths within `SHOWN` instead (WP-2.174b); `SETWORLD=0` ends before the world is set
 * again. Writes
 * `tools/out/wp2124/takeover-<seed>-<place>.json` and its pictures.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { DEG, KM } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { SHOWN } from '../src/render/trailFollower';
import { PathTables, roomForPaths } from '../src/render/world/infra/pathTables';
import { pickLinks } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { NETWORK } from '../src/world/networks/link';
import { linkTasks } from '../src/world/networks/tasks';
import { taskOff } from '../src/world/networks/tileHeights';
import { SettlementFrame } from '../src/world/settlements/frame';
import { trailDrawn } from '../src/world/walk';
import { testGpu } from '../tests/gpu/device';
import { benchScene, benchTime } from './benchScene';
import { encodePng } from './png';
import { trailsAt } from './trailsNear';

const env = process.env;
const SEED = env.SEED ?? '1983';
const PLACE = env.PLACE ?? 'Kyklivets';
const OUT = join(import.meta.dirname, 'out/wp2124');
const num = (v: number, d = 1) => Number(v.toFixed(d));

it('trails brought into a view', async () => {
  mkdirSync(OUT, { recursive: true });
  const spot = env.AT?.split(',').map((v) => Number(v) * DEG);
  const whole = env.ALIGNMENTS && (deserialize(readFileSync(env.ALIGNMENTS)) as Alignments);
  const near = whole ? null : await trailsAt(SEED, PLACE);
  const trails = near?.trails.filter(trailDrawn) ?? [];
  const links = whole ? Array.from({ length: whole.count }, (_, k) => k) : [];
  const roads =
    whole &&
    pickLinks(
      whole,
      links.filter((k) => whole.network[k] === NETWORK.Road),
    );
  const gpu = (await testGpu())!;
  const [width, height] = [Number(env.W ?? 640), Number(env.H ?? 320)];
  const b = await benchScene(gpu, {
    seed: SEED,
    width,
    height,
    alignments: near?.alignments ?? (roads as Alignments),
    pathRoom: whole ? roomForPaths(15_000 * KM) : null,
  });
  const s = b.scene;
  const R = b.params.radius;
  // At the foot of the first trail, looking up along it.
  const line = trails[0]?.points ?? new Float64Array(0);
  const at = (i: number) => new Vec3d(line[i * 3]!, line[i * 3 + 1]!, line[i * 3 + 2]!);
  let from = 0;
  if (!spot)
    for (let run = 0; run < Number(env.ALONG ?? 60); from++)
      run += at(from).distanceTo(at(from + 1)) * R;
  const eye = spot ? latLonToDirection(spot[0]!, spot[1]!) : at(from);
  let heading = spot?.[2] ?? 0;
  if (!spot) {
    const plane = new SettlementFrame([eye.x, eye.y, eye.z], R);
    const ahead = at(from + 2);
    heading = Math.atan2(...plane.toPlane(ahead.x, ahead.y, ahead.z));
  }
  const tasks = whole ? linkTasks(b.built.graph, R, { paths: true }) : [];
  const paths =
    whole &&
    pickLinks(
      whole,
      links.filter((k) => whole.network[k] === NETWORK.Path && taskOff(tasks[k]!, eye, R) <= SHOWN),
    );
  s.cameraMode = 'observer';
  s.volumetrics.skipWarmUp();
  b.setTime(benchTime(b, Math.atan2(eye.x, eye.z), 11));
  // The layers build as fast as they can: what is told is the work, not the app's share of it a frame.
  const appBudget = s.builds.budgetMs;
  s.builds.budgetMs = 10_000;
  const LAYERS = ['terrain', 'forest', 'groundCover', 'structures', 'cities', 'fieldBoundaries'];
  LAYERS.push('grass');
  const waits = () => LAYERS.map((k) => s[k as 'terrain'].stats.pending);
  const pending = () =>
    waits().reduce((n, v) => n + v, 0) + s.terrain.stats.waiting + s.terrain.stats.settling;
  /** Frames until the view stands still; a frame's time is this machine's software driver's. */
  const settle = async () => {
    const t = performance.now();
    let frames = 0;
    let cpu = 0;
    for (let stable = 0; stable < 8 && frames < 600; frames++) {
      s.observer.place(eye, heading, -12 * DEG, 4);
      const c = performance.now();
      s.render(0);
      cpu += performance.now() - c;
      await gpu.finish();
      await new Promise((r) => setTimeout(r, 1));
      stable = pending() === 0 ? stable + 1 : 0;
      if (frames % 25 === 0)
        console.log(
          `frame ${frames}: ${waits().join()} pending, ${s.terrain.drawnLeaves().length} leaves, ` +
            `${s.terrain.stats.waiting} waiting, ${s.terrain.stats.settling} settling`,
        );
    }
    return { frames: frames - 8, ms: num(performance.now() - t, 0), cpuMs: num(cpu, 0) };
  };
  /** The first frames after a change at the app's budget: their time, and the least that stood. */
  const FRAMES = Number(env.FRAMES ?? 50);
  const follow = async () => {
    s.builds.budgetMs = appBudget;
    const stood = () => [
      s.forest.stats.instances,
      s.groundCover.stats.chunks,
      s.fieldBoundaries.stats.chunks,
    ];
    const ms: number[] = [];
    let grass = 0;
    let least: number[] | null = null;
    for (let f = 0; f < FRAMES; f++) {
      s.observer.place(eye, heading, -12 * DEG, 4);
      const c = performance.now();
      // The clock stands, so that the pictures differ by what was built and not by the wind.
      s.render(0);
      ms.push(performance.now() - c);
      if (f === 0) grass = s.grass.stats.fieldMs;
      least = stood().map((v, i) => Math.min(v, least?.[i] ?? v));
      await gpu.finish();
      await new Promise((r) => setTimeout(r, 1));
    }
    s.builds.budgetMs = 10_000;
    const sorted = [...ms].sort((a, b) => a - b);
    return {
      firstMs: num(ms[0]!),
      grassFirstMs: num(grass),
      restMostMs: num(Math.max(...ms.slice(1))),
      medianMs: num(sorted[sorted.length >> 1]!),
      sumMs: num(
        ms.reduce((n, v) => n + v, 0),
        0,
      ),
      leastTreesCoverFields: least,
      pendingAfter: pending(),
    };
  };
  const shot = async (name: string) => {
    const rgb = await b.head.readRgb();
    writeFileSync(
      join(OUT, `takeover-${SEED}-${PLACE}-${name}.png`),
      encodePng(width, height, rgb),
    );
    return rgb;
  };
  const first = await settle();
  const usual = await follow();
  await shot('before');
  const segments = b.infra.pathSegments.count;
  const timed = (work: () => unknown) => {
    const t = performance.now();
    const gave = work();
    return { ms: num(performance.now() - t, 2), gave };
  };
  const take = PathTables.prototype.append;
  let lists = 0;
  PathTables.prototype.append = function (...args) {
    const spans = take.apply(this, args);
    lists += spans?.lists.count ?? 0;
    return spans;
  };
  // The call by its parts.
  const parts: Record<string, number> = {};
  const listen = (name: string, on: object, key: string) => {
    const of = on as Record<string, (...args: unknown[]) => unknown>;
    const call = of[key]!;
    of[key] = (...args) => {
      const t = performance.now();
      try {
        return call.apply(on, args);
      } finally {
        parts[name] = num((parts[name] ?? 0) + performance.now() - t);
      }
    };
  };
  listen('infra', b.infra, 'addWalks');
  listen('bridges', s.bridges, 'addPaths');
  listen('farmland', s.terrain.currentWorld!.farmland!, 'addPaths');
  listen('terrain', s.terrain, 'addWalks');
  for (const k of ['forest', 'groundCover', 'grass', 'fieldBoundaries'] as const)
    listen(k, s[k], 'dropNear');
  const walks = timed(() => s.addWalks(trails, paths || null));
  PathTables.prototype.append = take;
  const leaves = s.terrain.drawnLeaves().length;
  const walksFrames = await follow();
  const walksSettle = await settle();
  const late = await shot('late');
  if (env.SETWORLD === '0') {
    console.log(JSON.stringify({ paths: paths ? paths.count : 0, walks, parts, walksFrames }));
    b.dispose();
    return;
  }
  const world = timed(() => {
    s.terrain.setWorld(s.terrain.currentWorld);
    s.setInfrastructure(b.infra);
  });
  const worldFrames = await follow();
  const worldSettle = await settle();
  const again = await shot('again');
  let off = 0;
  for (let i = 0; i < late.length; i += 3)
    if ([0, 1, 2].some((c) => Math.abs(late[i + c]! - again[i + c]!) > 8)) off++;
  const report = {
    place: PLACE,
    trails: trails.length,
    paths: paths ? paths.count : 0,
    segments: b.infra.pathSegments.count - segments,
    lists,
    first,
    usual,
    addWalks: {
      ms: walks.ms,
      parts,
      setWorldInstead: walks.gave,
      leaves,
      frames: walksFrames,
      settle: walksSettle,
    },
    setWorld: { ms: world.ms, frames: worldFrames, settle: worldSettle },
    differ: num(off / (late.length / 3), 5),
  };
  console.log(JSON.stringify(report));
  writeFileSync(join(OUT, `takeover-${SEED}-${PLACE}.json`), JSON.stringify(report, null, 1));
  b.dispose();
}, 7_200_000);
