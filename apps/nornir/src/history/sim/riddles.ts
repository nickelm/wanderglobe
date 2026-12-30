/**
 * What the world wonders about (WP-3.17): where the lost bell lies, what became of the heir nobody saw
 * again, why a town was found empty with its tables laid. The record knows each answer from the day
 * the question arises; the world has clues, told over the centuries in towns that have something to do
 * with it. Now and then somebody puts them together. Most are never answered, and wait for the player.
 */
import type { Cause, EntityRef, HistoryEvent, Participant, Riddle, RiddleKind } from '../record/types'; // prettier-ignore
import { OLD } from './persons';
import type { Sim } from './state';
import { fill, find, hintOf, nearest, now, treasuresOf, treasureWords } from './treasures';
import { phrase } from './wording';

export const RIDDLE_TUNING = {
  /** Chance that such an event leaves a question behind it, and the most of each kind. */
  heir: 0.2,
  fallen: 0.035,
  death: 0.02,
  copy: 0.007,
  most: { heir: 16, death: 12, 'empty town': 14, copy: 9, treasure: 60 },
  /** Years after the question in which each clue comes out: soon where people still live who know. */
  clue: {
    treasure: [
      [8, 90],
      [60, 260],
      [150, 480],
    ],
    heir: [
      [2, 12],
      [12, 25],
      [30, 60],
    ],
    'empty town': [
      [1, 12],
      [12, 60],
      [50, 260],
    ],
    death: [
      [1, 8],
      [4, 30],
      [18, 60],
    ],
    copy: [
      [10, 80],
      [60, 240],
    ],
  },
  /** Chance that somebody answers it once all clues have been told. */
  solved: 0.25,
} as const;

interface Open {
  rec: Riddle;
  /** Clues still to come: where, and how each is told. */
  left: { line: string; due: number }[];
  /** The settlement its answer has to do with. */
  at: number;
  words: Record<string, string>;
  /** What the clues follow from, in words. */
  how: string;
  treasure: number;
}
interface Store {
  all: Riddle[];
  open: Open[];
  seen: number;
  many: Map<RiddleKind, number>;
}
const store = new WeakMap<Sim, Store>();
function of(sim: Sim): Store {
  let x = store.get(sim);
  if (!x) store.set(sim, (x = { all: [], open: [], seen: 0, many: new Map() }));
  return x;
}
export const riddlesOf = (sim: Sim): Riddle[] => of(sim).all;

const TRADES = ['charcoal burner', 'ferryman', 'goatherd', 'lace maker', 'baker', 'gravedigger', 'bell ringer', 'bee keeper', 'schoolteacher', 'rope maker', 'innkeeper', 'miller']; // prettier-ignore

