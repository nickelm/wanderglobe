/** The interface in the world (P-084, WP-2.275): names of places, what is ahead, the class last played. */
import type { WorldGraph } from '@nickelm/wanderglobe/contract';
import { CubeGrid, latLonToDirection, Vec3d } from '@nickelm/wanderglobe/core';
import { describe, expect, it } from 'vitest';
import { DEFAULT_BINDINGS, withInterface } from '../src/app/input/actions';
import { stillOf } from '../src/app/input/inputManager';
import type { Intent } from '../src/app/input/inputManager';
import { aheadOf } from '../src/app/interface/compass';
import type { MarkView } from '../src/app/interface/view';
import { classOf } from '../src/app/proving/classRow';
import { ClassStore } from '../src/app/proving/classStore';
import { drawnAll } from '../src/app/world/roundMapView';
import { bearingOf, PlaceNames, ROUND, titled } from '../src/app/world/placeNames';

const RADIUS = 500_000;
const RESOLUTION = 8;
/** A direction so many meters east and north of latitude 0, longitude 0. */
const off = (east: number, north: number) => latLonToDirection(north / RADIUS, east / RADIUS);
const HERE = off(0, 0);

/** Three settlements by the origin, and a moor inside a range on one land with a sea. */
function world(): WorldGraph {
  const spots = [off(0, 0), off(2000, 0), off(0, -3000), off(300, 300)];
  const cells = new CubeGrid(RESOLUTION);
  const count = 6 * RESOLUTION * RESOLUTION;
  const layer = (at: number) => {
    const out = new Int32Array(count).fill(-1);
    out[cells.cellOfDirection(HERE)] = at;
    return out;
  };
  return {
    resolution: RESOLUTION,
    radius: RADIUS,
    settlements: {
      points: Float64Array.from(spots.flatMap((d) => [d.x, d.y, d.z])),
      population: Float32Array.of(12_000, 1500, 400, 20),
      names: ['Skarholm', 'Ulvby', 'Fjordstad', 'Lilleby'],
    },
    urban: { area: Float32Array.of(Math.PI * 500 ** 2, Math.PI * 200 ** 2, 0, 0) },
    features: {
      names: ['the Ashen Range', 'the Gray Moor', 'Norrland', 'the Cold Sea'],
      size: Float32Array.of(9000, 800, 90_000, 70_000),
      layers: { relief: layer(0), cover: layer(1), land: layer(2), water: layer(3) },
    },
  } as unknown as WorldGraph;
}

describe('the name of the place', () => {
  const names = new PlaceNames(world());

  it('is the settlement’s within its fields, and the smallest feature’s outside', () => {
    expect(names.at(off(500, -400)).name).toBe('Skarholm');
    expect(names.at(off(1900, 0)).name).toBe('Ulvby');
    expect(names.at(off(1200, 0)).name).toBe('The Gray Moor');
  });

  it('is the nearest settlement’s where two reach', () => {
    expect(names.at(off(290, 290)).name).toBe('Lilleby');
  });

  it('is the water’s for one who swims', () => {
    expect(names.at(off(1200, 0), true).name).toBe('The Cold Sea');
  });

  it('is nothing where nothing has a name', () => {
    expect(names.at(latLonToDirection(-1, 2))).toEqual({ name: '', round: [] });
  });

  it('tells the settlements round it, nearest first, without the one it is in', () => {
    const { round } = names.at(HERE);
    expect(round.map((n) => n.name)).toEqual(['Ulvby', 'Fjordstad']);
    expect(round[0].away).toBeCloseTo(2000, 0);
    expect(round[0].bearing).toBeCloseTo(Math.PI / 2, 5);
    expect(Math.abs(round[1].bearing)).toBeCloseTo(Math.PI, 5);
  });

  it('leaves out the far ones', () => {
    expect(names.at(off(-ROUND.away - 500, 0)).round).toEqual([]);
  });

  it('begins with a capital', () => {
    expect(titled('the Ashen Hills')).toBe('The Ashen Hills');
    expect(titled('')).toBe('');
  });

  it('has no way at a pole', () => {
    expect(bearingOf(new Vec3d(0, 1, 0), HERE)).toBe(0);
  });
});

describe('what is ahead', () => {
  const mark = (bearing: number, label?: string): MarkView => ({
    kind: 'place',
    bearing,
    away: 1,
    label,
  });
  it('is the mark nearest the middle, if it is near and has words', () => {
    const marks = [mark(0.1, 'far off'), mark(-0.04, 'near'), mark(0)];
    expect(aheadOf(0, marks)).toBe('near');
    expect(aheadOf(1, marks)).toBe('');
  });
  it('goes round north', () => {
    expect(aheadOf(2 * Math.PI - 0.02, [mark(0.02, 'north')])).toBe('north');
  });
});

describe('the round map’s picture', () => {
  it('counts once its middle and its corners are drawn', () => {
    const px = new Uint8Array(4 * 16 * 16).fill(255);
    expect(drawnAll(px, 16)).toBe(true);
    px[4 * (8 * 16 + 8) + 3] = 0;
    expect(drawnAll(px, 16)).toBe(false);
    expect(drawnAll(new Uint8Array(4 * 16 * 16), 16)).toBe(false);
  });
});

describe('the class last played', () => {
  const memory = () => {
    const map = new Map<string, string>();
    return {
      map,
      storage: {
        getItem: (k: string) => map.get(k) ?? null,
        setItem: (k: string, v: string) => void map.set(k, v),
      } as unknown as Storage,
    };
  };

  it('is kept, and an address goes before it', () => {
    const { storage } = memory();
    const store = new ClassStore(() => storage);
    expect(store.read()).toBeNull();
    store.write({ class: 'priest', level: 30, trains: 'healing' });
    const kept = store.read();
    expect(kept).toEqual({ class: 'priest', level: 30, trains: 'healing' });
    expect(classOf(new URLSearchParams(), kept)).toEqual(kept);
    expect(classOf(new URLSearchParams('class=warrior'), kept).class).toBe('tank');
  });

  it('is nobody where what was kept makes no sense', () => {
    const { map, storage } = memory();
    const store = new ClassStore(() => storage);
    for (const text of ['{', '7', '{"class":"dragon","level":5}', '{"class":"tank","level":"x"}']) {
      map.set('nornir.class', text);
      expect(store.read()).toBeNull();
    }
    map.set('nornir.class', '{"class":"tank","level":900,"trains":"baking"}');
    expect(store.read()).toEqual({ class: 'tank', level: 50, trains: undefined });
  });

  it('is nobody where the browser keeps nothing', () => {
    const store = new ClassStore(() => null);
    store.write({ class: 'tank', level: 5 });
    expect(store.read()).toBeNull();
  });
});

describe('the keys in the world', () => {
  it('give the list of places a key that no tab has', () => {
    expect(withInterface(DEFAULT_BINDINGS).places).toEqual([{ key: 'KeyO', with: 'alt' }]);
  });
  it('move nothing while the main window is read', () => {
    const still = stillOf({
      forward: 1,
      turn: 1,
      zoom: 2,
      run: true,
      pressed: new Set(['jump']),
    } as unknown as Intent);
    expect(still).toMatchObject({ forward: 0, turn: 0, zoom: 0, run: true });
    expect(still.pressed.size).toBe(0);
  });
});
