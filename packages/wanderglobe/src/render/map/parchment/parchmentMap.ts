/**
 * The parchment map (WP-2.295): a square of an opened world from above, drawn by pen on parchment,
 * for a loading screen while the ground settles, or for a settlement or a place of interest up
 * close. It reads what the view and the world have at hand at that moment, in slices of a few
 * milliseconds on the page's thread, draws in a worker, and says in `lacks` what was not there yet;
 * `refresh` draws it again once more is. Nothing of it runs in a frame, and nothing stays loaded.
 */
import { workerFromBase } from '../../../core/assets';
import { latLonToDirection } from '../../../core/coords';
import { tileForDirection, tileKeyString } from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import { globalMapSampler } from '../../../world/edits';
import { MAX_BAKED_LEVEL } from '../../../world/gpu/tileSynth';
import { SettlementFrame } from '../../../world/settlements/frame';
import { WaterIndex } from '../../../world/water/waterIndex';
import type { OpenedWorld } from '../../../world/open/openWorld';
import type { WorldScene } from '../../world/worldScene';
import { labelFontUrls } from '../labels/fontFiles';
import { gatherSheet } from './gather';
import type { ParchmentSources } from './gather';
import { parchmentLayout } from './layout';
import type { FromParchmentWorker, ParchmentStep, ToParchmentWorker } from './protocol';
import { sheetBuffers } from './sheet';
import type { ParchmentLack, ParchmentSheet, PlaceSign } from './sheet';

export type { ParchmentStep } from './protocol';
export type { ParchmentLack, PlaceSign } from './sheet';

/** The most pixels a side. */
export const PARCHMENT_MOST = 2048;
/** What the gathering may hold the page's thread for before it gives it back (ms). */
const SLICE = 5;
/** Asked for before whatever the terrain wants (`requestDataTile`'s pixels). */
const FIRST = 1e6;

export interface ParchmentOptions {
  /** The middle: a direction from the planet's center, or a latitude and a longitude (rad). */
  center: Readonly<Vec3d> | { lat: number; lon: number };
  /** The side of the ground inside the frame (m); 5 km by default. */
  side?: number;
  /** The picture's side (px), 1024 by default and at most `PARCHMENT_MOST`. */
  size?: number;
  /** The paper's color, `#rrggbb`. */
  paper?: string;
  /** A color round the worn sheet; transparent by default. */
  behind?: string;
  /** Paper to the picture's edge, without the worn rim. */
  plain?: boolean;
  /** Written over the frame. */
  title?: string;
  /** What is written on it: all (the default), the settlements' names alone, or nothing. */
  words?: 'all' | 'places' | 'none';
  /**
   * The ground alone, to the picture's edge, without margin, frame, rose or scale: a piece for a round
   * map, which slides over it and has the next one drawn before its edge comes.
   */
  bare?: boolean;
  /**
   * How large the pens, the signs and the words are: 1 by default, for a sheet of any size what they are
   * on one of 1024 pixels; on a bare one in the picture's own pixels.
   */
  ink?: number;
  /** Places of the caller's own, each a sign in ink with a word beside it: a camp, a hunting ground. */
  marks?: readonly ParchmentMark[];
  /**
   * How long (ms) the map waits for ground that is not loaded, which it asks for before all else. 0,
   * the default, draws at once with the coarse heights there.
   */
  patience?: number;
  /** Called after each step, with the canvas as it is then. */
  onStep?: (step: ParchmentStep, map: ParchmentMap) => void;
  signal?: AbortSignal;
}

/** A mark that the caller sets on the map; one outside the frame is left out. */
export interface ParchmentMark {
  at: Readonly<Vec3d> | { lat: number; lon: number };
  sign: PlaceSign;
  text?: string;
  /** How far the ground reaches that it means (m), drawn as a ring; a point without it. */
  reach?: number;
}

