/**
 * What caves were good for: a home, a shrine, a refuge in a bad year, a place for the dead, and,
 * where the land has been laid waste, the lair of something that has no business near a farm. One
 * use at a time, each begun and ended by an event.
 */
import { lairsOf } from './beings';
import { splitRef } from '../chronicle/prose';
import { ramp } from '../maths';
import type {
  Cause,
  CaveHistory,
  CaveUse,
  EntityRef,
  EventKind,
  HistoryEvent,
} from '../record/types';
import { landWords } from './peoples';
import type { Cave } from './land';
import { draw } from './state';
import type { Blow, LiveSettlement, Sim } from './state';
import { DWELLS } from './under';

export const CAVE_LIFE = {
  /** Chance a step that a people driven from their houses hide in a cave near them. */
  refuge: 0.3,
  /** Years they stay, at most, in steps, and the longest it takes something to move in after a blow. */
  stays: [5, 15],
  shrine: 0.004,
  burial: 0.05,
  /** A step, where the ground is waste or turned by a shard. */
  lair: 0.012,
  /** Chance a step that a lair is cleared, where there are people to do it. */
  cleared: 0.1,
  /** Years a cave stands empty before someone finds another use for it. */
  rest: 60,
} as const;

/** Kinds of event people hide from. */
const FLED: ReadonlySet<EventKind> = new Set([
  'settlement-sacked',
  'battle',
  'siege',
  'conquest',
  'plague',
  'eruption',
]);

/** A cave's place in the record, with a name from whoever lives by it; it is made at its first use. */
function known(sim: Sim, cave: Cave, event: number, culture: number): CaveHistory {
  let rec = sim.caves.get(cave.id);
  if (rec) return rec;
  const words = landWords(sim, cave.region).map(([c, w]) => [c, w * 0.5] as const);
  const name = sim.names.coin({
    entity: `cave/${cave.id}`,
    type: 'cave',
    language: sim.tongue(culture),
    year: sim.year,
    reason: { event },
    licensed: [
      ['cave', 5],
      ['deep', 1 + ramp(cave.length, 800, 5000)],
      ['dark', 1],
      ...(cave.water > 0.6 ? ([['spring', 1.5]] as const) : []),
      ...(cave.kind === 'sea cave' ? ([['sea', 2], ['seal', 1]] as const) : []),
      ...(cave.kind === 'lava tube' ? ([['fire', 1.5], ['black', 1]] as const) : []),
      ...words,
    ],
  }); // prettier-ignore
  rec = {
    cave: cave.id,
    region: cave.region,
    dir: [...cave.dir],
    names: [{ year: sim.year, name: name.id }],
    uses: [],
  };
  sim.caves.set(cave.id, rec);
  return rec;
}

const now = (rec: CaveHistory | undefined): CaveHistory['uses'][number] | undefined => {
  const last = rec?.uses.at(-1);
  return last && last.to < 0 ? last : undefined;
};

function begin(
  sim: Sim,
  cave: Cave,
  use: CaveUse,
  event: number,
  of: { by?: EntityRef; being?: string },
  culture = sim.culture[cave.region],
): void {
  const rec = known(sim, cave, event, culture);
  const before = now(rec);
  if (before) [before.to, before.end] = [sim.year, event];
  rec.uses.push({ use, from: sim.year, to: -1, event, end: -1, ...of });
}

/** A people came through the dark after the sundering in a cave; it was theirs until they left it. */
export function openCave(sim: Sim, cave: number, event: number): void {
  const at = sim.land.caves[cave];
  begin(sim, at, 'refuge', event, { by: `culture/${sim.culture[at.region]}` });
}

/** A settlement in a cave: its founding says which. */
export function makeHome(sim: Sim, s: LiveSettlement, settlers: number, e: HistoryEvent): void {
  if (s.rec.cave < 0) return;
  const cave = sim.land.caves[s.rec.cave];
  const being = now(sim.caves.get(cave.id))?.being;
  begin(sim, cave, 'home', e.id, { by: `settlement/${s.rec.id}` }, settlers);
  const at = `{cave/${cave.id}}`;
  if (being) e.text += `, once they had driven ${being} out of ${at}`;
  else if (s.rec.kind === 'cave') e.text = e.text.replace(/ in a cave$/, ` in ${at}`);
  else e.text += `, where ${at} opens`;
  e.effects.push({ what: 'changed', ref: `cave/${cave.id}`, text: 'became a home' });
}

export function leaveHome(sim: Sim, s: LiveSettlement, event: number): void {
  const use = s.rec.cave >= 0 ? now(sim.caves.get(s.rec.cave)) : undefined;
  if (use?.use === 'home') [use.to, use.end] = [sim.year, event];
}

