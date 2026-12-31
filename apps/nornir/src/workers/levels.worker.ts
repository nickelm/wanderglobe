/** Lays the levels over a world (P-089) off the page's thread: the level map first, then its areas by cell. */
import { areaCells, levelMap } from '../game/director';
import type { DirectorWorld, LevelMap } from '../game/director';

export type LevelsAnswer =
  | { kind: 'map'; map: LevelMap }
  /** `areaCells`, seconds later: only the world map waits for them. */
  | { kind: 'cells'; cells: Uint16Array<ArrayBuffer> }
  | { kind: 'error'; message: string };

self.onmessage = ({ data }: MessageEvent<DirectorWorld>) => {
  const post = (a: LevelsAnswer, moved: Transferable[] = []): void =>
    self.postMessage(a, { transfer: moved });
  try {
    const map = levelMap(data);
    post({ kind: 'map', map });
    const cells = areaCells(data, map);
    post({ kind: 'cells', cells }, [cells.buffer]);
  } catch (error) {
    post({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};
