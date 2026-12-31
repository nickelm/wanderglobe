/** The touch menu (touchMenu.ts) and the free camera's stick: what a phone has instead of L, F9, T, M and [ ]. */
import { describe, expect, it } from 'vitest';
import { DEG, latLonToDirection } from '@nickelm/wanderglobe/core';
import { ObserverCamera } from '@nickelm/wanderglobe/render';
import { FreeCamera } from '../src/app/freeCamera';
import type { Intent } from '../src/app/input/inputManager';
import { touchMenuActs } from '../src/app/touchMenu';

const still = (over: Partial<Intent> = {}): Intent => ({
  forward: 0,
  sidestep: 0,
  turn: 0,
  ascend: false,
  fast: false,
  descend: false,
  run: true,
  autorun: false,
  orbit: { dx: 0, dy: 0 },
  look: { dx: 0, dy: 0 },
  zoom: 0,
  clicks: [],
  pressed: new Set(),
  binds: [],
  ...over,
});

const camera = () => {
  const ob = new ObserverCamera(500_000);
  ob.place(latLonToDirection(10 * DEG, 20 * DEG), 0, 0, 100);
  const free = new FreeCamera(
    ob,
    () => null,
    () => '1',
  );
  free.enter(null);
  return { ob, free };
};

describe('the touch menu', () => {
  it('opens the places from the walk and the free camera, and gives the free camera its exits', () => {
    expect(touchMenuActs('walk')).toEqual(['places', 'light', 'earlier', 'later']);
    expect(touchMenuActs('fly')).toEqual([
      'places',
      'next',
      'stand',
      'back',
      'map',
      'earlier',
      'later',
    ]);
    expect(touchMenuActs('map')).toEqual([]);
  });
});

describe('the free camera by touch', () => {
  it('takes the stick, the slider and the fast pace beside the keys', () => {
    const { ob, free } = camera();
    const stick = { forward: 0.5, right: -0.25, climb: 1, boost: 1 };
    free.apply(still(), 0.001, 0.016, stick);
    expect(ob.input).toMatchObject({ forward: 0.5, right: -0.25, climb: 1, boost: 1 });
    free.apply(still({ forward: 1 }), 0.001, 0.016, stick);
    expect(ob.input.forward).toBe(1);
    free.apply(still(), 0.001, 0.016);
    expect(ob.input).toMatchObject({ forward: 0, right: 0, climb: 0, boost: 0 });
  });

  it('shows one thing at a time: the place just reached, then speed and height', () => {
    const { free } = camera();
    free.apply(still(), 0.001, 0.016);
    free.announce('a wide waterfall', 5);
    expect(free.briefStatus()).toBe('a wide waterfall');
    free.apply(still(), 0.001, 6);
    expect(free.briefStatus()).toMatch(/ground/);
  });
});
