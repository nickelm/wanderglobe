/** One clock for each world, whoever plays in it, and where the fallen wake (WP-3.38). */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { expect, it } from 'vitest';
import { latLonToDirection } from '@nickelm/wanderglobe/core';
import type { Vec3d } from '@nickelm/wanderglobe/core';
import { offsetPoint } from '@nickelm/wanderglobe/edits';
import { byTheWell } from '../src/app/hero/byTheWell';
import { WorldClocks } from '../src/app/hero/worldClock';

it('keeps one time for each world', async () => {
  const clocks = new WorldClocks(new IDBFactory());
  expect(await clocks.at('1983')).toBeNull();
  await clocks.set(1983n, 100);
  await clocks.set('4', 7);
  await clocks.set('1983', 250.5);
  expect(await clocks.at(1983)).toBe(250.5);
  expect(await clocks.at('4')).toBe(7);
});

it('wakes the fallen by the well, or in the middle where there is none', () => {
  const dir = latLonToDirection(0.9, 1.9);
  const R = 500_000;
  const village = { name: 'Freksolm', dir };
  expect(byTheWell(village, [], R)).toEqual({ spot: dir, heading: 0, where: 'in Freksolm' });
  const landmarks = [{ name: 'the Well', x: 30, y: 40, size: 1.2 }];
  const at = byTheWell(village, [{ center: dir, plan: { landmarks } }], R);
  expect(at.where).toBe('by the well of Freksolm');
  const well = offsetPoint(dir, 0, 40, 30, R);
  expect(at.spot.distanceTo(well) * R).toBeCloseTo(3.7, 1);
  expect(at.spot.distanceTo(dir) * R).toBeCloseTo(50 - 3.7, 1);
  // It looks at the well.
  const on = offsetPoint(at.spot as Vec3d, at.heading, 3.7, 0, R);
  expect(on.distanceTo(well) * R).toBeLessThan(0.1);
});
