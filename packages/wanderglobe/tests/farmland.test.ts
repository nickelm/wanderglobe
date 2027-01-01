/**
 * Farmland (WP-2.64a): the field systems a settlement takes from its interim style region and
 * its ground, deterministic per seed; and the open field's furlongs, a pure function of
 * direction: ridges within their height, kept off the lines that split a cell (D-761 (b)),
 * faded at the headlands, and the record's frame and hashes the same on every call.
 */
import { describe, expect, it } from 'vitest';
import { CubeGrid } from '../src/core/cubeGrid';
import { Vec3d } from '../src/core/vec3d';
import { buildWorld } from '../src/world/worldBuild';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { FIELD_CELL, SEED_FIELD, voronoi } from '../src/world/canopy';
import { Biome } from '../src/world/biomes';
import { KIT_STYLES } from '../src/world/settlements/regionKits';
import { regionsOf } from '../src/world/settlements/regions';
import { Style } from '../src/world/settlements/types';
import { FARMABLE_BIOMES } from '../src/render/common/palette';
import {
  FIELD_BIOMES,
  FIELD_GROUND,
  FURLONG,
  FieldSystem,
  TRADITIONS,
  cellKey,
  fieldSite,
  fieldSystemFor,
  furlongHeight,
  furlongLiftAt,
  furlongRecord,
  localOf,
  settlementFields,
  swingOffset,
} from '../src/world/farmland';
import type {
  FarmlandContext,
  FieldGround,
  FurlongRecord,
  LineSource,
} from '../src/world/farmland';

const R = 500_000;
const FIELD_SEED = 0x51f3a;

/** A level, farmable world with one open-field village and, optionally, lines. */
function context(
  village: Vec3d,
  lines: LineSource[] = [],
  system: number = FieldSystem.OpenField,
): FarmlandContext {
  return {
    radius: R,
    fieldSeed: FIELD_SEED,
    settlements: {
      points: new Float64Array([village.x, village.y, village.z]),
      population: new Float32Array([400]),
      system: new Uint8Array([system]),
    },
    habitability: () => 0.9,
    biome: () => Biome.TemperateGrassland,
    ground: () => 120,
    settlementsNear: () => [0],
    linesNear: () => lines,
  };
}

/** The field cell some 1.2 km from a village. */
function cellNear(village: Vec3d): readonly [number, number, number] {
  const p = village.clone().scale(R);
  p.x += 1200;
  const d = p.normalize();
  return voronoi(d.x * R, d.y * R, d.z * R, FIELD_CELL, FIELD_SEED ^ SEED_FIELD).cell;
}

const VILLAGE = new Vec3d(0.3, 0.8, 0.52).normalize();

describe('field systems', () => {
  it('takes the farmable biomes the renderer shades as farmland', () => {
    expect([...FIELD_BIOMES].sort()).toEqual([...FARMABLE_BIOMES].sort());
  });

  it('terraces steep ground and keeps a tradition where its ground suits it', () => {
    const level: FieldGround = {
      slope: 0.001,
      rock: 5,
      moisture: 0.4,
      river: false,
      biome: Biome.TemperateGrassland,
    };
    for (const t of Object.values(TRADITIONS)) {
      expect(fieldSystemFor(t, { ...level, slope: FIELD_GROUND.steepSlope + 0.001 })).toBe(
        FieldSystem.Terraces,
      );
      for (const draw of [0, 0.3, 0.9]) {
        const s = fieldSystemFor(t, level, draw);
        expect(s).toBeGreaterThanOrEqual(FieldSystem.OpenField);
        expect(s).toBeLessThanOrEqual(FieldSystem.Basins);
      }
    }
  });

  it('assigns every settlement a system and a boundary, the same on every run', () => {
    const grid = new CubeGrid(128);
    const w = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: 1983 }, { grid });
    const maps = { ...w.world.maps, resolution: w.world.info.resolution };
    const a = settlementFields(w.graph, maps, w.graph.radius, 1983);
    const b = settlementFields(w.graph, maps, w.graph.radius, 1983);
    expect(a.system).toEqual(b.system);
    expect(a.boundary).toEqual(b.boundary);
    const counts = new Array(5).fill(0);
    for (const s of a.system) counts[s]++;
    // More than one system on a world.
    expect(counts.filter((c) => c > 0).length).toBeGreaterThan(1);
    expect(a.system.length).toBe(w.graph.settlements.population.length);
    // A region's fields are of its kit's ways, whatever the single place's climate (D-1399).
    const { cells } = w.graph.settlements;
    const regions = regionsOf(
      w.graph,
      (i) => maps.biome[cells[i]!]!,
      (i) => maps.moisture[cells[i]!]!,
    );
    a.style.forEach((s, i) => {
      if (!KIT_STYLES[regions.kit[regions.of[i]!]!]!.includes(s as Style))
        throw new Error(`settlement ${i} has the ways of style ${s}`);
    });
    // A people that names its pack farms as that pack's country does, wherever it lives.
    const own = {
      ...w.graph.settlements,
      culture: new Int16Array(cells.length),
      packs: ['earthen-courts'],
    };
    const c = settlementFields({ ...w.graph, settlements: own }, maps, w.graph.radius, 1983);
    expect(c.style.every((s) => s === Style.Arid || s === Style.Mediterranean)).toBe(true);
  }, 300_000);
});