/** Every few years: who moves into the caves, and who moves out. */
export function useCaves(sim: Sim): void {
  const r = sim.rng('caves');
  for (const cave of sim.land.caves) {
    const rec = sim.caves.get(cave.id);
    const use = now(rec);
    if (use) {
      if (use.use !== 'home') leave(sim, cave, use);
      continue;
    }
    const last = rec?.uses.at(-1);
    const roll = r.nextFloat();
    if (sim.culture[cave.region] < 0 || sim.people[cave.region] < 60) continue;
    if (last && sim.year - last.to < CAVE_LIFE.rest) continue;
    for (const find of [hide, hallow, bury, haunt]) if (find(sim, cave, roll)) break;
  }
}

function tell(
  sim: Sim,
  kind: 'cave-used' | 'cave-left',
  cave: Cave,
  text: string,
  because: Cause[],
  who: (readonly [string, EntityRef])[],
  word: string,
  weight: number,
): HistoryEvent {
  return sim.emit(kind, cave.region, text, {
    who,
    because,
    effects: [{ what: 'changed', ref: `cave/${cave.id}`, text: word }],
    weight,
  });
}

/** The blow of these last years that a people would hide from. */
const fresh = (sim: Sim, region: number): Blow | undefined =>
  sim.blows[region].findLast(
    (b) => sim.year - b.year < 5 && b.force >= 0.3 && FLED.has(sim.events[b.event].kind),
  );

const HIDING = [
  '{they} took their beds and beasts and hid in {cave}',
  '{they} walled up the mouth of {cave} behind them and lived there by lamplight',
  '{they} drove their goats into {cave} at night and kept no fire that could be seen',
  '{they} carried their old and their seed corn up to {cave}',
] as const;

function hide(sim: Sim, cave: Cave, roll: number): boolean {
  const blow = roll < CAVE_LIFE.refuge && cave.length > 200 ? fresh(sim, cave.region) : undefined;
  // Who lives in halls or dwellings bars the door, and has no need of a cave.
  if (!blow || DWELLS[sim.kindIn(cave.region)!] !== 'above') return false;
  // A cave that had served before is told of again only when nobody remembers the last time.
  if (!sim.isNews(`refuge/${cave.id}`, 200)) return false;
  const people = `culture/${sim.culture[cave.region]}` as const;
  const e = tell(
    sim,
    'cave-used',
    cave,
    sim
      .rng('refuges')
      .pick(HIDING)
      .replace('{they}', `The people of ${sim.place(cave.region)}`)
      .replace('{cave}', `{cave/${cave.id}}`),
    [{ event: blow.event, how: blow.how }],
    [['settler', people]],
    'became a refuge',
    0.06,
  );
  begin(sim, cave, 'refuge', e.id, { by: people });
  return true;
}

function hallow(sim: Sim, cave: Cave, roll: number): boolean {
  const { region } = cave;
  const faith = sim.faith[region];
  if (faith < 0) return false;
  const { piety } = sim.cultures[sim.culture[region]].rec.traits;
  if (roll < 1 - CAVE_LIFE.shrine * (1 + piety)) return false;
  const holy = `faith/${faith}` as const;
  const what =
    cave.water > 0.6
      ? 'water dripped there in the dark, year in, year out'
      : cave.kind === 'sea cave'
        ? 'the sea could be heard breathing at the back of it'
        : 'no sound came in there from outside';
  const e = tell(
    sim,
    'cave-used',
    cave,
    `Priests of {${holy}} set lamps in {cave/${cave.id}} and made a shrine of it`,
    [
      { event: sim.lastFaithEvent[region], how: `{${holy}} had come to ${sim.place(region)}` },
      { fact: what },
    ],
    [['faith', holy]],
    'became a shrine',
    0.08,
  );
  begin(sim, cave, 'shrine', e.id, { by: holy });
  return true;
}

function bury(sim: Sim, cave: Cave, roll: number): boolean {
  const { rec } = sim.cultures[sim.culture[cave.region]];
  if (!/\bcaves\b/.test(rec.burial) || cave.kind === 'sea cave') return false;
  if (roll < 0.5 || roll > 0.5 + CAVE_LIFE.burial) return false;
  const people = `culture/${rec.id}` as const;
  const e = tell(
    sim,
    'cave-used',
    cave,
    `The {${people}} of ${sim.place(cave.region)} began to lay their dead in {cave/${cave.id}}`,
    [
      { event: sim.lastCultureEvent[cave.region], how: `the land was the {${people}}'s now` },
      { fact: `they buried their dead ${rec.burial}` },
    ],
    [['people', people]],
    'became a place for the dead',
    0.05,
  );
  begin(sim, cave, 'burial', e.id, { by: people });
  return true;
}

