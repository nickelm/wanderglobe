/**
 * The contact seams without a hole (WP-2.98a, D-638 to D-641): where the fixed meshes that stand
 * on the drawn ground — the bridges' abutments, piers, cribs, bents and rope landings, and the
 * planned settlements' buildings, walls, towers, gatehouses and landmarks — have their foot, and
 * how far that foot stands over the drawn ground of levels 12 to 9 (the facets at morph 1,
 * tools/editsTwin.ts): the gap a slope or a coarser level opens under them, which the overlap
 * (footings and plinths reaching under the ground) is to close.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/contacts.preview.ts
 *
 * Env: SEEDS (1983,4,7,27), ALIGN_DIR (tools/out/wp293a/after: align-<seed>.v8, as
 *   tools/joins.preview.ts reads), GRES, OUT (tools/out/wp298a/contacts), LEVELS (12,11,10,9),
 *   TOWNS (the steepest settlements of 100 people or more measured a seed, 8; the benchmark's
 *   `town-slope` always, and the steepest city unless CITIES=0), BRIDGES=0 / CITY=0 to leave a
 *   family out, DEBUG=m lists the parts whose gap at level 12 passes m, CHECK_GROUND=1 compares
 *   the record's ground at its bridges' points with the twin's.
 *
 * The foot is read from the geometry the kit and the city layer write, never from their
 * formulas, so the same tool measures the code before and after a change:
 * - **bridges** (`placeBridge`, given the finest drawn ground as the bridge layer gives it): each
 *   ground part's bottom face (a stone abutment, a timber
 *   crib, a rope bridge's landing, a cutwater, the lowest tier of each pier) or the lower end of
 *   a bent's post, sampled every meter round its outline;
 * - **city** (`writeBuilding`, `writeWallSection`, `writeWallTower`, `writeWallGate`,
 *   `writeLandmark`, at the kit's and the boxes' level of detail, on the level-12 ground the city
 *   layer reads): the foot edges of each piece — the edges between its lowest vertices (a flat
 *   foot: buildings, towers, gates, landmarks) or, for a wall section, between the vertices
 *   lowest within 5 m round them — sampled every meter.
 *
 * Gap = max(0, foot − drawn ground) per sample; a part has a gap where any sample's exceeds
 * 0.1 m. Output: OUT/contacts-<seed>.md and .json, and OUT/contacts.md (the seeds together).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { canopySeed } from '../src/world/canopy';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { terrainEditsFor } from '../src/world/edits';
import { globalMapSampler } from '../src/world/edits/samplers';
import { settlementPoint } from '../src/world/graph/graph';
import { TileSynthesizer } from '../src/world/gpu/tileSynth';
import { alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { boreHolds, tunnelInteriors, tunnelRecords } from '../src/world/networks/tunnels';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { SettlementFrame } from '../src/world/settlements/frame';
import { CITY_POPULATION } from '../src/world/settlements/tiers';
import { settlementInput, settlementWorld } from '../src/world/settlements/fromGraph';
import { shoreTiles, shoreWater } from '../src/world/settlements/shore';
import { BUILDING_FIELDS, packPlan } from '../src/world/settlements/pack';
import type { PackedPlan } from '../src/world/settlements/pack';
import { planSettlement } from '../src/world/settlements/plan';
import { buildWorld } from '../src/world/worldBuild';
import { kitModel, placeBridge } from '../src/render/world/infra/bridgeKit';
import type { Placement } from '../src/render/world/infra/bridgeKit';
import { bridgeRecords } from '../src/render/world/infra/bridgeRecords';
import {
  GeometryWriter,
  Lod,
  writeBuilding,
  writeLandmark,
  writeWallGate,
  writeWallSection,
  writeWallTower,
} from '../src/render/world/city/cityMesh';
import type { GroundAt } from '../src/render/world/city/cityMesh';
import { testGpu } from '../tests/gpu/device';
import { EditsTwin, squareAround } from './editsTwin';
import { previewWorld } from './previewWorld';

const env = process.env;
/** Spacing (m) of the samples along a foot's outline. */
const STEP = 1;
/** A part "has a gap" where a sample's exceeds this (m). */
const GAP = 0.1;

