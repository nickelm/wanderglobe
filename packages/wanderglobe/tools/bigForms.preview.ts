/**
 * The mesa countries of a world and their measures (WP-2.155, stage 2): where they stand and
 * whether the rock says so, how a traveler meets them, which mesas a body can walk up, and poses
 * for the render preview.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/bigForms.preview.ts
 *
 * Env: SEEDS (1983), OUT (tools/out/wp2155), GIVEN (the world as its history settled it), SITES (a
 * host's module, `hostSites.ts`: which of its ruins stand by a form). Writes `<seed>.json`, and `<seed>-views.json`, poses
 * for `VIEWS=berms BERM_VIEWS=<file>` in the render preview.
 *
 * - **The rock**, per form: hard rock over its contact and soft rock under it at its middle and at
 *   every corner of its outline, in the country's domain; the plain under the contact; dry land;
 *   beds as flat as the rule asks.
 * - **The road** (P-052's reading): every 250 m along the graph's roads and tracks inside a country,
 *   24 rays over 3 km from an eye 2.7 m up, heights every 50 m to 1 km and every 150 m beyond, on
 *   the drawn ground without trees. A wall is a rise of 85 m or more over 50 m within 1 km.
 * - **The way up**: from the plain round a mesa to its cap over a grid of 4 m, by moves no steeper
 *   than 40° over ground no steeper than 46° (D-700).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { cubeFaceUvToDirection, directionToCubeFace } from '../src/core/coords';
import { TILE_TEXELS, tileForDirection, tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { Biome } from '../src/world/biomes';
import { offsetPoint } from '../src/world/edits/frame';
import type { BigForm, BigForms } from '../src/world/forms/bigForms';
import { MESA_COUNTRY } from '../src/world/forms/bigForms';
import { bigFormsLine } from '../src/world/forms/worldForms';
import { newRockSample, RockFunction } from '../src/world/geology/rockAt';
import { ROCK_KIND_NAMES, RockKind } from '../src/world/geology/rocks';
import type { TileData } from '../src/world/gpu/tileSynth';
import { routeSamples } from '../src/world/graph/interest';
import { dataHeight } from '../src/world/tileSurface';
import { formsOf } from '../src/world/open/storedParts';
import { readSites } from './hostSites';
import { walkabilityWorld } from './walkabilityWorld';

const env = process.env;
const FACE = TILE_TEXELS << 6;
const HARD = [RockKind.Sandstone, RockKind.Limestone, RockKind.Dolomite, RockKind.Conglomerate];
const SOFT = [RockKind.Shale, RockKind.Evaporite];
const EYE = 2.7;
const RAYS = 24;
/** The rays' samples (m out). */
const OUTWARD = [
  ...Array.from({ length: 20 }, (_, k) => 50 * (k + 1)),
  ...Array.from({ length: 13 }, (_, k) => 1000 + 150 * (k + 1)),
];
const r1 = (x: number, d = 1) => Number(x.toFixed(d));
const lat = (d: Readonly<Vec3d>) => Math.asin(d.y) / DEG;
const lon = (d: Readonly<Vec3d>) => Math.atan2(d.x, d.z) / DEG;

/** The drawn ground (m) over data tiles made as they are asked for. */
class Drawn {
  private readonly tiles = new Map<string, TileData>();
  constructor(private readonly make: (keys: TileKey[]) => Promise<TileData[]>) {}

  async load(at: Readonly<Vec3d>, reach: number, R: number): Promise<void> {
    const want = new Map<string, TileKey>();
    for (let y = -reach; y <= reach; y += 1500)
      for (let x = -reach; x <= reach; x += 1500) {
        const k = tileForDirection(offsetPoint(at, Math.atan2(x, y), Math.hypot(x, y), 0, R), 6);
        if (!this.tiles.has(tileKeyString(k))) want.set(tileKeyString(k), k);
      }
    const keys = [...want.values()];
    for (let k = 0; k < keys.length; k += 8)
      for (const t of await this.make(keys.slice(k, k + 8)))
        this.tiles.set(tileKeyString(t.key), t);
  }

  height(d: Readonly<Vec3d>): number {
    const k = tileForDirection(d, 6);
    const t = this.tiles.get(tileKeyString(k));
    if (!t) return NaN;
    const q = directionToCubeFace(d);
    return Math.max(
      0,
      dataHeight(t, q.u * FACE - k.x * TILE_TEXELS, q.v * FACE - k.y * TILE_TEXELS),
    );
  }
}

