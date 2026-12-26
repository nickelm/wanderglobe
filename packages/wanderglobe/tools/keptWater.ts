/**
 * The water plan and the peaks' tops of a tool's world, kept beside the worlds' own cache: a
 * software GPU and one thread take over a minute to make them. They hold for the world's key, so a
 * change of the plan's or the tiles' code without a new `GENERATOR_VERSION` or `WATER_VERSION`
 * needs `KEEP=0`, which makes them anew.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import type { FeatureList } from '../src/world/graph/graph';
import { WATER_VERSION } from '../src/world/water/types';
import type { FinishedWater } from '../src/world/water/waterIndex';

export function keptWater(key: string) {
  const fileOf = (what: string) =>
    join(tmpdir(), 'wanderglobe-tools-worlds', `${key}-${what}-w${WATER_VERSION}.v8`);
  const read = <T>(what: string): T | null => {
    const file = fileOf(what);
    if (process.env.KEEP === '0' || !existsSync(file)) return null;
    return deserialize(readFileSync(file)) as T;
  };
  const write = (what: string, v: unknown): void => {
    const file = fileOf(what);
    writeFileSync(`${file}.${process.pid}`, serialize(v));
    renameSync(`${file}.${process.pid}`, file);
  };
  return {
    water: () => read<FinishedWater>('plan'),
    keepWater: (w: FinishedWater) => write('plan', w),
    /** Sets the peaks' places and heights from an earlier run; false where there is none. */
    peaks: (f: FeatureList): boolean => {
      const got = read<Pick<FeatureList, 'anchor' | 'height'>>('peaks');
      if (!got || got.height.length !== f.height.length) return false;
      f.anchor.set(got.anchor);
      f.height.set(got.height);
      return true;
    },
    keepPeaks: ({ anchor, height }: FeatureList) => write('peaks', { anchor, height }),
  };
}
