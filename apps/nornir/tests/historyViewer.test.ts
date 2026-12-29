import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CubeGrid } from '@nickelm/wanderglobe/core';
import { climateWords, groundWords, landscapesOf } from '../src/app/history/climate';
import type { Box, LabelRequest } from '../src/app/history/labels';
import { overlaps, placeLabels, splitName } from '../src/app/history/labels';
import { buildMesh } from '../src/app/history/mesh';
import { editWords, effectWords, eventWord, Model, traceAge } from '../src/app/history/model';
import { contrast, factionFill, mix, realmFill, themeOf, toLab } from '../src/app/history/palette';
import type { Dir } from '../src/app/history/projection';
import { bestCenter, dirOf, latLonOf, Projection } from '../src/app/history/projection';
import { lanes, TimeScale } from '../src/app/history/scale';
import type {
  Effect,
  EntityRef,
  HistoryEvent,
  HistoryRecord,
  ProposedEdit,
  Trace,
} from '../src/history/record/types';
import { decodeSnapshot } from '../src/history/snapshot/format';
import type { HistorySnapshot } from '../src/history/snapshot/format';
import { BIOMES } from '../src/history/snapshot/tables';

const angle = (a: Dir, b: Dir): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Directions spread over the sphere. */
const spread = (count: number): Dir[] =>
  Array.from({ length: count }, (_, k) => {
    const y = 1 - (2 * (k + 0.5)) / count;
    const s = Math.sqrt(1 - y * y);
    return [s * Math.cos(k * 2.399963), y, s * Math.sin(k * 2.399963)];
  });

describe('the projection', () => {
  const view = new Projection(35, -110, 400, 1056, 640);

  it('takes a direction to a pixel and back', () => {
    const px: [number, number] = [0, 0];
    const back: Dir = [0, 0, 0];
    let seen = 0;
    for (const d of spread(500)) {
      if (!view.project(d[0], d[1], d[2], px)) continue;
      if (angle(d, view.c) > 1.99) continue;
      expect(view.invert(px[0], px[1], back)).toBe(true);
      expect(angle(d, back)).toBeLessThan(1e-6);
      seen++;
    }
    expect(seen).toBeGreaterThan(450);
  });

  it('puts its center in the middle, with north up and east to the right', () => {
    const px: [number, number] = [0, 0];
    view.project(...view.c, px);
    expect(px[0]).toBeCloseTo(528);
    expect(px[1]).toBeCloseTo(320);
    view.project(...dirOf(40, -110), px);
    expect(px[0]).toBeCloseTo(528);
    expect(px[1]).toBeLessThan(320);
    view.project(...dirOf(35, -105), px);
    expect(px[0]).toBeGreaterThan(528);
  });

  it('keeps areas: a patch covers as many pixels wherever it lies', () => {
    const area = (lat: number, lon: number): number => {
      const step = 0.2;
      const corners = [
        [lat - step, lon],
        [lat, lon + step / Math.cos((lat * Math.PI) / 180)],
        [lat + step, lon],
        [lat, lon - step / Math.cos((lat * Math.PI) / 180)],
      ].map(([a, b]) => {
        const p: [number, number] = [0, 0];
        view.project(...dirOf(a, b), p);
        return p;
      });
      return Math.abs(
        corners.reduce((sum, [x, y], i) => {
          const [u, v] = corners[(i + 1) % 4];
          return sum + (x * v - u * y) / 2;
        }, 0),
      );
    };
    const middle = area(35, -110);
    for (const [lat, lon] of [
      [0, -60],
      [-30, -110],
      [60, 60],
    ])
      expect(area(lat, lon) / middle).toBeCloseTo(1, 2);
  });

  it('turns until a place lies under the pointer', () => {
    const place = dirOf(10, -80);
    const px: [number, number] = [0, 0];
    const turned = view.holding(place, 300, 200, 700);
    expect(turned.scale).toBe(700);
    turned.project(...place, px);
    expect(px[0]).toBeCloseTo(300, 0);
    expect(px[1]).toBeCloseTo(200, 0);
  });

  it('is nothing outside the globe', () => {
    expect(new Projection(0, 0, 100, 1000, 600).invert(5, 5, [0, 0, 0])).toBe(false);
  });

  it('centers on where the land lies', () => {
    const land = spread(4000).filter((d) => angle(d, dirOf(20, 50)) < 0.6);
    const [lat, lon] = latLonOf(
      bestCenter(
        land.flat(),
        land.map(() => 1),
      ),
    );
    expect(Math.abs(lat - 20)).toBeLessThan(8);
    expect(Math.abs(lon - 50)).toBeLessThan(8);
  });
});

