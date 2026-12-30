/**
 * The tribes of the present day (D-1015): people no realm rules, neighbors of one culture, with a
 * name, a home and a past of their own. They stand outside the factions, and how they meet each
 * one beside them follows from what its realms did there and from whom both pray to.
 */
import type { ConceptId } from '../../naming/types';
import { counted } from '../chronicle/prose';
import type { Cause, Faction, HistoryEvent, Tribe } from '../record/types';
import { peopleConcepts } from './culture';
import type { Sim } from './state';

export const TRIBE_TUNING = {
  /** Fewest people of a district and districts of a tribe. */
  people: 25,
  regions: 3,
  /** Years a wrong is held against the grandchildren of those who did it. */
  grudge: 150,
  /** Years after their realm's end in which others may still come for their land. */
  fresh: 25,
} as const;

export function gatherTribes(sim: Sim, factions: readonly Faction[]): Tribe[] {
  const { land, ground } = sim;
  const free = (i: number): boolean =>
    sim.owner[i] < 0 && sim.culture[i] >= 0 && sim.people[i] >= TRIBE_TUNING.people;
  const factionOf = new Map(factions.flatMap((f) => f.regions.map((i) => [i, f.id] as const)));
  const out: Tribe[] = [];
  const seen = new Set<number>();
  for (let from = 0; from < land.count; from++) {
    if (seen.has(from) || !free(from)) continue;
    const regions = [from];
    seen.add(from);
    for (let k = 0; k < regions.length; k++)
      for (const w of ground.ways[regions[k]]) {
        if (w.bySea || seen.has(w.to) || !free(w.to)) continue;
        if (sim.culture[w.to] !== sim.culture[from]) continue;
        seen.add(w.to);
        regions.push(w.to);
      }
    if (regions.length < TRIBE_TUNING.regions) continue;
    out.push(tribe(sim, out.length, regions, factions, factionOf));
  }
  return out;
}

function tribe(
  sim: Sim,
  id: number,
  regions: number[],
  factions: readonly Faction[],
  factionOf: ReadonlyMap<number, number>,
): Tribe {
  const home = regions.reduce((a, b) => (sim.people[b] > sim.people[a] ? b : a));
  regions.sort((a, b) => a - b);
  const culture = sim.cultures[sim.culture[home]].rec;
  const faith = mainFaith(sim, regions);
  const origin = originOf(sim, home);
  const e = sim.emit(
    'tribe-named',
    home,
    `The {culture/${culture.id}} of {region/${home}} answered to no realm; with ${counted(regions.length - 1, 'other district')} they kept their own law, and were called {tribe/${id}}`,
    {
      who: [
        ['tribe', `tribe/${id}`],
        ['people', `culture/${culture.id}`],
      ],
      because: origin,
      effects: [{ what: 'founded', ref: `tribe/${id}` }],
      weight: 0.15,
    },
  );
  const clan: readonly ConceptId[] = ['clan', 'people'];
  const name = sim.names.coin({
    entity: `tribe/${id}`,
    type: 'people',
    language: sim.tongue(culture.id),
    year: sim.year,
    reason: { event: e.id },
    licensed: [...peopleConcepts(sim, home, culture.traits), ...clan.map((c) => [c, 2] as const)],
  }).id;
  return {
    id,
    name,
    kind: culture.people,
    culture: culture.id,
    faith,
    home,
    regions,
    people: Math.round(regions.reduce((sum, i) => sum + sim.people[i], 0)),
    origin,
    event: e.id,
    stances: stancesOf(sim, regions, faith, factions, factionOf),
    text: `A tribe of the {culture/${culture.id}}, ${sim.raceOf(culture.id)} by birth, in ${counted(regions.length, 'district')} no realm rules`,
  };
}

function mainFaith(sim: Sim, regions: readonly number[]): number {
  const sum = new Map<number, number>();
  for (const i of regions) sum.set(sim.faith[i], (sum.get(sim.faith[i]) ?? 0) + sim.people[i]);
  return [...sum].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
}