/** What the rock record has against a form; empty where it agrees. */
function rockFaults(f: BigForm, forms: BigForms, rocks: RockFunction, biome: number): string[] {
  const out: string[] = [];
  const s = newRockSample();
  const c = forms.countries[f.country]!;
  const { shape } = f;
  const n = shape.outline.length / 2;
  for (let k = 0; k <= n; k++) {
    const [x, y] = k < n ? [shape.outline[2 * k]!, shape.outline[2 * k + 1]!] : [0, 0];
    const dv = y / shape.jyy;
    const d = cubeFaceUvToDirection(
      f.face,
      (shape.u + (x - shape.jxy * dv) / shape.jxx) / FACE,
      (shape.v + dv) / FACE,
    );
    const contact = shape.contact + shape.gx * x + shape.gy * y;
    for (const [z, want, what] of [
      [contact + 5, HARD, 'over the contact'],
      [contact + 0.95 * shape.rim, HARD, 'under the rim'],
      [contact - 5, SOFT, 'under the contact'],
    ] as const) {
      const got = rocks.sample(d, z, s);
      if (got.domain !== c.domain) out.push(`domain ${got.domain} ${what}`);
      else if (!want.includes(got.rock as never)) out.push(`${ROCK_KIND_NAMES[got.rock]} ${what}`);
    }
    if (s.dip > MESA_COUNTRY.dip) out.push(`dip ${s.dip.toFixed(3)}`);
  }
  // The skirt's foot: another domain's beds would show there with an edge down the slope.
  for (let k = 0; k < n; k++) {
    const [x, y] = [shape.outline[2 * k]!, shape.outline[2 * k + 1]!];
    const far = 1 + (shape.slope + 0.24 * shape.bench + 60) / Math.hypot(x, y);
    const dv = (y * far) / shape.jyy;
    const du = (x * far - shape.jxy * dv) / shape.jxx;
    const d = cubeFaceUvToDirection(f.face, (shape.u + du) / FACE, (shape.v + dv) / FACE);
    if (rocks.sample(d, f.ground, s).domain !== c.domain) out.push('another domain at the foot');
  }
  if (f.ground >= f.contact) out.push('the plain over the contact');
  if (
    ![
      Biome.HotDesert,
      Biome.ColdDesert,
      Biome.RockyDesert,
      Biome.RedRockDesert,
      Biome.Shrubland,
    ].includes(biome as never)
  )
    out.push(`biome ${biome}`);
  return [...new Set(out)];
}

/** Whether a body gets from the plain to the cap of `f`, and the share of its cap it reaches. */
function wayUp(f: BigForm, ground: (d: Readonly<Vec3d>) => number): { up: boolean; cap: number } {
  const step = 4;
  const { shape } = f;
  const half = Math.ceil(Math.min(shape.reach, f.extent + 700) / step);
  const n = 2 * half + 1;
  const h = new Float32Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = (i - half) * step;
      const dv = ((j - half) * step) / shape.jyy;
      h[j * n + i] = ground(
        cubeFaceUvToDirection(
          f.face,
          (shape.u + (x - shape.jxy * dv) / shape.jxx) / FACE,
          (shape.v + dv) / FACE,
        ),
      );
    }
  const [climb, stand] = [Math.tan(40 * DEG), Math.tan(46 * DEG)];
  const seen = new Uint8Array(n * n);
  const open: number[] = [];
  const stands = (k: number) => {
    const [i, j] = [k % n, Math.floor(k / n)];
    if (i < 1 || j < 1 || i > n - 2 || j > n - 2) return false;
    return Math.hypot(h[k + 1]! - h[k - 1]!, h[k + n]! - h[k - n]!) / (2 * step) <= stand;
  };
  for (let k = 0; k < n; k++)
    for (const c of [n + k, (n - 2) * n + k, k * n + 1, k * n + n - 2])
      if (stands(c) && !seen[c]) {
        seen[c] = 1;
        open.push(c);
      }
  while (open.length) {
    const k = open.pop()!;
    for (const [a, b] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ]) {
      const to = k + a! + b! * n;
      if (seen[to] || !stands(to)) continue;
      if ((h[to]! - h[k]!) / (step * Math.hypot(a!, b!)) > climb) continue;
      seen[to] = 1;
      open.push(to);
    }
  }
  let cap = 0;
  let got = 0;
  for (let k = 0; k < n * n; k++) {
    if (h[k]! < f.top - 12) continue;
    cap++;
    got += seen[k]!;
  }
  return { up: got > 0.2 * cap, cap: cap ? got / cap : 0 };
}

/** How near the host's sites (P-079) stand to the forms: those whose ground reaches a form's skirt. */
async function sitesAt(forms: BigForms, R: number): Promise<void> {
  const sites = await readSites(env.SITES!);
  let inside = 0;
  for (const site of sites) {
    const at = new Vec3d(...site.at);
    if (forms.countries.some((c) => c.at.distanceTo(at) * R < c.radius)) inside++;
    for (const f of forms.forms) {
      const gap = f.at.distanceTo(at) * R - f.extent;
      // The skirt runs out at about three times the wall's height.
      if (gap > site.reach + 2 * (f.top - f.ground)) continue;
      console.log(
        `${site.key} (reach ${Math.round(site.reach)} m): ${Math.round(gap)} m from the cap of a ${f.kind} ${Math.round(f.top - f.ground)} m high`,
      );
    }
  }
  console.log(`${sites.length} sites, ${inside} in a country of forms`);
}

