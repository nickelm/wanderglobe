/**
 * Bodies against the obstacle records in the drawn world (WP-2.119): the world view as the app
 * draws it (tools/benchScene.ts), a `KinematicBody` on its ground and its `WorldScene.obstacles`,
 * walked at 1.4 m/s into a trunk, over a bridge and at its rail, across a ford, through a town
 * wall's gate and at the wall, and up a tunnel's mouth. Per shot a still with the solids drawn
 * over it (red blocks, green is stepped on, blue is an undrawn floor, white the body), and a line
 * with where the body ended and what it met. With COST=1 also what the records cost: 13 bodies
 * walking about, the field's upkeep and the bodies' steps with and without it, in Node.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/obstacles.preview.ts
 *
 * Env: SEED (1983), ALIGNMENTS (a record saved by tools/alignment.preview.ts; without it only the
 * trunk and the town), SHOTS (a list of trunk, bridge, rail, footbridge, ford, gate, wall, mouth, kerb),
 * W and H (1280 × 720), LINES=0, COST=1, OUT (tools/out/wp2119).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { rng } from '../src/core/rng';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { Walker, WalkerFigure } from '../src/reference/walker';
import { drawnGround } from '../src/render/world/terrain/drawnGround';
import { KinematicBody } from '../src/world/body';
import type { BodyObstacles, BodySpec } from '../src/world/body';
import { localFrame } from '../src/world/edits/frame';
import type { Alignments } from '../src/world/networks/alignments';
import {
  tunnelDirection,
  tunnelFloor,
  tunnelFrame,
  tunnelPoint,
  tunnelRecords,
} from '../src/world/networks/tunnels';
import { baseAt, topAt } from '../src/world/obstacles/solid';
import type { Solid } from '../src/world/obstacles';
import { SettlementFrame } from '../src/world/settlements/frame';
import { WorldQuery } from '../src/world/query';
import { bridgeRecords, fordRecords } from '../src/world/structures/bridgeRecords';
import { testGpu } from '../tests/gpu/device';
import { benchScene, benchTime } from './benchScene';
import { encodePng } from './png';

const env = process.env;
const SPEC: BodySpec = {
  height: 1.8,
  footprint: 0.5,
  step: 0.35,
  stepDown: 0.35,
  climb: Math.tan(40 * DEG),
  probe: 0.5,
  stand: Math.tan(46 * DEG),
  gravity: 9.81,
};
const DT = 1 / 60;

interface Shot {
  name: string;
  /** The body's way: put down at the first, walked to the rest. */
  way: Vec3d[];
  feet?: number;
  /** The camera about the body: how far back (m), over its feet (m), and round from behind (rad). */
  back: number;
  up: number;
  round: number;
}