/** The clues of each kind, told in this order: `{at}` is where the answer lies, `{far}` a town elsewhere. */
const CLUES: Readonly<Record<RiddleKind, readonly (readonly string[])[]>> = {
  treasure: [
    ['A song that children sing at {far} says that {it} is “{hint}”', '{it} was asked after at {far}; the oldest there laughed and said that it was “{hint}”, as everybody knew', 'On the back of a bill at {far} somebody had written: “{hint}: {it}”', 'An old keeper told a grandchild at {far} that {it} was “{hint}”, and would say no more'],
    ['A letter came to light at {far}, in which somebody asks whether {it} is still at {place} “where we put it”', 'A map was sold at {far} with {place} marked on it and the words “{it}, if we live”'],
    ['A stranger with a spade was seen at {place} three nights running, and was gone when the moon was', '{place} has a saying, when something cannot be found, that it is “{hint}, with {it}”'],
  ],
  heir: [
    ['A child was left at {at} one winter with [a fur collar|a ring sewn into the hem|better grammar than the judge], and a family there took it in', 'It was said at {far} that {who} had been seen on the road to {at}, on foot'],
    ['A {trade} of {at} could name every ruler of {realm} in order, and [stopped before the last|wept at one of them]', 'A letter with the seal of {realm} came to a {trade} at {at}, who burned it and went back to work'],
    ['When the {trade} of {at} was buried, they found [the arms of {realm} worked into the shirt|a crown no larger than a child’s head under the floor|a list of guests for a coronation that never was]', 'The grave of a {trade} at {at} has {realm} cut on the underside of the stone; those who turned it over laid it down again'],
  ],
  'empty town': [
    ['A trader at {far} bought a [door|cradle|church chair] that a {trade} knew: it was from {gone}', 'Dogs came to {far} from the way of {gone}, well fed, and would not go back'],
    ['It was noticed at {at} that [nine|a dozen|forty] people there did not say where they had been born', '{at} buried somebody who asked, last of all, whether anybody had fed the hens at {gone}'],
    ['A chest came open at {at}, and in it lay {proof}'],
  ],
  death: [
    ['A cook of {realm} came to {far} and bought an inn, with gold, and never cooked again', 'The last words of {who} were known to the whole kitchen of {cap}, and nobody agreed on them: [“who poured this?”|“not the gray horse”|“tell my heir”]'],
    ['A physician at {far} wrote down what had been wrong with {who}, sealed it, and marked it not to be opened while the house ruled'],
    ['Somebody confessed in the temple of {at}, for an hour, about {who}; the priest [gave up the office the next day|slept well and said so]', 'The papers of {who} were read at {at}, and [one page had been cut out|it was all quite ordinary, down to the last bill]'],
  ],
  copy: [
    ['{it} at {place} was weighed, and weighs [a little more|a little less] than the oldest book says', 'Somebody wrote at {far} that {it} had been copied once, by [a pupil of its maker|order of the keepers], in case of thieves'],
    ['A mark was found on {it} at {other}, where no eye would look: {mark}'],
  ],
}; // prettier-ignore

/** Notes a question, with its answer; false where there are enough of its kind. */
function wonder(
  sim: Sim,
  kind: RiddleKind,
  e: HistoryEvent,
  at: number,
  x: { question: string; answer: string; words: Record<string, string>; how: string; about: EntityRef[]; treasure?: number; buried?: number }, // prettier-ignore
): boolean {
  const all = of(sim);
  const many = all.many.get(kind) ?? 0;
  const most = RIDDLE_TUNING.most[kind];
  // They are spread over the years, so that the last centuries have theirs.
  if (many >= Math.ceil((most * (sim.year + 300)) / (sim.end + 300))) return false;
  all.many.set(kind, many + 1);
  const r = sim.rng('riddles');
  const rec: Riddle = { id: all.all.length, kind, question: x.question, answer: x.answer, opened: e.id, clues: [], solved: -1, about: x.about }; // prettier-ignore
  all.all.push(rec);
  const steps = CLUES[kind];
  const skip = kind !== 'copy' && kind !== 'empty town' && r.chance(0.3) ? r.int(steps.length) : -1;
  all.open.push({
    rec,
    left: steps.flatMap((lines, k) => {
      const [soon, late] = RIDDLE_TUNING.clue[kind][k];
      let due = sim.year + r.range(soon, late);
      // What is told of an heir's life is told while it lasts, and the grave after it.
      if (x.buried !== undefined) due = k === 2 ? x.buried + r.int(3) : Math.min(due, x.buried);
      return k === skip ? [] : [{ line: phrase(sim, `clue ${kind} ${k}`, lines), due }];
    }),
    at,
    words: x.words,
    how: x.how,
    treasure: x.treasure ?? -1,
  });
  return true;
}