it('measures the mesa countries', async () => {
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'wp2155');
  mkdirSync(out, { recursive: true });
  for (const seed of (env.SEEDS ?? '1983').split(',')) {
    const w = await walkabilityWorld(seed, { kept: true });
    const { params, built, global } = w;
    const R = params.radius;
    const forms = formsOf(built.graph.forms!);
    console.log(`seed ${seed}: ${bigFormsLine(forms)}`);
    if (env.SITES) await sitesAt(forms, R);
    const rocks = new RockFunction(global.geology!);
    const n = global.n;
    const biomeAt = (d: Readonly<Vec3d>) => {
      const q = directionToCubeFace(d);
      const c = (v: number) => Math.min(n - 1, Math.floor(v * n));
      return global.finish.biome[(q.face * n + c(q.v)) * n + c(q.u)]!;
    };
    const lines: { road: boolean; points: Vec3d[] }[] = [];
    for (const net of [built.graph.roads, built.graph.tracks])
      for (let k = 0; k < net.count; k++) {
        const points: Vec3d[] = [];
        for (let p = net.offsets[k]!; p < net.offsets[k + 1]!; p++)
          points.push(new Vec3d(net.points[p * 3], net.points[p * 3 + 1], net.points[p * 3 + 2]));
        lines.push({ road: net === built.graph.roads, points });
      }
    const report: unknown[] = [];
    const views: unknown[] = [];
    const sum = { samples: 0, wall: 0, sky: 0, onForm: 0, mesas: 0, up: 0, faults: 0 };
    for (const [id, c] of forms.countries.entries()) {
      const own = forms.forms.filter((f) => f.country === id);
      const drawn = new Drawn((keys) => w.tiles(keys));
      await drawn.load(c.at, c.radius + 4000, R);
      const ground = (d: Readonly<Vec3d>) => drawn.height(d);
      const faults = own
        .map((f, k) => ({ k, kind: f.kind, faults: rockFaults(f, forms, rocks, biomeAt(f.at)) }))
        .filter((f) => f.faults.length);
      for (const f of faults)
        console.log(
          id,
          f.kind,
          r1(lat(own[f.k]!.at), 4),
          r1(lon(own[f.k]!.at), 4),
          f.faults.join('; '),
        );
      sum.faults += faults.length;
      // The road.
      const cos = Math.cos(c.radius / R);
      const samples = { road: 0, track: 0, wall: 0, sky: 0, roadWall: 0, roadSky: 0, onForm: 0 };
      const angles: number[] = [];
      let best = { score: -1, d: c.at, heading: 0, h: 0 };
      for (const line of lines)
        for (const { point: d } of routeSamples(line.points, R, 250)) {
          if (d.dot(c.at) < cos) continue;
          const h0 = ground(d);
          const eye = h0 + EYE;
          let sky = 0;
          let wall = false;
          for (let q = 0; q < RAYS; q++) {
            let last = h0;
            for (const l of OUTWARD) {
              const h = ground(offsetPoint(d, (q * 2 * Math.PI) / RAYS, l, 0, R));
              sky = Math.max(sky, (h - (l * l) / (2 * R) - eye) / l);
              if (l <= 1000 && Math.abs(h - last) >= 85) wall = true;
              last = h;
            }
          }
          const high = sky >= Math.tan(10 * DEG);
          angles.push(Math.atan(sky) / DEG);
          samples[line.road ? 'road' : 'track']++;
          samples.wall += +wall;
          samples.sky += +high;
          if (line.road) {
            samples.roadWall += +wall;
            samples.roadSky += +high;
          }
          if (own.some((f) => f.at.distanceTo(d) * R < f.radius)) samples.onForm++;
          // A view: the forms a frame of 80° across holds, by the angle each stands up.
          if (!line.road) continue;
          const seen = own.map((f) => {
            const l = f.at.distanceTo(d) * R;
            const to = f.at.clone().addScaled(d, -f.at.dot(d));
            const e = new Vec3d(0, 1, 0).cross(d).normalize();
            const north = d.clone().cross(e);
            const up = Math.min(0.2, (f.top - h0) / l);
            return { a: Math.atan2(to.dot(e), to.dot(north)), up: l > 700 && l < 6000 ? up : 0 };
          });
          for (let q = 0; q < 24; q++) {
            const heading = (q * Math.PI) / 12;
            const score = seen.reduce((s, f) => {
              const a = Math.abs(Math.atan2(Math.sin(f.a - heading), Math.cos(f.a - heading)));
              return s + (a < 38 * DEG ? f.up : 0);
            }, 0);
            if (score > best.score) best = { score, d, heading, h: h0 };
          }
        }
      // From 300 m over the country's edge, up the dip from its mesas, looking over it.
      const mesas = own.filter((f) => f.kind === 'mesa');
      const middle = own
        .reduce((s, f) => s.addScaled(f.at, f.extent), new Vec3d(0, 0, 0))
        .normalize();
      let over = { score: -1, d: middle, heading: 0, h: 0 };
      for (let q = 0; q < 24; q++) {
        const a = (q * Math.PI) / 12;
        const d = offsetPoint(middle, a, 0.62 * c.radius, 0, R);
        const near = Math.min(...own.map((f) => f.at.distanceTo(d) * R - f.extent));
        const score = own.reduce((s, f) => s + 1 / Math.max(900, f.at.distanceTo(d) * R), 0);
        if (near > 500 && score > over.score)
          over = { score, d, heading: a + Math.PI, h: ground(d) };
      }
      const cam = (v: typeof best, up: number, pitch: number) => [
        r1(lat(v.d), 6),
        r1(lon(v.d), 6),
        r1(v.h + up),
        r1((((v.heading / DEG) % 360) + 360) % 360, 2),
        pitch,
        55,
      ];
      if (best.score > 0)
        views.push({ seed, name: `C${id}road`, cam: cam(best, 2, 4.4), ground: 2 });
      views.push({ seed, name: `C${id}over`, cam: cam(over, 300, -2.7), ground: 300 });
      // At walking height by the foot of each sand ramp, on its windward side.
      for (const [k, f] of mesas.entries()) {
        const { u, v, jxx, jxy, jyy, rampX, rampY, rampAx, rampAy, ramp } = f.shape;
        if (ramp === 0) continue;
        const on = (along: number, left: number) => {
          const x = rampX + along * rampAx - left * rampAy;
          const dv = (rampY + along * rampAy + left * rampAx) / jyy;
          return cubeFaceUvToDirection(f.face, (u + (x - jxy * dv) / jxx) / FACE, (v + dv) / FACE);
        };
        const d = on(1.5 * ramp, -0.45 * ramp);
        const to = on(0.3 * ramp, 0);
        const e = new Vec3d(0, 1, 0).cross(d).normalize();
        const heading = Math.atan2(to.dot(e), to.dot(d.clone().cross(e)));
        views.push({
          seed,
          name: `C${id}ramp${k}`,
          // No `ground`: that is counted from the level-6 bake, some 10 m under a ramp's own foot.
          cam: cam({ score: 0, d, heading, h: ground(d) }, 1.8, 7),
        });
      }
      const ways = mesas.map((f) => wayUp(f, ground));
      const up = ways.filter((x) => x.up).length;
      angles.sort((a, b) => a - b);
      const all = samples.road + samples.track;
      sum.samples += all;
      sum.wall += samples.wall;
      sum.sky += samples.sky;
      sum.onForm += samples.onForm;
      sum.mesas += mesas.length;
      sum.up += up;
      const kinds = (k: string) => own.filter((f) => f.kind === k).length;
      const row = {
        id,
        at: [r1(lat(c.at), 4), r1(lon(c.at), 4)],
        radius: Math.round(c.radius),
        rock: `${ROCK_KIND_NAMES[c.cap]} on ${ROCK_KIND_NAMES[c.soft]}`,
        mesas: kinds('mesa'),
        buttes: kinds('butte'),
        fins: kinds('fin'),
        over: own.length
          ? [
              Math.round(Math.min(...own.map((f) => f.top - f.ground))),
              Math.round(Math.max(...own.map((f) => f.top - f.ground))),
            ]
          : [],
        faults,
        samples,
        median: r1(angles[Math.floor(angles.length / 2)] ?? 0),
        ways: ways.map((x, k) => [r1(x.cap, 2), Math.round(mesas[k]!.shape.ramp)]),
      };
      report.push(row);
      console.log(JSON.stringify(row));
    }
    const pct = (x: number) => `${r1((100 * x) / Math.max(1, sum.samples))}%`;
    console.log(
      `seed ${seed}: ${sum.samples} places on roads and tracks: a wall within 1 km ${pct(sum.wall)}, skyline 10° ${pct(sum.sky)}, on a form ${sum.onForm}; ${sum.up} of ${sum.mesas} mesas climbed; ${sum.faults} of ${forms.forms.length} forms against the rock`,
    );
    writeFileSync(join(out, `${seed}.json`), JSON.stringify({ sum, countries: report }, null, 1));
    writeFileSync(join(out, `${seed}-views.json`), JSON.stringify(views));
  }
}, 3_600_000);
