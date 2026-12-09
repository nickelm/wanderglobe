/**
 * The geological history and the rock function (WP-2.69, P-040): rock maps, geological
 * cross-sections and the record's figures on the benchmark seeds.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/geologyHistory.preview.ts
 *
 * Env: SEEDS (default 1983,4,6,9,14, P-040's benchmark seeds), GRES (the global grid, 512),
 * OUT (default tools/out/wp269), COARSE=1 (no GPU: the coarse world, the rock function read at
 * the geology's estimate of the eroded surface; for quick looks), SECTION=lat,lon,lat,lon (deg;
 * one more section along that great circle, on the first seed), BEFORE (the WP-2.68a maps to
 * set beside the new ones, default tools/out/wp268).
 *
 * Writes per seed `rock-<seed>.png` (the rock function at the eroded surface, twenty kinds, covers
 * where they are at least 8 m thick), `lithology-<seed>.png` and `provinces-<seed>.png` (the
 * lithology byte and the provinces as WP-2.68a drew them), `domains-<seed>.png` (domains in their
 * settings' hues) and `sections-<seed>.png` (cross-sections, auto-picked: a young range into its
 * foreland, an old orogen, a basin, a flood basalt, the largest pluton, a serpentine sliver); the
 * sheets `sheet-lithology.png` (before and after), `sheet-rock.png`, `sheet-provinces.png`, and
 * `geology.md` with the tables.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { cubeFaceUvToDirection, directionToCubeFace } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { DEG, KM } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { PROVINCE_COLORS, ROCK_COLORS } from '../src/render/common/cellColors';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { surfaceEstimate } from '../src/world/geology/geologyStage';
import {
  GeoSetting,
  GEO_SETTING_NAMES,
  geologyBytes,
  IntrusionKind,
} from '../src/world/geology/record';
import type { GeologyRecord } from '../src/world/geology/record';
import { newRockSample, RockFunction } from '../src/world/geology/rockAt';
import { ROCK_KIND_COUNT, ROCK_KIND_NAMES, RockKind } from '../src/world/geology/rocks';
import { isLayered, ROCK_COUNT, ROCK_NAMES, rockOf } from '../src/world/lithology';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { PROVINCE_NAMES } from '../src/world/provinces';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { encodePng, decodePng } from './png';
import { previewWorld } from './previewWorld';
import { composeSheet, drawText } from './sheet';

/** P-040's first shade per rock (the color table), covers in soft earth tones; sRGB 0..255. */
export const ROCK_KIND_RGB: readonly [number, number, number][] = [
  [46, 56, 71], // none: sea
  [0xb4, 0xad, 0xa3], // granite
  [0x8f, 0x8a, 0x84], // gneiss
  [0x7c, 0x7f, 0x72], // schist
  [0x4f, 0x56, 0x60], // slate
  [0xe0, 0xdc, 0xd2], // quartzite
  [0xec, 0xe9, 0xe2], // marble
  [0xc9, 0xa7, 0x7a], // sandstone (buff; red tints below)
  [0x7a, 0x6e, 0x62], // shale
  [0xd8, 0xd2, 0xc2], // limestone
  [0xe4, 0xdd, 0xcc], // dolomite
  [0xd9, 0xc6, 0xd6], // evaporite
  [0x3a, 0x36, 0x34], // basalt
  [0xc9, 0xb6, 0x8a], // tuff
  [0x5f, 0x6e, 0x57], // serpentine
  [0xa8, 0x92, 0x7a], // conglomerate
  [0xb9, 0xb2, 0x8c], // alluvium
  [0xd6, 0xc2, 0x8a], // loess
  [0x9c, 0xa3, 0x95], // till
  [0x8f, 0x86, 0x7c], // ash fall
  [0xe8, 0xcf, 0x92], // dune sand
];
/** Red sandstone and conglomerate (tints 1 and 3). */
const RED: [number, number, number] = [0xb0, 0x6a, 0x3a];
/** Limestone and dolomite read close to marble on a map: a faint blue cast tells them apart. */
const MAP_TWEAK: Partial<Record<number, [number, number, number]>> = {
  [RockKind.Limestone]: [0xc8, 0xd0, 0xc8],
  [RockKind.Dolomite]: [0xd8, 0xd8, 0xbc],
  [RockKind.Marble]: [0xf4, 0xf0, 0xf4],
};
const SETTING_RGB: readonly [number, number, number][] = [
  [46, 56, 71],
  [170, 160, 150],
  [120, 110, 150],
  [150, 90, 120],
  [190, 120, 110],
  [200, 180, 120],
  [210, 210, 190],
  [190, 120, 80],
  [200, 150, 90],
  [120, 80, 70],
  [110, 100, 90],
  [60, 60, 60],
];

