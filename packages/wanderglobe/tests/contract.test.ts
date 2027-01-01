/**
 * The frozen data contract with phase 3 (P-046, D-601, WP-2.110d). What the
 * historian and the director read is pinned here for seeds 1983, 4 and 7:
 * the coarse fields of `WorldGraphInput` (height, biome, discharge, lake
 * depth, receivers, uplift), the `WorldGraph`, and the one height function
 * (`HeightService`, with `LayeredGround` for execution) sampled on a fixed
 * set of 10,000 directions.
 *
 * The file imports only `@nickelm/wanderglobe/contract`, the package's contract entry
 * (D-680), so it pins the boundary itself; the rest of the exports map it lists by
 * name through the type checker (`tests/surface/`, WP-2.136) without importing it. The types freeze through the named
 * fields below: the fixtures read through `FrozenInput` and `FrozenGraph`, so
 * renaming or removing a field, in the interfaces of `src/world/graph/graph.ts`,
 * `input.ts` or the height function's exports, fails this file's compilation;
 * the surface freezes through the list of the entry's export names. The values freeze
 * through the digests at `PINNED_VERSION`: they move only by a commit that
 * names Niklas's approval of the contract change (P-046, D-601), and a change
 * that moves the world layer also bumps `GENERATOR_VERSION` (CLAUDE.md,
 * Working Rules). A mismatch prints the digest actually computed, which
 * helps write that commit; it does not make the change anyone's to make
 * silently.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as contract from '@nickelm/wanderglobe/contract';
import {
  COARSE_RESOLUTION,
  DEFAULT_PLANET_PARAMS,
  GENERATOR_VERSION,
  GroundLayers,
  HeightService,
  LayeredGround,
  NO_INTERIORS,
  NO_ZONE,
  RockKind,
  Vec3d,
  buildWorld,
  terrainEditsFor,
} from '@nickelm/wanderglobe/contract';
import type {
  BigForm,
  BigFormKind,
  BuiltWorld,
  FormCountry,
  FoundingKind,
  PastEvent,
  PastEventKind,
  SettlementPast,
  WorldForms,
  WorldGraph,
  WorldGraphInput,
  ZoneRecord,
  Zones,
} from '@nickelm/wanderglobe/contract';
import { graphFingerprint } from './helpers/syntheticWorld';
import { surfaceListing } from './surface/listing';

/** A zone as the game's director reads it (D-1550). */
interface FrozenZone {
  id: number;
  name: string;
  cells: number;
  area: number;
  diameter: number;
  anchor: [number, number, number];
  biome: number;
  province: number;
}

/** A settlement's past as the historian writes it (D-1176). */
interface FrozenPast {
  founded: number;
  presentYear: number;
  founding:
    | 'ford'
    | 'harbor'
    | 'cove'
    | 'river bank'
    | 'hilltop'
    | 'open ground'
    | 'crossroads'
    | 'mine'
    | 'shrine'
    | 'mill'
    | 'spring';
  because: string;
  builders: string;
  people: string;
  stone: RockKind;
  wealth: number;
  trades: { good: string; weight: number }[];
  state: 'thriving' | 'declining' | 'ruined';
  population: { year: number; people: number }[];
  events: {
    year: number;
    kind:
      | 'fire'
      | 'siege'
      | 'sack'
      | 'boom'
      | 'decline'
      | 'abandoned'
      | 'refounded'
      | 'plague'
      | 'flood'
      | 'monument'
      | 'seat'
      | 'road';
    weight: number;
    text: string;
  }[];
}
/** The big forms as the graph of an opened world names them (WP-2.155). */
interface FrozenForms {
  countries: {
    at: Vec3d;
    radius: number;
    domain: number;
    unit: number;
    cap: RockKind;
    soft: RockKind;
    contact: number;
    rim: number;
    bench: number;
    drama: number;
    retreat: number;
    joint: number;
  }[];
  forms: {
    kind: 'mesa' | 'butte' | 'fin';
    country: number;
    at: Vec3d;
    face: number;
    contact: number;
    top: number;
    ground: number;
    radius: number;
    extent: number;
    cap: RockKind;
    shape: BigForm['shape'];
  }[];
  water: number;
}
type Same<A, B> = [A, B] extends [B, A]
  ? [keyof A, keyof B] extends [keyof B, keyof A]
    ? true
    : false
  : false;
