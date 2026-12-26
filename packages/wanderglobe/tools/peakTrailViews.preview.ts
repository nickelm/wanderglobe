/**
 * The scenes of the trails up the peaks (WP-2.124a) for VIEWS=peaktrails in tools/render.preview.ts:
 * poses from the laid lines and the drawn ground alone, never from how a trail is painted, so the
 * same poses frame the world with and without them. Written into tools/bench/peakTrails.json, where
 * a scene that has a pose keeps it.
 *
 * A scene is a stretch of one peak's trail and what an eye looks for round it:
 *
 * - `zigzag`: the stretch that turns and climbs most, from below; `above`: the same from its upper
 *   end, looking down; `footpath`: a stretch on soil along a steep slope; `village`: the trail as it
 *   leaves its village; `road`: where it comes to a road; `map`: the whole trail on the map.
 *
 * Every eye is tried on rings round the stretch: the drawn ground must not hide the trail from it,
 * and the more of the trail it sees at a readable size, the better.
 *
 * Env: `SEED`, `AT` (the place its roads and trails are laid for, `trailsNear.ts`), `PEAK`,
 * `SCENE`, `STRETCH` (the nth best stretch, 0), `NEAR` and `FAR` (the eye's distance, m), `EYE` (its
 * height, m), `NAME` (the scene's; by default none is written and the pose is printed as `CAM=`),
 * `LIST=1` prints each trail's stretches. `POSE=lat,lon,heading,pitch,height` or
 * `MAP=lat,lon,altitude,heading` with `DAY` writes a scene as given, `MORNING=1` or `0` its low sun.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { daysPerYear, VERNAL_EQUINOX_DAY } from '../src/core/calendar';
import { tileKeyString } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { STRUCTURE } from '../src/world/networks/alignment';
import { alignedPoint } from '../src/world/networks/alignments';
import { NETWORK } from '../src/world/networks/link';
import { walkHostOf } from '../src/world/open/walkHost';
import { SettlementFrame } from '../src/world/settlements/frame';
import type { LaidTrail, WalkGround } from '../src/world/walk';
import { tilesUnder } from '../src/world/walk/build';
import { plainGround, walkGround, walkRelief } from '../src/world/walk/ground';
import { ROADS_ROUND, trailsAt } from './trailsNear';
import { walkabilityWorld } from './walkabilityWorld';

export interface TrailScene {
  name: string;
  seed: string;
  /** What the trails are laid for (`TRAILS=`), and the peak whose trail it shows. */
  at: string;
  peak: string;
  /** The day it is drawn on: its hemisphere's summer, when the slopes have the least snow. */
  day: number;
  /** Its low sun is the morning's (true) or the evening's; else the one more from the side. */
  morning?: boolean;
  /** Its low sun's elevation (deg, 12): higher in a gully that no low sun reaches. */
  low?: number;
  /** The eye (degrees; m over the drawn ground) of a view, or the map's center, altitude (m) and heading. */
  pose?: { lat: number; lon: number; heading: number; pitch: number; height: number };
  map?: { lat: number; lon: number; altitude: number; heading: number };
}

const env = process.env;
const SEED = env.SEED ?? '1983';
const FILE = join(import.meta.dirname, 'bench', 'peakTrails.json');
/** The observer's field of view, and half a wide screen's, kept a little inside (rad). */
const HALF = { up: 22 * DEG, across: 36 * DEG };
const num = (v: number, d = 1) => Number(v.toFixed(d));

type Place = [number, number, number];

