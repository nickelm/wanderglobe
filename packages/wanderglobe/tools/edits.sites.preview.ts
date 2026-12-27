/**
 * Lays out the edits' benchmark sites (WP-2.91, P-042's _Benchmark set_) per seed from the
 * seeds' alignment records, and writes them to tools/bench/edits.json, kept in the repository
 * so every report and screenshot set reads the same places. Run it again after a
 * `GENERATOR_VERSION` bump, on the fresh records, as tools/bench.paths.preview.ts lays out the
 * bench paths.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/edits.sites.preview.ts
 *
 * Env: SEEDS (1983,4,27,7), RECORDS (a directory of align-<seed>.v8 records, saved by
 * tools/alignment.preview.ts with SAVE; tools/out/wp291/after), GRES, OUT (tools/bench/edits.json;
 * the seeds laid out replace theirs, the others stay).
 *
 * The sites, each with its kind, a name, its link and its position (degrees):
 * - portal: every mouth of a tunnel with a road on the ground before it (`portal<n>` as
 *   tools/render.preview.ts numbers them, 2 × tunnel + end), its bore's length, the heading of
 *   its axis into the hill, and a note on the problem tunnels of P-042 (seed 1983's bores on
 *   links 268, 790 and 181, and each seed's longest);
 * - cutting: the deepest point of every run of road on the ground cut deeper than 5 m (the
 *   deepest CUTS_MAX, 200 by default, for the screenshot set, D-562; the deepest twelve are
 *   `bench`, for the report's windows);
 * - gorge: cuttings deeper than their class's deepest cut (15 m on a great road, 10 m on a cart
 *   road; D-503), the open cuts below a tunnel's least covered length (D-497, D-504; WP-2.93);
 * - junction: three meetings of a main road and a lesser one in cut or fill (P-042's defect 1);
 * - switchback: three pairs of legs of one road within each other's reach (defect 4);
 * - rock: the deepest cutting in each rock kind (granite and gneiss, schist, sandstone, shale,
 *   limestone, basalt, volcanic ash, loess, till);
 * - abutment: both ends of the longest stone bridge over a valley, of a rope bridge and of the
 *   longest river bridge, and the deepest causeway's ends;
 * - town: the town on the steepest ground (the relief within 1 km of its center);
 * - path: the starts of the `walk` and `ramble` bench paths.
 * Kinds P-042 names that the code does not build yet (retaining walls) are listed under
 * `absent`.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { directionToCubeFace } from '../src/core/coords';
import type { CubeFaceUv } from '../src/core/coords';
import { Vec3d } from '../src/core/vec3d';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { localFrame, offsetPoint } from '../src/world/edits/frame';
import { globalMapSampler } from '../src/world/edits/samplers';
import { BridgeKind, settlementPoint } from '../src/world/graph/graph';
import { Rock, ROCK_NAMES, rockOf } from '../src/world/lithology';
import { STRUCTURE } from '../src/world/networks/alignment';
import {
  alignedPoint,
  archSites,
  causeways,
  structureRuns,
} from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { CLASS_KEYS, UNROUTED } from '../src/world/networks/link';
import { FORMATION_HALF_WIDTH } from '../src/world/networks/pieces';
import { classifyAlignment, EARTHWORK } from '../src/world/networks/structures';
import { tunnelDirection, tunnelRecords } from '../src/world/networks/tunnels';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { TOWN_POPULATION } from '../src/world/settlements/tiers';
import { buildWorld } from '../src/world/worldBuild';
import { GENERATOR_VERSION } from '../src/world/worldStore';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

const env = process.env;
/** A lesser road's point this near (m) a main road's point meets it (the record's points stand 10 to 30 m apart). */
const JUNCTION_NEAR = 30;
const DEG = Math.PI / 180;

export interface EditSite {
  kind: string;
  name: string;
  lat: number;
  lon: number;
  link?: number;
  /** Compass heading (deg) to frame the site along: a bore's axis into the hill, a road's way. */
  heading?: number;
  /** The record's point index, a tunnel index and its end, where they apply. */
  point?: number;
  tunnel?: number;
  end?: 0 | 1;
  /** Depth or fill (m), length (m). */
  depth?: number;
  length?: number;
  bench?: boolean;
  note?: string;
}