it('walks a body into, onto and through what stands in the drawn world', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const width = Number(env.W ?? 1280);
  const height = Number(env.H ?? 720);
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'wp2119');
  mkdirSync(out, { recursive: true });
  const al = env.ALIGNMENTS ? (deserialize(readFileSync(env.ALIGNMENTS)) as Alignments) : null;
  const b = await benchScene(gpu, {
    seed: env.SEED ?? '1983',
    width,
    height,
    weather: 'fair',
    alignments: al,
  });
  const s = b.scene;
  const R = b.params.radius;
  s.cameraMode = 'observer';
  s.volumetrics.skipWarmUp();
  const query = new WorldQuery({
    radius: R,
    ground: drawnGround(s.terrain),
    layers: s.terrain.edits?.layers ?? null,
    obstacles: s.obstacles,
  });
  const body = new KinematicBody(R, query.body, { ...SPEC });
  body.obstacles = s.obstacles;
  const walker = new Walker(R);
  const figure = new WalkerFigure(s.lighting, s.actorLight);
  s.actors.add(figure.group);
  let heading = 0;
  s.beforeDraw = (eye) => {
    walker.renderSpot.copy(body.spot);
    walker.renderGround = body.height;
    walker.renderHeading = heading;
    figure.place(walker, eye);
  };
  const look = { spot: new Vec3d(0, 0, 1), heading: 0, pitch: -0.1, height: 2 };
  // The layers settle without the drawing, which is most of a frame on a software driver.
  const drawing = s as unknown as { draw?: (eye: Readonly<Vec3d>) => void };
  const settle = async (most = 500, drawn = 0) => {
    let stable = 0;
    let last = '';
    let f = 0;
    drawing.draw = () => {};
    for (; f < most && stable < 4; f++) {
      s.observer.place(look.spot, look.heading, look.pitch, look.height);
      s.render(1 / 30);
      await gpu.finish();
      // The banks' settle pass runs beside the frames, which undrawn go by too fast for it.
      await new Promise((r) => setTimeout(r, s.terrain.stats.settling > 0 ? 200 : 2));
      const st = s.terrain.stats;
      const pending =
        st.pending +
        st.waiting +
        st.settling +
        s.cities.stats.pending +
        s.bridges.stats.pending +
        // A forest's far chunks take minutes to place here; the near ones come first.
        (f < 60
          ? s.forest.stats.pending + s.groundCover.stats.pending + s.forestFloor.stats.pending
          : 0) +
        (s.obstacles.ready(body.spot) ? 0 : 1);
      const sig = `${st.drawn}/${st.meshes}`;
      stable = pending === 0 && sig === last ? stable + 1 : 0;
      last = sig;
      if (f % 100 === 99)
        console.log(
          `  frame ${f + 1}: pending tiles ${st.pending} (${st.waiting} waiting, ${st.settling} settling), trees ${s.forest.stats.pending}, ` +
            `towns ${s.cities.stats.pending}, cover ${s.groundCover.stats.pending}, ` +
            `bridges ${s.bridges.stats.pending}, records ${s.obstacles.ready(body.spot) ? 'in' : 'out'}`,
        );
    }
    delete drawing.draw;
    for (let i = 0; i < drawn; i++) {
      s.render(1 / 30);
      await gpu.finish();
    }
    return f;
  };
  const off = (d: Readonly<Vec3d>, way: Readonly<Vec3d>, m: number) =>
    d
      .clone()
      .addScaled(way, m / R)
      .normalize();
  const headingOf = (from: Readonly<Vec3d>, to: Readonly<Vec3d>) => {
    const { east, north } = localFrame(from);
    const go = to.clone().sub(from);
    return Math.atan2(go.dot(east), go.dot(north));
  };

  // ---- Where the shots are ----
  const shots: Shot[] = [];
  const floor = latLonToDirection(-0.258858852152242, -0.786932144185334);
  shots.push({ name: 'trunk', way: [floor], back: 5, up: 1.6, round: 1.1 });
  const ends = (points: readonly Vec3d[], past: number): [Vec3d, Vec3d] => {
    const a = points[0]!;
    const z = points[points.length - 1]!;
    const way = z.clone().sub(a).normalize();
    return [off(a, way, -past), off(z, way, past)];
  };
  if (al) {
    const bridges = bridgeRecords(al, { road: b.built.graph.bridges });
    const roads = bridges.filter((r) => !r.foot && r.length > 40 && r.length < 90 && r.height > 5);
    const foot = bridges.filter((r) => r.foot && r.length > 25 && r.length < 80);
    const fords = fordRecords(al).filter((r) => r.length > 9);
    console.log(
      `${bridges.length} bridges (${roads.length} of 40 to 90 m), ${foot.length} footbridges, ` +
        `${fords.length} fords over 9 m`,
    );
    const pick = Number(env.PICK ?? 0);
    const road = roads[pick % Math.max(1, roads.length)];
    if (road) {
      const [a, z] = ends(road.line.points, 12);
      shots.push({ name: 'bridge', way: [a, road.center], back: 6, up: 2.6, round: 0.5 });
      const side = z.clone().sub(a).normalize().cross(road.center);
      shots.push({
        name: 'rail',
        way: [a, road.center, off(road.center, side, 15)],
        back: 6,
        up: 2.6,
        round: 1.2,
      });
      shots.push({ name: 'bridge-over', way: [a, road.center, z], back: 6, up: 2.6, round: 0.4 });
    }
    const f = foot[pick % Math.max(1, foot.length)];
    if (f) {
      // Along the path to it, over it and on, as a body that follows the path goes.
      const p = f.line.points;
      const n = p.length;
      const on = (from: Vec3d, back: Vec3d, way: readonly Vec3d[]): Vec3d => {
        const to = way[0] ?? off(from, from.clone().sub(back).normalize(), 15);
        const far = to.distanceTo(from) * R;
        return off(from, to.clone().sub(from).normalize(), Math.min(far, 15));
      };
      const a = on(p[0]!, p[1]!, f.ways?.[0] ?? []);
      const z = on(p[n - 1]!, p[n - 2]!, f.ways?.[1] ?? []);
      const half = p.slice(0, Math.ceil(n / 2));
      shots.push({ name: 'footbridge', way: [a, ...half], back: 7, up: 2.6, round: 0.7 });
      shots.push({ name: 'footbridge-over', way: [a, ...p, z], back: 7, up: 2.6, round: 0.5 });
    }
    const w = fords[pick % Math.max(1, fords.length)];
    // The stones' line, found once their solids are in.
    if (w)
      shots.push({ name: 'ford', way: [...ends(w.line.points, 1)], back: 5, up: 2.2, round: 0.7 });
    const tunnels = tunnelRecords(al);
    // One the road runs straight into, so the frame shows its paving and both kerbs.
    const straight = tunnels.filter((q) => {
      const a = q.approaches[0];
      const o = q.portals[0];
      if (!a || (a.d.at(-1) ?? 0) < 12) return false;
      const way = a.points[a.points.length - 1]!.clone().sub(a.points[0]!).normalize();
      const bore = tunnelDirection(q, o + 5)
        .clone()
        .sub(tunnelDirection(q, o).clone())
        .normalize();
      return way.dot(bore) < -0.98;
    });
    const t = straight[pick % Math.max(1, straight.length)];
    if (t) {
      const face = t.portals[0];
      const reach = t.approaches[0]?.d.at(-1) ?? 10;
      const way: Vec3d[] = [];
      for (let q = face - reach - 4; q <= face - 1; q += 1) way.push(tunnelDirection(t, q));
      const feet = tunnelFloor(t, face - reach) + 1;
      shots.push({ name: 'mouth', way, feet, back: 7, up: 2.4, round: 0.35 });
      const at = face - reach / 2;
      const beside = tunnelPoint(t, at, R).addScaled(tunnelFrame(t, at).r, 9).normalize();
      shots.push({
        name: 'kerb',
        way: [tunnelDirection(t, at), beside],
        feet: tunnelFloor(t, at) + 1,
        back: 5,
        up: 2.2,
        round: 1.2,
      });
    }
  }
  // The largest settlements have walls.
  const st = b.built.graph.settlements;
  shots.push({
    name: 'gate',
    way: [new Vec3d(st.points[0]!, st.points[1]!, st.points[2]!)],
    back: 11,
    up: 3,
    round: 0.35,
  });
  shots.push({ name: 'wall', way: [shots.at(-1)!.way[0]!], back: 6, up: 2.2, round: 1.1 });

  const stand = (d: Readonly<Vec3d>, feet?: number) => {
    look.spot.copy(d);
    look.height = 6;
    body.place(d, feet);
  };
  s.obstacles.follow(body);
  const wanted = env.SHOTS?.split(',');
  for (const shot of shots) {
    if (wanted && !wanted.includes(shot.name)) continue;
    const dir = shot.way[0]!;
    b.setTime(benchTime(b, Math.atan2(dir.x, dir.z), 10));
    stand(dir, shot.feet);
    const frames = await settle();
    const way = shot.way.slice(1);
    if (shot.name === 'trunk') {
      // Into the nearest trunk at least 4 m off.
      let best: Solid | null = null;
      s.obstacles.forEachNear(dir, 40, (q) => {
        const d = q.at.distanceTo(dir) * R;
        if (q.what === 'tree' && d > 4 && (!best || d < best.at.distanceTo(dir) * R)) best = q;
      });
      if (best) way.push((best as Solid).at);
    } else if (shot.name === 'ford') {
      const stones: Solid[] = [];
      s.obstacles.forEachNear(dir, 40, (q) => {
        if (q.what === 'ford' && q.cls === 'step') stones.push(q);
      });
      stones.sort((a, z) => a.at.distanceTo(dir) - z.at.distanceTo(dir));
      console.log(`ford: ${stones.length} stones`);
      way.length = 0;
      way.push(...stones.slice(0, Math.ceil((stones.length + 1) / 2)).map((q) => q.at));
    } else if (shot.name === 'gate' || shot.name === 'wall') {
      const plan = [...Array(40).keys()].map((i) => s.cities.plan(i)).find((p) => p?.wall);
      if (!plan?.wall) {
        console.log('no walled town was planned here');
        continue;
      }
      const frame = new SettlementFrame(plan.center, R);
      const o: [number, number, number] = [0, 0, 0];
      const at = (x: number, y: number) => (frame.toSphere(x, y, o), new Vec3d(...o));
      const g = plan.wall.gates[Number(env.GATE ?? 0) % plan.wall.gates.length]!;
      const [cx, cy] = [Math.cos(g.angle), Math.sin(g.angle)];
      // The passage runs square to the wall: the kit's gate has its towers to either side along x.
      const [nx, ny] = [-cy, cx];
      if (shot.name === 'gate') {
        way.push(at(g.x + nx * 16, g.y + ny * 16), at(g.x + nx * 3, g.y + ny * 3));
        stand(way.shift()!);
      } else {
        const sec = plan.wall.sections.find((q) => {
          const p = q.points;
          return Math.hypot(p[2]! - p[0]!, p[3]! - p[1]!) > 40;
        })!.points;
        const mx = (sec[0]! + sec[2]!) / 2;
        const my = (sec[1]! + sec[3]!) / 2;
        const len = Math.hypot(sec[2]! - sec[0]!, sec[3]! - sec[1]!);
        const [ux, uy] = [-(sec[3]! - sec[1]!) / len, (sec[2]! - sec[0]!) / len];
        way.push(at(mx - ux * 10, my - uy * 10), at(mx + ux * 10, my + uy * 10));
        stand(way.shift()!);
      }
      await settle();
    }
    body.place(body.spot, shot.feet);
    const from = body.spot.clone();
    const met = new Map<string, number>();
    let steps = 0;
    let least = Infinity;
    for (const to of way) {
      heading = headingOf(body.spot, to);
      for (let k = 0; k < 12_000; k++) {
        const go = to.clone().sub(body.spot);
        const long = go.length() * R;
        if (long < 0.06) break;
        const r = body.step(go.scale(Math.min(1, (1.4 * DT) / long) * R), DT);
        s.obstacles.update();
        steps++;
        least = Math.min(least, body.height);
        if (r.contact) met.set(r.contact.what, (met.get(r.contact.what) ?? 0) + 1);
        // Held for two seconds: it is where it will be.
        if (r.moved < 1e-4 && k > 120) break;
        if (steps % 240 === 0) {
          // The view follows, so the layers and the ground do.
          look.spot.copy(body.spot);
          await settle(60);
        }
      }
    }
    const to = way.at(-1) ?? from;
    const ground = query.body.height(body.spot);
    console.log(
      `${shot.name}: settled in ${frames} frames, ${steps} steps, ${(body.spot.distanceTo(from) * R).toFixed(1)} m, ` +
        `${(body.spot.distanceTo(to) * R).toFixed(2)} m from the goal; feet ${body.height.toFixed(2)} m, ` +
        `ground ${ground?.toFixed(2)} m, lowest ${least.toFixed(2)}; blocked ${body.last.blocked}; ` +
        `met ${[...met].map(([k, n]) => `${k} ${n}`).join(', ') || 'nothing'}; ` +
        `${s.obstacles.stats.blocks} blocks, ${s.obstacles.stats.solids} solids`,
    );
    // The camera behind and to the side, looking at the body's chest.
    const back = heading + Math.PI + shot.round;
    const { east, north } = localFrame(body.spot);
    const outward = new Vec3d(0, 0, 0)
      .addScaled(north, Math.cos(back))
      .addScaled(east, Math.sin(back));
    look.spot.copy(off(body.spot, outward, shot.back));
    const under = query.body.height(look.spot) ?? body.height;
    const eye = Math.max(1.7, body.height + shot.up - under);
    look.height = eye;
    look.heading = headingOf(look.spot, body.spot);
    look.pitch = Math.atan2(body.height + 1 - (under + eye), shot.back);
    if (env.LINES !== '0') s.debugLines.set(linesOf(s.obstacles, body, R));
    await settle(500, 8);
    const file = join(out, `${shot.name}.png`);
    writeFileSync(file, encodePng(width, height, await b.head.readRgb()));
    s.debugLines.set(null);
    console.log(`  → ${file}`);
    if (env.COST === '1' && (shot.name === 'trunk' || shot.name === 'gate'))
      console.log(costs(shot.name));
  }
  b.dispose();

  /**
   * 13 bodies at a run for 20 s round the last shot's place: the field's upkeep and the time in the
   * bodies' questions to it (ms a frame), from a cold field each time, after a warm-up run.
   */
  function costs(where: string): string {
    let asked = 0;
    const timed: BodyObstacles = {
      slide: (...a) => clocked(() => s.obstacles.slide(...a)),
      push: (...a) => clocked(() => s.obstacles.push(...a)),
      support: (...a) => clocked(() => s.obstacles.support(...a)),
    };
    const clocked = <T>(fn: () => T): T => {
      const t = performance.now();
      const v = fn();
      asked += performance.now() - t;
      return v;
    };
    const run = () => {
      const r = rng('cost', where);
      s.obstacles.clear();
      const bodies = Array.from({ length: 13 }, () => {
        const k = new KinematicBody(R, query.body, { ...SPEC });
        k.obstacles = timed;
        const { east, north } = localFrame(body.spot);
        k.place(
          body.spot
            .clone()
            .addScaled(east, ((r.nextFloat() - 0.5) * 80) / R)
            .addScaled(north, ((r.nextFloat() - 0.5) * 80) / R)
            .normalize(),
        );
        s.obstacles.follow(k);
        return { k, way: 2 * Math.PI * r.nextFloat() };
      });
      const upkeep: number[] = [];
      let step = 0;
      asked = 0;
      const go = new Vec3d();
      for (let f = 0; f < 1200; f++) {
        const t0 = performance.now();
        s.obstacles.update();
        const t1 = performance.now();
        for (const q of bodies) {
          if (f % 180 === 0) q.way += 1.5;
          const { east, north } = localFrame(q.k.spot);
          go.set(0, 0, 0)
            .addScaled(north, 5.5 * DT * Math.cos(q.way))
            .addScaled(east, 5.5 * DT * Math.sin(q.way));
          q.k.step(go, DT);
        }
        upkeep.push(t1 - t0);
        step += performance.now() - t1;
      }
      for (const q of bodies) s.obstacles.unfollow(q.k);
      const n = upkeep.length;
      const mean = upkeep.reduce((a, b) => a + b, 0) / n;
      return {
        mean,
        worst: upkeep.sort((a, b) => b - a).slice(0, 6),
        step: step / n,
        asked: asked / n,
      };
    };
    run();
    const lines = [run(), run()].map(
      (q) =>
        `cost at ${where}, 13 bodies at 5.5 m/s: upkeep ${q.mean.toFixed(4)} ms a frame (the longest ` +
        `${q.worst.map((w) => w.toFixed(2)).join(', ')}), the bodies' questions ${q.asked.toFixed(4)} ` +
        `of their steps' ${q.step.toFixed(4)}: ${(q.mean + q.asked).toFixed(4)} ms a frame\n`,
    );
    return lines.join('');
  }
}, 7_200_000);

