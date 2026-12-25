/**
 * The world's natural wonders: from the graph's wonder candidates
 * (geography/wonders.ts), 5 to 15 per world, weighted by importance, at most
 * PER_KIND of a kind and at least SPACING apart. Draws from `rng(seed, "wonders")`
 * only, so the other naming and placement streams are unchanged. The chosen
 * wonders are the ones the tiles shape and the map labels.
 */
import * as exact from '../../core/exact';
import { rng } from '../../core/rng';
import type { WorldSeed } from '../../core/rng';
import { FeatureKind } from './graph';
import type { WorldGraph } from './graph';

export const WONDER_COUNT: readonly [number, number] = [5, 15];
/** Selected wonders stand at least this far apart (m). */
const SPACING = 120e3;
/** At most this many wonders of one kind. */
const PER_KIND = 2;

export function selectWonders(
  graph: Pick<WorldGraph, 'features' | 'radius'>,
  seed: WorldSeed,
): number[] {
  const f = graph.features;
  const ids: number[] = [];
  for (let i = 0; i < f.count; i++) if (f.kind[i] === FeatureKind.Wonder) ids.push(i);
  if (ids.length === 0) return [];
  const R = graph.radius;
  const weight = ids.map((i) => f.importance[i]!);
  const r = rng(seed, 'wonders');
  const target = Math.min(
    ids.length,
    WONDER_COUNT[0] + r.int(WONDER_COUNT[1] - WONDER_COUNT[0] + 1),
  );
  const chosen: number[] = [];
  const perKind = new Map<number, number>();
  const minDot = exact.cos(SPACING / R);
  const left = ids.map((_, k) => k);
  while (chosen.length < target && left.length > 0) {
    const sum = left.reduce((s, k) => s + weight[k]!, 0);
    let x = r.nextFloat() * sum;
    let pick = left.length - 1;
    for (let j = 0; j < left.length; j++) {
      x -= weight[left[j]!]!;
      if (x < 0) {
        pick = j;
        break;
      }
    }
    const k = left.splice(pick, 1)[0]!;
    const i = ids[k]!;
    const kind = f.measure[i]!;
    if ((perKind.get(kind) ?? 0) >= PER_KIND) continue;
    const close = chosen.some(
      (j) =>
        f.anchor[3 * i]! * f.anchor[3 * j]! +
          f.anchor[3 * i + 1]! * f.anchor[3 * j + 1]! +
          f.anchor[3 * i + 2]! * f.anchor[3 * j + 2]! >
        minDot,
    );
    if (close) continue;
    chosen.push(i);
    perKind.set(kind, (perKind.get(kind) ?? 0) + 1);
  }
  return chosen.sort((a, b) => a - b);
}
