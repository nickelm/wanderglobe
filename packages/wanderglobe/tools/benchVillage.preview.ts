/**
 * Lays out the terrain benchmark's path through a village, where a player spends the time: in by a
 * street from the settlement's edge, to the door of its inn (or its hall, or its largest house), a
 * full turn there, on through the settlement and 150 m out of its far side.
 *
 *   GIVEN=<the world as its history settled it> ALIGNMENTS=<a record with the roads near it> \
 *   npx vitest run --config vitest.tools.config.ts tools/benchVillage.preview.ts --disable-console-intercept
 *
 * Env: `VILLAGE` a settlement's name (Freksolm) or its index, `NAME` the path's (village), `SEED`
 * (1983), `OUT` (tools/bench/paths), `HOUR` (11), `SPEED` (m/s, 3). The way is the shortest on the
 * plan's walking net (`GrownDetail.walk`), so it keeps to streets and squares as a body would; the
 * plan is the one the app grows only with the roads the app has, hence `ALIGNMENTS`
 * (`tools/alignment.preview.ts` with `NEAR=lat,lon,km` and `SAVE`).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import type { BenchKey, BenchPath } from '../src/dev/bench/path';
import { DEFAULT_GLOBAL_RESOLUTION } from '../src/world/params';
import { SettlementFrame } from '../src/world/settlements/frame';
import { growSettlement } from '../src/world/settlements/grown';
import type { House } from '../src/world/settlements/grown/types';
import { GENERATOR_VERSION } from '../src/world/worldStore';
import { testGpu } from '../tests/gpu/device';
import { readSite, sitePack, siteWorld } from './grownSites';
import { previewGiven } from './previewWorld';

const env = process.env;
/** The eye over the ground (m), the walker's. */
const EYE = 2;
/** Seconds at the door before the turn, and of the full turn. */
const STAND = 4;
const TURN = 16;
/** Out of the far side (m). */
const BEYOND = 150;
/** The houses a village is walked to, the first it has. */
const GOALS: readonly House['type'][] = ['inn', 'hall', 'shrine', 'smithy', 'shop'];

/** The shortest way on the net from node `from`: each node's distance and the node before it. */
function ways(nodes: Float32Array, links: Uint32Array, from: number) {
  const n = nodes.length / 3;
  const next: [number, number][][] = Array.from({ length: n }, () => []);
  for (let k = 0; k < links.length; k += 2) {
    const a = links[k]!;
    const b = links[k + 1]!;
    const d = Math.hypot(nodes[a * 3]! - nodes[b * 3]!, nodes[a * 3 + 1]! - nodes[b * 3 + 1]!);
    next[a]!.push([b, d]);
    next[b]!.push([a, d]);
  }
  const dist = new Float64Array(n).fill(Infinity);
  const before = new Int32Array(n).fill(-1);
  const done = new Uint8Array(n);
  dist[from] = 0;
  for (;;) {
    let at = -1;
    for (let i = 0; i < n; i++) if (!done[i] && (at < 0 || dist[i]! < dist[at]!)) at = i;
    if (at < 0 || dist[at] === Infinity) break;
    done[at] = 1;
    for (const [b, d] of next[at]!)
      if (dist[at]! + d < dist[b]!) {
        dist[b] = dist[at]! + d;
        before[b] = at;
      }
  }
  const to = (node: number): number[] => {
    const out: number[] = [];
    for (let i = node; i >= 0; i = before[i]!) out.push(i);
    return out.reverse();
  };
  return { dist, to };
}

