import { describe, expect, it } from 'vitest';
import { CubeGrid } from '../src/core/cubeGrid';
import { Vec3d } from '../src/core/vec3d';
import { BASEMENT, GeoSetting, geologyBytes, IntrusionKind } from '../src/world/geology/record';
import type { GeologyRecord } from '../src/world/geology/record';
import { newRockSample, RockFunction } from '../src/world/geology/rockAt';
import { RockKind } from '../src/world/geology/rocks';
import { Rock, rockOf } from '../src/world/lithology';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { generateWorld } from '../src/world/pipeline';
import type { World } from '../src/world/pipeline';
import { Province } from '../src/world/provinces';

const RES = 64;
const SEEDS = ['1', '2', '3', '4', '5', '6'];
const worlds = SEEDS.map((seed) =>
  generateWorld({ ...DEFAULT_PLANET_PARAMS, seed }, { resolution: RES }),
);
const grid = new CubeGrid(RES);
const rec = (w: World): GeologyRecord => w.info.geology!;

describe('the geology stage (WP-2.69)', () => {
  it('is deterministic: the same seed gives the same record', () => {
    const again = generateWorld({ ...DEFAULT_PLANET_PARAMS, seed: '3' }, { resolution: RES });
    const a = rec(worlds[2]!);
    const b = rec(again);
    for (const [k, v] of Object.entries(a)) expect((b as never)[k], k).toEqual(v);
    expect(again.maps.lithology).toEqual(worlds[2]!.maps.lithology);
  });

  it('draws from its own stream: the other stages are unchanged by it', () => {
    for (const seed of ['2', '5']) {
      const w = worlds[SEEDS.indexOf(seed)]!;
      const other = generateWorld(
        { ...DEFAULT_PLANET_PARAMS, seed },
        { resolution: RES, geologyStream: 'geology-other' },
      );
      // The record and its byte change with the stream...
      expect(rec(other).domainDatum).not.toEqual(rec(w).domainDatum);
      // ...and nothing before them does (with the same character redraws, the stages after the
      // distinctness check are the same too).
      expect(other.info.characterRedraws).toBe(w.info.characterRedraws);
      for (const k of [
        'plate',
        'continentalness',
        'boundary',
        'uplift',
        'height',
        'temperature',
        'precipitation',
        'moisture',
        'province',
      ] as const)
        expect(other.maps[k], k).toEqual(w.maps[k]);
    }
  });

  it('gives every cell a domain, each domain one connected region of one setting', () => {
    for (const w of worlds) {
      const r = rec(w);
      expect(r.domainCount).toBeGreaterThan(0);
      expect(r.domainCount).toBeLessThanOrEqual(4096);
      const cells: number[][] = Array.from({ length: r.domainCount }, () => []);
      for (let c = 0; c < grid.cellCount; c++) {
        expect(r.domain[c]!).toBeLessThan(r.domainCount);
        cells[r.domain[c]!]!.push(c);
      }
      for (let k = 0; k < r.domainCount; k++) {
        const own = new Set(cells[k]);
        expect(own.size, `domain ${k}`).toBeGreaterThan(0);
        // Flood within the domain from its first cell: it reaches every cell.
        const seen = new Set([cells[k]![0]!]);
        const stack = [cells[k]![0]!];
        while (stack.length) {
          const c = stack.pop()!;
          for (let q = 0; q < 8; q++) {
            const nb = grid.neighbors8[c * 8 + q]!;
            if (nb >= 0 && own.has(nb) && !seen.has(nb)) {
              seen.add(nb);
              stack.push(nb);
            }
          }
        }
        expect(seen.size, `domain ${k} connected`).toBe(own.size);
      }
    }
  });

  it('builds columns top first over a basement without end', () => {
    for (const w of worlds) {
      const r = rec(w);
      for (let col = 0; col < r.columnCount; col++) {
        const start = r.columnStart[col]!;
        const len = r.columnLength[col]!;
        expect(len).toBeGreaterThan(0);
        for (let q = 0; q < len; q++) {
          const t = r.unitThickness[start + q]!;
          if (q === len - 1) expect(t).toBe(BASEMENT);
          else {
            expect(t).toBeGreaterThan(0);
            expect(t).toBeLessThan(BASEMENT);
          }
          const rock = r.unitRock[start + q]!;
          expect(rock).toBeGreaterThan(RockKind.None);
          expect(rock).toBeLessThan(RockKind.Alluvium);
          expect(r.unitHardness[start + q]!).toBeGreaterThanOrEqual(0.7);
          expect(r.unitHardness[start + q]!).toBeLessThanOrEqual(1.3);
        }
      }
      // P-040's budget for the record in the world cache: 4 MB (here at 64²).
      expect(geologyBytes(r)).toBeLessThan(4 * 2 ** 20);
    }
  });

  it('writes what each era leaves: belts, plutons, basins, flood basalt, fold belts, covers', () => {
    const rocks = new Set<number>();
    const settings = new Set<number>();
    let plutons = 0;
    let folded = 0;
    let basaltTop = 0;
    for (const w of worlds) {
      const r = rec(w);
      for (let u = 0; u < r.unitCount; u++) rocks.add(r.unitRock[u]!);
      for (let k = 0; k < r.domainCount; k++) {
        settings.add(r.domainSetting[k]!);
        if (r.domainFoldAmp[k]! > 0) folded++;
        const top = r.unitRock[r.columnStart[r.domainColumn[k]!]!]!;
        if (
          top === RockKind.Basalt &&
          (r.domainSetting[k] === GeoSetting.Plateau || r.domainSetting[k] === GeoSetting.Rift)
        )
          basaltTop++;
      }
      for (let i = 0; i < r.intrusionCount; i++)
        if (r.intrusionKind[i] === IntrusionKind.Pluton) plutons++;
    }
    for (const k of [
      RockKind.Granite,
      RockKind.Gneiss,
      RockKind.Schist,
      RockKind.Slate,
      RockKind.Quartzite,
      RockKind.Marble,
      RockKind.Sandstone,
      RockKind.Shale,
      RockKind.Limestone,
      RockKind.Basalt,
      RockKind.Tuff,
    ])
      expect(rocks.has(k), `rock ${k}`).toBe(true);
    for (const s of [
      GeoSetting.Shield,
      GeoSetting.OldOrogen,
      GeoSetting.YoungOrogenCore,
      GeoSetting.FoldBelt,
      GeoSetting.Basin,
      GeoSetting.Platform,
    ])
      expect(settings.has(s), `setting ${s}`).toBe(true);
    expect(plutons).toBeGreaterThan(0);
    expect(folded).toBeGreaterThan(0);
    expect(basaltTop).toBeGreaterThan(0);
  });

  it('answers the column in order with depth, intrusions below their roofs, covers at the surface', () => {
    const w = worlds[0]!;
    const r = rec(w);
    const rocks = new RockFunction(r);
    const s = newRockSample();
    const d = new Vec3d();
    // Down a land cell's column: the units come in the column's order, then the basement.
    let checked = 0;
    for (let c = 0; c < grid.cellCount && checked < 200; c += 37) {
      if (w.maps.height[c]! <= 0) continue;
      grid.center(c, d);
      rocks.sample(d, 0, s);
      if (s.intrusion >= 0) continue;
      const k = s.domain;
      const plane = rocks.planeAt(k, d);
      const start = r.columnStart[r.domainColumn[k]!]!;
      let last = start;
      for (let depth = -500; depth < 12000; depth += 25) {
        rocks.sample(d, plane - depth, s);
        if (s.intrusion >= 0) break;
        expect(s.unit).toBeGreaterThanOrEqual(last);
        if (depth < 0) expect(s.unit).toBe(start);
        last = s.unit;
      }
      checked++;
    }
    expect(checked).toBeGreaterThan(50);
    // Plutons: granite inside, under the roof; the column over the roof.
    for (let i = 0; i < r.intrusionCount; i++) {
      if (r.intrusionKind[i] !== IntrusionKind.Pluton) continue;
      d.set(r.intrusionA[3 * i]!, r.intrusionA[3 * i + 1]!, r.intrusionA[3 * i + 2]!);
      rocks.sample(d, r.intrusionRoof[i]! - 10, s);
      if (s.intrusion !== i) continue;
      expect(s.bedrock).toBe(RockKind.Granite);
      rocks.sample(d, r.intrusionRoof[i]! + 10, s);
      expect(s.intrusion).not.toBe(i);
    }
    // Covers lie within their thickness under the surface given, and nowhere without one.
    let covers = 0;
    for (let c = 0; c < grid.cellCount; c++) {
      if (!r.cover[c] || r.coverDepth[c]! < 5) continue;
      grid.center(c, d);
      const surface = 300;
      rocks.sample(d, surface - 1, s, surface);
      if (s.coverDepth < 2) continue;
      expect(s.cover).toBe(true);
      rocks.sample(d, surface - s.coverDepth - 1, s, surface);
      expect(s.cover).toBe(false);
      rocks.sample(d, surface - 1, s);
      expect(s.cover).toBe(false);
      covers++;
    }
    expect(covers).toBeGreaterThan(0);
  });

  it('lays covers by province: till on glaciated lowland, loess on soft sediment', () => {
    for (const w of worlds) {
      const r = rec(w);
      for (let c = 0; c < grid.cellCount; c++) {
        if (r.cover[c] === RockKind.Till)
          expect(w.maps.province[c]).toBe(Province.GlaciatedLowland);
        if (r.cover[c] === RockKind.Loess) expect(w.maps.province[c]).toBe(Province.SoftSediment);
      }
    }
  });

  it("derives the lithology byte today's readers take, in step with the provinces", () => {
    let karst = 0;
    let karstLime = 0;
    let soft = 0;
    let softLoess = 0;
    for (const w of worlds) {
      const m = w.maps;
      for (let c = 0; c < m.height.length; c++) {
        if (m.height[c]! <= 0) continue;
        const rock = rockOf(m.lithology[c]!);
        expect(rock).not.toBe(Rock.None);
        if (m.province[c] === Province.KarstPlatform) {
          karst++;
          if (rock === Rock.Limestone) karstLime++;
        }
        if (m.province[c] === Province.SoftSediment) {
          soft++;
          if (rock === Rock.Loess) softLoess++;
        }
      }
    }
    // The platform's carbonate cap crops out over most of it; valleys and rims cut below.
    expect(karstLime / karst).toBeGreaterThan(0.75);
    expect(softLoess / soft).toBeGreaterThan(0.9);
  });
});