/** The solids within 40 m of a body as lines about it, and the body's capsule. */
function linesOf(
  field: { forEachNear(d: Readonly<Vec3d>, reach: number, fn: (s: Solid) => void): void },
  body: KinematicBody,
  R: number,
) {
  const anchor = body.spot.clone().scale(R + body.height);
  const positions: number[] = [];
  const colors: number[] = [];
  const p = new Vec3d();
  const put = (
    d: Readonly<Vec3d>,
    ax: Readonly<Vec3d>,
    side: Readonly<Vec3d>,
    u: number,
    v: number,
    h: number,
  ) => {
    p.copy(d).scale(R + h);
    p.addScaled(ax, u).addScaled(side, v).sub(anchor);
    positions.push(p.x, p.y, p.z);
  };
  const ring = (
    s: Pick<Solid, 'at' | 'ax' | 'side'>,
    plan: [number, number][],
    lo: (u: number) => number,
    hi: (u: number) => number,
    c: readonly [number, number, number],
  ) => {
    for (let i = 0; i < plan.length; i++) {
      const [u, v] = plan[i]!;
      const [x, y] = plan[(i + 1) % plan.length]!;
      for (const h of [lo, hi]) {
        put(s.at, s.ax, s.side, u, v, h(u));
        put(s.at, s.ax, s.side, x, y, h(x));
      }
      put(s.at, s.ax, s.side, u, v, lo(u));
      put(s.at, s.ax, s.side, u, v, hi(u));
    }
    while (colors.length < positions.length) colors.push(...c);
  };
  const disc = (r: number): [number, number][] =>
    Array.from({ length: 12 }, (_, i) => [
      r * Math.cos((i * Math.PI) / 6),
      r * Math.sin((i * Math.PI) / 6),
    ]);
  field.forEachNear(body.spot, 40, (s) => {
    // A forest's trunks past the nearest would hide it, and what lies wholly under the feet.
    if (s.cls === 'block' && topAt(s, 0) < body.height - 0.2) return;
    if (s.what === 'tree' && s.at.distanceTo(body.spot) * R > 9) return;
    const { halfLength: a, halfWidth: b } = s;
    const plan: [number, number][] = s.radius
      ? disc(s.radius)
      : [
          [-a, -b],
          [a, -b],
          [a, b],
          [-a, b],
        ];
    ring(
      s,
      plan,
      (u) => Math.max(baseAt(s, u), Math.min(topAt(s, u) - 0.1, body.height)),
      (u) => topAt(s, u),
      s.cls === 'block' ? [1, 0.12, 0.08] : s.cls === 'step' ? [0.1, 0.9, 0.2] : [0.2, 0.5, 1],
    );
  });
  const { east, north } = localFrame(body.spot);
  ring(
    { at: body.spot, ax: east, side: north },
    disc(0.35),
    () => body.height,
    () => body.height + body.spec.height,
    [1, 1, 1],
  );
  return {
    anchor,
    positions: Float32Array.from(positions),
    colors: Float32Array.from(colors),
    xray: true,
  };
}
