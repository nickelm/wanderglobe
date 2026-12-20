/**
 * Vegetation in the paint (WP-2.54a): the switches and the scales the near crowns, their
 * impostors and the shell share.
 */
import { describe, expect, it } from 'vitest';
import { CLUMP_CELL, CROWN_WRAP } from '../src/render/world/forest/canopyPaint';
import {
  FOREST_PAINT,
  FOREST_RAMP,
  LEAF_CELL,
  LEAF_FOOTPRINT_MAX,
  LEAF_OCTAVE,
  LEAF_PIXELS,
  parseForestPaint,
  setForestPaint,
} from '../src/render/world/forest/forestPaint';
import { BENCH_LAYERS } from '../src/app/bench/benchStats';

describe('vegetation in the paint', () => {
  it('chains the leaf clusters into the shell’s finest clump', () => {
    expect(LEAF_CELL * LEAF_OCTAVE ** 2).toBeCloseTo(CLUMP_CELL, 12);
    // The clusters fade out at about 2.6 octaves past the finest: past the coarsest's few pixels.
    expect(LEAF_FOOTPRINT_MAX).toBeCloseTo((LEAF_CELL / LEAF_PIXELS) * LEAF_OCTAVE ** 2.6, 12);
  });

  it('gives the crowns P-037’s row and the trunks theirs', () => {
    expect(FOREST_RAMP.crown).toEqual({ wrap: 0.5, soft: 0.4, shadow: 0.6 });
    expect(FOREST_RAMP.trunk).toEqual({ wrap: 0.2, soft: 0.25, shadow: 0.5 });
    expect(FOREST_RAMP.trunkFill).toBeGreaterThan(0);
    // The crowns' wrap is the forest's own wrap of before, so the lit side keeps its reach.
    expect(FOREST_RAMP.crown.wrap).toBe(CROWN_WRAP);
  });

  it('parses and sets its switches', () => {
    const floor = { value: 1 };
    expect(parseForestPaint('')).toBe(true);
    expect(parseForestPaint('on')).toBe(true);
    expect(parseForestPaint('off')).toBe(false);
    expect(parseForestPaint('bark,floor')).toEqual(['bark', 'floor']);
    expect(() => parseForestPaint('bark,moss')).toThrow(/moss/);
    setForestPaint(floor, ['leaves', 'floor']);
    expect([FOREST_PAINT.bark.value, FOREST_PAINT.leaves.value, FOREST_PAINT.light.value]).toEqual([
      0, 1, 0,
    ]);
    expect(floor.value).toBe(1);
    setForestPaint(floor, false);
    expect([FOREST_PAINT.bark.value, FOREST_PAINT.leaves.value, FOREST_PAINT.light.value]).toEqual([
      0, 0, 0,
    ]);
    expect(floor.value).toBe(0);
    setForestPaint(floor, true);
    expect(FOREST_PAINT.bark.value + FOREST_PAINT.leaves.value + FOREST_PAINT.light.value).toBe(3);
    expect(floor.value).toBe(1);
  });

  it('names its parts among the benchmarks’ layers', () => {
    for (const name of ['vegetation', 'bark', 'leaves', 'forestLight', 'floor'])
      expect(BENCH_LAYERS[name]).toBeTypeOf('function');
  });
});
