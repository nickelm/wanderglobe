import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cubeFaceUvToDirection } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { tileForDirection, TILE_TEXELS } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { Biome } from '../src/world/biomes';
import { terrainEditsFor } from '../src/world/edits';
import { RiverWater } from '../src/world/query/river';
import type { RiverRead } from '../src/world/query/river';
import { RIVER_SEGMENT_FIELDS } from '../src/world/riverIndex';
import { Rock } from '../src/world/lithology';
import { Province } from '../src/world/provinces';
import { DRAWN_GROUND, DrawnGround, planGround } from '../src/world/water/drawnGround';
import type { WaterPlanInput } from '../src/world/water/plan';
import { riverFingerprint } from '../src/world/water/fingerprint';
import { finishedBuffers, WaterIndex } from '../src/world/water/waterIndex';
import type { FinishedWater, WaterIndexOptions } from '../src/world/water/waterIndex';
import { packGround, packedBytes, unpackGround } from '../src/world/water/packedWater';
import type { PackedGround } from '../src/world/water/packedWater';
import { endWaterWorkers, openStoredGround, planInWorker } from '../src/workers/waterClient';
import { answerStored, answerWater, waterRequest } from '../src/workers/waterProtocol';
import type { FromWaterWorker, WaterRequest } from '../src/workers/waterProtocol';
import { StreamSide } from '../src/workers/streamProtocol';
import type { StreamPlan, ToStreamWorker } from '../src/workers/streamProtocol';
import { StreamWorkers, streamWorkersFor } from '../src/workers/streamClient';
import { moveBlock } from '../src/world/water/tileBlocks';
import { GenerationCancelled } from '../src/workers/worldgenClient';
import { waterInput } from './helpers/waterInput';

/** The tests' small planet with a volcanic arc in its west, and drawn ground over its middle. */
function world(): WaterPlanInput {
  const input = waterInput();
  const { n, height } = input;
  const biome = input.biome.slice();
  const province = input.province!.slice();
  const lithology = input.lithology!.slice();
  for (let c = 0; c < height.length; c++)
    if (biome[c] === Biome.TemperateForest && height[c]! > 60 && input.uplift![c]! < 100) {
      province[c] = Province.VolcanicArc;
      lithology[c] = Rock.Basalt;
    }
  const ground = planGround(height, n, null);
  const per = 1 << DRAWN_GROUND.level;
  const size = TILE_TEXELS * per;
  const tiles: (Int16Array | null)[] = new Array<null>(6 * per * per).fill(null);
  const d = new Vec3d();
  for (const face of [0, 4])
    for (let y = 3; y < 5; y++)
      for (let x = 0; x < per; x += 7) {
        const t = new Int16Array(TILE_TEXELS * TILE_TEXELS);
        for (let q = 0; q < t.length; q++) {
          const i = x * TILE_TEXELS + (q % TILE_TEXELS);
          const j = y * TILE_TEXELS + Math.floor(q / TILE_TEXELS);
          cubeFaceUvToDirection(face as CubeFace, (i + 0.5) / size, (j + 0.5) / size, d);
          t[q] = Math.round(ground(d) / DRAWN_GROUND.unit);
        }
        tiles[(face * per + y) * per + x] = t;
      }
  return { ...input, biome, province, lithology, drawn: new DrawnGround(tiles) };
}

const input = world();
const options: WaterIndexOptions = { settlements: [{ dir: [0, 0.14, 0.99], radius: 900 }] };

/** What a worker answers to `request`, every message cloned as `postMessage` clones it. */
function answers(request: WaterRequest): FromWaterWorker[] {
  const out: FromWaterWorker[] = [];
  answerWater(structuredClone(request), (m, transfer) =>
    out.push(structuredClone(m, { transfer: transfer as ArrayBuffer[] })),
  );
  return out;
}

const planned = (out: FromWaterWorker[]): FinishedWater => {
  const m = out[out.length - 1]!;
  if (m.type !== 'planned') throw new Error(JSON.stringify(m));
  return m.water;
};

/** Every value of two plain records or arrays, the typed ones byte for byte. */
function same(a: unknown, b: unknown, at: string): void {
  if (ArrayBuffer.isView(a)) {
    const bytes = (v: ArrayBufferView) => Buffer.from(v.buffer, v.byteOffset, v.byteLength);
    expect(b?.constructor, at).toBe(a.constructor);
    expect(bytes(a).equals(bytes(b as ArrayBufferView)), at).toBe(true);
  } else if (a && typeof a === 'object') {
    expect(Object.keys(b as object).sort(), at).toEqual(Object.keys(a).sort());
    for (const [k, v] of Object.entries(a))
      same(v, (b as Record<string, unknown>)[k], `${at}.${k}`);
  } else expect(b, at).toBe(a);
}