/** Why nobody rules them: the realm that did is gone from there, or none ever came. */
function originOf(sim: Sim, home: number): Cause[] {
  const lord = nearestLord(sim, home);
  const log = sim.ownerLog.done();
  let last = -1;
  for (let k = 0; k < log.region.length; k++)
    if (log.region[k] === home && log.value[k] >= 0) last = log.value[k];
  if (last >= 0)
    return [
      { event: sim.lastOwnerEvent[home], how: `{realm/${last}} had ruled there until then` },
      {
        fact:
          sim.year - sim.events[sim.lastOwnerEvent[home]].year <= TRIBE_TUNING.fresh
            ? 'no other lord has come for the land yet'
            : lord,
      },
    ];
  const seat = sim.seatOf(home);
  return [
    seat >= 0
      ? { event: sim.settlements[seat].rec.states[0].event, how: 'they had settled there' }
      : {
          event: sim.cultures[sim.culture[home]].rec.bornEvent,
          how: `they came of the {culture/${sim.culture[home]}}`,
        },
    { fact: `no realm had ever ruled their home; ${lord}` },
  ];
}

/** How far the next crown is, in words. */
function nearestLord(sim: Sim, home: number): string {
  const far = sim.ground.reach([home]);
  let best = -1;
  for (const live of sim.living)
    if (best < 0 || far[live.capitalRegion] < far[sim.realms[best].capitalRegion]) best = live.id;
  if (best < 0 || far[sim.realms[best].capitalRegion] === Infinity)
    return 'no road or ship leads from there to any crown';
  const live = sim.realms[best];
  const days = Math.max(1, Math.round(far[live.capitalRegion] / 30));
  const so = days > 3 ? 'its arm does not reach so far' : 'it has not come for their land';
  return `the nearest crown is that of {realm/${best}}, ${counted(days, 'day')} away, and ${so}`;
}

function stancesOf(
  sim: Sim,
  regions: readonly number[],
  faith: number,
  factions: readonly Faction[],
  factionOf: ReadonlyMap<number, number>,
): Tribe['stances'] {
  const mine = new Set(regions);
  const beside = new Set<number>();
  for (const i of regions)
    for (const w of sim.ground.ways[i]) {
      const f = factionOf.get(w.to);
      if (f !== undefined) beside.add(f);
    }
  /** What an event did to them, by a realm of the faction: the last such, −1 for none. */
  const wrongBy = (f: Faction): HistoryEvent | undefined => {
    for (let k = sim.events.length - 1; k >= 0; k--) {
      const e = sim.events[k];
      if (e.year < sim.year - TRIBE_TUNING.grudge) return undefined;
      if (!mine.has(e.region) || !WRONGS.has(e.kind)) continue;
      if (e.who.some((x) => x.role === 'attacker' && f.realms.some((r) => x.ref === `realm/${r}`)))
        return e;
    }
    return undefined;
  };
  return [...beside]
    .sort((a, b) => a - b)
    .map((id) => {
      const f = factions[id];
      const wrong = wrongBy(f);
      if (wrong) {
        const by = wrong.who.find((x) => x.role === 'attacker')!.ref;
        return {
          faction: id,
          stance: 'hostile',
          because: `{${by}} brought war to their country in ${wrong.year}`,
          event: wrong.id,
        };
      }
      if (faith >= 0 && faith === f.faith)
        return { faction: id, stance: 'friendly', because: `both hold to the {faith/${faith}}` };
      return {
        faction: id,
        stance: 'wary',
        because:
          faith >= 0 && f.faith >= 0
            ? `they hold to the {faith/${faith}}, and the others to the {faith/${f.faith}}`
            : 'its realms have come up to their fields',
      };
    });
}
const WRONGS = new Set<HistoryEvent['kind']>(['settlement-sacked', 'conquest', 'battle', 'siege']);