const round = (x: number, k = 6) => Math.round(x * 10 ** k) / 10 ** k;
const lat = (d: Readonly<Vec3d>) => round(Math.asin(Math.max(-1, Math.min(1, d.y))) / DEG);
const lon = (d: Readonly<Vec3d>) => round(Math.atan2(d.x, d.z) / DEG);
/** The compass heading (deg) from a to b. */
function heading(a: Readonly<Vec3d>, b: Readonly<Vec3d>): number {
  const { east, north } = localFrame(a);
  const d = b.clone().sub(a);
  return round((Math.atan2(d.dot(east), d.dot(north)) / DEG + 360) % 360, 2);
}

it('lays out the edits’ benchmark sites', async () => {
  const seeds = (env.SEEDS ?? '1983,4,27,7').split(',').map((s) => s.trim());
  const dir = env.RECORDS ?? join(import.meta.dirname!, 'out', 'wp291', 'after');
  const out = env.OUT ?? join(import.meta.dirname!, 'bench', 'edits.json');
  const file = existsSync(out)
    ? (JSON.parse(readFileSync(out, 'utf8')) as { seeds: Record<string, unknown> })
    : { seeds: {} };
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter');
  for (const seed of seeds) {
    const al = deserialize(readFileSync(join(dir, `align-${seed}.v8`))) as Alignments;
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
    const height = globalMapSampler(global.height, global.n);
    const lith = global.finish.lithology;
    const n = global.n;
    // The rock of the global cell under a point (the cover's or the bedrock's kind).
    const rockAt = (d: Readonly<Vec3d>): number =>
      lith ? rockOf(lith[cellIndexOf(d, n)] ?? 0) : Rock.None;
    const sites: EditSite[] = [];
    const p = new Vec3d();
    const q = new Vec3d();

    // Portals.
    const tunnels = tunnelRecords(al);
    let longest = -1;
    tunnels.forEach((t, k) => {
      if (longest < 0 || t.length > tunnels[longest]!.length) longest = k;
    });
    const problem: Record<string, Record<number, string>> = {
      '1983': {
        268: "link 268: P-042's 202 m bore of portal6 and portal7 at generator 20 (D-476's streak)",
        790: "link 790: P-042's 76 m bore near whose mouths the road spiked (generator 20)",
        181: "link 181: P-042's 253 m bore with D-471's trees on the ramp (generator 20)",
      },
    };
    tunnels.forEach((t, k) => {
      for (const end of [0, 1] as const) {
        if (!t.approaches[end]) continue;
        const face = tunnelDirection(t, t.portals[end]);
        const inner = tunnelDirection(t, t.portals[end] + (end === 0 ? 5 : -5));
        const notes = [
          problem[seed]?.[t.link],
          problem[seed]?.[t.link] ? `this bore ${Math.round(t.length)} m` : undefined,
          k === longest ? 'the longest bore' : undefined,
        ]
          .filter(Boolean)
          .join('; ');
        sites.push({
          kind: 'portal',
          name: `portal${2 * k + end}`,
          lat: lat(face),
          lon: lon(face),
          link: t.link,
          heading: heading(face, inner),
          tunnel: k,
          end,
          length: round(t.length, 1),
          ...(notes ? { note: notes } : {}),
        });
      }
    });

    // Cuttings deeper than 5 m on the ground: the deepest point of each run, a gorge where it
    // cuts deeper than its class's deepest cut.
    const kinds = classifyAlignment(al);
    const cuts: EditSite[] = [];
    for (let k = 0; k < al.count; k++) {
      const e = al.offsets[k + 1]!;
      let i = al.offsets[k]!;
      while (i < e) {
        const cut = (x: number) =>
          al.structure[x] === STRUCTURE.Corridor && al.cls[x] !== UNROUTED
            ? al.ground[x]! - al.design[x]!
            : -Infinity;
        if (cut(i) <= 5) {
          i++;
          continue;
        }
        let j = i;
        let deep = i;
        while (j + 1 < e && cut(j + 1) > 5) {
          j++;
          if (cut(j) > cut(deep)) deep = j;
        }
        alignedPoint(al, k, deep, p);
        alignedPoint(al, k, Math.min(j + 1, e - 1), q);
        cuts.push({
          kind: kinds[deep] === EARTHWORK.Gorge ? 'gorge' : 'cutting',
          name: '',
          lat: lat(p),
          lon: lon(p),
          link: k,
          point: deep,
          heading: heading(p, q),
          depth: round(cut(deep), 1),
          note: `${CLASS_KEYS[al.cls[deep]!]}; ${ROCK_NAMES[rockAt(p)]}`,
        });
        i = j + 1;
      }
    }
    cuts.sort((a, b) => b.depth! - a.depth!);
    cuts.forEach((c, i) => {
      c.name = `${c.kind}${i}`;
      if (i < 12) c.bench = true;
    });
    // The deepest CUTS_MAX (200) only (WP-2.93a, D-562): on the drawn ground every seed has
    // some 6,000 runs past 5 m, which made the file 8 MB; the count stays in `cuttings`.
    sites.push(...cuts.slice(0, Number(env.CUTS_MAX ?? 200)));

    // The deepest cutting in each rock kind.
    const byRock = new Map<string, EditSite>();
    for (const c of cuts) {
      const rock = c.note!.split('; ')[1]!;
      if (!byRock.has(rock))
        byRock.set(rock, { ...c, kind: 'rock', name: `rock-${rock.split(' ')[0]}` });
    }
    sites.push(...byRock.values());

    // Junctions of a main road and a lesser one in cut or fill: a lesser road's point within
    // the main road's formation, where the main road stands off its ground.
    const main = CLASS_KEYS.indexOf('main');
    const cell = JUNCTION_NEAR;
    const hash = new Map<string, number[]>();
    const keyOf = (d: Readonly<Vec3d>, dx = 0, dy = 0, dz = 0) => {
      const s = R / cell;
      return `${Math.floor(d.x * s) + dx},${Math.floor(d.y * s) + dy},${Math.floor(d.z * s) + dz}`;
    };
    for (let k = 0; k < al.count; k++)
      for (let i = al.offsets[k]!; i < al.offsets[k + 1]!; i++) {
        if (al.cls[i] !== main || al.structure[i] !== STRUCTURE.Corridor) continue;
        const key = keyOf(alignedPoint(al, k, i, p));
        let l = hash.get(key);
        if (!l) hash.set(key, (l = []));
        l.push(i);
      }
    const linkOf = (i: number) => {
      let lo = 0;
      let hi = al.count - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (al.offsets[mid]! <= i) lo = mid;
        else hi = mid - 1;
      }
      return lo;
    };
    const junctions: (EditSite & { score: number; dir: Vec3d })[] = [];
    for (let k = 0; k < al.count; k++)
      for (let i = al.offsets[k]!; i < al.offsets[k + 1]!; i++) {
        const c = al.cls[i]!;
        if (c === main || c === UNROUTED || al.structure[i] !== STRUCTURE.Corridor) continue;
        alignedPoint(al, k, i, p);
        let best = -1;
        let bestD = Infinity;
        for (let dx = -1; dx <= 1; dx++)
          for (let dy = -1; dy <= 1; dy++)
            for (let dz = -1; dz <= 1; dz++)
              for (const j of hash.get(keyOf(p, dx, dy, dz)) ?? []) {
                if (linkOf(j) === k) continue;
                const d = alignedPoint(al, linkOf(j), j, q).distanceTo(p) * R;
                if (d < bestD) {
                  bestD = d;
                  best = j;
                }
              }
        if (best < 0 || bestD > JUNCTION_NEAR) continue;
        const earth = Math.abs(al.ground[best]! - al.design[best]!);
        if (earth < 3) continue;
        junctions.push({
          kind: 'junction',
          name: '',
          lat: lat(p),
          lon: lon(p),
          link: k,
          point: i,
          depth: round(al.ground[best]! - al.design[best]!, 1),
          note: `${CLASS_KEYS[c]} meets main link ${linkOf(best)}`,
          score: earth,
          dir: p.clone(),
        });
      }
    junctions.sort((a, b) => b.score - a.score);
    const spaced = <T extends { dir: Vec3d }>(list: T[], count: number, apart: number): T[] => {
      const out: T[] = [];
      for (const s of list) {
        if (out.length >= count) break;
        if (out.some((o) => o.dir.distanceTo(s.dir) * R < apart)) continue;
        out.push(s);
      }
      return out;
    };
    spaced(junctions, 3, 2000).forEach((j, i) => {
      const { score: _s, dir: _d, ...site } = j;
      sites.push({ ...site, name: `junction${i}` });
    });

    // Switchbacks: two legs of one link within each other's reach, far apart along it.
    const switchbacks: (EditSite & { score: number; dir: Vec3d })[] = [];
    for (let k = 0; k < al.count; k++) {
      const o = al.offsets[k]!;
      const e = al.offsets[k + 1]!;
      const local = new Map<string, number[]>();
      const sAt: number[] = [0];
      for (let i = o + 1; i < e; i++)
        sAt.push(
          sAt.at(-1)! + alignedPoint(al, k, i, p).distanceTo(alignedPoint(al, k, i - 1, q)) * R,
        );
      for (let i = o; i < e; i++) {
        if (al.structure[i] !== STRUCTURE.Corridor || al.cls[i] === UNROUTED) continue;
        const key = keyOf(alignedPoint(al, k, i, p));
        let l = local.get(key);
        if (!l) local.set(key, (l = []));
        l.push(i);
      }
      for (let i = o; i < e; i++) {
        if (al.structure[i] !== STRUCTURE.Corridor || al.cls[i] === UNROUTED) continue;
        alignedPoint(al, k, i, p);
        for (let dx = -1; dx <= 1; dx++)
          for (let dy = -1; dy <= 1; dy++)
            for (let dz = -1; dz <= 1; dz++)
              for (const j of local.get(keyOf(p, dx, dy, dz)) ?? []) {
                if (j <= i || sAt[j - o]! - sAt[i - o]! < 80) continue;
                const d = alignedPoint(al, k, j, q).distanceTo(p) * R;
                const dz2 = Math.abs(al.design[j]! - al.design[i]!);
                const hw = FORMATION_HALF_WIDTH[CLASS_KEYS[al.cls[i]!]!];
                if (d > 2 * hw + 20 || dz2 < 4) continue;
                const mid = p.clone().add(q).normalize();
                switchbacks.push({
                  kind: 'switchback',
                  name: '',
                  lat: lat(mid),
                  lon: lon(mid),
                  link: k,
                  point: i,
                  depth: round(dz2, 1),
                  note: `legs ${d.toFixed(0)} m apart, ${dz2.toFixed(1)} m between their designs, points ${i} and ${j}`,
                  score: dz2 / Math.max(1, d),
                  dir: mid,
                });
              }
      }
    }
    switchbacks.sort((a, b) => b.score - a.score);
    spaced(switchbacks, 3, 2000).forEach((j, i) => {
      const { score: _s, dir: _d, ...site } = j;
      sites.push({ ...site, name: `switchback${i}` });
    });

    // Abutments: the longest stone bridge, a rope bridge, the longest river bridge, the deepest
    // causeway.
    const arches = archSites(al);
    const ends = (k: number, i0: number, i1: number, name: string, note: string) => {
      for (const [i, j, tag] of [
        [i0, i0 + 1, 'a'],
        [i1, i1 - 1, 'b'],
      ] as const) {
        alignedPoint(al, k, i, p);
        alignedPoint(al, k, j, q);
        sites.push({
          kind: 'abutment',
          name: `${name}-${tag}`,
          lat: lat(p),
          lon: lon(p),
          link: k,
          point: i,
          heading: heading(p, q),
          note,
        });
      }
    };
    const stone = arches
      .filter((a) => a.kind !== BridgeKind.Rope)
      .sort((a, b) => b.span - a.span)[0];
    if (stone)
      ends(
        stone.link,
        stone.i0,
        stone.i1,
        'arches',
        `${stone.span.toFixed(0)} m of arches, ${stone.height.toFixed(0)} m high`,
      );
    const rope = arches
      .filter((a) => a.kind === BridgeKind.Rope)
      .sort((a, b) => b.height - a.height)[0];
    if (rope)
      ends(
        rope.link,
        rope.i0,
        rope.i1,
        'rope',
        `a rope bridge of ${rope.span.toFixed(0)} m, ${rope.height.toFixed(0)} m over the drop`,
      );
    let river: [number, number, number, number] | null = null;
    for (let k = 0; k < al.count; k++)
      for (const [i0, i1] of structureRuns(al, k, STRUCTURE.Bridge)) {
        let len = 0;
        for (let i = i0 + 1; i <= i1; i++)
          len += alignedPoint(al, k, i, p).distanceTo(alignedPoint(al, k, i - 1, q)) * R;
        if (!river || len > river[3]) river = [k, i0, i1, len];
      }
    if (river)
      ends(river[0], river[1], river[2], 'river', `a river bridge of ${river[3].toFixed(0)} m`);
    const cw = causeways(al)
      .map(([k, i0, i1]) => {
        let fill = 0;
        for (let i = i0; i <= i1; i++) fill = Math.max(fill, al.design[i]! - al.ground[i]!);
        return { k, i0, i1, fill };
      })
      .sort((a, b) => b.fill - a.fill)[0];
    if (cw)
      ends(
        cw.k,
        Math.max(al.offsets[cw.k]!, cw.i0 - 1),
        Math.min(al.offsets[cw.k + 1]! - 1, cw.i1 + 1),
        'causeway',
        `the deepest causeway, ${cw.fill.toFixed(0)} m of fill`,
      );

    // The town on the steepest ground.
    const st = built.graph.settlements;
    let town = -1;
    let townRelief = 0;
    for (let i = 0; i < st.population.length; i++) {
      if (st.population[i]! < TOWN_POPULATION) continue;
      const c = new Vec3d(...settlementPoint(st, i)).normalize();
      let lo = Infinity;
      let hi = -Infinity;
      for (let a = 0; a < 8; a++) {
        const h = height(offsetPoint(c, (a * Math.PI) / 4, 1000, 0, R));
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
      if (hi - lo > townRelief) {
        townRelief = hi - lo;
        town = i;
      }
    }
    if (town >= 0) {
      const c = new Vec3d(...settlementPoint(st, town)).normalize();
      sites.push({
        kind: 'town',
        name: 'town-slope',
        lat: lat(c),
        lon: lon(c),
        note: `settlement ${town}, ${Math.round(st.population[town]!)} people, ${townRelief.toFixed(0)} m of relief within 1 km`,
      });
    }

    // The bench paths' starts, where they are laid out on this seed.
    for (const name of ['walk', 'ramble']) {
      const path = join(import.meta.dirname!, 'bench', 'paths', `${name}.json`);
      if (!existsSync(path)) continue;
      const bp = JSON.parse(readFileSync(path, 'utf8')) as {
        seed: string;
        keys: { lat: number; lon: number }[];
      };
      if (bp.seed !== seed) continue;
      sites.push({
        kind: 'path',
        name,
        lat: round(bp.keys[0]!.lat / DEG),
        lon: round(bp.keys[0]!.lon / DEG),
        note: `the ${name} bench path's start`,
      });
    }

    file.seeds[seed] = {
      generatorVersion: GENERATOR_VERSION,
      record: `align-${seed}.v8`,
      links: al.count,
      bores: tunnels.length,
      cuttings: cuts.length,
      absent: [
        'retaining wall (not built)',
        ...(sites.some((x) => x.kind === 'gorge')
          ? []
          : ["gorge: no road on the ground cuts deeper than its class's deepest cut"]),
        ...(sites.some((x) => x.kind === 'junction') ? [] : ['junction: none found']),
      ],
      sites,
    };
    console.log(`seed ${seed}: ${sites.length} sites`);
  }
  writeFileSync(
    out,
    JSON.stringify(
      {
        description:
          "The edits' benchmark sites (WP-2.91, P-042), laid out by tools/edits.sites.preview.ts from each seed's alignment record; positions in degrees.",
        seeds: file.seeds,
      },
      null,
      2,
    ) + '\n',
  );
}, 3_600_000);

/** The global cell under a unit direction (n per face). */
function cellIndexOf(d: Readonly<Vec3d>, n: number): number {
  directionToCubeFace(d, uvScratch);
  const i = Math.min(n - 1, Math.max(0, Math.floor(uvScratch.u * n)));
  const j = Math.min(n - 1, Math.max(0, Math.floor(uvScratch.v * n)));
  return (uvScratch.face * n + j) * n + i;
}
const uvScratch: CubeFaceUv = { face: 0, u: 0, v: 0 };