export function passRiddles(sim: Sim): void {
  const T = RIDDLE_TUNING;
  const r = sim.rng('riddles');
  const x = of(sim);
  for (const e of sim.events.slice(x.seen)) ask(sim, e);
  if (r.chance(T.copy)) copied(sim);
  for (const o of [...x.open]) {
    // What was lost has been found, by chance and without a clue.
    if (o.treasure >= 0 && o.rec.kind === 'treasure') {
      const p = now(treasuresOf(sim)[o.treasure]);
      if (p.event !== o.rec.opened) {
        o.rec.solved = p.event;
        x.open.splice(x.open.indexOf(o), 1);
        continue;
      }
    }
    if (o.left.length === 0 ? sim.year % 10 === 0 : sim.year >= o.left[0].due) clue(sim, o);
  }
  x.seen = sim.events.length;
}

const role = (e: HistoryEvent, name: string): number => {
  const ref = e.who.find((w) => w.role === name)?.ref;
  return ref ? Number(ref.slice(ref.indexOf('/') + 1)) : -1;
};
const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Whether an event leaves a question behind it. */
function ask(sim: Sim, e: HistoryEvent): void {
  const T = RIDDLE_TUNING;
  const r = sim.rng('riddles');
  if (e.kind === 'treasure-lost') {
    const t = treasuresOf(sim)[role(e, 'treasure')];
    const p = now(t);
    if (p.event !== e.id || !p.where) return;
    const it = treasureWords(t);
    wonder(sim, 'treasure', e, p.settlement, {
      question: `Where is ${it}?`,
      answer: `It lies ${p.where}.`,
      words: { it, place: `{settlement/${p.settlement}}`, hint: hintOf(p.where) },
      how: `${it} was gone`,
      about: [`treasure/${t.id}`, `settlement/${p.settlement}`],
      treasure: t.id,
    });
  } else if (e.kind === 'usurpation' && r.chance(T.heir)) {
    const realm = role(e, 'realm');
    // An heir old enough to come back with an army does so, and then nobody has to wonder.
    if (!sim.realms[realm].pretender)
      missing(sim, e, role(e, 'heir'), realm, 'who should have ruled');
  } else if (e.kind === 'realm-falls' && r.chance(T.fallen)) {
    const who = role(e, 'ruler');
    const realm = role(e, 'fallen');
    if (who >= 0 && realm >= 0 && sim.persons[who].rec.died < 0) missing(sim, e, who, realm, 'the last to rule'); // prettier-ignore
  } else if (e.kind === 'accession' && r.chance(T.death)) death(sim, e);
  else if (e.kind === 'settlement-abandoned' && sim.settlements[e.settlement!].spent === 'gone')
    vanished(sim, e);
}

function missing(sim: Sim, e: HistoryEvent, who: number, realm: number, what: string): void {
  const r = sim.rng('riddles');
  const p = sim.persons[who];
  if (p.rec.died >= 0) return;
  const from = sim.settlements[sim.realms[realm].rec.capitals.at(-1)!.settlement];
  const at = nearest(sim, from, 250 + r.int(900));
  if (at < 0) return;
  const trade = phrase(sim, 'heir trade', TRADES);
  const they = p.rec.sex === 'f' ? 'She' : 'He';
  const long = p.ends - sim.year;
  const answer = `${they} was taken to {settlement/${at}} and lived there as ${/^[aeiou]/.test(trade) ? 'an' : 'a'} ${trade}, and died in ${p.ends}, ${p.ends - p.rec.born >= OLD ? 'old and well thought of' : long < 8 ? 'before anybody could be told' : 'without having told anybody but one'}.`; // prettier-ignore
  wonder(sim, 'heir', e, at, {
    question: `What became of {person/${who}}, ${what} {realm/${realm}}?`,
    answer,
    words: { who: `{person/${who}}`, realm: `{realm/${realm}}`, trade },
    how: `{person/${who}} had not been seen since`,
    buried: p.ends,
    about: [`person/${who}`, `realm/${realm}`, `settlement/${at}`],
  });
}