const PAST: SettlementPast = {
  founded: 0,
  presentYear: 600,
  founding: 'ford',
  because: 'The road crosses the river here.',
  builders: 'north',
  people: 'north',
  stone: RockKind.Granite,
  wealth: 0.5,
  trades: [{ good: 'ale', weight: 1 }],
  state: 'thriving',
  population: [{ year: 0, people: 40 }],
  events: [{ year: 200, kind: 'fire', weight: 0.4, text: 'A fire took the high street.' }],
};

/** The seeds the contract is pinned at (P-046, D-601). */
const SEEDS = [1983, 4, 7] as const;
const R = DEFAULT_PLANET_PARAMS.radius;

/**
 * The fields of the graph the contract names. The graph's digest walks
 * whatever the graph carries, and this list names what it may carry: a field
 * arriving or leaving is a contract change, and the list is renamed in the
 * approval's commit together with the digests.
 */
const GRAPH_FIELDS = [
  'resolution',
  'radius',
  'nodes',
  'settlements',
  'habitability',
  'roads',
  'tracks',
  'paths',
  'mills',
  'bridges',
  'crossings',
  'routes',
  'urban',
  'features',
  'lanes',
  'straits',
  'nodeDistance',
  'saltFlats',
  'wonders',
  'water',
] as const;

/** The frozen graph, as the fixtures read it: a rename or removal fails compilation. */
type FrozenGraph = Pick<WorldGraph, (typeof GRAPH_FIELDS)[number]>;

/**
 * The frozen input, as the fixtures read it: a rename or removal fails compilation. P-059 (D-1141)
 * left it alone. It gave `buildWorld` the option `given`, `SettlementList` the optional `given`,
 * `culture` and `style`, and the entry the types `WorldGiven`, `GivenSettlements`, `GivenCulture`,
 * `StyleName` and `PhysicalWorld`, all approved by Niklas on 2026-12-25 ("I approve your proposal.",
 * "I approve the form of the contract change."); the digests are of worlds to which nothing is
 * given, and did not move.
 */
type FrozenInput = Pick<
  WorldGraphInput,
  | 'grid'
  | 'height'
  | 'biome'
  | 'discharge'
  | 'lakeDepth'
  | 'reliefScale'
  | 'radius'
  | 'receiver'
  | 'uplift'
  | 'seed'
  | 'basinCell'
  | 'province'
  | 'lithology'
>;

/** The generator version the digests were taken at (WP-2.110d; 32 at WP-2.111, D-668, 34 at WP-2.112b, D-671, 35 at WP-2.133, 36 and 38 at WP-2.64b, the digests unchanged each time; 39 at D-1003, with the graph's below; 40 at D-1010, 41 at WP-2.167, 42 at D-1055, 43 at WP-2.124, 44 at WP-2.202, 45 at WP-2.174a, 46 at WP-2.155 and 47 at WP-2.255, the digests unchanged: the coarse graph has no `peakTrails` and no `forms`, and settlements move ashore after it). */
const PINNED_VERSION = 47;

/**
 * The pinned digests, taken 2026-12-15 at `PINNED_VERSION`. They move only
 * by a commit that names Niklas's approval (P-046, D-601). The graph's were
 * retaken 2026-12-24 with his approval of D-1003 ("Yes. Please use this and merge
 * to main with a generator version bump."): the graph gained the `water` field,
 * empty from the coarse pass, and without it gives the digests of before.
 */
const DIGESTS: Record<(typeof SEEDS)[number], { fields: string; graph: string; heights: string }> =
  {
    1983: {
      fields: 'f88d91fc1add249c99c00ec914db0a4a6f817129d1e680e1ba8bdc2aad91a07a',
      graph: '8f876c1cec2bf8747869949379b548cb5e9e688ecf4cc30b6b8f808769f23ce5',
      heights: 'fa12fd25f2f76dac5f0344f8ff97598a4cdd98829f6c4ab9b647e6b4841109aa',
    },
    4: {
      fields: 'e0052ccb87ff047546fb937eb603964ce1d037c26b081b23bbd28c3146164406',
      graph: 'e56a936d2018bfcd9f6a644c11806abe25d1ef33abf77bf6b1fe25e5ce288b4f',
      heights: 'f1f64043b39d3d48bcdd478806c1d4b7f3898530e5e897ecac26f4624510a73a',
    },
    7: {
      fields: '31278284b0c307b24b99f009cc988ac9145a436b41f2c5cbd685cf99d0a016c8',
      graph: '96f5d17a17fb44c4c7b39cc5f66757d5603c0ca2f24114d1890ae5363250abf7',
      heights: '5565ff22eb62b35defdcbb762773b62e5e30755ae5599457748c784aac8653e5',
    },
  };