const W = 1024;
const H = 512;
const pct = (x: number) => `${(100 * x).toFixed(1)}%`;

function rockRgb(rec: GeologyRecord, kind: number, unit: number): [number, number, number] {
  if (
    (kind === RockKind.Sandstone || kind === RockKind.Conglomerate) &&
    unit >= 0 &&
    (rec.unitTint[unit]! & 1) === 1
  )
    return RED;
  return MAP_TWEAK[kind] ?? ROCK_KIND_RGB[kind] ?? [128, 128, 128];
}

interface Section {
  name: string;
  a: Vec3d;
  t: Vec3d;
  length: number;
}

function along(x: Readonly<Vec3d>, t: Readonly<Vec3d>, angle: number, out = new Vec3d()): Vec3d {
  return out.copy(x).scale(Math.cos(angle)).addScaled(t, Math.sin(angle)).normalize();
}
function tangentOf(x: Readonly<Vec3d>, v: Vec3d): Vec3d {
  v.addScaled(x, -v.dot(x));
  return v.normalize();
}
const llDir = (lat: number, lon: number) =>
  new Vec3d(Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon));
const eastAt = (x: Readonly<Vec3d>) => tangentOf(x, new Vec3d(0, 1, 0).cross(x));

/** Sections picked from the record: what each era left on this world. */
function pickSections(rec: GeologyRecord, landAt: (d: Vec3d) => boolean): Section[] {
  const R = rec.radius;
  const D = rec.domainCount;
  const anchor = (k: number) =>
    new Vec3d(rec.domainAnchor[3 * k]!, rec.domainAnchor[3 * k + 1]!, rec.domainAnchor[3 * k + 2]!);
  const topRock = (k: number) => rec.unitRock[rec.columnStart[rec.domainColumn[k]!]!]!;
  const near = (k: number, pred: (j: number) => boolean, reach: number) => {
    const a = anchor(k);
    let count = 0;
    for (let j = 0; j < D; j++) if (pred(j) && anchor(j).dot(a) > Math.cos(reach / R)) count++;
    return count;
  };
  const best = (pred: (k: number) => boolean, reach: number) => {
    let pick = -1;
    let most = -1;
    for (let k = 0; k < D; k++) {
      if (!pred(k) || !landAt(anchor(k))) continue;
      const c = near(k, pred, reach);
      if (c > most) {
        most = c;
        pick = k;
      }
    }
    return pick;
  };
  const nearestOf = (k: number, pred: (j: number) => boolean) => {
    const a = anchor(k);
    let pick = -1;
    let dot = -2;
    for (let j = 0; j < D; j++)
      if (j !== k && pred(j) && anchor(j).dot(a) > dot) {
        dot = anchor(j).dot(a);
        pick = j;
      }
    return pick;
  };
  const out: Section[] = [];
  const set = (k: number) => rec.domainSetting[k]!;
  // A young range into its foreland: from its core through a fold belt into a basin.
  const core = best((k) => set(k) === GeoSetting.YoungOrogenCore, 80 * KM);
  if (core >= 0) {
    const fore = nearestOf(
      core,
      (j) => set(j) === GeoSetting.Basin || set(j) === GeoSetting.Platform,
    );
    if (fore >= 0) {
      const a = anchor(core);
      const t = tangentOf(a, anchor(fore).sub(a));
      out.push({
        name: 'young range and foreland',
        a: along(a, t, (-80 * KM) / R),
        t,
        length: 380 * KM,
      });
    }
  }
  const old = best((k) => set(k) === GeoSetting.OldOrogen, 80 * KM);
  if (old >= 0) {
    const a = anchor(old);
    const other = nearestOf(
      old,
      (j) => set(j) !== GeoSetting.OldOrogen && set(j) !== GeoSetting.Ocean,
    );
    const t = other >= 0 ? tangentOf(a, anchor(other).sub(a)) : eastAt(a);
    out.push({ name: 'old orogen', a: along(a, t, (-150 * KM) / R), t, length: 300 * KM });
  }
  const basin = best(
    (k) => set(k) === GeoSetting.Basin || set(k) === GeoSetting.Platform,
    200 * KM,
  );
  if (basin >= 0) {
    const a = anchor(basin);
    const t = eastAt(a);
    out.push({
      name: `${GEO_SETTING_NAMES[set(basin)]}`,
      a: along(a, t, (-250 * KM) / R),
      t,
      length: 500 * KM,
    });
  }
  const basalt = best(
    (k) =>
      (set(k) === GeoSetting.Plateau || set(k) === GeoSetting.Rift) &&
      topRock(k) === RockKind.Basalt,
    120 * KM,
  );
  if (basalt >= 0) {
    const a = anchor(basalt);
    const t = eastAt(a);
    out.push({
      name: `flood basalt (${GEO_SETTING_NAMES[set(basalt)]})`,
      a: along(a, t, (-150 * KM) / R),
      t,
      length: 300 * KM,
    });
  }
  let pluton = -1;
  for (let i = 0; i < rec.intrusionCount; i++)
    if (
      rec.intrusionKind[i] === IntrusionKind.Pluton &&
      (pluton < 0 || rec.intrusionRadius[i]! > rec.intrusionRadius[pluton]!)
    )
      pluton = i;
  if (pluton >= 0) {
    const a = new Vec3d(
      rec.intrusionA[3 * pluton]!,
      rec.intrusionA[3 * pluton + 1]!,
      rec.intrusionA[3 * pluton + 2]!,
    );
    const b = new Vec3d(
      rec.intrusionB[3 * pluton]!,
      rec.intrusionB[3 * pluton + 1]!,
      rec.intrusionB[3 * pluton + 2]!,
    );
    const t = tangentOf(a, b.clone().cross(a));
    out.push({ name: 'largest pluton', a: along(a, t, (-60 * KM) / R), t, length: 120 * KM });
  }
  for (let i = 0; i < rec.intrusionCount; i++)
    if (rec.intrusionKind[i] === IntrusionKind.Sliver) {
      const a = new Vec3d(
        rec.intrusionA[3 * i]!,
        rec.intrusionA[3 * i + 1]!,
        rec.intrusionA[3 * i + 2]!,
      );
      const b = new Vec3d(
        rec.intrusionB[3 * i]!,
        rec.intrusionB[3 * i + 1]!,
        rec.intrusionB[3 * i + 2]!,
      );
      const t = tangentOf(a, b.clone().sub(a).cross(a));
      out.push({ name: 'serpentine sliver', a: along(a, t, (-30 * KM) / R), t, length: 60 * KM });
      break;
    }
  return out;
}

