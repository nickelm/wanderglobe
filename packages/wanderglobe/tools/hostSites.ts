/**
 * `SITES=<module>`: what a host puts on the world by its own rules (P-079), for the headless tools.
 * The module exports `sites` (`Site[]`) and may export `more`, further ones that ask for the towns and
 * for where the others stand, and `field`, which gives the sites without number
 * (`SiteField`; FIELD=0 leaves them out); Nornir's ruins and mounds of seed 1983 are
 * `apps/nornir/tools/history/sites.ts`, which wants GIVEN, the world as that history settled it.
 */
import { resolve } from 'node:path';
import { Vec3d } from '../src/core/vec3d';
import type { Alignments } from '../src/world/networks/alignments';
import { setHostOldWays } from './hostOldWays';
import type { WorldScene } from '../src/render/world/worldScene';
import type { SettlementList } from '../src/world/graph/graph';
import { builtUpRadius } from '../src/world/graph/urban';
import type { LaidSite, Site, SiteField, SiteTown } from '../src/world/sites/site';

/** What became of a site by its key, as `SiteLayer.answer` tells it. */
export type Answer = (key: string) => LaidSite | string | null;

/** The host's field of sites, null where it has none or FIELD=0. */
export async function readField(module: string, answer: Answer): Promise<SiteField | null> {
  const { field } = (await import(/* @vite-ignore */ resolve(module))) as {
    field?: (answer: Answer) => SiteField;
  };
  return process.env.FIELD === '0' || !field ? null : field(answer);
}

export async function readSites(module: string): Promise<Site[]> {
  return ((await import(/* @vite-ignore */ resolve(module))) as { sites: Site[] }).sites;
}

/** What the host lays only once the towns of the world and its other sites' places are known. */
export async function readMore(
  module: string,
  towns: readonly SiteTown[],
  answer: Answer,
): Promise<Site[]> {
  const { more } = (await import(/* @vite-ignore */ resolve(module))) as {
    more?: (towns: readonly SiteTown[], answer: Answer) => Site[];
  };
  return more?.(towns, answer) ?? [];
}

/** The settlements a site keeps clear of, as `showWorld` has them. */
export const townsOf = (s: Pick<SettlementList, 'population' | 'points'>): SiteTown[] =>
  Array.from(s.population, (people, i) => ({
    dir: new Vec3d(s.points[3 * i]!, s.points[3 * i + 1]!, s.points[3 * i + 2]!),
    radius: builtUpRadius(people),
  }));

/** Gives the scene the sites of `SITES`, where it is set, once its world is; `today`: its roads and tracks. */
export async function setHostSites(
  scene: WorldScene,
  settlements: Pick<SettlementList, 'population' | 'points'>,
  today: readonly Alignments[] = [],
): Promise<void> {
  if (!process.env.SITES) return;
  scene.sites.setTowns(townsOf(settlements));
  scene.sites.setSites(await readSites(process.env.SITES));
  scene.sites.addSites(
    await readMore(process.env.SITES, townsOf(settlements), (key) => scene.sites.answer(key)),
  );
  scene.sites.setField(await readField(process.env.SITES, (key) => scene.sites.answer(key)));
  await setHostOldWays(scene, today);
}