let here: WaterIndex;
let there: WaterIndex;
let out: FromWaterWorker[];
/** The parts of each index before its first stream, without the stages' times. */
let parts: [FinishedWater, FinishedWater];

beforeAll(() => {
  here = new WaterIndex(input, options);
  out = answers(waterRequest(input, options));
  there = new WaterIndex(input, options, planned(out));
  const copy = (w: WaterIndex) => {
    const f = structuredClone(w.finished());
    return { ...f, plan: { ...f.plan, timings: [] } };
  };
  parts = [copy(here), copy(there)];
}, 120_000);

describe('a water index made in a worker', () => {
  it('has every record of the one made in place', () => {
    const [a, b] = parts;
    expect(a.count).toBeGreaterThan(1000);
    expect(a.plan.forms.length).toBeGreaterThan(0);
    expect(a.streams!.joins.length).toBeGreaterThan(0);
    expect(a.streams!.fans.length).toBeGreaterThan(0);
    expect(a.pools!.sites.length).toBeGreaterThan(0);
    expect(a.places.length).toBeGreaterThan(a.pools!.sites.length);
    same(a, b, 'index');
    expect(there.plan.timings.length).toBe(here.plan.timings.length);
  });

  it('comes with its fingerprint, that of the index opened from it and of the one made in place', () => {
    const print = out.flatMap((m) => (m.type === 'planned' ? [m.print] : []));
    expect(print).toEqual([riverFingerprint(there)]);
    expect(riverFingerprint(here)).toBe(print[0]);
  });

  it('builds the same streams, tile blocks and ponds, tile by tile', () => {
    const d = new Vec3d();
    const keys: TileKey[] = [];
    for (const level of [5, 7])
      for (let i = 0; i < 40; i++) {
        d.set(0.5 + 0.5 * Math.sin(i), 0.5 * Math.sin(2.3 * i), 0.5 + 0.5 * Math.cos(1.7 * i));
        keys.push(tileForDirection(d.normalize(), level));
      }
    for (const k of keys) {
      expect(there.forTile(k, 700, input.radius)).toEqual(here.forTile(k, 700, input.radius));
      same(here.tiles.block(k, 17), there.tiles.block(k, 17), 'block');
      same(here.pools!.block(k), there.pools!.block(k), 'ponds');
    }
    const [a, b] = [here.plan.pool, there.plan.pool];
    expect(a.all.count).toBeGreaterThan(parts[0].count);
    expect(b.all.count).toBe(a.all.count);
    same(a.all.data, b.all.data, 'segments');
    same(a.extra, b.extra, 'extra');
  });

  it('gives the same blocks and the same water at a point once its streams were let go', () => {
    const { streams } = here.source;
    here.trimStreams();
    const keys: TileKey[] = [];
    /** The middles of streams, the only places the check can fail. */
    const middles: Vec3d[] = [];
    streams!.holds.forEach((h, c) => {
      if (!h || c % 97 !== 0) return;
      const [from, to] = streams!.link(c);
      if (from === to) return;
      const o = ((from + to) >> 1) * RIVER_SEGMENT_FIELDS;
      const d = here.source.segments.data;
      middles.push(new Vec3d(d[o], d[o + 1], d[o + 2]).normalize());
      keys.push(tileForDirection(middles[middles.length - 1]!, 6));
    });
    expect(keys.length).toBeGreaterThan(5);
    const edits = terrainEditsFor({ radius: input.radius, channels: here });
    const river = new RiverWater(here, input.radius);
    const cut = () =>
      middles.map((p) => {
        const read: RiverRead = { depth: 0, width: 0, surface: 0 };
        const wet = river.at(p, 60, () => 0, read);
        return [edits.carved(p, 60), wet, { ...read }];
      });
    const blocks = keys.map((k) => here.tiles.block(k, 17));
    const ground = cut();
    expect(ground.filter(([, wet]) => wet).length).toBeGreaterThan(5);
    const { era } = here.source;
    here.trimStreams(Infinity);
    expect(here.source.era).toBe(era);
    here.trimStreams();
    expect(here.source.era).toBe(era + 1);
    expect(streams!.held).toBe(0);
    // Other tiles' streams take the ids the lists kept from before name.
    keys.reverse();
    middles.reverse();
    const again = keys.map((k) => here.tiles.block(k, 17));
    const twice = cut();
    blocks.reverse().forEach((b, i) => same(b, again[i], 'block'));
    expect(twice).toEqual(ground.reverse());
    // The streams' records kept over it give the same blocks, without a link built again.
    const { links } = streams!.stats;
    here.trimStreams(0, undefined, Infinity);
    keys.forEach((k, i) => same(here.tiles.block(k, 17), blocks[i], 'block'));
    expect(streams!.stats.links).toBe(links);
    here.trimStreams();
    here.tiles.block(keys[0]!, 17);
    expect(streams!.stats.links).toBeGreaterThan(links);
  });

  it('tells of its stages on the way, the share of the work growing', () => {
    const shares = out.flatMap((m) => (m.type === 'stage' ? [m.share] : []));
    expect(shares.length).toBeGreaterThan(3);
    expect(shares).toEqual([...shares].sort((a, b) => a - b));
    expect(shares[shares.length - 1]).toBeLessThan(1);
  });

  it('is taken before the first stream, and hands over each buffer once', () => {
    expect(() => here.finished()).toThrow(/before the first link/);
    const buffers = finishedBuffers(parts[0]);
    expect(new Set(buffers).size).toBe(buffers.length);
  });
});

