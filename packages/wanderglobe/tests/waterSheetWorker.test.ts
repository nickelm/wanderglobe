/**
 * The sheets of the water's surface built from a cut of the world, as their worker builds them,
 * against those built on the main thread: byte for byte, over a planned world's rivers, streams,
 * lake and coast, and through the layer itself with a worker that runs in this thread.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import type { Mesh } from 'three/webgpu';
import { EARTH_ORBIT } from '../src/core/calendar';
import { tileForDirection, tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { ClimateTexture } from '../src/render/common/climateTexture';
import { PlanetLighting } from '../src/render/world/lighting/planetLighting';
import { LandShading } from '../src/render/world/terrain/landShading';
import { WaterShading } from '../src/render/world/water/waterShading';
import {
  canCut,
  cutSheet,
  CutSource,
  plainSheetData,
  plainSheetWorld,
  mayHaveWaves,
} from '../src/render/world/water/surface/sheetCut';
import {
  coarseGround,
  SheetGround,
  tilesUnder,
} from '../src/render/world/water/surface/sheetGround';
import { sheetBuffers, sheetOver, SheetWorkshop } from '../src/render/world/water/surface/sheetJob';
import type { SheetMesh } from '../src/render/world/water/surface/sheetMesh';
import { sheetReach } from '../src/render/world/water/surface/sheetReach';
import { SHEET_LOD } from '../src/render/world/water/surface/sheetTiles';
import { WaveReach } from '../src/render/world/water/surface/shoreField';
import { dataTileFor } from '../src/render/common/terrain/tileMesh';
import { SHEET_WORKER } from '../src/render/world/water/surface/sheetWorkers';
import type {
  FromSheetWorker,
  SheetWorker,
  ToSheetWorker,
} from '../src/render/world/water/surface/sheetWorkers';
import { attachWaterSurface } from '../src/render/world/water/surface/waterSurface';
import type {
  WaterSurface,
  WaterSurfaceOptions,
} from '../src/render/world/water/surface/waterSurface';
import type { WorldScene } from '../src/render/world/worldScene';
import { FINE_WIND_CELLS, FineRelief, fineReliefFrom } from '../src/world/fineRelief';
import { RIVER_SEGMENT_FIELDS } from '../src/world/riverIndex';
import { TerrainEdits } from '../src/world/edits/terrainEdits';
import type { PoolFeature } from '../src/world/water/poolSites';
import { EXTRA_FIELDS } from '../src/world/water/types';
import { channelMargin, waterDataInput } from '../src/world/water/waterData';
import type { WaterDataInput } from '../src/world/water/waterData';
import { plannedTiles } from './plannedTiles';
import type { PlannedTiles } from './plannedTiles';

const N = SHEET_LOD.size;
let w: PlannedTiles;
let input: WaterDataInput;
let places: Record<string, Vec3d>;

beforeAll(() => {
  w = plannedTiles();
  input = waterDataInput(w.index, w.radius, () => 0);
  const mouth = w.index.places.find((p) => p.kind === 'delta' || p.kind === 'estuary')!;
  places = {
    'a road’s pad by a river': w.crossed,
    'a lake': w.lake,
    'a river’s mouth': new Vec3d(mouth.x, mouth.y, mouth.z),
    'a river': w.river(0.8),
  };
}, 120_000);

const terrain = () => ({
  dataTile: (k: TileKey) => w.tile(k),
  requestDataTile: () => {
    throw new Error('Every tile is resident');
  },
});

/** A tile's sheet as the main thread builds it. */
function here(k: TileKey, of = input, strength: Float32Array | null = null): SheetMesh | null {
  const reach = sheetReach(k, N, of, coarseGround(k, terrain()));
  const ground = new SheetGround(k, N, terrain(), () => w.opts, reach);
  ground.read(Infinity);
  expect(ground.done).toBe(true);
  return sheetOver(
    ground,
    of,
    { ground: 0, cells: 0, mesh: 0 },
    { coarse: coarseGround(k, terrain()), strength },
  );
}

function workshop(): SheetWorkshop {
  const shop = new SheetWorkshop();
  shop.setWorld(structuredClone(plainSheetWorld(w.opts, input)));
  return shop;
}