describe('labels', () => {
  const bounds: Box = { x: 0, y: 0, w: 800, h: 500 };
  const request = (item: number, x: number, y: number, rank: number): LabelRequest<number> => ({
    item,
    rank,
    places: [0, 1, 2, 3].map((k) => ({
      x: x + [6, -76, -35, -35][k],
      y: y + [-7, -7, -20, 6][k],
      w: 70,
      h: 14,
    })),
  });

  it('never lay one name over another, a taken place or the edge', () => {
    const wanted = Array.from({ length: 400 }, (_, i) =>
      request(i, (i * 137.5) % 800, (i * 61.8) % 500, (i * 7919) % 100),
    );
    const taken: Box[] = [{ x: 300, y: 200, w: 180, h: 90 }];
    const placed = placeLabels(wanted, taken, bounds);
    expect(placed.length).toBeGreaterThan(60);
    const boxes = [...taken, ...placed.map((p) => p.box)];
    for (let i = 0; i < boxes.length; i++)
      for (let j = 0; j < i; j++) expect(overlaps(boxes[i], boxes[j])).toBe(false);
    for (const { box } of placed) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.w).toBeLessThanOrEqual(800);
      expect(box.y + box.h).toBeLessThanOrEqual(500);
    }
  });

  it('gives the place to the higher rank, and the other the next place that is free', () => {
    const placed = placeLabels([request(1, 400, 300, 1), request(2, 402, 300, 9)], [], bounds);
    expect(placed.map((p) => p.item)).toEqual([2, 1]);
    expect(placed[0].place).toBe(0);
    expect(placed[1].place).toBeGreaterThan(0);
  });

  it('find the word that tells a name from others', () => {
    expect(splitName('The Kingdom of Hreska')).toEqual({
      before: 'Kingdom of',
      core: 'Hreska',
      after: '',
    });
    expect(splitName('The Bava Pomu Empire')).toEqual({
      before: '',
      core: 'Bava Pomu',
      after: 'Empire',
    });
    expect(splitName('Kiesare')).toEqual({ before: '', core: 'Kiesare', after: '' });
  });
});

describe('the time scale', () => {
  const scale = new TimeScale(0, 3000, 100, 1300);

  it('takes a year to a pixel and back', () => {
    for (let y = 0; y <= 3000; y += 7) expect(scale.year(scale.x(y))).toBe(y);
    expect(scale.year(-50)).toBe(0);
    expect(scale.year(5000)).toBe(3000);
  });

  it('has round ticks that leave room for their numbers', () => {
    for (const s of [scale, scale.zoomed(4, 1200, 0, 3000), scale.zoomed(200, 1200, 0, 3000)]) {
      const ticks = s.ticks(60);
      expect(ticks.length).toBeGreaterThan(2);
      for (let i = 1; i < ticks.length; i++)
        expect(s.x(ticks[i]) - s.x(ticks[i - 1])).toBeGreaterThanOrEqual(60);
    }
  });

  it('zooms about a year, and stays within history', () => {
    const near = scale.zoomed(4, 1200, 0, 3000);
    expect(near.to - near.from).toBeCloseTo(750);
    expect(near.x(1200)).toBeCloseTo(scale.x(1200));
    const start = scale.zoomed(4, 10, 0, 3000);
    expect(start.from).toBeGreaterThanOrEqual(0);
    const back = near.zoomed(1 / 100, 1200, 0, 3000);
    expect([back.from, back.to]).toEqual([0, 3000]);
    const moved = near.showing(2900, 0, 3000);
    expect(moved.from).toBeLessThanOrEqual(2900);
    expect(moved.to).toBeLessThanOrEqual(3000);
  });

  it('lays wars that overlap in lanes of their own', () => {
    const spans = Array.from({ length: 200 }, (_, i) => ({
      start: i * 3,
      end: i * 3 + ((i * 31) % 17),
    }));
    const lane = lanes(spans, 1, 5);
    expect(Math.max(...lane)).toBeLessThan(5);
    for (let i = 0; i < spans.length; i++)
      for (let j = 0; j < i; j++)
        if (lane[i] >= 0 && lane[i] === lane[j])
          expect(spans[j].end + 1).toBeLessThanOrEqual(spans[i].start);
  });
});