describe('the ground and the plan packed for the cache', () => {
  const tiles = input.drawn!.tiles;
  let packed: PackedGround;
  let water: FinishedWater;
  beforeAll(async () => {
    water = new WaterIndex(input, options).finished();
    packed = structuredClone(await packGround(tiles, water, riverFingerprint(water)));
  }, 120_000);

  it('come back to the bit, with the same water in them', async () => {
    const got = (await unpackGround(packed))!;
    same(tiles, got.tiles, 'ground');
    // The room behind the last segment is empty.
    const used = (w: FinishedWater) => ({
      ...w,
      data: w.data.slice(0, w.count * RIVER_SEGMENT_FIELDS),
      extra: w.extra.slice(0, (w.extra.length / w.data.length) * w.count * RIVER_SEGMENT_FIELDS),
    });
    expect(got.water.data.length).toBeGreaterThan(got.water.count * RIVER_SEGMENT_FIELDS);
    same(used(water), used(got.water), 'plan');
    expect(got.print).toBe(riverFingerprint(water));
    const whole = packedBytes({ ...packed, plan: water, data: [], extra: [] });
    expect(packedBytes(packed)).toBeLessThan(0.6 * whole);
    // Opened, they answer as the plan they were packed from.
    const [a, b] = [
      new WaterIndex(input, options, water),
      new WaterIndex(input, options, got.water),
    ];
    const d = new Vec3d();
    for (let i = 0; i < 30; i++) {
      d.set(0.5 + 0.5 * Math.sin(i), 0.5 * Math.sin(2.3 * i), 0.5 + 0.5 * Math.cos(1.7 * i));
      const k = tileForDirection(d.normalize(), 6);
      same(a.tiles.block(k, 17), b.tiles.block(k, 17), 'block');
    }
  }, 120_000);

  it('are refused where a bit differs, or the form is another', async () => {
    const ground = packed.ground.slice();
    const at = ground.findIndex((t) => t);
    ground[at] = ground.find((t, i) => t && i > at)!;
    expect(await unpackGround({ ...packed, ground })).toBeNull();
    const data = packed.data.slice();
    data[6] = packed.data[7]!;
    expect(await unpackGround({ ...packed, data })).toBeNull();
    expect(await unpackGround({ ...packed, version: packed.version + 1 })).toBeNull();
    // Broken bytes: the caller is told null and plans anew.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const bytes = packed.data[0]!.bytes.slice(0, 40);
    const torn = { ...packed, data: [{ ...packed.data[0]!, bytes }, ...packed.data.slice(1)] };
    expect(await openStoredGround(torn)).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('come from the worker after the plan, or before it where memory is short', async () => {
    for (const pack of ['after', 'before'] as const) {
      const said: FromWaterWorker[] = [];
      await new Promise<void>((resolve) =>
        answerWater(structuredClone({ ...waterRequest(input, options), pack }), (m, transfer) => {
          if (m.type === 'stage') return;
          said.push(structuredClone(m, { transfer: transfer as ArrayBuffer[] }));
          if (said.length === 2) resolve();
        }),
      );
      expect(said.map((m) => m.type)).toEqual(
        pack === 'after' ? ['planned', 'packed'] : ['packed', 'planned'],
      );
      const got = said.find((m) => m.type === 'packed')!;
      const back: FromWaterWorker[] = [];
      await answerStored({ stored: got.packed! }, (m) => back.push(m));
      const [opened] = back;
      if (opened?.type !== 'opened') throw new Error(JSON.stringify(opened));
      expect(opened.ground!.print).toBe(riverFingerprint(water));
    }
  }, 120_000);
});

describe("the workers that make the tiles' streams", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const plan = (): StreamPlan => {
    const index = new WaterIndex(input, options);
    const { input: rest, ground } = waterRequest(input, options);
    const water = index.finished();
    return { input: rest, ground, options: {}, water, stamps: null, segments: 2000, bytes: 1e5 };
  };
  const keys = Array.from({ length: 24 }, (_, i) => {
    const d = new Vec3d(0.5 + 0.5 * Math.sin(i), 0.5 * Math.sin(2.3 * i), 0.5 + 0.5 * Math.cos(i));
    return tileForDirection(d.normalize(), 6);
  });

  it('give the blocks the main thread makes, whichever worker, in the order asked', async () => {
    const made: number[] = [];
    vi.stubGlobal(
      'Worker',
      class {
        onmessage: (e: unknown) => void = () => {};
        private readonly n = made.push(0) - 1;
        private readonly side = new StreamSide((m, transfer) => {
          const data = structuredClone(m, { transfer: transfer as ArrayBuffer[] });
          made[this.n]!++;
          setTimeout(() => this.onmessage({ data }), 3 * (3 - this.n));
        });
        postMessage(m: ToStreamWorker) {
          this.side.hear(structuredClone(m));
        }
        terminate() {}
      },
    );
    const workers = StreamWorkers.start(plan(), 3)!;
    expect(workers.atOnce).toBe(6);
    const parts = [0, 4, 8, 12, 16, 20].map((i) => keys.slice(i, i + 4));
    const got = (await Promise.all(parts.map((p) => workers.make(p)))).flatMap((b) => b!);
    expect(made.every((n) => n > 0)).toBe(true);
    keys.forEach((k, i) => {
      const at = 1000 + 7 * i;
      same(here.tiles.block(k, at), moveBlock(got[i]!.water, at), 'block');
      same(here.pools!.block(k), got[i]!.pools, 'ponds');
    });
    expect(workers.stats.tiles).toBe(keys.length);
    workers.dispose();
    expect(await workers.make(keys)).toBeNull();
  }, 60_000);

  it('leave the tiles to the main thread where they fail or there are none', async () => {
    expect(streamWorkersFor(2)).toBe(0);
    vi.stubGlobal('Worker', undefined);
    expect(StreamWorkers.start({} as StreamPlan, 2)).toBeNull();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let ended = 0;
    vi.stubGlobal(
      'Worker',
      class {
        onmessage: (e: unknown) => void = () => {};
        private readonly side = new StreamSide((data) =>
          queueMicrotask(() => this.onmessage({ data })),
        );
        postMessage(m: ToStreamWorker) {
          this.side.hear(m);
        }
        terminate() {
          ended++;
        }
      },
    );
    const workers = StreamWorkers.start({ ...plan(), input: null as never }, 2)!;
    expect(await Promise.all([workers.make(keys), workers.make(keys)])).toEqual([null, null]);
    expect(ended).toBe(2);
    expect(warn).toHaveBeenCalledOnce();
  }, 60_000);
});

describe('the client of the water worker', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** A worker that does `act` with what it is sent; `ended` counts the ones terminated. */
  function stub(act: (w: { onmessage: (e: unknown) => void }, r: WaterRequest) => void) {
    const seen = { ended: 0 };
    vi.stubGlobal(
      'Worker',
      class {
        onmessage: (e: unknown) => void = () => {};
        postMessage(r: WaterRequest) {
          act(this, r);
        }
        terminate() {
          seen.ended++;
        }
      },
    );
    return seen;
  }

  it('answers null where there are no workers', async () => {
    vi.stubGlobal('Worker', undefined);
    expect(await planInWorker(input)).toBeNull();
  });

  it('gives what the worker made, and ends it', async () => {
    const seen = stub((w) => {
      for (const data of out) w.onmessage({ data });
    });
    const stages: string[] = [];
    const prints: string[] = [];
    const got = await planInWorker(input, { onStage: (s) => stages.push(s) }, undefined, (p) =>
      prints.push(p),
    );
    expect(got).toBe(planned(out));
    expect(prints).toEqual([riverFingerprint(there)]);
    expect(stages).toContain('planform');
    expect(seen.ended).toBe(1);
  });

  it('answers null with a warning when the worker fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const seen = stub((w, r) => {
      const broken = { ...r, input: { ...r.input, rivers: null as never } };
      for (const data of answers(broken)) w.onmessage({ data });
    });
    expect(await planInWorker(input)).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
    expect(seen.ended).toBe(1);
  });

  it('ends the worker of a build that is cancelled, or of a page that closes', async () => {
    const seen = stub(() => {});
    await expect(planInWorker(input, {}, () => true)).rejects.toBeInstanceOf(GenerationCancelled);
    expect(seen.ended).toBe(1);
    const open = planInWorker(input);
    endWaterWorkers();
    await expect(open).rejects.toBeInstanceOf(GenerationCancelled);
    expect(seen.ended).toBe(2);
  });
});