/** And as a worker does, from copies of what it is sent. */
function there(
  k: TileKey,
  shop: SheetWorkshop,
  of = input,
  waves: WaveReach | null = null,
): SheetMesh | null {
  const { cut, tiles } = cutSheet(k, N, of, w.opts, terrain(), 1, waves)!;
  for (const [id, data] of tiles) shop.hold(structuredClone(plainSheetData(id, data, w.edits)));
  const { sheet } = shop.build(structuredClone(cut));
  return sheet && structuredClone(sheet, { transfer: sheetBuffers(sheet) });
}

const bytes = (v: ArrayBufferView) => Buffer.from(v.buffer, v.byteOffset, v.byteLength);
function same(a: SheetMesh, b: SheetMesh, at: string): void {
  const { attributes, index, ...rest } = a;
  const { attributes: attributes2, index: index2, ...rest2 } = b;
  expect(Object.keys(attributes2), at).toEqual(Object.keys(attributes));
  for (const [name, v] of Object.entries(attributes))
    expect(
      bytes(v).equals(bytes(attributes2[name as keyof typeof attributes])),
      `${at} ${name}`,
    ).toBe(true);
  expect(bytes(index).equals(bytes(index2)), `${at} index`).toBe(true);
  // The vectors have lost their class on the way.
  expect(JSON.stringify(rest2), at).toBe(JSON.stringify(rest));
}

