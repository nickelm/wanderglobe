/** What the compass shows nearby (P-084, WP-2.291b): a town's middle and houses, and a ruin. */
import { latLonToDirection } from '@nickelm/wanderglobe/core';
import { describe, expect, it } from 'vitest';
import { roomFor } from '../src/app/interface/compass';
import type { MarkView } from '../src/app/interface/view';
import { Landmarks, SIGHTS } from '../src/app/world/landmarks';
import type { RuinNear, TownNear } from '../src/app/world/landmarks';

const RADIUS = 500_000;
const off = (east: number, north: number) => latLonToDirection(north / RADIUS, east / RADIUS);
const house = (
  type: string,
  x: number,
  y: number,
  name: string | null = null,
  state = 'sound',
) => ({
  type,
  x,
  y,
  name,
  state,
});
const town = (houses: readonly object[], areas: readonly object[] = []): TownNear => ({
  center: off(0, 0),
  reach: 300,
  plan: { name: 'Skarholm', grown: { grown: { houses, walk: { areas } } } } as never,
});
const at = (towns: readonly TownNear[], ruins: readonly RuinNear[] = []) =>
  new Landmarks(
    RADIUS,
    () => towns,
    () => ruins,
  );

describe('what stands near', () => {
  it('has a town’s middle, and the nearest house of each kind one looks for', () => {
    const marks = at([
      town([
        house('inn', 200, 0, 'The Far Inn'),
        house('inn', 0, 60, 'The Silver Stag'),
        house('guildhall', -90, 0),
        house('cottage', 5, 5),
      ]),
    ]);
    const seen = marks.near(off(0, 20));
    expect(seen.map((s) => [s.kind, s.name])).toEqual([
      ['center', 'The middle of Skarholm'],
      ['inn', 'The Silver Stag'],
      ['guild', 'Guild hall'],
    ]);
    expect(seen[1].away).toBeCloseTo(40, 1);
    expect(seen[1].bearing).toBeCloseTo(0, 5);
    expect(marks.near(off(0, 0)).find((s) => s.kind === 'guild')!.bearing).toBeCloseTo(
      -Math.PI / 2,
      4,
    );
  });

  it('takes the square for the middle where there is one', () => {
    const square = { kind: 'square', outline: [30, 30, 50, 30, 50, 50, 30, 50], z: 0 };
    const [center] = at([town([], [square])]).near(off(40, 0));
    expect(center.away).toBeCloseTo(40, 1);
    expect(center.bearing).toBeCloseTo(0, 4);
  });

  it('waits for a town’s plan, and passes by a house that is burnt', () => {
    expect(at([{ center: off(0, 0), reach: 300, plan: null }]).near(off(0, 0))).toEqual([]);
    const burnt = at([town([house('inn', 0, 20, null, 'burnt')])]).near(off(0, 50));
    expect(burnt.map((s) => s.kind)).toEqual(['center']);
  });

  it('needs no way to where one stands', () => {
    expect(at([town([])]).near(off(0, 5))).toEqual([]);
  });

  it('has the nearest ruin within reach', () => {
    const ruins = [
      { name: 'the Ruins of Darecrof', at: off(0, 300) },
      { name: 'the Ruins of Elsewhere', at: off(0, SIGHTS.ruin + 50) },
    ];
    expect(
      at([], ruins)
        .near(off(0, 0))
        .map((s) => s.name),
    ).toEqual(['the Ruins of Darecrof']);
  });
});

describe('the words under the marks', () => {
  const mark = (tag: string, bearing: number, away: number): MarkView => ({
    kind: 'inn',
    tag,
    bearing,
    away,
  });
  it('are the nearer one’s where two would meet', () => {
    const near = mark('Inn', 0, 40);
    const far = mark('Guild hall', 0.1, 90);
    const aside = mark('Temple', 1, 95);
    expect(roomFor([far, near, aside])).toEqual(new Set([near, aside]));
  });
});