it('lays out the village path', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const w = await siteWorld(gpu, {
    seed: Number(env.SEED ?? 1983),
    alignments: env.ALIGNMENTS,
    terraces: env.TERRACES !== '0',
  });
  const { names } = w.built.graph.settlements;
  const village = env.VILLAGE ?? 'Freksolm';
  const index = /^\d+$/.test(village) ? Number(village) : names.indexOf(village);
  if (index < 0) throw new Error(`No settlement is called ${village}`);
  const site = await readSite(w, index, true);
  const plan = growSettlement(site.input, site.patch, site.seed, sitePack(site.input));
  const { walk, houses, doors, founded } = plan.grown;
  const { nodes, links } = walk;
  const count = nodes.length / 3;
  const x = (i: number) => nodes[i * 3]!;
  const y = (i: number) => nodes[i * 3 + 1]!;

  // The door: the main one of the first kind of house the village has, else of its largest.
  const size = (h: House) => h.halfLength * h.halfWidth;
  const wanted =
    GOALS.map((t) => houses.findIndex((h) => h.type === t)).find((i) => i >= 0) ??
    houses.indexOf([...houses].sort((a, b) => size(b) - size(a))[0]!);
  const door = doors.find((d) => d.house === wanted && d.main) ?? doors[0];
  if (!door) throw new Error(`${names[index]} has no door`);
  // The net's node nearest the doorstep.
  let goal = 0;
  for (let i = 1; i < count; i++)
    if (Math.hypot(x(i) - door.x, y(i) - door.y) < Math.hypot(x(goal) - door.x, y(goal) - door.y))
      goal = i;

  // In from the node farthest from the door by the net, out by the one farthest from that.
  const fromDoor = ways(nodes, links, goal);
  const reached = (d: Float64Array) =>
    Array.from({ length: count }, (_, i) => i).filter((i) => d[i]! < Infinity);
  const far = (d: Float64Array, of: (i: number) => number) =>
    reached(d).reduce((a, b) => (of(b) > of(a) ? b : a));
  const entry = far(fromDoor.dist, (i) => fromDoor.dist[i]!);
  const exit = far(
    fromDoor.dist,
    (i) =>
      Math.hypot(x(i) - x(entry), y(i) - y(entry)) +
      0.5 * Math.hypot(x(i) - founded.x, y(i) - founded.y),
  );
  const inWay = ways(nodes, links, entry).to(goal);
  const outWay = fromDoor.to(exit);

  const frame = new SettlementFrame(plan.center, site.radius);
  const out: [number, number, number] = [0, 0, 0];
  const at = (px: number, py: number) => {
    frame.toSphere(px, py, out);
    const d = new Vec3d(...out).normalize();
    return { lat: Math.asin(d.y), lon: Math.atan2(d.x, d.z) };
  };
  const speed = Number(env.SPEED ?? 3);
  const keys: BenchKey[] = [];
  let t = 0;
  let last: [number, number] | null = null;
  const go = (px: number, py: number, extra: Partial<BenchKey> = {}) => {
    if (last) {
      const d = Math.hypot(px - last[0], py - last[1]);
      // Two nodes on one spot would leave a key without a way to face along.
      if (d < 0.5 && !('heading' in extra) && !('turn' in extra)) return;
      t += d / speed;
    }
    last = [px, py];
    keys.push({ t: Math.round(t * 100) / 100, ...at(px, py), height: EYE, pitch: 0, ...extra });
  };
  const stand = (s: number, extra: Partial<BenchKey>) => {
    t += s;
    keys.push({ ...keys[keys.length - 1]!, t: Math.round(t * 100) / 100, ...extra });
  };
  for (const i of inWay) go(x(i), y(i));
  // At the door, facing it; then all the way round.
  const toDoor = Math.atan2(-door.outX, -door.outY);
  stand(STAND, { heading: toDoor });
  stand(TURN, { turn: 2 * Math.PI, pitch: 0.05 });
  for (const i of outWay.slice(1)) go(x(i), y(i));
  // Out of the far side, straight on from the middle.
  const ox = x(exit) - founded.x;
  const oy = y(exit) - founded.y;
  const ol = Math.hypot(ox, oy) || 1;
  go(x(exit) + (BEYOND * ox) / ol, y(exit) + (BEYOND * oy) / ol);

  const house = houses[wanted]!;
  const name = env.NAME ?? 'village';
  const walked = (t - STAND - TURN) * speed;
  const path: BenchPath = {
    seed: String(site.seed),
    generatorVersion: GENERATOR_VERSION,
    ...(previewGiven ? { given: true } : {}),
    globalResolution: DEFAULT_GLOBAL_RESOLUTION,
    name,
    description:
      `Through ${plan.name} (settlement ${index}, ${houses.length} houses, at ` +
      `${(keys[0]!.lat / DEG).toFixed(3)}°, ${(keys[0]!.lon / DEG).toFixed(3)}°): ${walked.toFixed(0)} m at ` +
      `${speed} m/s by its streets, in from its edge to the door of its ${house.type}, a full turn there, ` +
      `on through it and ${BEYOND} m out of its far side`,
    hour: Number(env.HOUR ?? 11),
    keys,
  };
  const dir = env.OUT ?? 'tools/bench/paths';
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}.json`), JSON.stringify(path, null, 2) + '\n');
  console.log(`${name}: ${path.description}; ${keys.length} keys, ${t.toFixed(0)} s`);
  // For a look at the way: the plan's houses and the path, in local meters.
  console.log(
    `houses ${houses.length}, net ${count} nodes (${reached(fromDoor.dist).length} reached from the door), ` +
      `in ${inWay.length} nodes, out ${outWay.length}`,
  );
}, 3_600_000);