describe('a sheet built from a cut of the world', () => {
  it('is byte for byte the one built on the main thread', () => {
    const shop = workshop();
    let streams = 0;
    let held = 0;
    for (const [name, d] of Object.entries(places))
      for (const level of name === 'a river' ? [7, 9, 10] : [9, 10]) {
        const k = tileForDirection(d, level);
        const a = here(k);
        const b = there(k, shop);
        expect(a, `${name} ${level}`).not.toBeNull();
        same(a!, b!, `${name} ${level}`);
        const { channels } = cutSheet(k, N, input, w.opts, terrain())!.cut;
        streams += channels.links.filter((l) => l !== 0).length;
        held += channels.answers.filter(
          ([q, ids]) => q.startsWith('rivers') && ids.length > 0,
        ).length;
        // A part of the world's channels, not all.
        expect(channels.links.length).toBeLessThan(w.index.source.segments.count / 4);
      }
    // The cases that make the cut hard are among them.
    expect(streams).toBeGreaterThan(20);
    expect(held).toBeGreaterThan(0);
  }, 120_000);

  it('and with ponds, which the planned world has none of', () => {
    const { x, y, z } = places['a river’s mouth']!;
    // Off the coast, where the bed lies too deep to be read in full but for a pond.
    const deep = new Vec3d(x - 8000 / w.radius, y, z).normalize();
    expect(w.ground(deep)).toBeLessThan(-40);
    const point = (d: Vec3d): [number, number, number] => [d.x, d.y, d.z];
    const kettle: PoolFeature = { kind: 'kettle', point: point(deep), level: NaN, radius: 120 };
    const far = new Vec3d(deep.x, deep.y + 2000 / w.radius, deep.z).normalize();
    const spring: PoolFeature = {
      kind: 'hot-spring',
      point: point(far),
      level: 0,
      radius: 90,
      pools: [{ point: point(far), level: 0, radius: 40 }],
    };
    const ponds = [kettle, spring];
    const near = (d: Readonly<Vec3d>, r: number) =>
      ponds.filter((p) => new Vec3d(...p.point).distanceTo(d) * w.radius < r + p.radius);
    const ponded: WaterDataInput = { ...input, pools: near };
    const k = tileForDirection(deep, 10);
    const lists = cutSheet(k, N, ponded, w.opts, terrain())!.cut.ponds!;
    expect(lists.map(([, l]) => l)).toEqual([[kettle], [kettle, spring]]);
    const a = here(k, ponded)!;
    // The pond tells in the sheet: without it these would pass on a cut that forgot it.
    expect(bytes(a.attributes.water).equals(bytes(here(k)!.attributes.water))).toBe(false);
    same(a, there(k, workshop(), ponded)!, 'a pond');
  }, 60_000);

  it('and where waves run in on a beach', () => {
    const waves = new WaveReach(input.coast!, w.radius);
    const shop = workshop();
    for (const level of [9, 10, 11]) {
      const k = tileForDirection(places['a river’s mouth']!, level);
      const under = tilesUnder(k, N).map((o) => w.tile(dataTileFor(o)));
      expect(mayHaveWaves(k, under)).toBe(true);
      const a = here(k, input, waves.tile(k))!;
      same(a, there(k, shop, input, waves)!, `waves ${level}`);
      const strongest = a.attributes.waves.reduce(
        (m, v, i) => (i % 4 === 3 ? Math.max(m, v) : m),
        0,
      );
      expect(strongest, `${level}`).toBeGreaterThan(0.05);
    }
    // None from afar, nor inland.
    expect(mayHaveWaves(tileForDirection(places['a river’s mouth']!, 8), [])).toBe(false);
    const lake = tileForDirection(places['a lake']!, 10);
    expect(cutSheet(lake, N, input, w.opts, terrain(), 1, waves)!.cut.waves).toBeNull();
  }, 60_000);

  it('and where the lattice runs over the edge of a cube face', () => {
    // The continent lies across the edge between the faces +Z and +X.
    const shop = workshop();
    let built = 0;
    for (let i = 0; i < 400 && built < 2; i++) {
      const lat = -0.3 + 0.0021 * i;
      const d = new Vec3d(Math.cos(lat), Math.SQRT2 * Math.sin(lat), Math.cos(lat)).normalize();
      const k = tileForDirection(d, 9);
      if (input.source.forTile(k, 0, w.radius).length === 0) continue;
      const a = here(k);
      if (!a) continue;
      built++;
      expect(new Set(tilesUnder(k, N).map((t) => t.face)).size).toBe(2);
      same(a, there(k, shop)!, tileKeyString(k));
    }
    expect(built).toBe(2);
  }, 120_000);

  it('lists the channels in their order, with their records, their neighbors and their links', () => {
    const { source } = input;
    const S = RIVER_SEGMENT_FIELDS;
    const margin = channelMargin(((Math.PI / 2) * w.radius) / (N * 2 ** 9));
    const seen = { neighbors: 0, first: 0, last: 0, rivers: 0 };
    for (const d of Object.values(places)) {
      const k = tileForDirection(d, 9);
      const ids = source.forTile(k, margin, w.radius);
      const cut = new CutSource(cutSheet(k, N, input, w.opts, terrain())!.cut.channels);
      const own = cut.source.forTile(k, margin);
      expect(own).toHaveLength(ids.length);
      const row = (from: Float64Array | Float32Array, id: number, n: number) => [
        ...from.subarray(id * n, (id + 1) * n),
      ];
      own.forEach((c, q) => {
        const id = ids[q]!;
        for (const by of [-1, 0, 1]) {
          if (id + by < 0 || id + by >= source.segments.count) continue;
          if (!ids.includes(id + by)) seen.neighbors++;
          expect(row(cut.segments.data, c + by, S)).toEqual(row(source.segments.data, id + by, S));
          expect(row(cut.extra, c + by, EXTRA_FIELDS)).toEqual(
            row(source.extra, id + by, EXTRA_FIELDS),
          );
        }
        if (q > 0) expect(own[q - 1] === c - 1).toBe(ids[q - 1] === id - 1);
        const [link, there] = [source.run!(id), cut.source.run!(c)];
        expect(there === null).toBe(link === null);
        if (!link || !there) return void seen.rivers++;
        expect(there[0] === c).toBe(link[0] === id);
        expect(there[1] - 1 === c).toBe(link[1] - 1 === id);
        seen.first += link[0] === id ? 1 : 0;
        seen.last += link[1] - 1 === id ? 1 : 0;
      });
    }
    for (const [what, count] of Object.entries(seen)) expect(count, what).toBeGreaterThan(0);
  });

  it('takes the fine relief over whole, and nothing of the buffers it lies in', () => {
    const n = 300;
    // Two winds in one buffer, as a stored world's arrays may be.
    const stored = Float32Array.from({ length: 12 * n * n + 1e6 }, (_, i) => Math.sin(i));
    const wind = {
      east: stored.subarray(0, 6 * n * n),
      north: stored.subarray(6 * n * n, 12 * n * n),
      n,
    };
    const { radius, noise } = w.opts.fineRelief!;
    const whole = new FineRelief({ radius, noise, wind, seed: 3 });
    const plain = whole.plain();
    expect(plain.wind!.east.buffer.byteLength).toBeLessThan(wind.east.byteLength);
    const copy = fineReliefFrom(structuredClone(plain));
    for (const face of [0, 3, 5] as const)
      for (let y = 0; y <= FINE_WIND_CELLS; y += 7)
        for (let x = 0; x <= FINE_WIND_CELLS; x++)
          expect(copy.windAtCorner(face, x, y)).toEqual(whole.windAtCorner(face, x, y));
    // A coarser wind goes as it is, in a buffer of its own.
    const coarse = { east: stored.subarray(6, 6 + 6 * 64), north: stored.subarray(0, 384), n: 8 };
    const small = new FineRelief({ radius, noise, wind: coarse, seed: 3 }).plain();
    expect(small.wind!.east.buffer.byteLength).toBe(coarse.east.byteLength);
    expect(small.wind).toEqual(coarse);
  });

  it('answers only what was asked on the main thread', () => {
    const k = tileForDirection(places['a river']!, 10);
    const { cut } = cutSheet(k, N, input, w.opts, terrain())!;
    const source = new CutSource(cut.channels);
    expect(() => source.source.forTile(k, 1)).toThrow('no answer');
    expect(() => source.forTile({ ...k, x: k.x + 5 }, 600)).toThrow('no answer');
    // Without its data tiles, too, the workshop says so.
    expect(() => workshop().build(cut)).toThrow('No data');
  });

  it('is not made of a ground a cut does not hold', () => {
    expect(canCut(w.edits, w.index)).toBe(true);
    expect(canCut(undefined, w.index)).toBe(true);
    const settled = new TerrainEdits({ radius: w.radius, channels: w.index });
    settled.setResidual({ count: 1 } as Parameters<TerrainEdits['setResidual']>[0]);
    expect(canCut(settled, w.index)).toBe(false);
    const { segments } = w.index;
    const other = new TerrainEdits({
      radius: w.radius,
      channels: { segments, forTile: () => [] },
    });
    expect(canCut(other, w.index)).toBe(false);
  });
});