/** A foot sample: its point (planet frame, m). */
type Foot = Vec3d[];

interface Part {
  cls: string;
  /** Where it stands (unit direction), for the report. */
  at: Vec3d;
  feet: Foot;
}

/** Samples every STEP m along the segment a–b (both ends). */
function along(a: Vec3d, b: Vec3d, out: Vec3d[]): void {
  const n = Math.max(1, Math.ceil(a.distanceTo(b) / STEP));
  for (let k = 0; k <= n; k++)
    out.push(
      a
        .clone()
        .scale(1 - k / n)
        .addScaled(b, k / n),
    );
}

/** The 2-D convex hull (indices) of points, counterclockwise. */
function hull(xy: [number, number][]): number[] {
  const idx = xy.map((_, i) => i).sort((a, b) => xy[a]![0] - xy[b]![0] || xy[a]![1] - xy[b]![1]);
  const cross = (o: number, a: number, b: number) =>
    (xy[a]![0] - xy[o]![0]) * (xy[b]![1] - xy[o]![1]) -
    (xy[a]![1] - xy[o]![1]) * (xy[b]![0] - xy[o]![0]);
  const lower: number[] = [];
  for (const i of idx) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, i) <= 0)
      lower.pop();
    lower.push(i);
  }
  const upper: number[] = [];
  for (const i of [...idx].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, i) <= 0)
      upper.pop();
    upper.push(i);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** A placement's model vertices (model frame) mapped into the planet frame. */
function placed(p: Placement, pick: (x: number, y: number, z: number) => boolean): Vec3d[] {
  const m = kitModel(p.model);
  const out: Vec3d[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < m.position.length; i += 3) {
    const x = m.position[i]!;
    const y = m.position[i + 1]!;
    const z = m.position[i + 2]!;
    if (!pick(x, y, z)) continue;
    const key = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p.at.clone().addScaled(p.x, x).addScaled(p.y, y).addScaled(p.z, z));
  }
  return out;
}

/** The outline of a set of planet-frame points (a flat foot), sampled every STEP m. */
function outline(pts: Vec3d[]): Foot {
  if (pts.length === 0) return [];
  const c = pts.reduce((s, p) => s.add(p), new Vec3d()).scale(1 / pts.length);
  const up = c.clone().normalize();
  const e = new Vec3d(0, 1, 0).cross(up).normalize();
  const n = up.clone().cross(e);
  const xy = pts.map((p): [number, number] => {
    const d = p.clone().sub(c);
    return [d.dot(e), d.dot(n)];
  });
  const h = hull(xy);
  const out: Vec3d[] = [];
  for (let k = 0; k < h.length; k++) along(pts[h[k]!]!, pts[h[(k + 1) % h.length]!]!, out);
  return out;
}

/** A model's lowest y (model frame). */
const minY = (id: string) => {
  const p = kitModel(id).position;
  let m = Infinity;
  for (let i = 1; i < p.length; i += 3) m = Math.min(m, p[i]!);
  return m;
};

