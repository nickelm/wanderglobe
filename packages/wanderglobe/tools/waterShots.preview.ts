/**
 * Lays out the water's shot list (docs/water/shots.json) from a catalog of targets
 * (docs/water/shot-targets.json): each target a place, a heading to look along, a distance and a
 * height over it, with the eye raised until it sees the place. The poses are the render preview's
 * `biomeshots` (`VIEWS=biomeshots BIOME_SHOTS=…`), so the same poses draw the world before and
 * after the water stage.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/waterShots.preview.ts
 *
 * Env: SEED, TARGETS (default ../../docs/water/shot-targets.json), SHOTS (the output, default
 * ../../docs/water/shots.json), ONLY=id,… (the others kept as they are in the output).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { DEG } from '../src/core/units';
import { tileForDirection } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { RIVER_SEGMENT_FIELDS } from '../src/world/riverIndex';
import { EX, EX_FLAGS, EXTRA_FIELDS } from '../src/world/water/types';
import { segmentDistance } from '../src/world/water/segmentBins';
import { waterWorld } from './waterWorld';

interface Target {
  id: string;
  title: string;
  at: [number, number];
  /** Compass heading of the look (degrees). */
  heading: number;
  /** The heading is taken from the flow of the nearest river: 0 looks downstream, 180 upstream. */
  flow?: boolean;
  /** Distance from the eye to the target along the ground, and the eye's height over the target (m). */
  distance: number;
  height: number;
  /** Field of view (degrees, default 50), day (default 328), local hours (default 10). */
  fov?: number;
  day?: number;
  hours?: number;
  weather?: string;
}

it('lays out the shots', async () => {
  const targets = process.env.TARGETS ?? '../../docs/water/shot-targets.json';
  const file = process.env.SHOTS ?? '../../docs/water/shots.json';
  const list = (JSON.parse(readFileSync(targets, 'utf8')) as { shots: Target[] }).shots;
  const only = process.env.ONLY?.split(',');
  const kept = existsSync(file)
    ? (JSON.parse(readFileSync(file, 'utf8')) as { shots: { id: string }[] }).shots
    : [];
  const w = await waterWorld();
  const R = w.params.radius;
  const shots: unknown[] = [];
  for (const t of list) {
    if (only && !only.includes(t.id)) {
      const k = kept.find((s) => s.id === t.id);
      if (k) shots.push(k);
      continue;
    }
    const c = latLonToDirection(t.at[0] * DEG, t.at[1] * DEG);
    let turn = 0;
    if (t.flow && w.water) {
      // Onto the nearest river, along its flow.
      const src = w.water.source;
      const key = tileForDirection(c, 6);
      let best = Infinity;
      let at = -1;
      for (const id of src.forTile(key, 1500, R)) {
        if ((src.extra[id * EXTRA_FIELDS + EX.type]! & EX_FLAGS.stream) !== 0) continue;
        const x = segmentDistance(src.segments.data, id, c, R);
        if (x < best) {
          best = x;
          at = id;
        }
      }
      if (at >= 0) {
        const d = src.segments.data;
        const o = at * RIVER_SEGMENT_FIELDS;
        const a = new Vec3d(d[o]!, d[o + 1]!, d[o + 2]!);
        const u = new Vec3d(d[o + 3]!, d[o + 4]!, d[o + 5]!).addScaled(a, -1);
        const s = Math.min(1, Math.max(0, c.clone().addScaled(a, -1).dot(u) / u.dot(u)));
        const p = a.addScaled(u, s).normalize();
        c.x = p.x;
        c.y = p.y;
        c.z = p.z;
        const e = new Vec3d(0, 1, 0).cross(c).normalize();
        turn = Math.atan2(u.dot(e), u.dot(c.clone().cross(e)));
      }
    }
    const east = new Vec3d(0, 1, 0).cross(c).normalize();
    const north = c.clone().cross(east);
    const h = turn + t.heading * DEG;
    const fwd = north
      .clone()
      .addScaled(north, Math.cos(h) - 1)
      .addScaled(east, Math.sin(h));
    const along = (x: number) =>
      c
        .clone()
        .addScaled(fwd, x / R)
        .normalize();
    const line: Vec3d[] = [];
    for (let i = 0; i <= 40; i++) line.push(along(-t.distance + (t.distance * i) / 40));
    await w.twin.load(line);
    const ground = (d: Vec3d) => Math.max(0, w.twin.final(d), w.twin.lake(d));
    const goal = ground(c) + 1;
    // Raise the eye until the straight line to the target clears the ground by a meter and a half.
    let eye = Math.max(goal + t.height, ground(line[0]!) + 2.5);
    for (let tries = 0; tries < 200; tries++) {
      let clear = true;
      for (let i = 1; i < 38; i++) {
        const z = eye + ((goal - eye) * i) / 40;
        if (ground(line[i]!) > z - 1.5) {
          clear = false;
          break;
        }
      }
      if (clear) break;
      eye += Math.max(2, 0.02 * t.distance);
    }
    const at = line[0]!;
    const ll = { lat: Math.asin(at.y), lon: Math.atan2(at.x, at.z) };
    // The curvature's drop over the distance counts in the pitch.
    const pitch = Math.atan2(goal - eye - (t.distance * t.distance) / (2 * R), t.distance);
    // The heading at the eye toward the target.
    const e = line[0]!;
    const ee = new Vec3d(0, 1, 0).cross(e).normalize();
    const en = e.clone().cross(ee);
    const to = c.clone().addScaled(e, -c.dot(e));
    const heading = Math.atan2(to.dot(ee), to.dot(en));
    shots.push({
      id: t.id,
      title: t.title,
      target: t.at,
      day: t.day ?? 328,
      localHours: t.hours ?? 10,
      weather: t.weather ?? 'clear',
      pose: { lat: ll.lat, lon: ll.lon, heading, pitch, altitude: eye, fov: (t.fov ?? 50) * DEG },
    });
    console.log(
      `${t.id}: eye ${(eye - goal).toFixed(0)} m over the target, ${(eye - ground(line[0]!)).toFixed(0)} m over its own ground`,
    );
  }
  writeFileSync(file, `${JSON.stringify({ seed: String(w.params.seed), shots }, null, 1)}\n`);
}, 7_200_000);
