/**
 * The old roads of a host (WP-3.8b) for the headless tools: laid on a world's own ground on this
 * thread, as the app's workers lay them, each end at the gate of the ruin the host has there.
 * `OLD_WAYS=<file>`, which `oldWays.preview.ts` writes (SAVE), gives them to the render previews.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deserialize } from 'node:v8';
import { dressOldWays } from '../src/render/oldWays';
import type { OldWayHost } from '../src/render/oldWays';
import type { WorldScene } from '../src/render/world/worldScene';
import { tileKeyString } from '../src/core/tiles';
import { fineReliefOf } from '../src/world/fineRelief';
import type { TileData } from '../src/world/gpu/tileSynth';
import type { Alignments } from '../src/world/networks/alignments';
import type { OldWay, OldWayPiece } from '../src/world/networks/oldWays';
import { tunnelRecords } from '../src/world/networks/tunnels';
import type { WalkedWorld } from '../src/world/open/walkHost';
import { siteGround, siteTiles } from '../src/world/sites/site';
import type { LaidSite, Site } from '../src/world/sites/site';
import { townsOf } from './hostSites';
import type { WalkabilityWorld } from './walkabilityWorld';

/** What the module of `SITES` gives beside its sites. */
export interface OldWayModule {
  sites: Site[];
  oldRoads: OldWay[];
  oldWayHost(placed: (key: string) => Promise<LaidSite | string | null>): OldWayHost;
}
export const readOldWays = async (module: string): Promise<OldWayModule> =>
  (await import(/* @vite-ignore */ resolve(module))) as OldWayModule;

/** The laid pieces of a file: the pieces, and the record whose `line` is a piece's place among them. */
export interface SavedOldWays {
  pieces: OldWayPiece[];
  record: Alignments;
}

/** Lays a host's site on the ground of a world with the roads of `al`. */
export function siteLayerOf(
  w: WalkabilityWorld,
  al: Alignments,
  { edits, synth }: Pick<WalkedWorld, 'edits' | 'synth'>,
): (site: Site) => Promise<{ got: LaidSite | string; ms: number; steps: number; worst: number }> {
  const { params, built } = w;
  const R = params.radius;
  const s = built.graph.settlements;
  const towns = townsOf(s);
  const fineRelief = fineReliefOf({
    seed: params.seed,
    radius: R,
    geology: synth.geology,
    maps: built.world.maps,
    mapsN: built.world.info.resolution,
    settlements: s,
    tunnels: tunnelRecords(al),
  });
  return async (site) => {
    const data = new Map<string, TileData>();
    for (const t of await w.tiles(siteTiles(site, R))) data.set(tileKeyString(t.key), t);
    const t0 = performance.now();
    const ground = siteGround(
      {
        radius: R,
        seed: params.seed,
        edits,
        fineRelief,
        tile: (k) => data.get(tileKeyString(k)),
        towns: (at, reach) => towns.filter((t) => at.distanceTo(t.dir) * R < reach + t.radius),
        forms: synth.bigForms?.forms,
      },
      site,
    );
    const run = site.lay(ground);
    // The longest piece the world view would have to do in one frame, the reading of the roads included.
    let worst = performance.now() - t0;
    for (let steps = 1; ; steps++) {
      const t = performance.now();
      const n = run.next();
      worst = Math.max(worst, performance.now() - t);
      if (n.done) return { got: n.value, ms: performance.now() - t0, steps, worst };
    }
  };
}

/** Gives the scene the old roads of `OLD_WAYS`, where it is set, once its world and sites are. */
export async function setHostOldWays(
  scene: WorldScene,
  today: readonly Alignments[] = [],
): Promise<void> {
  const file = process.env.OLD_WAYS;
  if (!file) return;
  const { pieces, record } = deserialize(readFileSync(file)) as SavedOldWays;
  const host = (await readOldWays(process.env.SITES!)).oldWayHost(() => Promise.resolve(null));
  const lines = dressOldWays(record, pieces, host, (sites) => scene.sites.addSites(sites), today);
  scene.addWalks([], null, lines);
}
