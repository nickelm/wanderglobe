/** Where the device budget applies, and the memory readout's lines (WP-2.153). */
import { describe, expect, it } from 'vitest';
import { GpuMemoryMeter } from '@nickelm/wanderglobe/dev';
import { deviceBudget, drawsWaterSurface, memoryLines } from '../src/app/deviceBudget';

describe('deviceBudget', () => {
  const phone = { coarsePointer: true, touchPoints: 5 };
  const desktop = { coarsePointer: false, touchPoints: 0 };
  const touchLaptop = { coarsePointer: false, touchPoints: 10 };

  it('is on where a finger is the first pointer, and off on a desktop and a touch laptop', () => {
    expect(deviceBudget(null, phone)).toBe(true);
    expect(deviceBudget(null, desktop)).toBe(false);
    expect(deviceBudget(null, touchLaptop)).toBe(false);
  });

  it('follows the switch on any machine', () => {
    expect(deviceBudget('1', desktop)).toBe(true);
    expect(deviceBudget('', desktop)).toBe(true);
    expect(deviceBudget('0', phone)).toBe(false);
  });
});

describe('drawsWaterSurface', () => {
  const phone = { coarsePointer: true, touchPoints: 5 };
  const desktop = { coarsePointer: false, touchPoints: 0 };
  const touchLaptop = { coarsePointer: false, touchPoints: 10 };
  const byItself = (d: typeof phone) => drawsWaterSurface(null, deviceBudget(null, d));

  it('is on by itself on a computer, with a touch screen or without, and off on a phone', () => {
    expect(byItself(desktop)).toBe(true);
    expect(byItself(touchLaptop)).toBe(true);
    expect(byItself(phone)).toBe(false);
  });

  it('is off by itself where the device budget is forced on', () => {
    expect(drawsWaterSurface(null, deviceBudget('1', desktop))).toBe(false);
  });

  it('follows the switch on any machine', () => {
    for (const onDevice of [true, false]) {
      expect(drawsWaterSurface('1', onDevice)).toBe(true);
      expect(drawsWaterSurface('0', onDevice)).toBe(false);
    }
  });
});

describe('memoryLines', () => {
  it('gives the total, the most and the largest parts', () => {
    const m = new GpuMemoryMeter();
    m.add('buffer', 'slots', 64 * 2 ** 20, 1);
    m.add('texture', 'rgba16float frame', 32 * 2 ** 20, 1);
    m.add('texture', 'rgba16float frame', 32 * 2 ** 20, 1);
    m.add('buffer', 'slots', 64 * 2 ** 20, -1);
    expect(memoryLines(m)).toEqual([
      'GPU 64 MiB, at most 128 MiB',
      '64 MiB texture rgba#float frame ×2',
    ]);
  });
});
