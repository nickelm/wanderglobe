/**
 * What an area is called: after the greatest thing in it that has a name, with a word for the land it
 * is. No two areas of a world share a name.
 */
import { rng } from '@nickelm/wanderglobe/core';
import type { BiomeName } from '../../history/snapshot/tables';
import { BIOMES } from '../../history/snapshot/tables';
import { Near } from './near';
import type { Area, DirectorWorld, NamedBy } from './types';

/** Words for the open country of a biome, after a place's name. */
const COUNTRY: Partial<Record<BiomeName, readonly string[]>> = {
  'ice sheet': ['Ice', 'Snows', 'Wastes'],
  tundra: ['Barrens', 'Fells', 'Wastes'],
  taiga: ['Pinewoods', 'Firs', 'Woods'],
  'temperate grassland': ['Fields', 'Meadows', 'Downs'],
  'temperate forest': ['Woods', 'Glades', 'Groves'],
  'temperate rainforest': ['Deepwood', 'Woods', 'Glens'],
  'cold desert': ['Wastes', 'Flats', 'Steppe'],
  'hot desert': ['Sands', 'Dunes', 'Wastes'],
  shrubland: ['Heath', 'Scrub', 'Slopes'],
  savanna: ['Plains', 'Grasslands', 'Range'],
  'tropical seasonal forest': ['Woods', 'Groves', 'Wilds'],
  'tropical rainforest': ['Jungle', 'Wilds', 'Canopy'],
  'alpine meadow': ['Heights', 'Alps', 'Fells'],
  'cloud forest': ['Mistwood', 'Woods', 'Heights'],
  mangrove: ['Swamps', 'Shallows', 'Mires'],
  'rocky desert': ['Barrens', 'Rocks', 'Wastes'],
  'red rock desert': ['Redlands', 'Rocks', 'Canyons'],
  'fog desert': ['Mists', 'Sands', 'Flats'],
  wetland: ['Marshes', 'Fens', 'Mires'],
  'moorland and heath': ['Moors', 'Heath', 'Downs'],
};
const ANY = ['Lands', 'Country', 'Reach', 'Wilds', 'Marches', 'Vale', 'Hollows', 'Rise'] as const;

/** Before a zone's name, for land in it where nothing else has one. */
const FAR = ['Outer', 'Far', 'Upper', 'Lower', 'Inner', 'Last', 'Bleak', 'Hidden', 'High'] as const;

/** What an area can be named by, the greatest first: `rank` weighs it against its distance. */
export interface Named {
  dir: readonly [number, number, number];
  by: Exclude<NamedBy, { kind: 'none' }>;
  name: string;
  /** Whether the name stands alone ("the Varden Moors") or wants a word after it. */
  whole: boolean;
  rank: number;
}

export function nameAreas(
  world: Pick<DirectorWorld, 'seed' | 'radius' | 'zones'>,
  areas: readonly Omit<Area, 'name' | 'by'>[],
  named: readonly Named[],
): Pick<Area, 'name' | 'by'>[] {
  const near = new Near(12_000, world.radius);
  for (const n of named) near.add(...n.dir);
  const r = rng(world.seed, 'nornir-director').fork('names');
  let last: string[] = [];
  const used = new Set<string>();
  const usedThing = new Set<number>();
  const usedZone = new Set<number>();
  const out: Pick<Area, 'name' | 'by'>[] = [];
  // The ways' areas come first in the list, so they have the first choice.
  for (const a of areas) {
    const zone = world.zones.records[a.zone];
    const biome = zone ? BIOMES[zone.biome]! : undefined;
    const turn = r.int(3);
    const own = (biome && COUNTRY[biome]) ?? ANY.slice(0, 3);
    const fresh = own.map((_, k) => own[(k + turn) % own.length]!);
    // Neighbors on a way should not all be Woods: the words just used come last.
    fresh.sort((p, q) => Number(last.includes(p)) - Number(last.includes(q)));
    const words = [...fresh, ...ANY];
    const take = (name: string, by: NamedBy): boolean => {
      if (used.has(name)) return false;
      used.add(name);
      out.push({ name, by });
      return true;
    };
    const things: { id: number; worth: number }[] = [];
    near.each(...a.dir, 0.75 * a.size, (id, d) => {
      if (!usedThing.has(id)) things.push({ id, worth: named[id]!.rank - (2 * d) / a.size });
    });
    things.sort((p, q) => q.worth - p.worth || p.id - q.id);
    const byThing = things.some(({ id }) => {
      const t = named[id]!;
      const ok = t.whole
        ? take(t.name, t.by)
        : words.some((word) => {
            if (!take(`${t.name} ${word}`, t.by)) return false;
            last = [last[1] ?? '', word];
            return true;
          });
      if (ok) usedThing.add(id);
      return ok;
    });
    if (byThing) continue;
    if (zone && !usedZone.has(a.zone) && take(zone.name, { kind: 'zone', index: a.zone })) {
      usedZone.add(a.zone);
      continue;
    }
    // Nothing here has a name left: after the nearest place that has one.
    const far: { id: number; d: number }[] = [];
    near.each(...a.dir, 3 * a.size + 20_000, (id, d) => {
      if (!named[id]!.whole) far.push({ id, d });
    });
    far.sort((p, q) => p.d - q.d || p.id - q.id);
    const byFar = far.some(({ id }) =>
      ANY.some((_, k) => take(`${named[id]!.name} ${ANY[(k + turn) % ANY.length]}`, named[id]!.by)),
    );
    if (byFar) continue;
    const base = (zone?.name ?? 'the Wilds').replace(/^the /i, '');
    const nobody: NamedBy = { kind: 'none' };
    if (FAR.some((_, k) => take(`${FAR[(k + turn) % FAR.length]} ${base}`, nobody))) continue;
    for (let k = 2; !take(`${FAR[0]} ${base} ${k}`, nobody); k++);
  }
  return out;
}