/** A worker that runs in this thread: it answers a message when `step` is called. */
class HereWorker implements SheetWorker {
  onmessage: Worker['onmessage'] = null;
  onerror: Worker['onerror'] = null;
  onmessageerror: Worker['onmessageerror'] = null;
  ended = false;
  tiles = 0;
  readonly jobs: { job: number; cut: { key: TileKey } }[] = [];
  private readonly queue: ToSheetWorker[] = [];
  private readonly shop = new SheetWorkshop();

  constructor(private readonly spoil: (id: string) => boolean = () => false) {}

  postMessage(message: ToSheetWorker, transfer?: unknown): void {
    this.queue.push(structuredClone(message, { transfer: (transfer as ArrayBuffer[]) ?? [] }));
    if ('job' in message) this.jobs.push(message);
    if ('tile' in message) this.tiles++;
  }
  terminate(): void {
    this.ended = true;
  }
  /** Does the next job, and the messages before it. */
  step(): void {
    for (let m = this.queue.shift(); m; m = this.queue.shift()) {
      if ('world' in m) this.shop.setWorld(m.world);
      else if ('tile' in m) this.shop.hold(m.tile);
      else if ('drop' in m) this.shop.drop(m.drop);
      else {
        const made: FromSheetWorker = this.spoil(tileKeyString(m.cut.key))
          ? { job: m.job, error: 'spoiled' }
          : { job: m.job, ...this.shop.build(m.cut) };
        this.onmessage!.call(
          this as unknown as Worker,
          { data: structuredClone(made) } as MessageEvent,
        );
        return;
      }
    }
  }
}