it('the scenes of the trails', async () => {
  if (env.POSE) {
    // A pose found before.
    const [lat, lon, heading, pitch, height] = env.POSE.split(',').map(Number) as number[];
    const pose = { lat: lat!, lon: lon!, heading: heading!, pitch: pitch!, height: height! };
    return write({ at: env.AT!, peak: env.PEAK!, day: Number(env.DAY), pose });
  }
  if (env.MAP) {
    const [lat, lon, altitude, heading] = env.MAP.split(',').map(Number) as number[];
    const map = { lat: lat!, lon: lon!, altitude: altitude!, heading: heading! };
    return write({ at: env.AT!, peak: env.PEAK!, day: Number(env.DAY), map });
  }
  const at = env.AT!;
  const { trails, at: center, alignments } = await trailsAt(SEED, at);
  const w = await walkabilityWorld(SEED, { kept: true });
  const R = w.params.radius;
  const names = w.built.graph.features.names;
  if (env.LIST === '1') {
    for (const t of trails) {
      const line = lineOf(t, R);
      console.log(
        `${names[t.peak]}: ${num(t.length / 1000)} km, climb ${num(t.climb, 0)}, ${t.end}; ` +
          line
            .stretches(5)
            .map(
              (s) =>
                `at ${num(s.from, 0)} m: height ${num(t.heights[s.i]!, 0)}, rise ${num(s.rise, 0)}, turns ${num(s.turn / DEG, 0)}°, soil ${num(s.soft, 1)}`,
            )
            .join('; '),
      );
    }
    return;
  }
  const t = trails.find((q) => names[q.peak] === env.PEAK);
  if (!t) throw new Error(`no trail up ${env.PEAK}: ${trails.map((q) => names[q.peak]).join()}`);
  const line = lineOf(t, R);
  const scene = env.SCENE ?? 'zigzag';
  const opened = await w.open(center, ROADS_ROUND);

  // What the eye looks at: points of the trail, a few meters apart.
  let stretch: [number, number];
  if (scene === 'village') stretch = [Number(env.SKIP ?? 60), Number(env.SKIP ?? 60) + 300];
  else if (scene === 'road') {
    const meet = roadMet(t, line.s, alignments, R);
    console.log(`the road is met ${num(meet, 0)} m on`);
    stretch = [meet - 90, meet + 90];
  } else if (env.FROM) stretch = [Number(env.FROM), Number(env.FROM) + Number(env.LONG ?? 350)];
  else {
    const kind = scene === 'footpath' ? line.shoulders : line.stretches;
    const s = kind(Number(env.STRETCH ?? 0) + 1).at(-1)!;
    stretch = [s.from, s.to];
    console.log(`${scene}: from ${num(s.from, 0)} m on, rise ${num(s.rise, 0)} m`);
  }
  const seen = line.between(...stretch, 3);
  const mid = line.at((stretch[0] + stretch[1]) / 2);
  const frame = new SettlementFrame(unit(mid), R);
  const [NEAR, FAR] = [Number(env.NEAR ?? 60), Number(env.FAR ?? 200)];
  const ground = await groundRound(opened, frame, FAR + 500);
  const heightAt = (x: number, y: number) =>
    ground.height(new Vec3d(...frame.toSphere(x, y))) ?? NaN;
  const marks = seen.map(({ p }): Place => {
    const [x, y] = frame.toPlane(...p);
    return [x, y, heightAt(x, y) + 0.1];
  });
  const goal = marks[marks.length >> 1]!;
  const EYE = Number(env.EYE ?? 1.7);
  let best: { worth: number; eye: Place; heading: number; pitch: number; seen: number } | null =
    null;
  for (let r = NEAR; r <= FAR; r += Math.max(5, (FAR - NEAR) / 9))
    for (let a = 0; a < 48; a++) {
      const b = (a / 48) * 2 * Math.PI;
      const [x, y] = [goal[0] + r * Math.sin(b), goal[1] + r * Math.cos(b)];
      const eye: Place = [x, y, heightAt(x, y) + EYE];
      const slope =
        Math.hypot(
          heightAt(x + 2, y) - heightAt(x - 2, y),
          heightAt(x, y + 2) - heightAt(x, y - 2),
        ) / 4;
      if (!(slope < 1.2) || (scene === 'zigzag' && eye[2] > goal[2])) continue;
      if (scene === 'above' && eye[2] < goal[2] + 20) continue;
      // Each mark's size on the screen, where the ground does not hide it.
      const look = marks.map((m) => ({
        m,
        worth: hidden(eye, m, heightAt) ? 0 : sizeOf(eye, m, heightAt),
      }));
      for (const aim of [goal, marks[marks.length >> 2]!, marks[(marks.length * 3) >> 2]!]) {
        const heading = Math.atan2(aim[0] - x, aim[1] - y);
        const pitch = Math.atan2(aim[2] - eye[2], Math.hypot(aim[0] - x, aim[1] - y));
        let worth = 0;
        let count = 0;
        for (const { m, worth: size } of look) {
          if (size === 0) continue;
          const h = Math.atan2(m[0] - x, m[1] - y) - heading;
          const across = Math.abs(Math.atan2(Math.sin(h), Math.cos(h)));
          const up = Math.atan2(m[2] - eye[2], Math.hypot(m[0] - x, m[1] - y)) - pitch;
          if (across > HALF.across || Math.abs(up) > HALF.up) continue;
          worth += size;
          count++;
        }
        // A whole stretch in view tells more than a near end of it.
        worth *= count / marks.length;
        if (!best || worth > best.worth) best = { worth, eye, heading, pitch, seen: count };
      }
    }
  if (!best) throw new Error('no eye sees the stretch');
  const spot = new Vec3d(...frame.toSphere(best.eye[0], best.eye[1])).normalize();
  // The heading turns with north between the frame's middle and the eye by less than 0.1°.
  const pose = {
    lat: num(Math.asin(spot.y) / DEG, 6),
    lon: num(Math.atan2(spot.x, spot.z) / DEG, 6),
    heading: num(((best.heading / DEG) % 360) + (best.heading < 0 ? 360 : 0), 2),
    pitch: num(best.pitch / DEG, 2),
    height: EYE,
  };
  const off = Math.hypot(...best.eye.map((v, i) => v - goal[i]!));
  console.log(
    `${env.PEAK} ${scene}: ${best.seen} of ${marks.length} marks seen from ${num(off, 0)} m, worth ${num(best.worth, 1)}\n` +
      `CAM=${pose.lat},${pose.lon},${num(best.eye[2], 2)},${pose.heading},${pose.pitch},50`,
  );
  // As tools/valleyViews.preview.ts reckons it: a month past the summer solstice.
  const year = daysPerYear(w.params);
  const mainNorth = w.built.world.info.mainContinent[1] >= 0;
  const epoch = (226 / 365) * year + (mainNorth ? 0 : year / 2);
  const summer = VERNAL_EQUINOX_DAY + (spot.y >= 0 ? 0.35 : 0.85) * year - epoch;
  const day = Math.floor(((summer % year) + year) % year);
  if (!env.NAME) return console.log(`DAY=${day}`);
  write({ at, peak: env.PEAK!, day, pose });
}, 3_600_000);