export interface ParchmentMap {
  /** The picture. It is drawn on twice, and by `refresh`; a mark of the caller's goes over it. */
  readonly canvas: HTMLCanvasElement;
  /** The middle of the picture, a unit direction; north is up. */
  readonly center: Readonly<Vec3d>;
  readonly side: number;
  readonly metersPerPixel: number;
  /** The framed ground in the picture (px). */
  readonly frame: { readonly x: number; readonly y: number; readonly size: number };
  /** What the world did not have yet when it was last drawn. */
  readonly lacks: readonly ParchmentLack[];
  /** The picture's place of a direction (px right and down); it may lie outside the frame. */
  at(d: Readonly<Vec3d>): [number, number];
  /**
   * Draws it again from what the world has now, if it lacked anything; true where it did. The picture
   * stays as it is until the new one is whole.
   */
  refresh(): Promise<boolean>;
  /** Times of the last drawing (ms): the gathering and its longest hold of the page, the worker's steps. */
  readonly spent: { gather: number; hold: number; land: number; made: number };
}

/** What a view and its opened world have at hand. */
export function parchmentSources(view: WorldScene, world: OpenedWorld): ParchmentSources {
  const R = world.params.radius;
  const coarse = globalMapSampler(world.global.height, world.global.n);
  const { riverIndex } = world;
  const water = riverIndex instanceof WaterIndex ? riverIndex.source : null;
  return {
    radius: R,
    seed: world.params.seed,
    reliefScale: world.params.reliefScale,
    graph: world.graphWorld.graph,
    tile: (k) => view.terrain.dataTile(k),
    coarse,
    riversOf: (k) => (water ? water.forTile(k, 0) : riverIndex.forTile(k, 0, R)),
    segments: () =>
      water
        ? { data: water.segments.data, extra: water.extra }
        : { data: riverIndex.segments.data, extra: null },
    climate: (d, out) => view.climate.sampleAt(d, out),
    ways: world.paths?.inView ?? (world.alignments ? [world.alignments] : []),
    unlaid: (c, reach) => (world.paths && world.paths.edge(c) < reach ? 1 : 0),
    farmland: view.terrain.currentWorld?.farmland ?? null,
    plan: (i) => view.cities.plan(i),
    stones: (c, reach) =>
      view.sites
        .obstacles()
        .map((item) => ({ item, d: new Vec3d().copy(item.center).normalize() }))
        .filter(({ d }) => d.distanceTo(c) * R < reach)
        .map(({ d }) => ({ dir: [d.x, d.y, d.z], height: 3 })),
  };
}

const turn = () => new Promise<void>((r) => setTimeout(r, 0));

/** The level-6 tiles under the square. */
function tilesUnder(frame: SettlementFrame, side: number): TileKey[] {
  const keys = new Map<string, TileKey>();
  const h = side * 0.53;
  for (let j = -4; j <= 4; j++)
    for (let i = -4; i <= 4; i++) {
      const k = tileForDirection(
        new Vec3d(...frame.toSphere((i * h) / 4, (j * h) / 4)),
        MAX_BAKED_LEVEL,
      );
      keys.set(tileKeyString(k), k);
    }
  return [...keys.values()];
}

const directionOf = (c: ParchmentMark['at']): Vec3d =>
  ('lat' in c ? latLonToDirection(c.lat, c.lon) : new Vec3d(c.x, c.y, c.z)).normalize();

/** The caller's marks as the sheet has them (m east and north of its middle). */
export function marksOn(
  frame: SettlementFrame,
  center: Readonly<Vec3d>,
  marks: readonly ParchmentMark[],
): ParchmentSheet['marks'] {
  return marks.flatMap(({ at, sign, text = '', reach = 0 }) => {
    const d = directionOf(at);
    // The far side of the globe falls on the plane too.
    if (d.dot(center) < 0.99) return [];
    const [x, y] = frame.toPlane(d.x, d.y, d.z);
    return [{ x, y, reach, text, sign }];
  });
}

/** Starts the worker of its own file. */
const startWorker = (): Worker =>
  workerFromBase('parchment', 'render/map/parchment') ??
  new Worker(new URL('./parchment.worker.ts', import.meta.url), { type: 'module' });

async function italic(): Promise<ArrayBuffer | null> {
  try {
    const r = await fetch(labelFontUrls().serifItalic);
    return r.ok ? await r.arrayBuffer() : null;
  } catch {
    return null;
  }
}

/**
 * Draws the parchment map of a square of `world`, as `view` shows it. Resolves with the whole
 * picture; `onStep` hears of each step before. Rejects where the signal ends it or the browser
 * starts no worker.
 */