const SW = 1400;
const SH = 340;
/** Depth shown under the section's lowest ground (m). */
const SECTION_DEPTH = 4000;

function drawSection(rocks: RockFunction, s: Section, groundAt: (d: Vec3d) => number): Uint8Array {
  const rec = rocks.record;
  const R = rec.radius;
  const img = new Uint8Array(SW * SH * 3);
  const dirs: Vec3d[] = [];
  const ground: number[] = [];
  for (let px = 0; px < SW; px++) {
    const d = along(s.a, s.t, ((px + 0.5) / SW) * (s.length / R));
    dirs.push(d);
    ground.push(groundAt(d));
  }
  const top = Math.max(500, ...ground) + 400;
  const bottom = Math.min(0, ...ground) - SECTION_DEPTH;
  const out = newRockSample();
  const above = newRockSample();
  const mPerPx = (top - bottom) / SH;
  for (let px = 0; px < SW; px++) {
    const d = dirs[px]!;
    const g = ground[px]!;
    for (let py = 0; py < SH; py++) {
      const z = top - (py + 0.5) * mPerPx;
      const o = (py * SW + px) * 3;
      let rgb: readonly number[];
      if (z > g) rgb = z > 0 || g > 0 ? [232, 236, 240] : [120, 150, 190];
      else {
        rocks.sample(d, z, out, g);
        rgb = rockRgb(rec, out.rock, out.unit);
        // A dark line at each unit contact and each intrusion's edge: the beds' dip and folds.
        rocks.sample(d, z + mPerPx, above, g);
        if (
          above.unit !== out.unit ||
          above.intrusion !== out.intrusion ||
          above.cover !== out.cover
        )
          rgb = rgb.map((c) => c * 0.45);
      }
      img[o] = rgb[0]!;
      img[o + 1] = rgb[1]!;
      img[o + 2] = rgb[2]!;
    }
  }
  const ve = s.length / SW / mPerPx;
  drawText(
    img,
    SW,
    SH,
    8,
    8,
    `${s.name}, ${Math.round(s.length / KM)} KM, ${Math.round(ve)}X VERTICAL`,
  );
  return img;
}