/** The fixed sample set: 10,000 unit directions spread by the golden-angle spiral. */
const SAMPLES: Readonly<Vec3d>[] = (() => {
  const golden = Math.PI * (3 - Math.sqrt(5));
  const dirs: Vec3d[] = [];
  for (let i = 0; i < 10_000; i++) {
    const y = 1 - (2 * (i + 0.5)) / 10_000;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const phi = i * golden;
    dirs.push(new Vec3d(r * Math.cos(phi), y, r * Math.sin(phi)));
  }
  return dirs;
})();

/** The production coarse worlds, at the default grid and parameters: a
 * smaller grid would pin a different world than the one phase 3 reads. */
const worlds = new Map(
  SEEDS.map(
    (seed) => [seed, buildWorld({ ...DEFAULT_PLANET_PARAMS, seed })] as [number, BuiltWorld],
  ),
);

/** A typed array's raw bytes, exact (not element-coerced). */
function bytesOf(a: Float32Array | Float64Array | Int32Array | Uint8Array): Buffer {
  return Buffer.from(a.buffer, a.byteOffset, a.byteLength);
}

/** The digest of the six coarse fields, exactly as the builder read them. */
function fieldsDigest(input: FrozenInput): string {
  const h = createHash('sha256');
  const feed = (name: string, a: Float32Array | Int32Array | Uint8Array | undefined) => {
    h.update(name).update(':');
    h.update(a ? `${a.length};` : 'absent;');
    if (a) h.update(bytesOf(a));
  };
  feed('height', input.height);
  feed('biome', input.biome);
  feed('discharge', input.discharge);
  feed('lakeDepth', input.lakeDepth);
  feed('uplift', input.uplift);
  feed('receiver', input.receiver);
  return h.digest('hex');
}

/** The digest of the graph, over the canonical fingerprint (timings excluded). */
function graphDigest(g: WorldGraph): string {
  return createHash('sha256').update(graphFingerprint(g), 'utf8').digest('hex');
}

/** The one height function over a coarse world, as a caller assembles it. */
function oneHeight(w: BuiltWorld): HeightService {
  const edits = terrainEditsFor({ radius: R });
  return new HeightService(R, w.world.maps.height, w.world.info.resolution, edits);
}

/** The digest of the one height function on the fixed sample set. */
function heightsDigest(w: BuiltWorld): string {
  const service = oneHeight(w);
  const values = new Float64Array(SAMPLES.length);
  for (let i = 0; i < SAMPLES.length; i++) values[i] = service.height(SAMPLES[i]!);
  return createHash('sha256').update(bytesOf(values)).digest('hex');
}

