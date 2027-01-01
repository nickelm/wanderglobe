/**
 * Lays out the terrain benchmark's path through a village, where a player spends the time: in by a
 * street from the settlement's edge, up a lane into the thickest of its houses, to the door of its inn (or its
 * hall, or its largest house), a full turn there, down another lane and 100 m out of its far side.
 *
 *   GIVEN=<the world as its history settled it> ALIGNMENTS=<a record with the roads near it> \
 *   npx vitest run --config vitest.tools.config.ts tools/benchVillage.preview.ts --disable-console-intercept
 *
 * Env: `VILLAGE` a settlement's name (Freksolm) or its index, `NAME` the path's (village; the way is drawn
 * into `tools/out/bench-<name>-way.png`), `SEED`
 * (1983), `OUT` (tools/bench/paths), `HOUR` (11), `SPEED` (m/s, 5.5, a run). The way is the shortest on the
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
import { encodePng } from './png';
import { previewGiven } from './previewWorld';

const env = process.env;
/** The eye over the ground (m), the walker's. */
const EYE = 2;
/** Seconds at the door before the turn, and of the full turn. */
const STAND = 4;
const TURN = 16;
/** Out of the far side (m). */
const BEYOND = 100;
/** The eye stands so far out of the door it has come to (m). */
const BACK = 7;
/** Houses so near each other (m) are one cluster. */
const CLUSTER = 60;
/** A lane's end keeps so far from the house it leads to (m). */
const CLEAR = 3;
/** The way begins so far from the first house (m). */
const BEFORE = 80;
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
  const nodeAt = (px: number, py: number): number => {
    let best = 0;
    for (let i = 1; i < count; i++)
      if (Math.hypot(x(i) - px, y(i) - py) < Math.hypot(x(best) - px, y(best) - py)) best = i;
    return best;
  };
  // Before the door, `BACK` m out of it: on the doorstep the door is all there is to see.
  const goal = nodeAt(door.x + BACK * door.outX, door.y + BACK * door.outY);
  const fromDoor = ways(nodes, links, goal);
  const reached = Array.from({ length: count }, (_, i) => i).filter(
    (i) => fromDoor.dist[i]! < Infinity,
  );
  const far = (of: (i: number) => number) => reached.reduce((a, b) => (of(b) > of(a) ? b : a));
  // In from the node farthest from the door by the net, out by the one farthest from that.
  const entry = far((i) => fromDoor.dist[i]!);
  const exit = far(
    (i) =>
      Math.hypot(x(i) - x(entry), y(i) - y(entry)) +
      0.5 * Math.hypot(x(i) - founded.x, y(i) - founded.y),
  );
  // Two lanes on the way, into the thickest of the houses: before the door to the house with the
  // most neighbors within `CLUSTER` m that stands so far from the door, and after it to the one
  // with the most that stands so far from both.
  const steps = houses.map((h, k) => {
    const d = doors.find((q) => q.house === k && q.main);
    return d ? nodeAt(d.x, d.y) : nodeAt(h.x, h.y);
  });
  const crowd = houses.map(
    (h) => houses.filter((o) => Math.hypot(o.x - h.x, o.y - h.y) < CLUSTER).length,
  );
  const apart = (k: number, from: { x: number; y: number }) =>
    Math.hypot(houses[k]!.x - from.x, houses[k]!.y - from.y) > CLUSTER;
  const thickest = (ok: (k: number) => boolean) => {
    const open = houses.map((_, k) => k).filter((k) => fromDoor.dist[steps[k]!]! < Infinity);
    const all = open.filter(ok);
    return (all.length > 0 ? all : open).reduce((a, b) => (crowd[b]! > crowd[a]! ? b : a));
  };
  const inn = houses[wanted]!;
  const firstHouse = thickest((k) => apart(k, inn));
  const secondHouse = thickest((k) => apart(k, inn) && apart(k, houses[firstHouse]!));
  const first = steps[firstHouse]!;
  const second = steps[secondHouse]!;
  const fromFirst = ways(nodes, links, first);
  const fromSecond = ways(nodes, links, second);
  // The way in begins `BEFORE` m from the first house it comes to.
  const nearHouse = (i: number) =>
    houses.some((h) => Math.hypot(h.x - x(i), h.y - y(i)) < BEFORE + h.halfLength);
  const whole = ways(nodes, links, entry).to(first);
  // A lane is walked up to `CLEAR` m from the house at its end: on the doorstep the eye is in the eaves.
  const gap = (i: number) =>
    Math.min(
      ...houses.map((h) => {
        const c = Math.cos(h.angle);
        const sn = Math.sin(h.angle);
        const u = (x(i) - h.x) * c + (y(i) - h.y) * sn;
        const v = -(x(i) - h.x) * sn + (y(i) - h.y) * c;
        return Math.max(Math.abs(u) - h.halfLength, Math.abs(v) - h.halfWidth);
      }),
    );
  const short = (way: number[]) => way.slice(0, way.findLastIndex((i) => gap(i) >= CLEAR) + 1);
  const inWay = short(whole.slice(Math.max(0, whole.findIndex(nearHouse) - 1)));
  const back = (way: number[]) =>
    way.slice(
      Math.max(
        1,
        way.findIndex((i) => gap(i) >= CLEAR),
      ),
    );
  const toDoorWay = [first, ...back(fromFirst.to(goal))];
  // And the way out ends with the last house it passes.
  const leaving = back(fromSecond.to(exit));
  const outWay = [
    ...short(fromDoor.to(second)),
    ...leaving.slice(0, leaving.findLastIndex(nearHouse) + 2),
  ];
  const end = outWay[outWay.length - 1]!;

  const frame = new SettlementFrame(plan.center, site.radius);
  const out: [number, number, number] = [0, 0, 0];
  const at = (px: number, py: number) => {
    frame.toSphere(px, py, out);
    const d = new Vec3d(...out).normalize();
    return { lat: Math.asin(d.y), lon: Math.atan2(d.x, d.z) };
  };
  const speed = Number(env.SPEED ?? 5.5);
  const keys: BenchKey[] = [];
  let t = 0;
  let last: [number, number] | null = null;
  const way: [number, number][] = [];
  const go = (px: number, py: number, extra: Partial<BenchKey> = {}) => {
    if (last) {
      const d = Math.hypot(px - last[0], py - last[1]);
      // Two nodes on one spot would leave a key without a way to face along.
      if (d < 0.5 && !('heading' in extra) && !('turn' in extra)) return;
      t += d / speed;
    }
    last = [px, py];
    way.push(last);
    keys.push({ t: Math.round(t * 100) / 100, ...at(px, py), height: EYE, pitch: 0, ...extra });
  };
  const stand = (s: number, extra: Partial<BenchKey>) => {
    t += s;
    keys.push({ ...keys[keys.length - 1]!, t: Math.round(t * 100) / 100, ...extra });
  };
  for (const i of [...inWay, ...toDoorWay.slice(1)]) go(x(i), y(i));
  // At the door, facing it; then all the way round.
  const toDoor = Math.atan2(door.x - x(goal), door.y - y(goal));
  stand(STAND, { heading: toDoor });
  stand(TURN, { turn: 2 * Math.PI, pitch: 0.05 });
  for (const i of outWay.slice(1)) go(x(i), y(i));
  // Out of the far side, straight on from the middle.
  const ox = x(end) - founded.x;
  const oy = y(end) - founded.y;
  const ol = Math.hypot(ox, oy) || 1;
  go(x(end) + (BEYOND * ox) / ol, y(end) + (BEYOND * oy) / ol);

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
      `${speed} m/s by its streets: in from its edge, up a lane into its thickest houses, to the door of its ` +
      `${house.type} and a full turn there, down another lane, and ${BEYOND} m out of its far side`,
    hour: Number(env.HOUR ?? 11),
    keys,
  };
  const dir = env.OUT ?? 'tools/bench/paths';
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}.json`), JSON.stringify(path, null, 2) + '\n');
  console.log(`${name}: ${path.description}; ${keys.length} keys, ${t.toFixed(0)} s`);
  // For a look at the way: the houses gray, the way red from its green start, north up, 1 m a pixel.
  const xs = [...way.map((p) => p[0]), ...houses.map((h) => h.x)];
  const ys = [...way.map((p) => p[1]), ...houses.map((h) => h.y)];
  const x0 = Math.min(...xs) - 30;
  const y0 = Math.min(...ys) - 30;
  const wide = Math.ceil(Math.max(...xs) + 30 - x0);
  const high = Math.ceil(Math.max(...ys) + 30 - y0);
  const rgb = new Uint8Array(wide * high * 3).fill(235);
  const dot = (px: number, py: number, c: [number, number, number], r = 0) => {
    for (let b = -r; b <= r; b++)
      for (let a = -r; a <= r; a++) {
        const i = Math.round(px - x0) + a;
        const j = high - 1 - Math.round(py - y0) + b;
        if (i >= 0 && j >= 0 && i < wide && j < high) rgb.set(c, (j * wide + i) * 3);
      }
  };
  for (const h of houses) {
    const c = Math.cos(h.angle);
    const sn = Math.sin(h.angle);
    const shade: [number, number, number] = h === house ? [60, 90, 200] : [120, 120, 120];
    for (let u = -h.halfLength; u <= h.halfLength; u += 0.5)
      for (let v = -h.halfWidth; v <= h.halfWidth; v += 0.5)
        dot(h.x + u * c - v * sn, h.y + u * sn + v * c, shade);
  }
  for (let k = 1; k < way.length; k++) {
    const [ax, ay] = way[k - 1]!;
    const [bx, by] = way[k]!;
    const n = Math.ceil(Math.hypot(bx - ax, by - ay) * 2) || 1;
    for (let q = 0; q <= n; q++)
      dot(ax + ((bx - ax) * q) / n, ay + ((by - ay) * q) / n, [210, 40, 40]);
  }
  dot(way[0]![0], way[0]![1], [30, 160, 60], 3);
  mkdirSync('tools/out', { recursive: true });
  writeFileSync(join('tools/out', `bench-${name}-way.png`), encodePng(wide, high, rgb));
  // How near the way comes to a house's middle line, against the house's half width.
  let tight = Infinity;
  let where = '';
  for (const [px, py] of way)
    for (const h of houses) {
      const c = Math.cos(h.angle);
      const sn = Math.sin(h.angle);
      const u = (px - h.x) * c + (py - h.y) * sn;
      const v = -(px - h.x) * sn + (py - h.y) * c;
      const gap = Math.max(Math.abs(u) - h.halfLength, Math.abs(v) - h.halfWidth);
      if (h !== house && gap < tight) {
        tight = gap;
        where = `${way.findIndex((q) => q[0] === px && q[1] === py)} of ${way.length} (a ${h.type})`;
      }
    }
  const c0 = at(0, 0);
  console.log(
    `houses ${houses.length}, net ${count} nodes, in ${inWay.length} nodes, out ${outWay.length}; ` +
      `the middle at ${(c0.lat / DEG).toFixed(4)}°, ${(c0.lon / DEG).toFixed(4)}°; ` +
      `${wide} × ${high} m; the stand ${Math.hypot(door.x - x(goal), door.y - y(goal)).toFixed(1)} m from the door; ` +
      `the way's points keep ${tight.toFixed(1)} m from every house but the ${house.type}, at point ${where}`,
  );
}, 3_600_000);
