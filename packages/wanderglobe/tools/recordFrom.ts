/**
 * What a saved record of aligned links was made from: tools/alignment.preview.ts writes it beside
 * the record it saves, as `<record>.from.json`, and a tool whose result hangs on the record being
 * the app's (tools/benchVillage.preview.ts) reads it. The record itself says none of this: its
 * version is the same on every generator, with a history or without.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { GENERATOR_VERSION } from '../src/world/worldStore';
import { previewGivenDigest } from './previewWorld';

export interface RecordFrom {
  generatorVersion: number;
  seed: string;
  /** The digest of the history that settled the world (`GIVEN`), or null: the engine's own towns. */
  given: string | null;
  globalResolution: number;
  /** The version of the water plan whose rivers the links cross (0: those of before it). */
  water: number;
  links: number;
  /** The cut of the app's list of links: `FROM`, `LIMIT`, `NEAR`, and whether the paths are in it. */
  from: number;
  limit: number | null;
  near: string | null;
  paths: boolean;
  /** The switches of the run that lay other lines than the app's, as `NAME=value`. */
  tuned: string[];
}

/** The switches that make tools/alignment.preview.ts lay other lines than the app's. */
const TUNING = [
  'WATER',
  'GROUND',
  'RIVERS',
  'WANDER',
  'ROUTER_GROUND',
  'ROUTER_DETAIL',
  'ROUTER_LEVEL5',
  'PROFILE_DETAIL',
  'GROUND_TUNING',
  'ALIGN_TUNING',
  'TILE_TUNING',
  'BIG_FORMS',
  'ORGANIC',
  'ROAD_WOBBLE',
  'ROAD_UNDULATION',
  'ROAD_CAMBER',
  'ROAD_WIDTH',
] as const;

const fileOf = (record: string): string => `${record}.from.json`;

/** Writes the note beside `record`, from the run's own switches. */
export function writeRecordFrom(
  record: string,
  facts: Pick<RecordFrom, 'seed' | 'globalResolution' | 'water' | 'links'>,
  env: Record<string, string | undefined> = process.env,
): void {
  const from: RecordFrom = {
    generatorVersion: GENERATOR_VERSION,
    ...facts,
    given: previewGivenDigest ?? null,
    from: Number(env.FROM ?? 0),
    limit: env.LIMIT ? Number(env.LIMIT) : null,
    near: env.NEAR ?? null,
    paths: env.PATHS === '1',
    tuned: TUNING.filter((k) => env[k] !== undefined && env[k] !== '').map((k) => `${k}=${env[k]}`),
  };
  writeFileSync(fileOf(record), JSON.stringify(from, null, 2) + '\n');
}

/** The note beside `record`, or null where it has none. */
export function readRecordFrom(record: string): RecordFrom | null {
  const file = fileOf(record);
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as RecordFrom) : null;
}

/**
 * Why a record is not the app's for the world of this run, each a clause that follows its name
 * ("was made on generator 46, not 47"); none: it is the app's record, cut after `links` links.
 */
export function recordFaults(
  record: string,
  world: { seed: string; globalResolution: number; water: number },
): string[] {
  const from = readRecordFrom(record);
  if (!from)
    return [
      `does not say what it was made from (no ${fileOf(record)}: tools/alignment.preview.ts writes one beside a record it saves)`,
    ];
  const given = previewGivenDigest ?? null;
  const named = (d: string | null): string => (d ? `the history ${d}` : 'no history');
  return [
    ...(from.generatorVersion === GENERATOR_VERSION
      ? []
      : [`was made on generator ${from.generatorVersion}, not ${GENERATOR_VERSION}`]),
    ...(from.seed === world.seed ? [] : [`is of seed ${from.seed}, not ${world.seed}`]),
    ...(from.given === given
      ? []
      : [`was made with ${named(from.given)}, and GIVEN names ${named(given)}`]),
    ...(from.globalResolution === world.globalResolution
      ? []
      : [`was made on a global grid of ${from.globalResolution}, not ${world.globalResolution}`]),
    ...(from.water === world.water
      ? []
      : [`crosses the rivers of water version ${from.water}, not ${world.water}`]),
    ...(from.from === 0 && from.near === null
      ? []
      : [
          `is not the app's record cut after a link (${from.near === null ? '' : `NEAR=${from.near} `}FROM=${from.from}): its links have other numbers`,
        ]),
    ...(from.tuned.length === 0 ? [] : [`was laid with ${from.tuned.join(' ')}`]),
  ];
}
