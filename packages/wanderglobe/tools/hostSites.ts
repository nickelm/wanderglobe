/**
 * `SITES=<module>`: what a host puts on the world by its own rules (P-079), for the headless tools.
 * The module exports `sites` (`Site[]`); Nornir's ruins and mounds of seed 1983 are
 * `apps/nornir/tools/history/sites.ts`, which wants GIVEN, the world as that history settled it.
 */
import { resolve } from 'node:path';
import { Vec3d } from '../src/core/vec3d';
import { setHostOldWays } from './hostOldWays';
import type { WorldScene } from '../src/render/world/worldScene';
import type { SettlementList } from '../src/world/graph/graph';
import { builtUpRadius } from '../src/world/graph/urban';
import type { Site, SiteTown } from '../src/world/sites/site';

export async function readSites(module: string): Promise<Site[]> {
  return ((await import(/* @vite-ignore */ resolve(module))) as { sites: Site[] }).sites;
}

/** The settlements a site keeps clear of, as `showWorld` has them. */
export const townsOf = (s: Pick<SettlementList, 'population' | 'points'>): SiteTown[] =>
  Array.from(s.population, (people, i) => ({
    dir: new Vec3d(s.points[3 * i]!, s.points[3 * i + 1]!, s.points[3 * i + 2]!),
    radius: builtUpRadius(people),
  }));

/** Gives the scene the sites of `SITES`, where it is set, once its world is. */
export async function setHostSites(
  scene: WorldScene,
  settlements: Pick<SettlementList, 'population' | 'points'>,
): Promise<void> {
  if (!process.env.SITES) return;
  scene.sites.setTowns(townsOf(settlements));
  scene.sites.setSites(await readSites(process.env.SITES));
  await setHostOldWays(scene);
}