/** The bridges' ground parts and their feet. */
async function bridgeParts(
  al: Alignments,
  R: number,
  twin: EditsTwin,
): Promise<{ parts: Part[]; bridges: number }> {
  const parts: Part[] = [];
  const recs = bridgeRecords(al);
  for (const rec of recs) {
    // The drawn ground at the finest level, as the bridge layer gives the kit (WP-2.98a; the
    // kit before it read the line's own samples and ignores the field).
    await twin.load(squareAround(rec.center, rec.length / 2 + 100, R, 300));
    const ps = placeBridge({ ...rec.line, groundAt: (d) => twin.final(d) }, R);
    // The piers' tiers stand on each other: only each stack's lowest touches the ground.
    const piers = new Map<string, Placement>();
    // A rope bridge's abutment is the masonry under the landing placed just before it (WP-2.98a):
    // the landing's foot is then the masonry's.
    let landing = -1;
    for (const p of ps) {
      const flatFoot = (cls: string) => {
        const y0 = minY(p.model);
        const feet = outline(placed(p, (_x, y) => y < y0 + 1e-3));
        parts.push({ cls, at: p.at.clone().normalize(), feet });
      };
      switch (p.model) {
        case 'bridge-abutment':
          if (rec.line.style === 'rope' && landing >= 0) {
            const y0 = minY(p.model);
            parts[landing]!.feet = outline(placed(p, (_x, y) => y < y0 + 1e-3));
            landing = -1;
          } else flatFoot('abutment');
          break;
        case 'bridge-crib':
          flatFoot('crib');
          break;
        case 'bridge-rope-gate':
          flatFoot('landing');
          landing = parts.length - 1;
          break;
        case 'bridge-cutwater':
          flatFoot('cutwater');
          break;
        case 'bridge-pier': {
          const d = p.at.clone().normalize();
          const key = `${Math.round(d.x * R)},${Math.round(d.y * R)},${Math.round(d.z * R)}`;
          const was = piers.get(key);
          if (!was || p.at.length() < was.at.length()) piers.set(key, p);
          break;
        }
        case 'bridge-post-timber': {
          // A bent's post (not a rail's): longer than a rail post, its lower end its foot.
          if (p.x.length() < 1.5) break;
          const ends = [p.at.clone().addScaled(p.x, -0.5), p.at.clone().addScaled(p.x, 0.5)];
          const foot = ends[0]!.length() < ends[1]!.length() ? ends[0]! : ends[1]!;
          const half = 0.5 * p.y.length();
          const u = foot.clone().normalize();
          const e = new Vec3d(0, 1, 0).cross(u).normalize();
          const n = u.clone().cross(e);
          const feet: Vec3d[] = [];
          for (const [a, b] of [
            [1, 1],
            [-1, 1],
            [-1, -1],
            [1, -1],
          ] as const)
            feet.push(
              foot
                .clone()
                .addScaled(e, a * half)
                .addScaled(n, b * half),
            );
          parts.push({ cls: 'bent', at: u, feet });
          break;
        }
        default:
      }
    }
    for (const p of piers.values()) {
      const y0 = minY(p.model);
      parts.push({
        cls: 'pier',
        at: p.at.clone().normalize(),
        feet: outline(placed(p, (_x, y) => y < y0 + 1e-3)),
      });
    }
  }
  return { parts, bridges: recs.length };
}

/**
 * The foot of one written city piece: the edges joining its foot vertices, sampled. `wallHeight`
 * set: a wall section, whose foot follows the ground (a vertex is a foot vertex where it lies
 * within half the wall's height of the lowest vertex within 5 m round it); else a flat foot (the
 * vertices within 5 cm of the piece's lowest).
 */