describe('the borders', () => {
  it('lie between two regions each, and close round every region', () => {
    const grid = new CubeGrid(16);
    const region = Int16Array.from({ length: grid.cellCount }, (_, i) => {
      const c = grid.centers;
      if (c[3 * i + 1] < 0) return -1;
      return c[3 * i] < 0 ? 0 : c[3 * i + 2] < 0 ? 1 : 2;
    });
    const mesh = buildMesh(grid, region);
    // Each region's arcs, laid head to tail, leave and enter every meeting as often.
    for (const r of [0, 1, 2]) {
      const ends = new Map<string, number>();
      const at = (p: number, by: number): void => {
        const key = [0, 1, 2].map((k) => mesh.points[3 * p + k].toFixed(4)).join();
        ends.set(key, (ends.get(key) ?? 0) + by);
      };
      let arcs = 0;
      for (let k = 0; k < mesh.left.length; k++) {
        expect(mesh.left[k]).not.toBe(mesh.right[k]);
        const way = mesh.left[k] === r ? 1 : mesh.right[k] === r ? -1 : 0;
        if (way === 0) continue;
        arcs++;
        at(mesh.offsets[k], way);
        at(mesh.offsets[k + 1] - 1, -way);
      }
      expect(arcs).toBeGreaterThan(0);
      expect([...ends.values()].every((v) => v === 0)).toBe(true);
    }
  });
});

