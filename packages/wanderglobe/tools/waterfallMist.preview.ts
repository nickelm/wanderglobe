/**
 * The waterfalls' mist against the world (docs/water/waterfall-mist.md): checks for every fall of a
 * seed that the foot the mist stands at lies in the water, finds the falls, days and hours at which
 * a rainbow stands in the mist, and lays out views of a few falls for `VIEWS=biomeshots`.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/waterfallMist.preview.ts
 *
 * SEED (default 1983); SHOTS a file for the views; OUT the report's folder (default tools/out).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { defaultEpoch, sunDirection, withLocalTime } from '../src/core/calendar';
import { DAY, DEG, HOUR } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { mistFall } from '../src/render/world/water/mist/mistPlaces';
import type { MistFall } from '../src/render/world/water/mist/mistPlaces';
import { waterWorld } from './waterWorld';

interface View {
  id: string;
  title: string;
  /** The number of the fall in the world's list of waterfalls. */
  fall: number;
  /** The eye: meters from the foot, degrees round from downstream to the flow's right, m over the foot. */
  away: number;
  round: number;
  over: number;
  /** What it looks at, in shares of the mist's height over the foot. */
  at: number;
  fov: number;
}

it('checks the mist’s places', { timeout: 7_200_000 }, async () => {
  const w = await waterWorld();
  const R = w.params.radius;
  const { source } = w.water!;
  const places = w.water!.places.filter((p) => p.kind === 'waterfall');
  const falls = places.map((p, i) => mistFall(p, source, R, i));
  const at = (f: MistFall, out: number, side: number) =>
    f.foot.clone().addScaled(f.out, out).addScaled(f.side, side).normalize();
  const known = falls.flatMap((f, i) => (f ? [{ f, i, p: places[i]! }] : []));
  const level = (f: MistFall) => f.foot.length() - R;

  // The ground under the foot, and a little on, against the water's level.
  const spots = (f: MistFall) =>
    [0, 3].flatMap((o) => [-0.35, 0, 0.35].map((s) => at(f, o, s * f.width)));
  await w.twin.load(known.flatMap(({ f }) => spots(f)));
  const lines = [
    '| fall | lat | lon | drop | width | flood | cloud | water at the foot (m) |',
    '| - | - | - | - | - | - | - | - |',
  ];
  const dry: string[] = [];
  for (const { f, i, p } of known) {
    const depth = spots(f).map((d) => level(f) - w.twin.final(d));
    const deepest = Math.max(...depth.slice(0, 3));
    if (Math.min(...depth) <= 0)
      dry.push(`${i}: drop ${f.drop.toFixed(1)} m, ${depth.map((d) => d.toFixed(1)).join(' ')}`);
    lines.push(
      `| ${i} | ${(Math.asin(p.y) / DEG).toFixed(4)} | ${(Math.atan2(p.x, p.z) / DEG).toFixed(4)} | ${f.drop.toFixed(1)} | ${f.width.toFixed(0)} | ${p.flood.toFixed(0)} | ${f.size.height.toFixed(1)} | ${deepest.toFixed(1)} |`,
    );
  }

  // Rainbows: the sun 24 to 37 degrees up behind a viewer who looks up the gorge, and no ground
  // before it as seen from the mist.
  const calendar = defaultEpoch(new Vec3d(...w.world.info.mainContinent), w.params);
  /** Midsummer at a fall, in days from the epoch. */
  const summer = (f: MistFall) => {
    let best = 0;
    for (let day = 0; day < 365; day += 5) {
      const y = (d: number) => sunDirection(d * DAY, w.params, calendar).y * Math.sign(f.up.y);
      if (y(day) > y(best)) best = day;
    }
    return best;
  };
  const bows: {
    i: number;
    day: number;
    hour: number;
    sun: number;
    round: number;
    score: number;
    to: Vec3d;
  }[] = [];
  for (const { f, i } of known) {
    if (f.size.height < 18 || f.width < 30) continue;
    const lon = Math.atan2(f.up.x, f.up.z);
    const day = summer(f);
    for (let hour = 6; hour <= 18; hour += 0.5) {
      const t = withLocalTime(day * DAY, lon, hour * HOUR, w.params, calendar);
      const to = sunDirection(t, w.params, calendar);
      const sun = Math.asin(to.dot(f.up)) / DEG;
      const round = Math.atan2(to.dot(f.side), to.dot(f.out)) / DEG;
      if (sun < 24 || sun > 37 || Math.abs(round) > 30) continue;
      bows.push({
        i,
        day,
        hour,
        sun,
        round,
        to,
        score: f.size.height * Math.min(3, f.width / f.size.height) - Math.abs(round),
      });
    }
  }
  bows.sort((a, b) => b.score - a.score);
  const best = bows.slice(0, 60);
  const toSun = (b: (typeof bows)[number]) => {
    const { f } = known.find((k) => k.i === b.i)!;
    return Array.from({ length: 40 }, (_, k) =>
      f.foot
        .clone()
        .addScaled(f.out, 0.4 * f.size.reach)
        .addScaled(f.up, 0.4 * f.size.height)
        .addScaled(b.to, 25 * (k + 1) * (1 + k / 10)),
    );
  };
  await w.twin.load(best.flatMap((b) => toSun(b).map((p) => p.clone().normalize())));
  const open = best.filter((b) =>
    toSun(b).every((p) => w.twin.final(p.clone().normalize()) < p.length() - R),
  );
  const bowLines = open.map((b) => {
    const f = falls[b.i]!;
    return `fall ${b.i}: day ${b.day}, ${b.hour} h, sun ${b.sun.toFixed(0)} deg up, ${b.round.toFixed(0)} deg round; drop ${f.drop.toFixed(0)}, width ${f.width.toFixed(0)}, cloud ${f.size.height.toFixed(0)} m`;
  });
  const dir = process.env.OUT ?? join(import.meta.dirname, 'out');
  mkdirSync(dir, { recursive: true });
  const report = [
    `# The waterfalls' mist, seed ${w.params.seed}`,
    '',
    `${places.length} falls, ${known.length} with a face in the plan. Ground over the water at the foot or 3 m on, at the middle or 35 % of the width either side: ${dry.length}`,
    ...dry.map((d) => `- ${d}`),
    '',
    'Rainbows:',
    ...bowLines.map((b) => `- ${b}`),
    '',
    ...lines,
  ].join('\n');
  writeFileSync(join(dir, `waterfall-mist-${w.params.seed}.md`), `${report}\n`);

  if (!process.env.SHOTS) return;
  const nearest = (lat: number, lon: number) => {
    const d = new Vec3d(
      Math.cos(lat * DEG) * Math.sin(lon * DEG),
      Math.sin(lat * DEG),
      Math.cos(lat * DEG) * Math.cos(lon * DEG),
    );
    return known.reduce((a, b) => (b.f.up.dot(d) > a.f.up.dot(d) ? b : a)).i;
  };
  const A = nearest(22.8871, -49.5643);
  const B = nearest(23.1702, -76.7605);
  const C = nearest(-52.3812, -176.2034);
  const small = known.reduce((a, b) => (b.f.size.height < a.f.size.height ? b : a)).i;
  // The view from afar: the great fall that is seen from the lowest eye 3 km off.
  const FAR = 3000;
  const sights = known
    .filter(({ f }) => f.size.height >= 30 && f.drop >= 30)
    .flatMap(({ f, i }) => [-40, -20, 0, 20, 40].map((round) => ({ f, i, round, over: 0 })));
  const lineOf = (f: MistFall, away: number, round: number) =>
    Array.from({ length: 41 }, (_, k) => {
      const d = (away * (40 - k)) / 40;
      return at(f, d * Math.cos(round * DEG), d * Math.sin(round * DEG));
    });
  await w.twin.load(sights.flatMap((s) => lineOf(s.f, FAR, s.round)));
  for (const s of sights)
    lineOf(s.f, FAR, s.round).forEach((d, k) => {
      // The eye that clears this place, and a wood on it, by a straight line to the foot.
      const over = Math.max(level(s.f), w.twin.final(d)) + (k < 39 ? 18 : 0) - level(s.f);
      if (k < 40) s.over = Math.max(s.over, (over * 40) / (40 - k));
    });
  const far = sights.reduce((a, b) => (b.over < a.over ? b : a));
  const views: View[] = [
    {
      id: 'close',
      title: 'Close by, on the bank',
      fall: B,
      away: 75,
      round: 12,
      over: 6,
      at: 0.5,
      fov: 55,
    },
    {
      id: 'wide',
      title: 'The wide fall, close',
      fall: A,
      away: 170,
      round: 8,
      over: 14,
      at: 0.5,
      fov: 50,
    },
    {
      id: 'far',
      title: 'From three kilometers',
      fall: far.i,
      away: FAR,
      round: far.round,
      over: far.over,
      at: 0.4,
      fov: 25,
    },
    {
      id: 'tall',
      title: 'The tallest, from its foot',
      fall: C,
      away: 260,
      round: 10,
      over: 12,
      at: 1.2,
      fov: 55,
    },
    {
      id: 'small',
      title: 'The smallest',
      fall: small,
      away: 45,
      round: 10,
      over: 4,
      at: 0.3,
      fov: 50,
    },
    ...[...new Map(open.map((b) => [b.i, b])).values()].slice(0, 4).map((b, k): View => {
      const f = falls[b.i]!;
      return {
        id: `bow${k}`,
        title: `Rainbow: ${b.day} ${b.hour}`,
        fall: b.i,
        away: Math.max(70, 2.4 * f.size.height, 0.7 * f.width),
        round: b.round,
        over: 0.35 * f.size.height,
        at: 0.45,
        fov: 70,
      };
    }),
  ];
  const shots = [];
  for (const v of views) {
    const { f, p } = known.find((k) => k.i === v.fall)!;
    const line = lineOf(f, v.away, v.round);
    await w.twin.load(line);
    const ground = line.map((d) => Math.max(level(f), w.twin.final(d)));
    const goal = level(f) + v.at * f.size.height;
    // Raised until the line to the target clears the ground.
    let eye = Math.max(level(f) + v.over, ground[0]! + 2.5);
    while (ground.some((g, k) => k > 0 && k < 36 && g > eye + ((goal - eye) * k) / 40 - 1.5))
      eye += 1;
    const e = line[0]!;
    const east = new Vec3d(0, 1, 0).cross(e).normalize();
    const to = f.up.clone().addScaled(e, -f.up.dot(e));
    const heading = Math.atan2(to.dot(east), to.dot(e.clone().cross(east)));
    const [day, hour] = v.id.startsWith('bow')
      ? v.title.split(' ').slice(1).map(Number)
      : [summer(f), 12];
    shots.push({
      id: v.id,
      title: v.title,
      target: [Math.asin(p.y) / DEG, Math.atan2(p.x, p.z) / DEG],
      fall: v.fall,
      day,
      localHours: hour,
      weather: 'clear',
      pose: {
        lat: Math.asin(e.y),
        lon: Math.atan2(e.x, e.z),
        heading,
        pitch: Math.atan2(goal - eye - v.away ** 2 / (2 * R), v.away),
        altitude: eye,
        fov: v.fov * DEG,
      },
    });
  }
  writeFileSync(
    process.env.SHOTS,
    `${JSON.stringify({ seed: String(w.params.seed), shots }, null, 1)}\n`,
  );
});