function cityFeet(
  w: GeometryWriter,
  origin: Vec3d,
  frame: SettlementFrame,
  wallHeight: number | null,
): Foot {
  const g = w.finish();
  const nv = g.position.length / 3;
  if (nv === 0) return [];
  const pts: Vec3d[] = [];
  const h = new Float64Array(nv);
  const xy: [number, number][] = [];
  for (let v = 0; v < nv; v++) {
    const p = new Vec3d(
      origin.x + g.position[v * 3]!,
      origin.y + g.position[v * 3 + 1]!,
      origin.z + g.position[v * 3 + 2]!,
    );
    const up = p.clone().normalize();
    p.addScaled(up, g.ground[v]!);
    pts.push(p);
    h[v] = p.length();
    xy.push(frame.toPlane(p.x, p.y, p.z));
  }
  const foot = new Uint8Array(nv);
  if (wallHeight === null) {
    let lo = Infinity;
    for (let v = 0; v < nv; v++) lo = Math.min(lo, h[v]!);
    for (let v = 0; v < nv; v++) foot[v] = h[v]! < lo + 0.05 ? 1 : 0;
  } else {
    // A coarse grid of the vertices, for the lowest within 5 m (a curtain's merlons stand up to
    // 3.5 m along from its bays' foot corners).
    const cell = new Map<string, number[]>();
    const key = (x: number, y: number) => `${Math.floor(x / 5)},${Math.floor(y / 5)}`;
    for (let v = 0; v < nv; v++) {
      const k = key(xy[v]![0], xy[v]![1]);
      let l = cell.get(k);
      if (!l) cell.set(k, (l = []));
      l.push(v);
    }
    for (let v = 0; v < nv; v++) {
      const [x, y] = xy[v]!;
      let lo = h[v]!;
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++)
          for (const u of cell.get(key(x + 5 * dx, y + 5 * dy)) ?? [])
            if (Math.hypot(xy[u]![0] - x, xy[u]![1] - y) <= 5) lo = Math.min(lo, h[u]!);
      foot[v] = h[v]! < lo + 0.5 * wallHeight ? 1 : 0;
    }
  }
  const out: Vec3d[] = [];
  const done = new Set<string>();
  for (let t = 0; t < nv / 3; t++)
    for (let k = 0; k < 3; k++) {
      const a = t * 3 + k;
      const b = t * 3 + ((k + 1) % 3);
      if (!foot[a] || !foot[b]) continue;
      const ka = `${xy[a]![0].toFixed(2)},${xy[a]![1].toFixed(2)}`;
      const kb = `${xy[b]![0].toFixed(2)},${xy[b]![1].toFixed(2)}`;
      if (ka === kb) continue;
      const kk = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      if (done.has(kk)) continue;
      done.add(kk);
      along(pts[a]!, pts[b]!, out);
    }
  return out;
}

/** A plan's pieces at the kit's and the boxes' detail, with their feet. */
function cityParts(plan: PackedPlan, R: number, ground: GroundAt): Part[] {
  const frame = new SettlementFrame(plan.center, R);
  const origin = new Vec3d(...plan.center).scale(R);
  const parts: Part[] = [];
  const o3 = [origin.x, origin.y, origin.z] as const;
  const at = (x: number, y: number) => new Vec3d(...frame.toSphere(x, y));
  for (const [lod, name] of [
    [Lod.Kit, 'kit'],
    [Lod.Box, 'box'],
  ] as const) {
    const nb = plan.buildings.length / BUILDING_FIELDS;
    for (let i = 0; i < nb; i++) {
      const w = new GeometryWriter(frame, o3);
      if (!writeBuilding(w, plan, i, lod, ground)) continue;
      const o = i * BUILDING_FIELDS;
      parts.push({
        cls: `building-${name}`,
        at: at(plan.buildings[o]!, plan.buildings[o + 1]!),
        feet: cityFeet(w, origin, frame, null),
      });
    }
    for (let i = 0; i < plan.landmarks.length; i++) {
      const w = new GeometryWriter(frame, o3);
      if (!writeLandmark(w, plan, i, lod, ground)) continue;
      const l = plan.landmarks[i]!;
      const feet = cityFeet(w, origin, frame, null);
      if (feet.length) parts.push({ cls: `landmark-${name}`, at: at(l.x, l.y), feet });
    }
    const wall = plan.wall;
    if (!wall) continue;
    for (let i = 0; i < wall.sections.length; i++) {
      const w = new GeometryWriter(frame, o3);
      if (!writeWallSection(w, wall, i, lod, ground)) continue;
      const p = wall.sections[i]!.points;
      parts.push({
        cls: `wall-${name}`,
        at: at(p[0]!, p[1]!),
        feet: cityFeet(w, origin, frame, wall.height),
      });
    }
    for (let i = 0; i < wall.towers.length; i++) {
      const w = new GeometryWriter(frame, o3);
      if (!writeWallTower(w, wall, i, lod, ground)) continue;
      const t = wall.towers[i]!;
      parts.push({
        cls: `tower-${name}`,
        at: at(t.x, t.y),
        feet: cityFeet(w, origin, frame, null),
      });
    }
    for (let i = 0; i < wall.gates.length; i++) {
      const w = new GeometryWriter(frame, o3);
      if (!writeWallGate(w, wall, i, lod, ground)) continue;
      const g = wall.gates[i]!;
      parts.push({ cls: `gate-${name}`, at: at(g.x, g.y), feet: cityFeet(w, origin, frame, null) });
    }
  }
  return parts;
}

