/** The groups of the land coming to life round the hero, and the ground they stand on (WP-3.22). */
import { describe, expect, it } from 'vitest';
import { MAX_TILE_LEVEL, Vec3d } from '@nickelm/wanderglobe/core';
import { campOn, Wake, WAKE } from '../src/game/director';
import type { CampGround, Haunt, Unmade, WakeHost } from '../src/game/director';

const R = 500_000;
/** East of the place 0°, 0° by `m` meters. */
const at = (m: number): [number, number, number] => {
  const d = new Vec3d(m / R, 0, 1).normalize();
  return [d.x, d.y, d.z];
};
const haunt = (id: string, m: number, more: Partial<Haunt> = {}): Haunt => ({
  id,
  dir: at(m),
  by: 'den',
  kind: 'varg',
  count: 2,
  level: 3,
  hard: false,
  ...more,
});

interface Group {
  id: string;
  living: number;
  fighting: boolean;
}
function land(haunts: Haunt[], answer: (h: Haunt) => Unmade | null = () => null) {
  const groups = new Map<string, Group>();
  const moved = new Map<string, Haunt['dir']>();
  let asked = 0;
  const host: WakeHost<Group> = {
    spawn: (h) => {
      asked++;
      const no = answer(h);
      if (no) return no;
      const g = { id: h.id, living: h.count, fighting: false };
      groups.set(h.id, g);
      return g;
    },
    dismiss: (g) => void groups.delete(g.id),
    move: (g, dir) => void moved.set(g.id, dir),
    living: (g) => g.living,
    fighting: (g) => g.fighting,
  };
  const near = (x: number, y: number, z: number, reach: number) =>
    haunts.filter((h) => new Vec3d(...h.dir).distanceTo(new Vec3d(x, y, z)) * R <= reach);
  const wake = new Wake({ near }, host, R);
  let time = 0;
  /** Stays at `m` for some seconds. */
  const stay = (m: number, seconds: number) => {
    for (const end = time + seconds; time < end; time += 0.25) wake.step(time, ...at(m));
  };
  return { groups, moved, wake, stay, asked: () => asked };
}

describe('waking and putting away', () => {
  it('wakes the near ones, the nearest first, one at a time', () => {
    const { groups, stay } = land([haunt('a', 200), haunt('b', 100), haunt('c', 900)]);
    stay(0, 0.25);
    expect([...groups.keys()]).toEqual(['b']);
    stay(0, 2);
    expect([...groups.keys()]).toEqual(['b', 'a']);
  });

  it('puts away who is left behind, but nobody who fights', () => {
    const { groups, stay } = land([haunt('a', 100), haunt('b', 150)]);
    stay(0, 2);
    groups.get('a')!.fighting = true;
    stay(1_000, 2);
    expect([...groups.keys()]).toEqual(['a']);
    groups.get('a')!.fighting = false;
    stay(1_000, 1);
    expect(groups.size).toBe(0);
  });

  it('leaves a beaten place empty for a while, and fills it only out of sight', () => {
    const { groups, stay } = land([haunt('a', 100)]);
    stay(0, 1);
    groups.get('a')!.living = 0;
    stay(0, 1);
    groups.delete('a');
    stay(0, WAKE.again + 60);
    expect(groups.size).toBe(0);
    stay(-150, 2);
    expect([...groups.keys()]).toEqual(['a']);
  });

  it('comes back to ground that was not there yet, and gives up where nobody can stand', () => {
    let ready = false;
    const { groups, stay, asked } = land([haunt('a', 100), haunt('b', 120)], (h) =>
      h.id === 'b' ? 'never' : ready ? null : 'wait',
    );
    stay(0, 1);
    expect(groups.size).toBe(0);
    ready = true;
    stay(0, WAKE.wait + 2);
    expect([...groups.keys()]).toEqual(['a']);
    const so = asked();
    stay(0, 30);
    expect(asked()).toBe(so);
  });

  it('never has more alive than the frame can carry', () => {
    const many = Array.from({ length: WAKE.most }, (_, i) => haunt(`h${i}`, 5 * i));
    const { groups, stay } = land(many);
    stay(0, 20);
    const alive = [...groups.values()].reduce((n, g) => n + g.living, 0);
    expect(alive).toBeLessThanOrEqual(WAKE.most);
    expect(alive).toBeGreaterThan(WAKE.most - 3);
  });
});

describe('the ground of a camp', () => {
  const far = { outside: () => 1_000 };
  /** Ground that is wet west of `shore` (m east of the middle) and has a road along `road`. */
  const ground = (shore: number, road = Infinity, level = MAX_TILE_LEVEL): CampGround => {
    const east = (d: Readonly<Vec3d>) => d.x * R;
    return {
      request: () => undefined,
      surface: (d: Readonly<Vec3d>) =>
        ({
          water: east(d) < shore ? 'lake' : null,
          road: Math.abs(east(d) - road) < 4 ? 'track' : null,
          level,
        }) as never,
      slope: () => ({ slope: 0.1 }) as never,
      walkable: () => ({ ok: true }) as never,
    };
  };

  it('takes the place itself where it will do, and a dry one beside it where not', () => {
    const here = haunt('a', 0);
    expect((campOn(ground(-10), far, here, R) as Vec3d).x * R).toBeCloseTo(0);
    expect((campOn(ground(10), far, here, R) as Vec3d).x * R).toBeGreaterThanOrEqual(10);
    expect(Math.abs((campOn(ground(-500, 0), far, here, R) as Vec3d).x * R)).toBeGreaterThan(4);
  });

  it('waits for the ground, and gives up in a lake or among houses', () => {
    const here = haunt('a', 0);
    expect(campOn(ground(-10, Infinity, 5), far, here, R)).toBe('wait');
    expect(campOn(ground(1_000), far, here, R)).toBe('never');
    expect(campOn(ground(-10), { outside: () => 20 }, here, R)).toBe('never');
  });
});

describe('when the land is full', () => {
  it('keeps the nearest: who is far gives its place, but nobody who fights', () => {
    const crowd = Array.from({ length: WAKE.most / 2 }, (_, k) => haunt(`f${k}`, 200 + k));
    const { groups, stay } = land([...crowd, haunt('a', 420), haunt('b', 425)]);
    stay(0, 30);
    expect(groups.size).toBe(WAKE.most / 2);
    groups.get('f0')!.fighting = true;
    // From here the two on the other side are near, and the crowd is far but not yet left behind.
    stay(460, 3);
    expect(groups.has('a') && groups.has('b')).toBe(true);
    expect(groups.size).toBe(WAKE.most / 2);
    expect(groups.has('f0')).toBe(true);
  });
});
