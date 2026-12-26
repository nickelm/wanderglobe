/**
 * The trails up the peaks near a place, for the tools that make the opening's last stages themselves
 * (WP-2.124a): `trailsNear` lays them over a tool's world with the app's own layer
 * (`PeakTrailLayer`), its workers threads (`walkWorkers.ts`); `trailsAt` makes the world, its roads
 * round the place and the trails, and keeps both beside the tools' worlds.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { latLonToDirection } from '../src/core/coords';
import { DEG, KM } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { ALIGNMENT_VERSION } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import type { WalkedWorld } from '../src/world/open/walkHost';
import { trailLayerOf } from '../src/world/open/worldTrails';
import { TRAIL_REACH } from '../src/world/walk';
import type { LaidTrail } from '../src/world/walk';
import { TRAIL_VERSION } from '../src/world/walk/trailRecord';
import { GENERATOR_VERSION } from '../src/world/worldStore';
import { WalkWorkers } from '../src/workers/walkPool';
import { walkabilityWorld } from './walkabilityWorld';
import type { WalkabilityWorld } from './walkabilityWorld';
import { nodeWalkWorkers } from './walkWorkers';

/** The roads laid round a place before its trails: every road and footpath they may read (m). */
export const ROADS_ROUND = 45 * KM;

/** Lays the trails within `reach` m of `dir`. */
export async function trailsNear(
  world: WalkedWorld & { key: string },
  dir: Readonly<Vec3d>,
  reach = TRAIL_REACH,
): Promise<LaidTrail[]> {
  const bundle = mkdtempSync(join(tmpdir(), 'wanderglobe-walk-'));
  (await nodeWalkWorkers(1, bundle)).dispose();
  const layer = trailLayerOf(world, { store: null, runner: () => new WalkWorkers(1) });
  if (!layer) return [];
  layer.pace = 3;
  layer.near(dir, reach);
  await layer.idle();
  const { blocked } = layer.progress;
  if (blocked > 0) console.warn(`${blocked} trails wait for roads that are not laid`);
  const trails = layer.laid();
  layer.dispose();
  rmSync(bundle, { recursive: true });
  return trails;
}

/** The direction of `place`: `lat,lon` (deg) or a settlement's name. */
export function placeOf(world: WalkabilityWorld, place: string): Vec3d {
  const [lat, lon] = place.split(',').map(Number);
  if (Number.isFinite(lat) && Number.isFinite(lon))
    return latLonToDirection(lat! * DEG, lon! * DEG);
  const s = world.built.graph.settlements;
  const i = s.names.findIndex((n) => n.toLowerCase() === place.trim().toLowerCase());
  if (i < 0) throw new Error(`No settlement ${place}`);
  return new Vec3d(s.points[i * 3]!, s.points[i * 3 + 1]!, s.points[i * 3 + 2]!);
}

/** A place's trails, and the roads and footpaths they were laid with. */
export interface TrailsAt {
  at: Vec3d;
  alignments: Alignments;
  trails: LaidTrail[];
}

/** The trails near `place` (`placeOf`) of seed `seed`: minutes the first time, then read back. */
export async function trailsAt(seed: string, place: string): Promise<TrailsAt> {
  const what = `${seed}/${place}/${ALIGNMENT_VERSION}/${TRAIL_VERSION}`;
  const name = createHash('sha256').update(`${GENERATOR_VERSION}/${what}`).digest('hex');
  const file = join(tmpdir(), 'wanderglobe-tools-worlds', `trails-${name.slice(0, 24)}.v8`);
  if (existsSync(file)) {
    const kept = deserialize(readFileSync(file)) as TrailsAt;
    return { ...kept, at: new Vec3d(kept.at.x, kept.at.y, kept.at.z) };
  }
  const world = await walkabilityWorld(seed, { kept: true });
  const at = placeOf(world, place);
  const opened = { ...(await world.open(at, ROADS_ROUND)), key: world.key };
  const trails = await trailsNear(opened, at);
  const made: TrailsAt = { at, alignments: opened.alignments!, trails };
  writeFileSync(file, serialize(made));
  return made;
}