interface Measured {
  cls: string;
  /** Per level: the part's worst gap and its samples' gaps over GAP. */
  worst: Record<number, number>;
  over: Record<number, number>;
  samples: number;
}

const median = (a: readonly number[]) => {
  if (a.length === 0) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)]!;
};

/** The report's rows: per class and level, parts, the share of samples met, the gaps. */
function table(all: Measured[], levels: number[]): string[] {
  const classes = [...new Set(all.map((m) => m.cls))].sort();
  const md = [
    '| Class | Parts | Samples met, ' +
      levels.join(' / ') +
      ' | Parts with a gap over 0.1 m, ' +
      levels.join(' / ') +
      ' | Worst gap (m), ' +
      levels.join(' / ') +
      ' |',
    '| ----- | ----- | ---- | ---- | ---- |',
  ];
  for (const c of classes) {
    const ms = all.filter((m) => m.cls === c);
    const samples = ms.reduce((s, m) => s + m.samples, 0);
    const met = levels.map(
      (l) =>
        `${((100 * (samples - ms.reduce((s, m) => s + m.over[l]!, 0))) / Math.max(1, samples)).toFixed(1)}%`,
    );
    const gaps = levels.map((l) => ms.filter((m) => m.worst[l]! > GAP).length);
    const worst = levels.map((l) => ms.reduce((s, m) => Math.max(s, m.worst[l]!), 0).toFixed(2));
    md.push(
      `| ${c} | ${ms.length} | ${met.join(' / ')} | ${gaps.join(' / ')} | ${worst.join(' / ')} |`,
    );
  }
  return md;
}