describe('the layer with a worker', () => {
  const layerOver = (options: WaterSurfaceOptions) => {
    const lighting = new PlanetLighting(w.radius);
    const world = {
      rivers: w.index,
      edits: w.edits,
      fineRelief: w.opts.fineRelief,
      radius: w.radius,
    };
    const view = {
      scene: new Scene(),
      camera: new PerspectiveCamera(),
      lighting,
      climate: new ClimateTexture(),
      gameTime: 0,
      planetOrbit: EARTH_ORBIT,
      calendar: { startDay: 0, startTimeOfDay: 0 },
      weatherState: { wind: { value: { x: 3, y: 0, z: 4 } }, rain: { value: 0 } },
      volumetrics: { quality: 'high' },
      pipeline: null,
      postEnabled: false,
      terrainReady: true,
      useTiles: true,
      paused: true,
      terrain: {
        ...terrain(),
        water: new WaterShading(lighting),
        land: new LandShading(),
        currentWorld: world as typeof world | null,
        meshOptions: () => w.opts,
        displayHeightAt: () => w.ground(w.crossed),
        exaggerationUniform: { value: 1 },
        drawsCut: false,
      },
    };
    const layer = attachWaterSurface(view as unknown as WorldScene, options);
    return { layer, view };
  };
  const eye = () => w.crossed.clone().scale(w.radius + w.ground(w.crossed) + 40);
  /** Only the nearest tiles: the whole view is a hundred. */
  const few = <T>(f: () => T): T => {
    const { range } = SHEET_LOD;
    SHEET_LOD.range = 250;
    try {
      return f();
    } finally {
      SHEET_LOD.range = range;
    }
  };
  const meshes = (l: WaterSurface) =>
    (l.group.children as Mesh[])
      .map((m) =>
        JSON.stringify([m.userData, m.geometry.boundingSphere!.radius, m.geometry.index!.count]),
      )
      .sort();
  const all = (l: WaterSurface) =>
    (l.group.children as Mesh[])
      .map((m) =>
        Object.values(m.geometry.attributes)
          .map((a) => bytes(a.array as Float32Array).toString('base64'))
          .join(),
      )
      .sort();

  it('draws the sheets it draws without one, and gives the worker two tiles at a time', () => {
    few(() => {
      const alone = layerOver({ workers: 0, budgetMs: Infinity }).layer;
      alone.update(eye(), 0);
      expect(alone.stats.pending).toBe(0);
      expect(alone.stats.cut).toBe(0);
      expect(alone.stats.drawn).toBeGreaterThan(3);

      const worker = new HereWorker();
      const { layer } = layerOver({ startWorker: () => worker, budgetMs: Infinity });
      layer.update(eye(), 0);
      expect(worker.jobs).toHaveLength(SHEET_WORKER.jobs);
      for (let i = 0; layer.stats.pending > 0; i++) {
        expect(i).toBeLessThan(200);
        expect(worker.jobs.length - i).toBeLessThanOrEqual(SHEET_WORKER.jobs);
        worker.step();
        layer.update(eye(), 0);
      }
      expect(layer.stats.cut).toBe(worker.jobs.length);
      expect(layer.stats.built).toBe(alone.stats.built);
      expect(layer.stats.drawn).toBe(alone.stats.drawn);
      expect(layer.stats.triangles).toBe(alone.stats.triangles);
      expect(meshes(layer)).toEqual(meshes(alone));
      expect(all(layer)).toEqual(all(alone));
      // Each of the terrain's data tiles went over once.
      expect(worker.tiles).toBeLessThanOrEqual(4);
      layer.dispose();
      expect(worker.ended).toBe(true);
      alone.dispose();
    });
  }, 120_000);

  it('gives the nearest tile next when the eye has moved', () => {
    few(() => {
      const worker = new HereWorker();
      const { layer } = layerOver({ startWorker: () => worker, budgetMs: Infinity });
      layer.update(eye(), 0);
      const far = w.river(0.8);
      const there = far.clone().scale(w.radius + w.ground(far) + 40);
      worker.step();
      layer.update(there, 0);
      const next = worker.jobs[SHEET_WORKER.jobs]!.cut.key;
      expect(tileKeyString(next)).toBe(tileKeyString(tileForDirection(far, next.level)));
      // What was at work for the first place is kept.
      expect(layer.stats.built).toBeGreaterThan(0);
      layer.dispose();
    });
  }, 60_000);

  it('drops what comes back for a world that is gone', () => {
    few(() => {
      const worker = new HereWorker();
      const { layer, view } = layerOver({ startWorker: () => worker, budgetMs: Infinity });
      layer.update(eye(), 0);
      const world = view.terrain.currentWorld;
      view.terrain.currentWorld = null;
      layer.update(eye(), 0);
      worker.step();
      worker.step();
      view.terrain.currentWorld = world;
      // Nothing of the old answers; its tiles are asked for again.
      const before = worker.jobs.length;
      layer.update(eye(), 0);
      expect(layer.group.children).toHaveLength(0);
      expect(worker.jobs.length).toBe(before + SHEET_WORKER.jobs);
      layer.dispose();
    });
  }, 60_000);

  it('builds a tile itself that the worker cannot, and all of them once the worker fails', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    few(() => {
      const first = { id: '' };
      const worker = new HereWorker((id) => id === (first.id ||= id));
      const { layer } = layerOver({ startWorker: () => worker, budgetMs: Infinity });
      layer.update(eye(), 0);
      worker.step();
      layer.update(eye(), 0);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(layer.group.children).toHaveLength(1);
      worker.onerror!.call(worker as unknown as Worker, { message: 'gone' } as ErrorEvent);
      expect(worker.ended).toBe(true);
      layer.update(eye(), 0);
      expect(layer.stats.pending).toBe(0);
      expect(layer.stats.drawn).toBeGreaterThan(3);
      expect(warn).toHaveBeenCalledTimes(2);
      layer.dispose();
    });
    warn.mockRestore();
  }, 120_000);

  it('builds the tiles itself once a worker has kept silent too long over its jobs', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    few(() => {
      const worker = new HereWorker();
      const { layer } = layerOver({ startWorker: () => worker, budgetMs: Infinity });
      layer.update(eye(), 0);
      let now = 0;
      const wait = (seconds: number) => {
        for (let i = 0; i < seconds; i++) layer.update(eye(), (now += 1000));
      };
      wait(SHEET_WORKER.silence - 1);
      // An answer, and a page out of sight for an hour, are no silence.
      worker.step();
      layer.update(eye(), (now += 3_600_000));
      wait(SHEET_WORKER.silence - 1);
      expect(worker.ended).toBe(false);
      wait(2);
      expect(worker.ended).toBe(true);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(layer.stats.pending).toBe(0);
      layer.dispose();
    });
    warn.mockRestore();
  }, 120_000);

  it('sinks the terrain’s painted sea with a low tide, and puts it back', () => {
    few(() => {
      const { layer, view } = layerOver({ budgetMs: Infinity });
      const { low } = view.terrain.water;
      const at = (tide: number) => {
        layer.tide = tide;
        layer.update(eye(), 0);
        return low.drop.value;
      };
      expect(at(0)).toBe(0);
      expect(at(1)).toBe(0);
      const half = 0.5 * input.coast!.tidalRange(w.crossed);
      expect(at(-1)).toBeGreaterThan(half);
      expect(at(-0.5)).toBeGreaterThan(0.5 * half);
      expect(at(-0.5)).toBeLessThan(at(-1));
      // The sky reaches down to the sunken sea's horizon.
      const { sky } = view.lighting.atmosphere;
      expect(sky.seaDrop).toBe(at(-1));
      // Hidden, as while the terrain is exaggerated, the layer leaves the paint alone.
      view.terrain.exaggerationUniform.value = 2;
      expect(at(-1)).toBe(0);
      view.terrain.exaggerationUniform.value = 1;
      expect(at(-1)).toBeGreaterThan(0);
      layer.dispose();
      expect(low.drop.value).toBe(0);
      expect(sky.seaDrop).toBe(0);
    });
  }, 60_000);

  it('lets the painted sea stand in at high tide until the sheets round the eye are built', () => {
    few(() => {
      const worker = new HereWorker();
      const { layer, view } = layerOver({ startWorker: () => worker, budgetMs: Infinity });
      const { low } = view.terrain.water;
      const half = 0.5 * input.coast!.tidalRange(w.crossed);
      layer.tide = 1;
      layer.update(eye(), 0);
      expect(layer.stats.pending).toBeGreaterThan(0);
      expect(low.risen).toBeCloseTo(half, 9);
      expect(low.flood).not.toBeNull();
      expect(view.lighting.atmosphere.sky.seaDrop).toBe(0);
      // Low tide needs none: the paint is out of the way at once.
      layer.tide = -1;
      layer.update(eye(), 0);
      expect(low.sunk).toBeGreaterThan(half);
      expect(low.flood).toBeNull();
      layer.tide = 1;
      layer.update(eye(), 0);
      for (let i = 0; layer.stats.pending > 0; i++) {
        expect(i).toBeLessThan(200);
        expect(low.risen).toBeCloseTo(half, 9);
        worker.step();
        layer.update(eye(), 0);
      }
      layer.update(eye(), 0);
      expect([low.risen, low.flood]).toEqual([0, null]);
      // A jump to where no sheet is yet.
      const far = w.river(0.8);
      const there = far.clone().scale(w.radius + w.ground(far) + 40);
      expect(there.distanceTo(eye())).toBeGreaterThan(1000);
      layer.update(there, 0);
      expect(low.risen).toBeGreaterThan(0);
      layer.dispose();
      expect(low.risen).toBe(0);
    });
  }, 120_000);

  it('stays on this thread where no worker starts', () => {
    // Node has no `Worker`: what the render preview does.
    expect(typeof Worker).toBe('undefined');
    few(() => {
      const { layer } = layerOver({ budgetMs: Infinity });
      layer.update(eye(), 0);
      expect(layer.stats).toMatchObject({ pending: 0, cut: 0 });
      layer.dispose();
    });
  }, 60_000);
});