/** Adds a scene to the file; one that is there keeps its pose. */
function write(scene: Omit<TrailScene, 'name' | 'seed'>): void {
  if (env.MORNING) scene.morning = env.MORNING === '1';
  const file = existsSync(FILE) ? (JSON.parse(readFileSync(FILE, 'utf8')) as TrailScene[]) : [];
  if (file.some((s) => s.name === env.NAME)) throw new Error(`${env.NAME} has its pose already`);
  file.push({ name: env.NAME!, seed: SEED, ...scene });
  writeFileSync(FILE, JSON.stringify(file, null, 2) + '\n');
}

const unit = (p: Vec3d): [number, number, number] => {
  const l = p.length();
  return [p.x / l, p.y / l, p.z / l];
};

/** A trail by meters along it. */
function lineOf(t: LaidTrail, R: number) {
  const n = t.heights.length;
  const P = Array.from({ length: n }, (_, i) =>
    new Vec3d(t.points[i * 3], t.points[i * 3 + 1], t.points[i * 3 + 2]).scale(R + t.heights[i]!),
  );
  const s = [0];
  for (let i = 1; i < n; i++) s.push(s[i - 1]! + P[i]!.distanceTo(P[i - 1]!));
  const total = s[n - 1]!;
  const segment = (m: number) => {
    let [lo, hi] = [0, n - 1];
    while (hi - lo > 1) {
      const k = (lo + hi) >> 1;
      if (s[k]! <= m) lo = k;
      else hi = k;
    }
    return lo;
  };
  const at = (m: number) => {
    const k = segment(m);
    const f = Math.min(1, Math.max(0, (m - s[k]!) / Math.max(1e-9, s[k + 1]! - s[k]!)));
    return P[k]!.clone()
      .scale(1 - f)
      .addScaled(P[k + 1]!, f);
  };
  const between = (from: number, to: number, step: number) => {
    const out: { p: [number, number, number]; soft: boolean }[] = [];
    for (let m = Math.max(0, from); m <= Math.min(total, to); m += step)
      out.push({ p: unit(at(m)), soft: t.soft[segment(m)] === 1 });
    return out;
  };
  const LONG = 350;
  /** Windows by how much they turn times how steeply they climb, none overlapping. */
  const windows = () => {
    const out: { i: number; from: number; to: number; rise: number; turn: number; soft: number }[] =
      [];
    for (let from = 0; from + LONG < total; from += 25) {
      let turn = 0;
      for (let m = from + 12; m < from + LONG - 12; m += 12) {
        const a = at(m).sub(at(m - 12));
        const b = at(m + 12).sub(at(m));
        turn += Math.acos(Math.min(1, a.dot(b) / a.length() / b.length()));
      }
      const [a, b] = [at(from), at(from + LONG)];
      const soft = between(from, from + LONG, 10);
      out.push({
        i: segment(from),
        from,
        to: from + LONG,
        rise: b.length() - a.length(),
        turn,
        soft: soft.filter((q) => q.soft).length / soft.length,
      });
    }
    return out;
  };
  const best = (k: number, worth: (q: ReturnType<typeof windows>[number]) => number) => {
    const all = windows().sort((a, b) => worth(b) - worth(a));
    const out: typeof all = [];
    for (const q of all) {
      if (out.length === k) break;
      if (out.every((o) => Math.abs(o.from - q.from) >= LONG)) out.push(q);
    }
    return out;
  };
  return {
    s,
    at,
    between,
    stretches: (k: number) => best(k, (q) => q.turn * Math.abs(q.rise) * (1 - q.soft)),
    shoulders: (k: number) => best(k, (q) => (q.soft === 1 ? q.turn * Math.abs(q.rise) : 0)),
  };
}

