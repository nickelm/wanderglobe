/**
 * What the cache holds of a seed under versions that are no more (WP-2.175). A world's key is a hash,
 * and to read a record for its version is to read 100 MB, so the keys are made again for the versions
 * before this build's and compared: same planet, same grids, an older generator or an older history.
 * What is not recognized (other grids or parameters, a newer build's) is left alone.
 */
import { GENERATOR_VERSION, worldKey } from '../worldStore';
import type { PlanetParams } from '../params';

/** The first generator version looked for; no browser has kept a world from before it. */
const FIRST = 20;

/** The history's number in the key its teller gives (`nornir-9`, or `nornir-9-seed`). */
const NUMBER = /-(\d+)/;

export interface OlderWorld {
  key: string;
  generator: number;
  /** The history's key; undefined for a world without one. */
  history: string | undefined;
}

export interface WorldAsked {
  params: PlanetParams;
  resolution: number;
  globalResolution: number;
  history: string | undefined;
}

/** `history` as its teller named it at every number before its own, itself last. */
function historiesTo(history: string | undefined): (string | undefined)[] {
  const now = Number(NUMBER.exec(history ?? '')?.[1] ?? 0);
  const all = Array.from({ length: now }, (_, i) => history!.replace(NUMBER, `-${i}`));
  return history === undefined ? [undefined] : [undefined, ...all, history];
}

/** Which of `keys` are the world asked for as an older generator or an older history made it. */
export function olderWorlds(keys: readonly string[], asked: WorldAsked): OlderWorld[] {
  const { params, resolution, globalResolution, history } = asked;
  const now = worldKey(params, resolution, globalResolution, GENERATOR_VERSION, history);
  const own = new Set(keys.filter((k) => k !== now && k.startsWith(`${String(params.seed)}-`)));
  const out: OlderWorld[] = [];
  if (own.size === 0) return out;
  for (let generator = GENERATOR_VERSION; generator >= FIRST; generator--)
    for (const h of historiesTo(history)) {
      // This generator's worlds without a history, and with this one, still open.
      if (generator === GENERATOR_VERSION && (h === undefined || h === history)) continue;
      const key = worldKey(params, resolution, globalResolution, generator, h);
      if (own.has(key)) out.push({ key, generator, history: h });
    }
  return out;
}

const named = (generator: number, history: string | undefined): string =>
  `generator ${generator}, ${history === undefined ? 'no history' : `history ${history}`}`;

/** Why a world is generated, for the console: what was looked for, and what the cache has of its seed. */
export function whyGenerated(keys: readonly string[], asked: WorldAsked): string {
  const seed = String(asked.params.seed);
  const older = olderWorlds(keys, asked);
  const others = keys.filter(
    (k) => k.startsWith(`${seed}-`) && !older.some((o) => o.key === k),
  ).length;
  const stored = [
    ...older.map((o) => named(o.generator, o.history)),
    ...(others > 0 ? [`${others} with other settings`] : []),
  ];
  return (
    `No stored world ${seed} for ${named(GENERATOR_VERSION, asked.history)}: generating it; ` +
    `stored of this seed: ${stored.join('; ') || 'none'}`
  );
}

/** The bytes of a record's arrays (MB). */
export function megabytes(record: unknown): number {
  const seen = new Set<unknown>();
  const bytes = (v: unknown): number => {
    if (typeof v !== 'object' || v === null || seen.has(v)) return 0;
    seen.add(v);
    if (ArrayBuffer.isView(v) || v instanceof ArrayBuffer) return v.byteLength;
    let sum = 0;
    for (const x of Array.isArray(v) ? v : Object.values(v)) sum += bytes(x);
    return sum;
  };
  return bytes(record) / 1e6;
}