function death(sim: Sim, e: HistoryEvent): void {
  const r = sim.rng('riddles');
  const old = role(e, 'predecessor');
  const next = role(e, 'ruler');
  const realm = role(e, 'realm');
  if (old < 0 || next < 0 || realm < 0 || sim.persons[old].rec.deathEvent !== e.id) return;
  const { rec } = sim.persons[old];
  if (rec.death === 'of age' || !rec.death) return;
  const live = sim.realms[realm];
  const cap = `{settlement/${live.capital}}`;
  const foe = [...live.neighbors.keys()].filter((x) => sim.isAlive(x)).sort((a, b) => a - b);
  const u = r.nextFloat();
  const answer =
    u < 0.35 && sim.age(next) > 15
      ? `It was no accident: {person/${next}} had paid for it, and was sorry only that it took so long.`
      : u < 0.65 && foe.length > 0
        ? `Somebody in the pay of {realm/${r.pick(foe)}} saw to it.`
        : 'There was nothing behind it. People had wanted there to be.';
  const at = nearest(sim, sim.settlements[live.capital], 300);
  if (at < 0) return;
  wonder(sim, 'death', e, at, {
    question: `Did {person/${old}} of {realm/${realm}} really die ${rec.death}?`,
    answer,
    words: { who: `{person/${old}}`, realm: `{realm/${realm}}`, cap },
    how: `{person/${old}} had died ${rec.death}`,
    about: [`person/${old}`, `person/${next}`, `realm/${realm}`],
  });
}

function vanished(sim: Sim, e: HistoryEvent): void {
  const gone = sim.settlements[e.settlement!];
  const at = nearest(sim, gone, 900);
  if (at < 0) return;
  const to = `{settlement/${at}}`;
  const [why, proof] = phrase(sim, 'vanished', [
    `They owed three years of taxes. They went by night to ${to}, a few at a time, and swore not to speak of it#the tax rolls of {gone}, with every name crossed out by a different hand`,
    `They had found something in the well and stopped it up, and did not want to live beside it. They went to ${to}#a plan of the well of {gone}, with one word on it, scratched out`,
    `Somebody there had killed a messenger, and nobody would say who. They all left together so that nobody could be asked, and most went to ${to}#a messenger’s bag, with the letters unopened, addressed to {gone}`,
    `They had been told in a dream, all of them the same night, to go to ${to}. It was the miller who had told them, through a pipe in the wall, and he bought the land#a long clay pipe and the title to all the fields of {gone}`,
  ]).split('#');
  wonder(sim, 'empty town', e, at, {
    question: `Where did the people of {settlement/${gone.rec.id}} go?`,
    answer: `${why}.`,
    words: { gone: `{settlement/${gone.rec.id}}`, proof: proof.replace('{gone}', `{settlement/${gone.rec.id}}`) }, // prettier-ignore
    how: `{settlement/${gone.rec.id}} had been found empty`,
    about: [`settlement/${gone.rec.id}`, `settlement/${at}`],
  });
}

/** A second one turns up of something there is only one of. */
function copied(sim: Sim): void {
  const r = sim.rng('riddles');
  const kept = treasuresOf(sim).filter((t) => now(t).state === 'kept' && t.kind !== 'chair');
  if (kept.length === 0) return;
  const t = r.pick(kept);
  if (of(sim).all.some((x) => x.kind === 'copy' && x.about.includes(`treasure/${t.id}`))) return;
  const s = sim.settlements[now(t).settlement];
  const to = s.state === 'ruined' ? -1 : nearest(sim, s, 900);
  if (to < 0) return;
  const it = treasureWords(t);
  const [a, b] = [`{settlement/${s.rec.id}}`, `{settlement/${to}}`];
  const x = sim.emit('treasure-tale', s.rec.region, upper(phrase(sim, 'copy', [`${b} showed its people ${it}, and so did ${a}, on the same day`, `Pilgrims to ${it} at ${a} met pilgrims to ${it} at ${b} on the road, and there was a fight`])), { // prettier-ignore
    who: [['treasure', `treasure/${t.id}`]],
    because: [{ event: now(t).event, how: `it was kept at ${a}` }, { fact: 'nobody had ever seen both at once' }],
    settlement: s.rec.id,
    weight: 0.08,
  }); // prettier-ignore
  s.rec.events.push(x.id);
  const maker = `{person/${t.maker}}`;
  wonder(sim, 'copy', x, s.rec.id, {
    question: `Which is the true ${t.kind} {treasure/${t.id}}, the one at ${a} or the one at ${b}?`,
    answer: `The one at ${a}. The other was made by a pupil of ${maker}, who thought it the better of the two.`,
    words: { it, place: a, other: b, mark: 'the sign of the maker, and under it that of a pupil' },
    how: `there were two of ${it}`,
    about: [`treasure/${t.id}`, `settlement/${s.rec.id}`, `settlement/${to}`],
    treasure: t.id,
  });
}