it(
  'measures the contact seams’ feet against the drawn ground',
  async () => {
    const seeds = (env.SEEDS ?? '1983,4,7,27').split(',').map(Number);
    const alignDir = env.ALIGN_DIR ?? join(import.meta.dirname, 'out', 'wp293a', 'after');
    const outDir = env.OUT ?? join(import.meta.dirname, 'out', 'wp298a', 'contacts');
    const levels = (env.LEVELS ?? '12,11,10,9').split(',').map(Number);
    const towns = Number(env.TOWNS ?? 8);
    const sites = JSON.parse(
      readFileSync(join(import.meta.dirname, 'bench', 'edits.json'), 'utf8'),
    ) as { seeds: Record<string, { sites: { kind: string; note?: string }[] }> };
    mkdirSync(outDir, { recursive: true });
    const gpu = await testGpu();
    if (!gpu) throw new Error('No WebGPU adapter');
    const every: Measured[] = [];
    const summary: string[] = ['# The contact seams’ feet against the drawn ground (WP-2.98a)', ''];
    for (const seed of seeds) {
      const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
      const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
      const R = params.radius;
      const { world, global } = await previewWorld(
        gpu,
        params,
        COARSE_RESOLUTION,
        Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
        built.graph,
      );
      const al = deserialize(readFileSync(join(alignDir, `align-${seed}.v8`))) as Alignments;
      const riverIndex = new RiverIndex(global.finish.rivers, {
        height: global.height,
        radius: R,
        lakeDepth: global.finish.drainage.lakeDepth,
        channels: global.finish.channels,
      });
      const records = tunnelRecords(al);
      const edits = terrainEditsFor({
        radius: R,
        channels: riverIndex,
        corridors: alignmentCorridors(al, params.seed, global.geology ?? null),
        mouths: mouthTerraform(al),
        bores: boreHolds(records),
        interiors: tunnelInteriors(records, R),
      });
      const synth = new TileSynthesizer(global.grid, {
        seed: params.seed,
        reliefScale: params.reliefScale,
        radius: R,
        biome: global.finish.biome,
        lakeDepth: global.finish.drainage.lakeDepth,
        height: global.height,
        forest: global.finish.forest,
        treeline: global.finish.treeline,
        windEast: world.maps.windEast,
        windNorth: world.maps.windNorth,
        lithology: global.finish.lithology,
        geology: global.geology,
        province: global.finish.province,
        basinCell: global.finish.drainage.basinCell,
        basinLevel: global.finish.drainage.basinLevel,
        index: riverIndex,
      });
      const twin = new EditsTwin(synth, edits, params);
      const measured: Measured[] = [];
      const measure = async (parts: Part[]) => {
        for (const p of parts) {
          if (p.feet.length === 0) continue;
          await twin.load(p.feet.filter((_, i) => i % 4 === 0).map((f) => f.clone().normalize()));
          const m: Measured = { cls: p.cls, worst: {}, over: {}, samples: p.feet.length };
          for (const level of levels) {
            let worst = 0;
            let over = 0;
            for (const f of p.feet) {
              const d = f.clone().normalize();
              const gap = Math.max(0, f.length() - R - twin.drawn(d, level));
              worst = Math.max(worst, gap);
              if (gap > GAP) over++;
            }
            m.worst[level] = worst;
            m.over[level] = over;
          }
          measured.push(m);
          if (env.DEBUG && m.worst[12]! > Number(env.DEBUG)) {
            const lat = (Math.asin(p.at.y) * 180) / Math.PI;
            const lon = (Math.atan2(p.at.x, p.at.z) * 180) / Math.PI;
            const lo = p.feet.reduce((a, f) => Math.min(a, f.length() - R), Infinity);
            const hi = p.feet.reduce((a, f) => Math.max(a, f.length() - R), -Infinity);
            console.log(
              `  ${p.cls} at ${lat.toFixed(5)},${lon.toFixed(5)}: gap ${m.worst[12]!.toFixed(2)} m at level 12, foot ${lo.toFixed(1)}..${hi.toFixed(1)} m, ground ${twin.final(p.at).toFixed(1)} m (base ${twin.base(p.at).toFixed(1)}), ${p.feet.length} samples`,
            );
          }
        }
      };
      if (env.CHECK_GROUND) {
        // The record's ground at its bridges' points against the twin's base (D-638's question).
        const diffs: number[] = [];
        for (const rec of bridgeRecords(al)) {
          await twin.load(rec.line.points);
          let worst = 0;
          rec.line.points.forEach((d, i) => {
            worst = Math.max(worst, Math.abs(rec.line.ground[i]! - twin.base(d)));
          });
          diffs.push(worst);
        }
        diffs.sort((a, b) => a - b);
        console.log(
          `seed ${seed}: record ground vs base at bridge points, per bridge worst: median ${median(diffs).toFixed(2)}, 90% ${diffs[Math.floor(diffs.length * 0.9)]!.toFixed(2)}, max ${diffs[diffs.length - 1]!.toFixed(2)} m`,
        );
      }
      let bridges = 0;
      if (env.BRIDGES !== '0') {
        const b = await bridgeParts(al, R, twin);
        bridges = b.bridges;
        console.log(`seed ${seed}: ${b.bridges} bridges, ${b.parts.length} ground parts`);
        await measure(b.parts);
      }
      const planned: string[] = [];
      if (env.CITY !== '0') {
        const g = built.graph;
        const sp = g.settlements;
        const height = globalMapSampler(global.height, global.n);
        const lake = globalMapSampler(global.finish.drainage.lakeDepth, global.n);
        const sw = settlementWorld(
          g,
          R,
          { height: (d) => height(d), water: (d) => height(d) <= 0 || lake(d) > 0.5 },
          (i) => built.world.maps.biome[sp.cells[i]!] ?? 0,
        );
        const slope = (i: number) => {
          const c = new Vec3d(...settlementPoint(sp, i));
          const e = new Vec3d(0, 1, 0).cross(c).normalize();
          const n = c.clone().cross(e);
          const h = (de: number, dn: number) =>
            height(
              c
                .clone()
                .addScaled(e, de / R)
                .addScaled(n, dn / R)
                .normalize(),
            );
          return Math.hypot(h(500, 0) - h(-500, 0), h(0, 500) - h(0, -500)) / 1000;
        };
        const bench = sites.seeds[String(seed)]?.sites.find((s) => s.kind === 'town');
        const benchIndex = bench?.note ? Number(/settlement (\d+)/.exec(bench.note)?.[1]) : -1;
        // The steepest villages and towns a town can climb (a 1 km slope under 45%), and the
        // steepest walled town and city.
        const ranked = [...sp.population.keys()]
          .filter((i) => i !== benchIndex && sp.population[i]! >= 300)
          .map((i) => [i, slope(i)] as const)
          .filter(([, g]) => g <= 0.45)
          .sort((a, b) => b[1] - a[1]);
        const order = ranked
          .filter(([i]) => sp.population[i]! < CITY_POPULATION)
          .slice(0, towns)
          .map(([i]) => i);
        const city = ranked.find(([i]) => sp.population[i]! >= CITY_POPULATION);
        if (city && env.CITIES !== '0') order.push(city[0]);
        // And the steepest walled town (WP-2.39: from 2,500 people).
        const walled = ranked.find(
          ([i]) => sp.population[i]! >= 2500 && sp.population[i]! < CITY_POPULATION,
        );
        if (walled && !order.includes(walled[0])) order.push(walled[0]);
        if (benchIndex >= 0) order.unshift(benchIndex);
        for (const i of order) {
          const shore = await shoreTiles(sw, i, (s, keys) =>
            synth.freeboard(keys, synth.highWater(s)),
          );
          const water = shore ? shoreWater(shore) : undefined;
          const plan = packPlan(
            planSettlement(settlementInput(sw, i, [], water), built.seed, {
              radius: R,
              fieldSeed: canopySeed(built.seed),
            }),
          );
          const frame = new SettlementFrame(plan.center, R);
          const [x0, y0, x1, y1] = plan.bounds;
          const c = new Vec3d(...frame.toSphere((x0 + x1) / 2, (y0 + y1) / 2));
          await twin.load(squareAround(c, Math.max(x1 - x0, y1 - y0) / 2 + 100, R, 400));
          const tmp: [number, number, number] = [0, 0, 0];
          const d = new Vec3d();
          const ground: GroundAt = (x, y) => {
            frame.toSphere(x, y, tmp);
            d.set(tmp[0], tmp[1], tmp[2]);
            try {
              return Math.max(0, twin.final(d));
            } catch {
              return null;
            }
          };
          const parts = cityParts(plan, R, ground);
          planned.push(
            `${i} (${sp.population[i]!} people, ${(100 * slope(i)).toFixed(0)}% over 1 km, ${parts.length} pieces)`,
          );
          console.log(`seed ${seed}: settlement ${planned[planned.length - 1]}`);
          await measure(parts);
        }
      }
      const md = [
        `# Seed ${seed}: the contact seams’ feet against the drawn ground (WP-2.98a)`,
        '',
        `${bridges} bridges of ${alignDir}; settlements ${planned.join(', ')}. ` +
          `Levels ${levels.join(', ')}; a sample is met where its gap is at most ${GAP} m.`,
        '',
        ...table(measured, levels),
      ];
      writeFileSync(join(outDir, `contacts-${seed}.md`), md.join('\n') + '\n');
      writeFileSync(join(outDir, `contacts-${seed}.json`), JSON.stringify(measured));
      console.log(md.join('\n'));
      summary.push(`## Seed ${seed}`, '', ...table(measured, levels), '');
      every.push(...measured);
    }
    summary.push('## The seeds together', '', ...table(every, levels), '');
    summary.push(
      `Median of the parts' worst gaps with a gap, level ${levels.join(' / ')}: ` +
        levels
          .map((l) =>
            median(every.filter((m) => m.worst[l]! > GAP).map((m) => m.worst[l]!)).toFixed(2),
          )
          .join(' / '),
    );
    writeFileSync(join(outDir, 'contacts.md'), summary.join('\n') + '\n');
  },
  6 * 3600 * 1000,
);
