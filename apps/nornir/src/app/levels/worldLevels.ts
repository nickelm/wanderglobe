/**
 * The level map of the open world (P-089): laid by a worker once the world and its history are there,
 * and kept in the world database beside the ruins.
 */
import { GameStore, groundSlopes } from '@nickelm/wanderglobe/world';
import type { OpenedWorld } from '@nickelm/wanderglobe/world';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { DIRECTOR_VERSION, START } from '../../game/director';
import type { DirectorWorld, LevelMap } from '../../game/director';
import type { LevelsAnswer } from '../../workers/levels.worker';
import { MARK_STORE } from '../worldMarks';
import type { Remains } from '../worldMarks';

type Cells = Uint16Array<ArrayBuffer>;

export interface Levels {
  map: LevelMap;
  /** The area of each cell of a cube grid (`areaCells`), for the world map; it comes a few seconds after. */
  cells: Promise<Cells>;
}

interface StoredLevels {
  key: string;
  version: number;
  map: LevelMap;
  cells: Cells;
}

/** What the director reads of an open world. */
export async function directorWorld(world: OpenedWorld, left: Remains): Promise<DirectorWorld> {
  const { settlements, roads, tracks, features } = world.graphWorld.graph;
  const { zone, records } = world.global.finish.zones!;
  const starts = left.homes.homes.flatMap((h) => h.starts);
  // Where the village stands in the world: some are moved to dry land.
  const { given, points } = settlements;
  const at = starts.map((s) => 3 * given!.indexOf(s.given));
  const slopes = await groundSlopes(
    world.synth,
    world.params.radius,
    at.map((i) => new Vec3d(points[i], points[i + 1], points[i + 2]).normalize()),
    START.within,
  );
  return {
    seed: world.params.seed,
    radius: world.params.radius,
    graph: { settlements, roads, tracks, features },
    zones: { zone, records },
    homes: left.homes,
    sights: left.marks.map(({ dir, name, kind }) => ({ dir, name, kind })),
    grounds: starts.map((s, i) => ({ given: s.given, slope: slopes[i]! })),
  };
}

function lay(world: DirectorWorld): Promise<Levels> {
  const worker = new Worker(new URL('../../workers/levels.worker.ts', import.meta.url), {
    type: 'module',
  });
  return new Promise<Levels>((resolve, reject) => {
    const cells = new Promise<Cells>((done, failed) => {
      const fail = (message: string): void => {
        worker.terminate();
        const error = new Error(`The levels: ${message}`);
        reject(error);
        failed(error);
      };
      worker.onmessage = ({ data }: MessageEvent<LevelsAnswer>) => {
        if (data.kind === 'map') resolve({ map: data.map, cells });
        else if (data.kind === 'cells') {
          worker.terminate();
          done(data.cells);
        } else fail(data.message);
      };
      worker.onerror = (e) => fail(e.message);
    });
    // Whoever waits for the cells hears of it; before the map is there nobody does.
    cells.catch(() => undefined);
    worker.postMessage(world);
  });
}

/** The levels kept for a world, or laid now and kept. */
export async function levelsOf(world: OpenedWorld, left: Remains): Promise<Levels> {
  const store = new GameStore<StoredLevels>(MARK_STORE);
  const key = `${world.key}#levels`;
  const kept = await store.get(key).catch(() => null);
  if (kept?.version === DIRECTOR_VERSION) {
    store.close();
    return { map: kept.map, cells: Promise.resolve(kept.cells) };
  }
  const { map, cells } = await lay(await directorWorld(world, left));
  void cells
    .then((c) => store.put({ key, version: DIRECTOR_VERSION, map, cells: c }))
    .catch((err: unknown) => console.warn('Could not keep the levels', err))
    .finally(() => store.close());
  return { map, cells };
}