/** An equirectangular map of `colorAt`, hillshaded from `heightAt`. */
function equirect(
  R: number,
  colorAt: (d: Vec3d) => readonly number[],
  heightAt: (d: Vec3d) => number,
): Uint8Array {
  const img = new Uint8Array(W * H * 3);
  const step = Math.PI / H;
  for (let py = 0; py < H; py++) {
    const lat = Math.PI / 2 - ((py + 0.5) / H) * Math.PI;
    for (let px = 0; px < W; px++) {
      const lon = ((px + 0.5) / W) * 2 * Math.PI - Math.PI;
      const p = llDir(lat, lon);
      const hc = heightAt(p);
      const rgb = colorAt(p);
      let shade = 1;
      if (hc > 0) {
        const h2 = Math.max(
          0,
          heightAt(llDir(lat + step, lon - step / Math.max(0.2, Math.cos(lat)))),
        );
        const slope = ((h2 - hc) * 6) / (step * R);
        shade = Math.min(1.2, Math.max(0.6, 1 + slope * 2));
      }
      const o = (py * W + px) * 3;
      for (let k = 0; k < 3; k++)
        img[o + k] = Math.round(Math.min(255, Math.max(0, rgb[k]! * shade)));
    }
  }
  return img;
}

/** A legend strip: a swatch and a name per entry. */
function legend(
  entries: { name: string; rgb: readonly number[] }[],
  width: number,
): { rgb: Uint8Array; height: number } {
  const per = 230;
  const cols = Math.max(1, Math.floor(width / per));
  const rows = Math.ceil(entries.length / cols);
  const height = rows * 26 + 8;
  const img = new Uint8Array(width * height * 3).fill(24);
  entries.forEach((e, i) => {
    const x0 = 8 + (i % cols) * per;
    const y0 = 6 + Math.floor(i / cols) * 26;
    for (let y = 0; y < 18; y++)
      for (let x = 0; x < 18; x++) {
        const o = ((y0 + y) * width + x0 + x) * 3;
        img[o] = e.rgb[0]!;
        img[o + 1] = e.rgb[1]!;
        img[o + 2] = e.rgb[2]!;
      }
    drawText(img, width, height, x0 + 24, y0 + 2, e.name);
  });
  return { rgb: img, height };
}