function clue(sim: Sim, o: Open): void {
  const T = RIDDLE_TUNING;
  const r = sim.rng('riddles');
  const { rec } = o;
  const x = of(sim);
  if (o.left.length === 0) {
    x.open.splice(x.open.indexOf(o), 1);
    if (!r.chance(T.solved) || rec.clues.length < 2) return;
    const clues: Cause[] = rec.clues.slice(-2).map((event, k) => ({ event, how: k === 0 ? 'one thing had been known for a long time' : 'the other had not been thought to belong to it' })); // prettier-ignore
    if (rec.kind === 'treasure') {
      find(sim, treasuresOf(sim)[o.treasure], clues);
      rec.solved = now(treasuresOf(sim)[o.treasure]).event;
      return;
    }
    const at = standing(sim, o.at);
    if (at < 0) return;
    const e = said(sim, 'riddle-solved', at, phrase(sim, 'solved', [
      `A clerk at {settlement/${at}} laid what was known side by side, and had it: ${soft(rec.answer)}`, `Somebody at {settlement/${at}} asked the right question of the right old woman: ${soft(rec.answer)}`,
    ]), clues, rec); // prettier-ignore
    rec.solved = e.id;
    return;
  }
  const { line } = o.left.shift()!;
  const near = standing(sim, o.at);
  const far = near < 0 ? -1 : nearest(sim, sim.settlements[near], 1500);
  if (near < 0 || far < 0) return;
  // A clue that names the place of the answer is told there, and else where it turned up.
  const [first] = line.match(/\{(at|place|far|other|cap)\}/) ?? [''];
  const at = first === '{far}' ? far : near;
  if (line.includes('{place}') && first === '{place}' && sim.settlements[o.at].state === 'ruined') return; // prettier-ignore
  const words = { ...o.words, at: `{settlement/${near}}`, far: `{settlement/${far}}` };
  const last = rec.clues.at(-1);
  const e = said(
    sim,
    'riddle-clue',
    at,
    upper(fill(line.replace('{trade}', o.words.trade ?? 'carpenter'), words)),
    [
      { event: rec.opened, how: o.how },
      ...(last !== undefined ? [{ event: last, how: 'people had begun to talk of it again' }] : []),
    ],
    rec,
  );
  rec.clues.push(e.id);
}
const soft = (s: string): string => s.replace(/\.$/, '');

/** A town, or the nearest that still stands. */
const standing = (sim: Sim, id: number): number =>
  sim.settlements[id].state === 'ruined' ? nearest(sim, sim.settlements[id], 1500) : id;

function said(sim: Sim, kind: 'riddle-clue' | 'riddle-solved', at: number, text: string, because: readonly Cause[], rec: Riddle): HistoryEvent {
  const s = sim.settlements[at];
  const who: [string, Participant['ref']][] = rec.about.filter((x) => x.startsWith('treasure/')).map((x) => ['treasure', x]); // prettier-ignore
  const e = sim.emit(kind, s.rec.region, text, { who, because, settlement: at, weight: kind === 'riddle-clue' ? 0.05 : 0.15 }); // prettier-ignore
  s.rec.events.push(e.id);
  return e;
} // prettier-ignore