export async function parchmentMap(
  view: WorldScene,
  world: OpenedWorld,
  options: ParchmentOptions,
): Promise<ParchmentMap> {
  const R = world.params.radius;
  const c = options.center;
  const center = directionOf(c);
  const side = Math.min(20_000, Math.max(100, options.side ?? 5000));
  const size = Math.round(Math.min(PARCHMENT_MOST, Math.max(256, options.size ?? 1024)));
  const { signal } = options;
  const cut = { ink: options.ink, bare: options.bare };
  const layout = parchmentLayout(size, side, cut);
  const frame = new SettlementFrame([center.x, center.y, center.z], R);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const spent = { gather: 0, hold: 0, land: 0, made: 0 };
  let lacks: ParchmentLack[] = [];

  const gather = async (): Promise<ParchmentSheet> => {
    const t0 = performance.now();
    const until = t0 + (options.patience ?? 0);
    const keys = tilesUnder(frame, side);
    for (;;) {
      const missing = keys.filter((k) => !view.terrain.dataTile(k));
      // A request lasts a frame: it is made anew while anybody waits for it.
      for (const k of missing) view.terrain.requestDataTile(k, FIRST);
      if (missing.length === 0 || performance.now() >= until) break;
      await new Promise((r) => setTimeout(r, 15));
      signal?.throwIfAborted();
    }
    const found = new Set<ParchmentLack>();
    const run = gatherSheet(parchmentSources(view, world), { center, side }, found);
    spent.hold = 0;
    for (;;) {
      const from = performance.now();
      let step = run.next();
      while (!step.done && performance.now() - from < SLICE) step = run.next();
      spent.hold = Math.max(spent.hold, performance.now() - from);
      if (step.done) {
        lacks = [...found];
        spent.gather = performance.now() - t0;
        return step.value;
      }
      await turn();
      signal?.throwIfAborted();
    }
  };

  const draw = async (told: (step: ParchmentStep) => void): Promise<void> => {
    const font = italic();
    const sheet = await gather();
    sheet.marks = marksOn(frame, center, options.marks ?? []);
    signal?.throwIfAborted();
    const worker = startWorker();
    try {
      await new Promise<void>((resolve, reject) => {
        const stop = () => reject(signal!.reason as Error);
        signal?.addEventListener('abort', stop, { once: true });
        worker.onerror = (e) =>
          reject(new Error(`The parchment map's worker failed: ${e.message}`));
        worker.onmessage = ({ data }: MessageEvent<FromParchmentWorker>) => {
          if ('error' in data) return reject(new Error(data.error));
          spent[data.step] = data.ms;
          const ctx = canvas.getContext('2d')!;
          // A new drawing shows no bare land over a picture that had its roads.
          if (data.step === 'made' || !drawn) {
            ctx.clearRect(0, 0, size, size);
            ctx.drawImage(data.bitmap, 0, 0);
          }
          data.bitmap.close();
          told(data.step);
          if (data.step === 'made') {
            drawn = true;
            resolve();
          }
        };
        const picture = {
          size,
          look: { paper: options.paper, behind: options.behind, plain: options.plain },
          title: options.title,
          words: options.words,
          cut,
        };
        const send = (m: ToParchmentWorker, buffers: ArrayBuffer[]) =>
          worker.postMessage(m, buffers);
        send({ sheet, picture }, sheetBuffers(sheet));
        void font.then((f) => send({ font: f }, f ? [f] : []));
      });
    } finally {
      worker.terminate();
    }
  };

  let drawn = false;
  let busy: Promise<boolean> | null = null;
  const map: ParchmentMap = {
    canvas,
    center,
    side,
    metersPerPixel: layout.metersPerPixel,
    frame: { x: layout.x0, y: layout.y0, size: layout.field },
    get lacks() {
      return lacks;
    },
    at(d) {
      const [x, y] = frame.toPlane(d.x, d.y, d.z);
      return [size / 2 + x / layout.metersPerPixel, size / 2 - y / layout.metersPerPixel];
    },
    refresh() {
      if (lacks.length === 0) return Promise.resolve(false);
      busy ??= draw(() => undefined)
        .then(() => true)
        .finally(() => (busy = null));
      return busy;
    },
    spent,
  };
  await draw((step) => options.onStep?.(step, map));
  return map;
}