function stack(parts: { rgb: Uint8Array; width: number; height: number }[]): {
  rgb: Uint8Array;
  width: number;
  height: number;
} {
  const width = Math.max(...parts.map((p) => p.width));
  const height = parts.reduce((s, p) => s + p.height, 0);
  const rgb = new Uint8Array(width * height * 3).fill(24);
  let y = 0;
  for (const p of parts) {
    for (let r = 0; r < p.height; r++)
      rgb.set(p.rgb.subarray(r * p.width * 3, (r + 1) * p.width * 3), (y + r) * width * 3);
    y += p.height;
  }
  return { rgb, width, height };
}

const half = (img: Uint8Array, w: number, h: number) => {
  const out = new Uint8Array((w / 2) * (h / 2) * 3);
  for (let y = 0; y < h / 2; y++)
    for (let x = 0; x < w / 2; x++)
      for (let k = 0; k < 3; k++) {
        const s =
          img[(2 * y * w + 2 * x) * 3 + k]! +
          img[(2 * y * w + 2 * x + 1) * 3 + k]! +
          img[((2 * y + 1) * w + 2 * x) * 3 + k]! +
          img[((2 * y + 1) * w + 2 * x + 1) * 3 + k]!;
        out[(y * (w / 2) + x) * 3 + k] = s >> 2;
      }
  return out;
};