/** What moves into a cave nobody watches, where the land suits it (P-054). */
function tenant(sim: Sim, cave: Cave): string {
  const { land } = sim;
  const s = land.s.regions;
  const { region } = cave;
  const cold = ramp(s.temperature[region], 6, -6);
  const [wood, chill, open, rock] = lairsOf(sim.baseIn(region));
  const beings: [string, number][] = [
    [wood, 1 + s.forest[region]],
    [chill, 0.3 + cold],
    [open, 0.6 + 0.5 * cold],
    [rock, 1.5 * land.ruggedness(region)],
    ['a band of robbers', sim.waste[region] > 0.1 ? 1.5 : 0.3],
  ];
  return beings[draw(sim.rng('lairs'), beings.map((x) => x[1]))][0]; // prettier-ignore
}

function haunt(sim: Sim, cave: Cave, roll: number): boolean {
  const { region } = cave;
  const [blow] = sim.causesOf(sim.blows[region], 1, 0.25);
  const wild = Math.max(sim.waste[region], sim.corruption[region]);
  if (!blow || cave.length < 150) return false;
  if (roll < 0.7 || roll > 0.7 + CAVE_LIFE.lair * (1 + 2 * wild)) return false;
  const being = tenant(sim, cave);
  const e = tell(
    sim,
    'cave-used',
    cave,
    `${being[0].toUpperCase()}${being.slice(1)} moved into {cave/${cave.id}}, and nobody took the way past it after dark`,
    [blow, { fact: 'fewer people went about there than before' }],
    [],
    'became a lair',
    0.07,
  );
  begin(sim, cave, 'lair', e.id, { being });
  return true;
}

/** The end of a use: the danger is past, the faith or the people are others, somebody dares. */
function leave(sim: Sim, cave: Cave, use: CaveHistory['uses'][number]): void {
  const r = sim.rng('leaving');
  const { region } = cave;
  const at = `{cave/${cave.id}}`;
  const begun = { event: use.event, how: '' };
  const end = (
    text: string,
    because: Cause[],
    who: (readonly [string, EntityRef])[],
    word: string,
    weight: number,
  ): void => {
    // A people or a faith that is gone by now takes part in nothing.
    const here = who.filter(([, ref]) => {
      const [kind, id] = splitRef(ref);
      // A faith without a district is told of as gone at the next count, and was gone from then on.
      return kind === 'faith'
        ? sim.faiths[id].rec.died < 0 && sim.faiths[id].regions > 0
        : sim.cultures[id].rec.died < 0;
    });
    const e = tell(sim, 'cave-left', cave, text, because, here, word, weight);
    [use.to, use.end] = [sim.year, e.id];
  };
  const gone = sim.culture[region] < 0;
  const turned = sim.lastCultureEvent[region];
  switch (use.use) {
    case 'refuge': {
      const [least, most] = CAVE_LIFE.stays;
      const stayed = sim.year - use.from;
      if (stayed < least || (stayed < most && !r.chance(0.5))) return;
      const people = use.by!;
      if (gone)
        end(`Nobody was left of those who had hidden in ${at}`, [{ event: turned, how: 'the last people of the land were gone' }], [['settler', people]], 'stood empty again', 0.05); // prettier-ignore
      else
        end(
          `The last of those who had hidden in ${at} went back to their fields`,
          [{ ...begun, how: 'they had only gone there for the bad years' }],
          [['settler', people]],
          'stood empty again',
          0.03,
        );
      return;
    }
    case 'shrine': {
      if (use.by === `faith/${sim.faith[region]}`) return;
      const now = sim.faith[region];
      end(
        `The lamps that burned for {${use.by!}} in ${at} went out`,
        [
          {
            event: sim.lastFaithEvent[region],
            how:
              now >= 0
                ? `the people there had turned to {faith/${now}}`
                : `nobody there kept {${use.by!}} any more`,
          },
        ],
        [['faith', use.by!]],
        'was a shrine no more',
        0.05,
      );
      return;
    }
    case 'burial': {
      if (use.by === `culture/${sim.culture[region]}`) return;
      end(
        `Nobody laid their dead in ${at} any more, and its mouth was closed with stones`,
        [
          {
            event: turned,
            how: gone
              ? 'the last people of the land were gone'
              : `the people there were the {culture/${sim.culture[region]}} now`,
          },
        ],
        [['people', use.by!]],
        'was closed',
        0.04,
      );
      return;
    }
    case 'lair': {
      if (gone || sim.people[region] < 150 || !r.chance(CAVE_LIFE.cleared)) return;
      const being = use.being!.replace(/^an? /, 'the ');
      const how = being === 'the band of robbers' ? 'broke up' : 'drove out';
      end(
        `The people of ${sim.place(region)} went to ${at} with torches and ${how} ${being}`,
        [
          { ...begun, how: `${being} had come there` },
          { fact: 'it had cost every farm round it some of its beasts' },
        ],
        [['people', `culture/${sim.culture[region]}`]],
        'was free again',
        0.09,
      );
      return;
    }
  }
}