describe('the colors', () => {
  it('keep text legible on the page and on every fill', () => {
    for (const dark of [false, true]) {
      const t = themeOf(dark);
      for (const c of [t.ink, t.soft, t.accent, t.war, t.shard])
        expect(contrast(c, t.surface)).toBeGreaterThanOrEqual(4.5);
      // A name lies on its halo, which lets a little of the fill through (mapView.ts).
      for (let i = 0; i < 24; i++)
        expect(contrast(t.ink, mix(realmFill(i, dark), t.halo, 0.72))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('tell the factions apart', () => {
    // Three realms, and three neutral sides at most.
    for (const dark of [false, true])
      for (let i = 0; i < 6; i++)
        for (let j = 0; j < i; j++) {
          const [a, b] = [toLab(factionFill(i, dark)), toLab(factionFill(j, dark))];
          expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])).toBeGreaterThan(0.12);
        }
  });
});

describe('what an event did, in words', () => {
  const said = (what: Effect['what'], ref: EntityRef, text?: string, amount?: number): string =>
    effectWords({ what, ref, text, amount });

  it('tells a gain from a loss', () => {
    expect(said('gained', 'realm/1', 'districts', 4)).toBe('gained 4 districts');
    expect(said('lost', 'realm/2', 'districts', 1)).toBe('lost 1 district');
    expect(said('gained', 'realm/1', 'a vassal')).toBe('gained a vassal');
    expect(said('lost', 'realm/2', 'a vassal')).toBe('lost a vassal');
    expect(said('lost', 'person/3', 'the throne')).toBe('lost the throne');
    expect(said('lost', 'region/3', 'people', 1234)).toBe('lost about 1,230 people');
    expect(said('lost', 'realm/3', '30% of its harvests', 0.3)).toBe('lost 30% of its harvests');
  });

  it('says what became of realms, towns and shards', () => {
    expect(said('changed', 'realm/1', 'empire')).toBe('became an empire');
    expect(said('founded', 'realm/1', undefined, 3)).toBe('was founded, with 3 districts');
    expect(said('ended', 'realm/1', undefined, 43)).toBe('came to an end, with 43 districts left');
    expect(said('founded', 'settlement/1', 'again')).toBe('was founded again');
    expect(said('changed', 'settlement/1', undefined, 729)).toBe('had about 730 people now');
    expect(said('gained', 'settlement/1', 'became the capital')).toBe('became the capital');
    // With or without its strength.
    expect(said('changed', 'shard/1', 'stirred', 2.1)).toBe('stirred');
    expect(said('changed', 'shard/1', 'stirred')).toBe('stirred');
  });

  it('calls it a union only where two realms joined, and counts a ruin from when it was left', () => {
    const joins = (role: string): string =>
      eventWord({
        kind: 'realm-joins',
        who: [{ role, ref: 'realm/1' }],
      } as unknown as HistoryEvent);
    expect(joins('realm')).toBe('new land');
    expect(joins('joined')).toBe('union');
    expect(traceAge({ made: 555, left: 810, age: 2190 } as Trace)).toBe('left 2,190 years ago');
    expect(traceAge({ made: 801, left: 801, age: 2199 } as Trace)).toBe('2,199 years old');
    expect(traceAge({ made: 2000, left: -1, age: 1000 } as Trace)).toBe('1,000 years old');
  });
});

describe('what a trace asks of the ground, in words', () => {
  const record = { caves: [{ cave: 229 }] } as unknown as HistoryRecord;
  const words = (edit: ProposedEdit): string => editWords(record, edit);

  it('names floors, gates, holders and caves, and gives lengths in meters only to lengths', () => {
    expect(
      words({
        call: 'addUnderground',
        form: 'hall',
        depth: 66,
        radius: 40,
        levels: 6,
        cave: 229,
        floors: [{ level: 6, state: 'drowned' }],
        gates: [
          { kind: 'gate', state: 'broken' },
          { kind: 'second mouth', state: 'open', cave: 3 },
          { kind: 'deep road', state: 'sealed', to: 12 },
        ],
        holder: { being: 'lindorm', name: 'a lindorm', levels: [1, 5] },
        fell: 'greed',
      }),
    ).toBe(
      'hall, depth 66 m, radius 40 m, 6 levels, opening into {cave/229}, the 6th level under water, ' +
        'the gate broken, a second mouth through a cave open, a deep road to {settlement/12} sealed, ' +
        'a lindorm on the 1st to the 5th level, fallen by its own riches',
    );
    expect(words({ call: 'addRoad', class: 'road', ends: [3, 4], legs: [[]], kept: [], width: 5, state: 'standing' })).toMatch(/^road, from \{settlement\/3\} to \{settlement\/4\}/); // prettier-ignore
  });

  it('never prints an object', () => {
    const wall: ProposedEdit = { call: 'addWall', line: [1, 0, 0, 0, 1, 0], out: [0, 0, 1], length: 9000, height: 6, ditch: 3, built: 0.5, state: 'broken' }; // prettier-ignore
    expect(words(wall)).toBe('line of 2 points, facing outward, length 9,000 m, height 6 m, ditch 3 m, built 50%, broken'); // prettier-ignore
  });
});

describe('the climate of a district, in words', () => {
  const file = join(import.meta.dirname, '../assets/history/snapshot-1983.json');
  const snapshot = decodeSnapshot(readFileSync(file, 'utf8'));
  const { regions } = snapshot;

  it('says of a dry district with one wet mountainside where the rain falls', () => {
    // The district of Urmunk, a fog desert with 5,353 mm on average.
    const urmunk = landscapesOf(snapshot, 1521);
    expect(groundWords(urmunk)).toMatch(/^of fog desert \(\d+%\), cloud forest/);
    expect(climateWords(regions.temperature[1521], regions.rain[1521], urmunk)).toBe(
      '18 °C and 5,353 mm of rain on average, most of it on the cloud forest and tropical seasonal forest and little on the fog desert',
    );
  });

  it('never gives a desert the rain of a forest without a word about it', () => {
    let told = 0;
    for (let r = 0; r < regions.count; r++) {
      const list = landscapesOf(snapshot, r);
      expect(list[0].biome).toBe(BIOMES[regions.biome[r]]);
      expect(list.reduce((sum, x) => sum + x.share, 0)).toBeCloseTo(1);
      if (!/desert/.test(list[0].biome) || regions.rain[r] < 1200) continue;
      expect(climateWords(regions.temperature[r], regions.rain[r], list)).toMatch(/little on the/);
      told++;
    }
    expect(told).toBeGreaterThan(5);
  });

  it('is plain where there is one landscape', () => {
    const one = [{ biome: 'tundra', share: 1 }] as const;
    expect(groundWords(one)).toBe('of tundra');
    expect(climateWords(-9.6, 310, one)).toBe('−10 °C and 310 mm of rain');
  });
});

describe('the model', () => {
  // Nine districts in a row along the equator, the first of them an islet far from the rest.
  const lons = [-90, 10, 14, 18, 22, 26, 30, 34, 38];
  const regions = lons.length;
  const none = { year: new Int16Array(), region: new Int16Array(), value: new Int16Array() };
  const nobody = { ...none, event: new Int32Array() };
  // Realm 0 has them all; in war 0 realm 1 takes 2, 3 and 4, and realm 0 takes 3 back.
  const changes = [
    ...lons.map((_, r) => [0, r, 0, 0]),
    [10, 2, 1, 1],
    [11, 3, 1, 2],
    [11, 4, 1, 2],
    [12, 3, 0, 3],
    [40, 5, 1, 4],
  ];
  const column = (k: number): number[] => changes.map((c) => c[k]);
  const event = (id: number, kind: string, war?: number): object => ({
    id,
    year: id === 0 ? 0 : 9 + id,
    kind,
    region: 2,
    who: [],
    because: [],
    effects: [],
    led: [],
    weight: 0,
    war,
    text: '',
  });
  const empty = { faiths: [], shards: [], cultures: [], settlements: [], deeds: [], features: [] };
  const record = {
    ...empty,
    startYear: 0,
    endYear: 100,
    names: [],
    treaties: [],
    works: [],
    halls: [],
    deepRoads: [],
    tenancies: [],
    ages: [],
    traces: [],
    persons: [],
    dynasties: [],
    events: [
      event(0, 'realm-founded'),
      event(1, 'conquest', 0),
      event(2, 'battle', 0),
      event(3, 'siege', 0),
      event(4, 'realm-joins'),
    ],
    realms: [0, 1].map((id) => ({ id, born: 0, died: -1, overlords: [], capitals: [] })),
    wars: [{ id: 0, start: 10, end: 12, attackers: [1], defenders: [0], goal: 2, events: [1, 2] }],
    factions: [{ id: 0, regions: [0, 1, 2, 3, 4, 5, 6], realms: [], capital: -1 }],
    tribes: [{ id: 0, regions: [7, 8], home: 7 }],
    regions: {
      owner: {
        year: Int16Array.from(column(0)),
        region: Int16Array.from(column(1)),
        value: Int16Array.from(column(2)),
        event: Int32Array.from(column(3)),
      },
      culture: nobody,
      faith: nobody,
      below: { owner: nobody, culture: nobody, faith: nobody },
      sampleYears: Int16Array.from([0]),
      people: new Uint32Array(regions),
      corruption: new Uint8Array(regions),
      capacity: new Float32Array(regions),
    },
  } as unknown as HistoryRecord;
  const snapshot = {
    regions: {
      count: regions,
      area: new Float32Array(regions).fill(1),
      dir: Float32Array.from(lons.flatMap((lon) => dirOf(0, lon))),
    },
    edges: { a: [], b: [], count: 0 },
    features: [],
  } as unknown as HistorySnapshot;
  const model = new Model(snapshot, record);

  it('counts the land each side took in a war, in fights of every kind', () => {
    expect(model.landTaken(0)).toEqual([
      { realm: 1, regions: 3 },
      { realm: 0, regions: 1 },
    ]);
  });

  it('shows a faction in the middle of its land, not on its first islet', () => {
    expect(angle([...model.placeOf('faction/0', 100)!] as Dir, dirOf(0, 18))).toBeLessThan(0.2);
  });

  it('knows whose home a district is', () => {
    expect([...model.tribeOf]).toEqual([-1, -1, -1, -1, -1, -1, -1, 0, 0]);
  });
});