it('geological history and the rock function', async () => {
  const env = process.env;
  const seeds = (env.SEEDS ?? '1983,4,6,9,14').split(',').map((s) => s.trim());
  const gres = Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
  const coarse = env.COARSE === '1';
  const out = env.OUT ?? join(import.meta.dirname, 'out', coarse ? 'wp269-coarse' : 'wp269');
  const beforeDir = env.BEFORE ?? join(import.meta.dirname, 'out', 'wp268');
  mkdirSync(out, { recursive: true });
  const gpu = coarse ? null : await testGpu();
  if (!coarse && !gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const md: string[] = [
    '# WP-2.69: the geological history and the rock function',
    '',
    coarse
      ? "Coarse worlds (128² per face): the rock function read at the geology's estimate of the eroded surface."
      : `Eroded global grid ${gres}² per face; shares are of land cells (height over 0).`,
    '',
  ];
  const recordRows: string[] = [];
  const kindRows: string[] = [];
  const byteRows: string[] = [];
  const settingRows: string[] = [];
  const sectionRows: string[] = [];
  const sheetLith: (Uint8Array | null)[][] = [];
  const sheetRock: (Uint8Array | null)[][] = [];
  const sheetProv: (Uint8Array | null)[][] = [];

  for (const name of seeds) {
    const t0 = performance.now();
    const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: name });
    const buildMs = performance.now() - t0;
    const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
    const R = params.radius;
    const rec = built.world.info.geology!;
    const geoMs = built.world.info.timings.find((t) => t.stage === 'geology')?.ms ?? 0;
    const lithMs = built.world.info.timings.find((t) => t.stage === 'lithology')?.ms ?? 0;
    const rocks = new RockFunction(rec);
    const cm = built.world.maps;
    let n: number;
    let heights: Float32Array;
    let lith: Uint8Array;
    let prov: Uint8Array;
    let globalLithMs = 0;
    if (coarse) {
      n = COARSE_RESOLUTION;
      heights = surfaceEstimate(cm.height, cm.province);
      lith = cm.lithology;
      prov = cm.province;
    } else {
      const { global } = await previewWorld(gpu!, params, COARSE_RESOLUTION, gres);
      n = global.n;
      heights = global.height;
      lith = global.finish.lithology!;
      prov = global.finish.province!;
      globalLithMs = global.finish.timings.find((t) => t.stage === 'lithology')?.ms ?? 0;
    }
    const uv = { face: 0 as CubeFace, u: 0, v: 0 };
    const cellOf = (d: Vec3d) => {
      directionToCubeFace(d, uv);
      const i = Math.min(n - 1, Math.floor(uv.u * n));
      const j = Math.min(n - 1, Math.floor(uv.v * n));
      return (uv.face * n + j) * n + i;
    };
    const groundAt = (d: Vec3d) => heights[cellOf(d)]!;
    const s = newRockSample();

    // The maps.
    const rockMap = equirect(
      R,
      (d) => {
        const g = groundAt(d);
        if (g <= 0) return ROCK_KIND_RGB[0]!;
        rocks.sample(d, g, s, g);
        const k = s.cover && s.coverDepth < 8 ? s.bedrock : s.rock;
        if (s.cover && s.coverDepth < 8) rocks.sample(d, g - s.coverDepth, s);
        return rockRgb(rec, k, s.cover ? -1 : s.unit);
      },
      groundAt,
    );
    const lithMap = equirect(
      R,
      (d) => {
        const c = cellOf(d);
        if (heights[c]! <= 0) return [46, 56, 71];
        const r = ROCK_COLORS[lith[c]! & 0x7f] ?? [0.5, 0.5, 0.5];
        const k = isLayered(lith[c]!) ? 1.12 : 1;
        return r.map((x) => x * k * 255);
      },
      groundAt,
    );
    const provMap = equirect(
      R,
      (d) => {
        const c = cellOf(d);
        if (heights[c]! <= 0) return [46, 56, 71];
        return (PROVINCE_COLORS[prov[c]!] ?? [0.5, 0.5, 0.5]).map((x) => x * 255);
      },
      groundAt,
    );
    const domMap = equirect(
      R,
      (d) => {
        const k = rocks.domainAt(d);
        const base = SETTING_RGB[rec.domainSetting[k]!] ?? [128, 128, 128];
        // Domains told apart by a hashed brightness.
        const f = 0.82 + 0.36 * (((k * 2654435761) >>> 0) / 2 ** 32);
        return base.map((x) => x * f);
      },
      groundAt,
    );
    writeFileSync(join(out, `rock-${name}.png`), encodePng(W, H, rockMap));
    writeFileSync(join(out, `lithology-${name}.png`), encodePng(W, H, lithMap));
    writeFileSync(join(out, `provinces-${name}.png`), encodePng(W, H, provMap));
    writeFileSync(join(out, `domains-${name}.png`), encodePng(W, H, domMap));
    const beforeFile = join(beforeDir, `lithology-${name}.png`);
    const before = existsSync(beforeFile) ? decodePng(readFileSync(beforeFile)) : null;
    sheetLith.push([
      before && before.width === W ? half(before.rgb, W, H) : null,
      half(lithMap, W, H),
    ]);
    sheetRock.push([half(rockMap, W, H), half(domMap, W, H)]);
    const beforeProv = join(beforeDir, `provinces-${name}.png`);
    const bp = existsSync(beforeProv) ? decodePng(readFileSync(beforeProv)) : null;
    sheetProv.push([bp && bp.width === W ? half(bp.rgb, W, H) : null, half(provMap, W, H)]);

    // The sections.
    const sections = pickSections(rec, (d) => groundAt(d) > 0);
    if (env.SECTION && name === seeds[0]) {
      const [la, lo, lb, lob] = env.SECTION.split(',').map((v) => Number(v) * DEG);
      const a = llDir(la!, lo!);
      const b = llDir(lb!, lob!);
      sections.push({
        name: 'section',
        a,
        t: tangentOf(a, b.clone().sub(a)),
        length: Math.acos(Math.min(1, a.dot(b))) * R,
      });
    }
    const imgs = sections.map((sec) => drawSection(rocks, sec, groundAt));
    for (const sec of sections) {
      const ll = (d: Vec3d) =>
        `${(Math.asin(d.y) / DEG).toFixed(2)}, ${(Math.atan2(d.x, d.z) / DEG).toFixed(2)}`;
      const end = along(sec.a, sec.t, sec.length / R);
      sectionRows.push(
        `| ${name} | ${sec.name} | ${ll(sec.a)} | ${ll(end)} | ${Math.round(sec.length / KM)} km |`,
      );
    }
    if (imgs.length) {
      const sheet = composeSheet({
        tileW: SW,
        tileH: SH,
        columns: [''],
        rows: sections.map((_, i) => `${i + 1}`),
        tiles: imgs.map((im) => [im]),
        title: `SEED ${name}: CROSS-SECTIONS`,
      });
      const leg = legend(
        ROCK_KIND_NAMES.slice(1)
          .map((nm, i) => ({ name: nm, rgb: rockRgb(rec, i + 1, -1) }))
          .concat([{ name: 'red sandstone', rgb: RED }]),
        sheet.width,
      );
      const all = stack([sheet, { rgb: leg.rgb, width: sheet.width, height: leg.height }]);
      writeFileSync(join(out, `sections-${name}.png`), encodePng(all.width, all.height, all.rgb));
    }

    // Tables.
    let land = 0;
    const kinds = new Float64Array(ROCK_KIND_COUNT);
    const bytes = new Float64Array(ROCK_COUNT);
    let layered = 0;
    const settings = new Float64Array(GEO_SETTING_NAMES.length);
    const d = new Vec3d();
    const nn = n * n;
    for (let c = 0; c < heights.length; c++) {
      const g = heights[c]!;
      if (g <= 0) continue;
      land++;
      const face = Math.floor(c / nn);
      const rr = c - face * nn;
      const j = Math.floor(rr / n);
      const i = rr - j * n;
      // Cell centers, as the byte is made.
      const dir = cubeFaceUvToDirection(face as CubeFace, (i + 0.5) / n, (j + 0.5) / n, d);
      rocks.sample(dir, g, s, g);
      const k =
        s.cover && s.coverDepth >= 8
          ? s.rock
          : s.cover
            ? (rocks.sample(dir, g - s.coverDepth, s), s.bedrock)
            : s.bedrock;
      kinds[k]++;
      settings[rec.domainSetting[s.domain]!]++;
      bytes[rockOf(lith[c]!)]++;
      if (isLayered(lith[c]!)) layered++;
    }
    let plutons = 0;
    let slivers = 0;
    let necks = 0;
    for (let i = 0; i < rec.intrusionCount; i++) {
      const k = rec.intrusionKind[i];
      if (k === IntrusionKind.Pluton) plutons++;
      else if (k === IntrusionKind.Sliver) slivers++;
      else necks++;
    }
    recordRows.push(
      `| ${name} | ${rec.domainCount} | ${rec.columnCount} | ${rec.unitCount} | ${plutons} / ${slivers} / ${necks} | ${rec.seaLevel.length} | ${(geologyBytes(rec) / 2 ** 20).toFixed(2)} MB | ${geoMs.toFixed(0)} ms | ${lithMs.toFixed(0)} ms | ${coarse ? '—' : `${(globalLithMs / 1000).toFixed(1)} s`} | ${(buildMs / 1000).toFixed(1)} s |`,
    );
    kindRows.push(
      `| ${name} | ${Array.from({ length: ROCK_KIND_COUNT - 1 }, (_, i) =>
        kinds[i + 1]! > 0 ? pct(kinds[i + 1]! / land) : '—',
      ).join(' | ')} |`,
    );
    byteRows.push(
      `| ${name} | ${Array.from({ length: ROCK_COUNT - 1 }, (_, i) =>
        bytes[i + 1]! > 0 ? pct(bytes[i + 1]! / land) : '—',
      ).join(' | ')} | ${pct(layered / land)} |`,
    );
    settingRows.push(
      `| ${name} | ${Array.from({ length: GEO_SETTING_NAMES.length - 1 }, (_, i) =>
        settings[i + 1]! > 0 ? pct(settings[i + 1]! / land) : '—',
      ).join(' | ')} |`,
    );
    console.log(`seed ${name}: ${rec.domainCount} domains, ${sections.length} sections`);
  }

  const tile = (rows: (Uint8Array | null)[][], cols: string[], title: string) =>
    composeSheet({ tileW: W / 2, tileH: H / 2, columns: cols, rows: seeds, tiles: rows, title });
  for (const [file, rows, cols, title] of [
    [
      'sheet-lithology.png',
      sheetLith,
      ['BEFORE (WP-2.68A)', 'AFTER (WP-2.69)'],
      'THE LITHOLOGY BYTE ON THE ERODED GRID',
    ],
    [
      'sheet-rock.png',
      sheetRock,
      ['ROCK AT THE SURFACE', 'DOMAINS BY SETTING'],
      'THE ROCK FUNCTION',
    ],
    ['sheet-provinces.png', sheetProv, ['BEFORE (WP-2.68A)', 'AFTER (WP-2.69)'], 'PROVINCES'],
  ] as const) {
    const sh = tile(rows as (Uint8Array | null)[][], [...cols], title);
    const leg =
      file === 'sheet-rock.png'
        ? legend(
            ROCK_KIND_NAMES.slice(1)
              .map((nm, i) => ({ name: nm, rgb: ROCK_KIND_RGB[i + 1]! as readonly number[] }))
              .concat([{ name: 'red sandstone', rgb: RED }]),
            sh.width,
          )
        : file === 'sheet-lithology.png'
          ? legend(
              ROCK_NAMES.slice(1).map((nm, i) => ({
                name: nm,
                rgb: (ROCK_COLORS[i + 1] ?? [0.5, 0.5, 0.5]).map((x) => x * 255),
              })),
              sh.width,
            )
          : legend(
              PROVINCE_NAMES.slice(1).map((nm, i) => ({
                name: nm,
                rgb: (PROVINCE_COLORS[i + 1] ?? [0.5, 0.5, 0.5]).map((x) => x * 255),
              })),
              sh.width,
            );
    const all = stack([sh, { rgb: leg.rgb, width: sh.width, height: leg.height }]);
    writeFileSync(join(out, file), encodePng(all.width, all.height, all.rgb));
  }

  md.push(
    '## The record',
    '',
    '| seed | domains | columns | units | plutons / slivers / necks | sea-level cycles | record | geology stage | coarse byte | global byte | coarse pass |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...recordRows,
    '',
    '## Rock at the surface (share of land; a cover where at least 8 m thick)',
    '',
    `| seed | ${ROCK_KIND_NAMES.slice(1).join(' | ')} |`,
    `| --- |${' --- |'.repeat(ROCK_KIND_COUNT - 1)}`,
    ...kindRows,
    '',
    '## The lithology byte (share of land)',
    '',
    `| seed | ${ROCK_NAMES.slice(1).join(' | ')} | layered |`,
    `| --- |${' --- |'.repeat(ROCK_COUNT)}`,
    ...byteRows,
    '',
    '## Settings (share of land)',
    '',
    `| seed | ${GEO_SETTING_NAMES.slice(1).join(' | ')} |`,
    `| --- |${' --- |'.repeat(GEO_SETTING_NAMES.length - 1)}`,
    ...settingRows,
    '',
    '## Sections',
    '',
    '| seed | section | from (lat, lon) | to | length |',
    '| --- | --- | --- | --- | --- |',
    ...sectionRows,
    '',
  );
  writeFileSync(join(out, 'geology.md'), md.join('\n') + '\n');
  console.log(`wrote ${join(out, 'geology.md')}`);
}, 7_200_000);
