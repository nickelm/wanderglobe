/**
 * The historian: from a snapshot of the world and a seed to three thousand years of history.
 *
 * One pass over the years. Lives, wars, plagues and the shards move year by year; people, borders
 * and dealings every five years; cultures, faiths and the samples every twenty-five. The same
 * snapshot and seed give the same record, byte for byte: all chance comes from named streams, one
 * a stage, and all arithmetic from `maths.ts`.
 */
import { createNaming } from '../../naming';
import type { HistoryOptions, HistoryRecord } from '../record/types';
import { RECORD_FORMAT, RECORD_VERSION } from '../record/types';
import type { HistorySnapshot } from '../snapshot/format';
import { tellAges } from './ages';
import { countStrata, nestle, tend } from './below';
import { useCaves } from './caves';
import { befall, harvests } from './crises';
import { driftCultures, foundSchools, learnCrafts } from './culture';
import { digRoads } from './deepRoads';
import { doDeeds } from './deeds';
import { formFactions } from './factions';
import { keep, trouble } from './halls';
import { stockNames } from './gazetteer';
import { rememberHeirlooms } from './heirlooms';
import { considerWorks, labor, wear } from './greatWorks';
import { moveFaiths, raiseCults } from './faiths';
import { Land } from './land';
import {
  closeCultures,
  countAbove,
  divideCultures,
  findHome,
  foundPeoples,
  growPeoples,
  growSettlements,
  peopleUnder,
  settleHomelands,
} from './peoples';
import { closePersons } from './persons';
import {
  dealWithNeighbors,
  passYears,
  raiseChiefs,
  raiseCrowns,
  sampleRealms,
  spreadRealms,
  strainRealms,
  surveyBorders,
  weighRealms,
} from './realms';
import { tellSchools } from './schools';
import { dropShards, nameShards, noteKeepers, spreadCorruption, stirShards } from './shards';
import { SAMPLE_YEARS, Sim, TICK, YEARS } from './state';
import { leaveTraces } from './traces';
import { keepAqueducts } from './aqueducts';
import { keepEstates } from './estates';
import { passRiddles, riddlesOf } from './riddles';
import { liveTowns } from './towns';
import { passTreasures, treasuresOf } from './treasures';
import { gatherTribes } from './tribes';
import { beginWars, campaign } from './wars';
import { buildWorks } from './works';