describe('furlongs', () => {
  it('bends the strips in a gentle reverse S', () => {
    expect(swingOffset(5, 0)).toBe(0);
    expect(swingOffset(5, 110)).toBeCloseTo(5, 6);
    expect(swingOffset(5, -110)).toBeCloseTo(-5, 6);
    expect(Math.abs(swingOffset(5, 1000))).toBeLessThan(0.01);
  });

  it('gives an open-field cell a record, the same on every call, and none to another system', () => {
    const cell = cellNear(VILLAGE);
    const a = furlongRecord(cell, context(VILLAGE));
    const b = furlongRecord(cell, context(VILLAGE));
    expect(a).not.toBeNull();
    expect(a).not.toBe('pending');
    expect(JSON.stringify(a)).toEqual(JSON.stringify(b));
    const rec = a as FurlongRecord;
    expect(rec.spacing).toBeGreaterThanOrEqual(FURLONG.spacing[0]);
    expect(rec.spacing).toBeLessThanOrEqual(FURLONG.spacing[1]);
    expect(rec.height).toBeLessThanOrEqual(FURLONG.height[1]);
    expect(furlongRecord(cell, context(VILLAGE, [], FieldSystem.Enclosed))).toBeNull();
    expect(furlongRecord(cell, { ...context(VILLAGE), ground: () => null })).toBe('pending');
  });

  it('keeps the lift within the ridge and bank heights and fades it at the headlands', () => {
    const cell = cellNear(VILLAGE);
    const rec = furlongRecord(cell, context(VILLAGE)) as FurlongRecord;
    const recordOf = (c: readonly number[]) => (cellKey(c) === cellKey(cell) ? rec : null);
    const up = rec.site.clone().normalize();
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = 0; k < 4000; k++) {
      const a = (k * 2.399) % (2 * Math.PI);
      const r = 200 * Math.sqrt((k + 0.5) / 4000);
      const d = up
        .clone()
        .addScaled(rec.e1, (r * Math.cos(a)) / R)
        .addScaled(rec.e2, (r * Math.sin(a)) / R)
        .normalize();
      const h = furlongLiftAt(d, R, FIELD_SEED, recordOf);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    expect(lo).toBeGreaterThanOrEqual(-0.5 * rec.height - 1e-9);
    expect(hi).toBeLessThanOrEqual(0.5 * rec.height + rec.bank + 1e-9);
    expect(hi - lo).toBeGreaterThan(0.5 * rec.height);
    // At the cell's edge (edge distance 0) the ridges are gone.
    expect(furlongHeight(rec, 10, 3, 0, 1, 0)).toBe(0);
  });

  it('splits a cell along a path: no ridge on the path, the far side its own furlong', () => {
    const cell = cellNear(VILLAGE);
    const site = fieldSite(cell, FIELD_SEED).normalize();
    // A path straight through the site along e1.
    const plain = furlongRecord(cell, context(VILLAGE)) as FurlongRecord;
    const pts: number[] = [];
    for (let t = -800; t <= 800; t += 50) {
      const d = site
        .clone()
        .addScaled(plain.e1, t / R)
        .normalize();
      pts.push(d.x, d.y, d.z);
    }
    const line: LineSource = { points: new Float64Array(pts), halfWidth: 1, kind: 'path' };
    const rec = furlongRecord(cell, context(VILLAGE, [line])) as FurlongRecord;
    expect(rec).not.toBeNull();
    expect(rec.lines.length).toBe(1);
    // On the line the strips are gone.
    for (const x of [-40, 0, 35]) {
      const p = rec.lines[0]!.points;
      const y = p[1]! + ((x - p[0]!) / (p[2]! - p[0]!)) * (p[3]! - p[1]!);
      expect(Math.abs(furlongHeight(rec, x, y, 100, 1, 0))).toBeLessThan(1e-6);
    }
    // Local coordinates of the site are its origin.
    const [x0, y0] = localOf(rec, site, R);
    expect(Math.hypot(x0, y0)).toBeLessThan(1e-3);
  });
});