/** How far along trail `t` it comes nearest a road on the ground, past its village (m). */
function roadMet(
  t: LaidTrail,
  s: readonly number[],
  al: Awaited<ReturnType<typeof trailsAt>>['alignments'],
  R: number,
): number {
  const p = new Vec3d();
  const off = s.map(() => Infinity);
  for (let k = 0; k < al.count; k++) {
    if (al.network[k] !== NETWORK.Road) continue;
    for (let q = al.offsets[k]!; q < al.offsets[k + 1]!; q++) {
      if (al.structure[q] !== STRUCTURE.Corridor) continue;
      alignedPoint(al, k, q, p);
      off.forEach((o, i) => {
        const [x, y, z] = t.points.subarray(i * 3, i * 3 + 3);
        off[i] = Math.min(o, Math.hypot(p.x - x!, p.y - y!, p.z - z!) * R);
      });
    }
  }
  const from = s.findIndex((m) => m > Number(process.env.SKIP ?? 800));
  const best = off.reduce((b, o, i) => (i >= from && o < off[b]! ? i : b), from);
  const near = s.flatMap((m, i) =>
    i >= from && off[i]! < 60 ? [`${num(m, 0)}:${num(off[i]!)}`] : [],
  );
  console.log(`nearest road ${num(off[best]!)} m off; by m along: ${near.join(' ')}`);
  return s[best]!;
}

/** The drawn ground within `reach` m of a frame's middle. */
async function groundRound(
  opened: Parameters<typeof walkHostOf>[0],
  frame: SettlementFrame,
  reach: number,
): Promise<WalkGround> {
  const host = walkHostOf(opened, { trimStreams: true });
  const keys = [...tilesUnder(frame, -reach, -reach, reach, reach, 60).values()];
  const tiles = await host.synthesize(keys);
  const byKey = new Map(tiles.map((d) => [tileKeyString(d.key), d]));
  return walkGround(host.data, walkRelief(host.data), plainGround(host, [...byKey.values()]));
}

type Heights = (x: number, y: number) => number;

/** Whether the ground stands between an eye and a mark. */
function hidden(eye: Place, m: Place, heightAt: Heights): boolean {
  const off = Math.hypot(m[0] - eye[0], m[1] - eye[1]);
  for (let d = 2; d < off - 2; d += Math.max(2, off / 60)) {
    const f = d / off;
    const z = eye[2] + (m[2] - eye[2]) * f;
    if (heightAt(eye[0] + (m[0] - eye[0]) * f, eye[1] + (m[1] - eye[1]) * f) > z) return true;
  }
  return false;
}

/** How large the ground at a mark is to the eye: its facing over the distance, most at 100 m. */
function sizeOf(eye: Place, m: Place, heightAt: Heights): number {
  const [x, y] = m;
  const n = [heightAt(x - 1, y) - heightAt(x + 1, y), heightAt(x, y - 1) - heightAt(x, y + 1), 2];
  const v = [eye[0] - x, eye[1] - y, eye[2] - m[2]];
  const off = Math.hypot(...v);
  const facing = (n[0]! * v[0]! + n[1]! * v[1]! + n[2]! * v[2]!) / off / Math.hypot(...n);
  return Math.max(0, facing) * Math.min(1, off / 40) * Math.min(1, 160 / off);
}
