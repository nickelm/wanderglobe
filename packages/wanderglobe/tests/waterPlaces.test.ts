import { WATER_VERSION } from '../src/world/water/types';
import { waterVersion } from '../src/world/water/worldRivers';
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { TerrainEdits } from '../src/world/edits';
import { damWalls } from '../src/world/water/damWalls';
import type { WaterFeature } from '../src/world/water/features';
import { lakePlaces, poolPlaces } from '../src/world/water/places';

const R = 500_000;

describe('the walls of built dams', () => {
  const dam: WaterFeature = {
    kind: 'dam',
    form: 'built',
    tag: 'mill',
    x: 0,
    y: 0,
    z: 1,
    height: 112,
    river: 0,
    size: 12,
    width: 160,
    sill: 20,
    flood: 40,
    flow: [1, 0, 0],
  };
  const edits = new TerrainEdits({ radius: R, operators: damWalls([dam], R) });
  /** A V-shaped valley: 100 m at the river, rising 0.3 per meter sideways. */
  const ground = (y: number) => 100 + 0.3 * Math.abs(y);
  const at = (x: number, y: number) =>
    edits.apply(new Vec3d(x / R, y / R, 1).normalize(), ground(y));

  it('hold the ground over the water beside the outlet and run into the slopes', () => {
    const line = 5.6;
    for (const y of [20, 30, 40, -25]) expect(at(line, y)).toBeCloseTo(113.3, 3);
    // Past where the slope stands higher, the ground is its own.
    expect(at(line, 60)).toBeCloseTo(ground(60), 6);
    expect(at(line, 200)).toBeCloseTo(ground(200), 6);
  });

  it('leave the outlet open and the valley alone up and down the river', () => {
    expect(at(5.6, 0)).toBeCloseTo(ground(0), 6);
    expect(at(5.6, 8)).toBeCloseTo(ground(8), 6);
    expect(at(-40, 30)).toBeCloseTo(ground(30), 6);
    expect(at(60, 30)).toBeCloseTo(ground(30), 6);
  });

  it('stand for built dams only', () => {
    expect(damWalls([{ ...dam, form: 'landslide' }], R)).toHaveLength(0);
    expect(damWalls([dam, { ...dam, tag: 'b' }], R)).toHaveLength(4);
  });
});

describe('the water places', () => {
  it('list each lake once, at its deepest cell', () => {
    const n = 16;
    const count = 6 * n * n;
    const height = new Float32Array(count).fill(50);
    const lakeDepth = new Float32Array(count);
    // Two lakes on face 0: five cells, and one.
    for (const c of [100, 101, 102, 117, 118]) lakeDepth[c] = 4;
    lakeDepth[118] = 9;
    height[118] = 45;
    lakeDepth[200] = 2;
    const rivers = {
      count: 0,
      offsets: new Uint32Array(1),
      cells: new Uint32Array(0),
    };
    const input = { n, radius: R, height, drainage: { lakeDepth }, rivers };
    const lakes = lakePlaces(input as unknown as Parameters<typeof lakePlaces>[0]);
    expect(lakes).toHaveLength(2);
    expect(lakes[0]!.height).toBeCloseTo(54, 5);
    expect(lakes[0]!.depth).toBe(9);
    expect(lakes[0]!.size).toBeGreaterThan(2 * lakes[1]!.size);
    expect(Math.hypot(lakes[0]!.x, lakes[0]!.y, lakes[0]!.z)).toBeCloseTo(1, 9);
  });

  it('name crater lakes and hot springs and leave kettles out', () => {
    const list = poolPlaces([
      { kind: 'crater-lake', point: [0, 0, 1], level: 300, radius: 120, form: 'maar' },
      { kind: 'hot-spring', point: [0, 1, 0], level: 80, radius: 60 },
      { kind: 'kettle', point: [1, 0, 0], level: NaN, radius: 40 },
    ]);
    expect(list.map((p) => p.kind)).toEqual(['crater lake', 'hot spring']);
  });
});

describe('what stored roads hold for', () => {
  it('moves with the built dams and with nothing else', () => {
    const dam = { at: { x: 0.6, y: 0, z: 0.8 }, height: 12 };
    expect(waterVersion()).toBe(WATER_VERSION);
    expect(waterVersion([])).toBe(WATER_VERSION);
    const one = waterVersion([dam]);
    expect(Math.floor(one)).toBe(WATER_VERSION);
    expect(one).not.toBe(WATER_VERSION);
    expect(waterVersion([{ ...dam, tag: 'a mill' }])).toBe(one);
    expect(waterVersion([{ ...dam, height: 14 }])).not.toBe(one);
    expect(waterVersion([dam, dam])).not.toBe(one);
  });
});