export function simulateHistory(
  snapshot: Readonly<HistorySnapshot>,
  options: HistoryOptions = {},
): HistoryRecord {
  const seed = String(options.seed ?? snapshot.source.seed);
  const end = options.years ?? YEARS;
  const land = new Land(snapshot);
  const sim = new Sim(land, createNaming(seed), seed, end);
  const homes = findHome(sim);

  // Year 0: the god breaks, the shards fall, and the peoples come through the dark.
  foundPeoples(sim, homes);
  const sundering = sim.emit(
    'sundering',
    -1,
    'The god broke, and the old world ended in one night',
    {
      because: [{ fact: 'why it broke, no two peoples tell alike' }],
      weight: 1,
    },
  );
  sim.god = sim.names.coin({
    entity: 'god/0',
    type: 'god',
    language: sim.language(0),
    year: 0,
    reason: { event: sundering.id },
    licensed: [
      ['god', 3],
      ['sky', 1],
      ['light', 1],
      ['father', 0.6],
      ['mother', 0.6],
      ['broken', 0.5],
    ],
  }).id;
  dropShards(sim, sundering.id);
  spreadCorruption(sim);
  settleHomelands(sim, sundering.id);
  nameShards(sim);

  const sampleYears: number[] = [];
  const people: number[] = [];
  const under: number[] = [];
  const corruption: number[] = [];
  const sample = (): void => {
    sampleYears.push(sim.year);
    for (const p of sim.people) people.push(Math.round(p));
    for (let i = 0; i < land.count; i++) under.push(Math.round(peopleUnder(sim, i)));
    for (const c of sim.corruption) corruption.push(Math.round(c * 255));
  };
  sample();

  for (sim.year = 1; sim.year <= end; sim.year++) {
    const { year } = sim;
    befall(sim);
    stirShards(sim);
    passYears(sim);
    campaign(sim);
    labor(sim);
    liveTowns(sim);
    if (year % TICK === 0) {
      spreadCorruption(sim);
      harvests(sim);
      sim.under.buy();
      growPeoples(sim);
      nestle(sim);
      trouble(sim);
      keep(sim);
      growSettlements(sim);
      digRoads(sim);
      raiseChiefs(sim);
      surveyBorders(sim);
      spreadRealms(sim);
      weighRealms(sim);
      strainRealms(sim);
      surveyBorders(sim);
      tend(sim);
      raiseCrowns(sim);
      dealWithNeighbors(sim);
      if (year < end) beginWars(sim);
      wear(sim);
      considerWorks(sim);
      buildWorks(sim);
      useCaves(sim);
      noteKeepers(sim);
    }
    if (year % SAMPLE_YEARS === 0) {
      driftCultures(sim);
      foundSchools(sim);
      learnCrafts(sim);
      divideCultures(sim, homes);
      moveFaiths(sim);
      raiseCults(sim);
      sim.names.advance(year);
      sample();
      sampleRealms(sim);
      options.onProgress?.(year / end, year);
    }
    doDeeds(sim, homes.ring);
    keepEstates(sim);
    passTreasures(sim);
    passRiddles(sim);
    keepAqueducts(sim);
  }
  sim.year = end;

  countStrata(sim);
  surveyBorders(sim);
  countAbove(sim);
  // Who lives in which settlement was counted once more, and so who lives under the ground.
  if (sampleYears[sampleYears.length - 1] === end)
    for (let i = 0, at = under.length - land.count; i < land.count; i++)
      under[at + i] = Math.round(peopleUnder(sim, i));
  const { schools, hybrids } = tellSchools(sim);
  const factions = formFactions(sim, schools);
  const tribes = gatherTribes(sim, factions);
  const traces = leaveTraces(sim);
  const ages = tellAges(sim);
  const heirlooms = rememberHeirlooms(sim);
  stockNames(sim);
  closePersons(sim);
  closeCultures(sim);

  return {
    format: RECORD_FORMAT,
    version: RECORD_VERSION,
    seed,
    snapshot: snapshot.digest,
    startYear: 0,
    endYear: end,
    god: sim.god,
    names: [...sim.names.names],
    languages: [...sim.names.languages],
    lexicons: sim.names.languages.map((l) => sim.names.lexicon(l.id)),
    events: sim.events,
    shards: sim.shards.map((x) => x.rec),
    schools,
    hybrids,
    heirlooms,
    treasures: treasuresOf(sim),
    riddles: riddlesOf(sim),
    cultures: sim.cultures.map((x) => x.rec),
    faiths: sim.faiths.map((x) => x.rec),
    settlements: sim.settlements.map((x) => x.rec),
    realms: sim.realms.map((x) => x.rec),
    dynasties: sim.dynasties,
    persons: sim.persons.map((x) => x.rec),
    wars: sim.wars,
    treaties: sim.treaties,
    factions,
    tribes,
    traces,
    deeds: sim.deeds,
    features: sim.features,
    caves: [...sim.caves.values()].sort((a, b) => a.cave - b.cave),
    works: sim.works.map((x) => x.rec),
    halls: [...sim.halls.values()].map((x) => x.rec).sort((a, b) => a.settlement - b.settlement),
    deepRoads: sim.deepRoads,
    tenancies: sim.tenancies,
    ages,
    regions: {
      owner: sim.ownerLog.done(),
      culture: sim.cultureLog.done(),
      faith: sim.faithLog.done(),
      below: {
        owner: sim.belowLog.owner.done(),
        culture: sim.belowLog.culture.done(),
        faith: sim.belowLog.faith.done(),
      },
      sampleYears: Int16Array.from(sampleYears),
      people: Uint32Array.from(people),
      under: Uint32Array.from(under),
      minority: Int16Array.from(sim.minority),
      minorityShare: Uint8Array.from(sim.minorityShare, (x, i) =>
        sim.minority[i] >= 0 && sim.culture[i] >= 0 ? Math.round(255 * x) : 0,
      ),
      corruption: Uint8Array.from(corruption),
      capacity: Float32Array.from(land.naturalCapacity),
      capacityNow: Float32Array.from(sim.ground.capacity),
      changes: [...sim.ground.changes],
    },
  };
}