describe('the frozen data contract with phase 3 (WP-2.110d)', () => {
  it('pins the generator version the digests were taken at', () => {
    expect(
      GENERATOR_VERSION,
      'a bump retakes the digests: update DIGESTS in the approval commit',
    ).toBe(PINNED_VERSION);
  });

  it('exports the frozen surface (D-680)', () => {
    // The names `@nickelm/wanderglobe/contract` exports at run time; its types freeze through the
    // fixtures below. An addition is a contract change as surely as a removal.
    expect(Object.keys(contract).sort()).toEqual([
      'COARSE_RESOLUTION',
      'DEFAULT_PLANET_PARAMS',
      'GENERATOR_VERSION',
      'GroundLayers',
      'HeightService',
      'LayeredGround',
      'NO_INTERIORS',
      'NO_ZONE',
      'RockKind',
      'Vec3d',
      'buildWorld',
      'lineOfSight',
      'terrainEditsFor',
    ]);
  });

  it('lists every published entry and its names (WP-2.136)', async () => {
    // The whole exports map, read by the type checker without evaluating an entry:
    // `tests/surface/entries.txt` changes in the diff whenever an entry gains or loses
    // a name. Beyond `/contract` (frozen above, D-680) a change is not a contract
    // change; the listing makes it visible, as P-049's published surface asks.
    await expect(surfaceListing()).toMatchFileSnapshot('./surface/entries.txt');
  });

  it("freezes a settlement's past (D-1176, approved by Niklas on 2026-12-26)", () => {
    // Both ways: a field that arrives, leaves or changes its type fails the type check.
    const past: FrozenPast = PAST;
    const back: SettlementPast = past;
    const kinds: Same<FoundingKind, FrozenPast['founding']> = true;
    const events: Same<PastEventKind, FrozenPast['events'][number]['kind']> = true;
    const event: Same<PastEvent, FrozenPast['events'][number]> = true;
    const whole: Same<SettlementPast, FrozenPast> = true;
    expect([kinds, events, event, whole]).toEqual([true, true, true, true]);
    expect(back.stone).toBe(RockKind.Granite);
  });

  it('freezes the big forms an opened world names', () => {
    // The shape is the tiles' own and may change; every other field is what a planner reads.
    const kinds: Same<BigFormKind, FrozenForms['forms'][number]['kind']> = true;
    const country: Same<FormCountry, FrozenForms['countries'][number]> = true;
    const fields: Same<keyof BigForm, keyof FrozenForms['forms'][number]> = true;
    const forms = (f: WorldForms): FrozenForms => f;
    const graph: Same<WorldGraph['forms'], WorldForms | undefined> = true;
    expect([kinds, country, fields, graph]).toEqual([true, true, true, true]);
    expect(forms({ countries: [], forms: [], water: 0 }).forms).toEqual([]);
    expect(worlds.get(1983)!.graph.forms).toBeUndefined();
  });

  it('freezes the zones (D-1550, approved by Niklas on 2026-12-31)', () => {
    // What the game plans on; `edge` and a record's `recipe` are the renderer's and may change.
    const field: Same<Zones['zone'], Uint16Array> = true;
    const list: Same<Zones['records'], ZoneRecord[]> = true;
    const record: Same<Omit<ZoneRecord, 'recipe'>, FrozenZone> = true;
    expect([field, list, record, NO_ZONE]).toEqual([true, true, true, 0xffff]);
  });

  it('reads the input through the frozen fields', () => {
    for (const seed of SEEDS) {
      const input: FrozenInput = worlds.get(seed)!.build.ctx;
      const cells = input.grid.cellCount;
      expect(input.height.length, `seed ${seed}`).toBe(cells);
      expect(input.biome.length).toBe(cells);
      expect(input.discharge.length).toBe(cells);
      expect(input.lakeDepth.length).toBe(cells);
      expect(input.uplift?.length, `seed ${seed}: uplift is part of the contract`).toBe(cells);
      expect(input.receiver?.length, `seed ${seed}: receivers are part of the contract`).toBe(
        cells,
      );
    }
  });

  it('reads the graph through the frozen fields', () => {
    const g: FrozenGraph = worlds.get(1983)!.graph;
    expect(g.resolution).toBe(COARSE_RESOLUTION);
    expect(g.radius).toBe(R);
    expect(g.wonders.length).toBeGreaterThan(0);
  });

  it('names every field the graph carries', () => {
    const g = worlds.get(1983)!.graph;
    const live = Object.keys(g)
      .filter((k) => k !== 'timings')
      .sort();
    expect(
      live,
      'a field the contract does not name: adding or removing one is a contract change; rename GRAPH_FIELDS in the approval commit',
    ).toEqual([...GRAPH_FIELDS].sort());
  });

  it('reads the one ground function through its export', () => {
    const service = oneHeight(worlds.get(1983)!);
    const ground = new LayeredGround(new GroundLayers(R, NO_INTERIORS), (d) => service.height(d));
    const d = SAMPLES[5_000]!;
    expect(ground.floor(d, Infinity)).toBe(service.height(d));
  });

  it('holds the coarse fields, the graph and the sampled heights', () => {
    for (const seed of SEEDS) {
      const w = worlds.get(seed)!;
      const pinned = DIGESTS[seed];
      expect(
        fieldsDigest(w.build.ctx),
        `seed ${seed}: the coarse fields moved; the contract changes only by a commit that names Niklas's approval (P-046, D-601)`,
      ).toBe(pinned.fields);
      expect(
        graphDigest(w.graph),
        `seed ${seed}: the graph moved; the contract changes only by a commit that names Niklas's approval (P-046, D-601)`,
      ).toBe(pinned.graph);
      expect(
        heightsDigest(w),
        `seed ${seed}: the height function moved; the contract changes only by a commit that names Niklas's approval (P-046, D-601)`,
      ).toBe(pinned.heights);
    }
  }, 30_000);
});
