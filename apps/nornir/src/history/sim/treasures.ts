/**
 * Things with a history of their own (WP-3.17): some eighty crowns, bells, books and the like in a
 * world, each made for a reason, carried off, hidden, given away, lost and now and then found. What a
 * realm lost it wants back, and a war may have that among its causes. Whatever still lies somewhere
 * at the present day lies in one place, and the record says where.
 */
import type { Cause, HistoryEvent, Participant, Treasure, TreasureKind } from '../record/types';
import type { ConceptId } from '../../naming/types';
import { apartKm } from './spots';
import { makePerson } from './persons';
import { draw } from './state';
import type { LiveRealm, LiveSettlement, Sim } from './state';
import { choose, phrase } from './wording';

export const TREASURE_TUNING = {
  /** Chance a year of one being made, and the most a world has. */
  made: 0.042,
  most: 95,
  /** Chances a year: that one kept somewhere goes on to another place or has a tale told of it, and that a hidden one is found. */
  goes: 0.0021,
  tale: 0.0016,
  found: 0.0008,
  /** Chance that whoever takes its town in war sends for it. */
  conquered: 0.55,
  /** Years a realm goes on wanting what was carried off. */
  wanted: 160,
} as const;

type Place = Treasure['places'][number];

interface KindWords {
  kind: TreasureKind;
  weight: number;
  like: readonly ConceptId[];
  /** How it was made: `{it}` with its name, `{maker}`, `{at}`. */
  made: readonly string[];
  /** What is told of it while it is kept. */
  tale: readonly string[];
}
const KINDS: readonly KindWords[] = [
  { kind: 'crown', weight: 1, like: ['golden', 'king', 'bright', 'oath'],
    made: ['{maker} made {it} at {at}, of nine kinds of [wood|metal|leaf]', '{it} was forged at {at} by {maker}, who was paid by weight and made it heavy'],
    tale: ['{it} was tried on by a kitchen maid of {at}, and it fitted her', 'One stone of {it} at {at} turned out to be glass, and nobody could say since when'] },
  { kind: 'bell', weight: 1.4, like: ['great', 'bright', 'long', 'dawn'],
    made: ['{maker} cast {it} at {at} from [the spears of a beaten army|every copper pot in the town|a mold that had failed twice]', '{it} was cast at {at}; {maker}, who had cast it, went deaf that week and died content'],
    tale: ['{it} rang at {at} by itself, one still night, and the town has never agreed on what for', '{it} cracked at {at} in a hard frost, and has been rung [with a wooden hammer|only for the dead] since'] },
  { kind: 'book', weight: 1.4, like: ['oath', 'old', 'first', 'long'],
    made: ['{maker} finished {it} at {at} after [thirty|forty] years, and began it again', '{maker} of {at} wrote down {it}, which has every [law|song|star|plant|road] that anybody could tell of', '{it} was written at {at} by {maker}, who left the last page empty and said why on the page before'],
    tale: ['A page was cut out of {it} at {at}, with a sharp knife and great care', 'A child at {at} colored in the pictures of {it}, and later readers have been grateful'] },
  { kind: 'sword', weight: 1, like: ['swift', 'battle', 'iron', 'victory'],
    made: ['{maker} forged {it} at {at} from [iron that had fallen from the sky|a plowshare|the nails of a wrecked ship]', '{maker} of {at} made {it}, broke the mold, and made spoons from then on'],
    tale: ['{it} was drawn at {at} in a quarrel over a [card game|dog], and the one who drew it was made to thresh with it'] },
  { kind: 'cup', weight: 1.1, like: ['golden', 'deep', 'oath', 'bright'],
    made: ['{maker} of {at} turned {it} from [the root of a tree that lightning had struck|a single piece of amber|horn and silver]', '{it} was made at {at} by {maker}, for two people to drink from at once'],
    tale: ['{it} was drunk from at {at} by two families who had not spoken for three generations, and they began to shout again at once'] },
  { kind: 'horn', weight: 0.8, like: ['long', 'battle', 'brave', 'free'],
    made: ['{maker} of {at} bound {it} in silver; what beast had carried it nobody could say', '{it} was carved at {at} by {maker}, with the whole town on it, everybody recognizable'],
    tale: ['{it} was blown at {at} for a joke, and four hundred people turned out with spears'] },
  { kind: 'cloak', weight: 0.8, like: ['bright', 'great', 'king', 'dark'],
    made: ['{maker} and [six|nine|twelve] others wove {it} at {at}, and one thread in it is hair', '{it} was made at {at} of [feathers|otter skins|red silk that had come over the sea] by {maker}'],
    tale: ['Moths got into {it} at {at}, and it was darned by the best hand in the country, which can be seen if one knows where to look'] },
  { kind: 'harp', weight: 0.8, like: ['bright', 'long', 'old', 'free'],
    made: ['{maker} of {at} built {it} from [a gallows|a cradle|the door of a drowned house], and it was never out of tune', '{it} was made at {at} by {maker}, who could not play'],
    tale: ['A stranger played {it} at {at} for one evening, and people who had been there named their children after the tune'] },
  { kind: 'lamp', weight: 0.8, like: ['bright', 'dawn', 'first', 'golden'],
    made: ['{maker} made {it} at {at}, and lit it, and it was not let go out for [ninety|a hundred] years', '{it} was blown at {at} by {maker} from [green|blue|smoky] glass, and what is written round it can be read only when it burns'],
    tale: ['{it} went out at {at}, and the one who had been asleep beside it lit it again and told nobody for forty years'] },
  { kind: 'chair', weight: 0.6, like: ['king', 'strong', 'old', 'stone'],
    made: ['{maker} of {at} carved {it} from one oak, and every ruler who sat in it complained of it', '{it} was made at {at} by {maker}, too high for anybody’s feet to touch the floor'],
    tale: ['{it} was found to have a drawer, at {at}, and in the drawer was an apple, quite fresh'] },
]; // prettier-ignore
const WORD: Readonly<Record<TreasureKind, string>> = {
  crown: 'the crown', bell: 'the bell', book: 'the book', sword: 'the sword', cup: 'the cup', horn: 'the horn',
  cloak: 'the cloak', harp: 'the harp', lamp: 'the lamp', chair: 'the chair',
}; // prettier-ignore
/** "the bell {treasure/3}". */
export const treasureWords = (t: Treasure): string => `${WORD[t.kind]} {treasure/${t.id}}`;

/** What one is made for, by the event it followed. */
const OCCASIONS: Partial<Record<HistoryEvent['kind'], [weight: number, how: string]>> = {
  'war-ends': [3, 'it was to be remembered that the war was over'],
  'empire-proclaimed': [6, 'an empire has to have something to show'],
  'crown-taken': [3, 'the new crown wanted things that looked old'],
  'faith-founded': [6, 'the new faith had nothing yet that could be shown to anybody'],
  conversion: [0.6, 'those who had taken up the faith wanted to give it something'],
  marriage: [2.5, 'there was a wedding to be paid for'],
  'work-finished': [3, 'there was copper and silver left when the work was done'],
  'realm-founded': [1, 'the realm was new, and had a good deal of loot and nothing to put it in'],
  'settlement-refounded': [0.4, 'the town had come back to life'],
  'hall-retaken': [5, 'they were at home again'],
  famine: [0.8, 'the hunger was over, and thanks were owed'],
  plague: [2, 'those who had lived through the sickness had sworn to'],
  battle: [0.3, 'it had been promised before the battle'],
};

/** Where a thing is hidden or lost, and how the songs say it. */
const HIDING: readonly (readonly [where: string, hint: string])[] = [
  ['down the well of {at}', 'where the whole town drinks'], ['under the third step of the temple of {at}', 'where everybody treads and nobody looks'],
  ['in a grave at {at} with somebody else’s name on it', 'with one who never was'], ['behind the ovens of the bakehouse at {at}', 'where it is never winter'],
  ['in the marsh below {at}, tied to a millstone', 'where the frogs have it'], ['in a wall at {at}, behind the only stones laid without mortar', 'behind the dry stones'],
  ['under the roots of the oldest tree at {at}', 'in the hand of the oldest one in town'], ['in the lowest cellar of {at}, under the apples', 'under the apples'],
  ['in a hollow way an hour from {at}, under a cairn of seven stones', 'where seven lie on one'],
]; // prettier-ignore
const LOSING: readonly (readonly [where: string, hint: string])[] = [
  ['at the bottom of the ford below {at}', 'under the water that people walk through'], ['in a ditch by the road from {at}', 'beside the road and lower than the road'],
  ['under the burned beams of the temple at {at}', 'under black wood'], ['in a badger’s sett above {at}', 'in the house of a gray neighbor'], ['in a peat bog half a day from {at}', 'where nothing rots'],
  ['in the rafters of a barn at {at}', 'where the swallows nest'], ['in the ash heap behind the smithy of {at}', 'where every fire of the town ends'],
  ['under a stable floor at {at}, below a hundred winters of straw', 'under the feet of oxen'], ['in a fox hole under the boundary stone of {at}', 'on the line and below it'],
  ['in the hollow of a dead elm on the common of {at}', 'in a trunk that nobody can carry'],
]; // prettier-ignore
/** How the songs put it, for a thing that lies `where`. */
export function hintOf(where: string): string {
  const line = where.replace(/\{settlement\/\d+\}/g, '{at}');
  return [...HIDING, ...LOSING].find(([w]) => w === line)![1];
}

interface Live {
  rec: Treasure;
  /** It was taken from this realm, by an event that a war may name. */
  taken: { from: number; at: number; event: number; year: number } | null;
  /** The last change of lords it has lived through where it is kept. */
  lord: number;
  /** The lines told of it so far: none is told of it twice while there is another. */
  told: Set<string>;
}
const store = new WeakMap<
  Sim,
  { list: Live[]; seen: number; occasions: { e: HistoryEvent; at: number }[] }
>();
const of = (
  sim: Sim,
): { list: Live[]; seen: number; occasions: { e: HistoryEvent; at: number }[] } => {
  let x = store.get(sim);
  if (!x) store.set(sim, (x = { list: [], seen: 0, occasions: [] }));
  return x;
};
export const treasuresOf = (sim: Sim): Treasure[] => of(sim).list.map((x) => x.rec);

export const now = (t: Treasure): Place => t.places[t.places.length - 1];

function tell(
  sim: Sim,
  kind: HistoryEvent['kind'],
  t: Treasure,
  at: number,
  text: string,
  because: readonly Cause[],
  who: readonly [string, Participant['ref']][] = [],
): HistoryEvent {
  const { region } = sim.settlements[at].rec;
  const e = sim.emit(kind, region, text.charAt(0).toUpperCase() + text.slice(1), {
    who: [['treasure', `treasure/${t.id}`], ...who],
    because,
    effects: [],
    weight: kind === 'treasure-tale' ? 0.05 : 0.12,
    ...(sim.settlements[at].state === 'ruined' ? {} : { settlement: at }),
  });
  if (sim.settlements[at].state !== 'ruined') sim.settlements[at].rec.events.push(e.id);
  return e;
}

function put(
  sim: Sim,
  t: Treasure,
  state: Place['state'],
  at: number,
  event: number,
  where?: string,
): void {
  const { region } = sim.settlements[at].rec;
  t.places.push({ year: sim.year, event, state, settlement: at, region, realm: sim.owner[region], ...(where ? { where } : {}) }); // prettier-ignore
}
export const fill = (line: string, x: Readonly<Record<string, string>>): string =>
  line.replace(/\{([a-z]+)\}/g, (_, key: string) => x[key]);
/** How it came to be where it is: the cause of what happens to it next. */
const before = (t: Treasure): Cause => {
  const p = now(t);
  return {
    event: p.event,
    how: p.where ? `it had lain ${p.where}` : `it was kept at {settlement/${p.settlement}}`,
  };
};

export function passTreasures(sim: Sim): void {
  const T = TREASURE_TUNING;
  const r = sim.rng('treasures');
  const x = of(sim);
  const fresh = sim.events.slice(x.seen);
  const at = new Map<number, Live[]>();
  for (const l of x.list) {
    const p = now(l.rec);
    if (p.state !== 'kept') continue;
    const list = at.get(p.settlement);
    if (list) list.push(l);
    else at.set(p.settlement, [l]);
  }
  for (const e of fresh) {
    if (OCCASIONS[e.kind]) x.occasions.push({ e, at: sim.year });
    if (e.kind === 'settlement-sacked' || e.kind === 'siege')
      for (const l of at.get(e.settlement ?? -1) ?? []) plunder(sim, l, e);
    if (e.kind === 'war-ends') comeHome(sim, x.list, e);
  }
  for (const l of x.list) {
    const p = now(l.rec);
    if (p.state === 'kept') {
      const s = sim.settlements[p.settlement];
      const lord = sim.lastOwnerEvent[p.region];
      if (s.state === 'ruined') leftBehind(sim, l, s);
      else if (lord !== l.lord) {
        l.lord = lord;
        if (lord > p.event && r.chance(T.conquered)) plunder(sim, l, sim.events[lord]);
      } else if (r.chance(T.goes)) goOn(sim, l, s);
      else if (r.chance(T.tale)) story(sim, l, s);
    } else if (p.state !== 'gone' && sim.year - p.year > 25 && r.chance(T.found)) find(sim, l.rec);
  }
  x.occasions = x.occasions.filter((o) => sim.year - o.at <= 12);
  if (x.list.length < T.most && sim.year > 60 && r.chance(T.made)) make(sim, x.occasions);
  x.seen = sim.events.length;
}

function make(sim: Sim, occasions: readonly { e: HistoryEvent }[]): void {
  const r = sim.rng('treasures');
  const k = draw(r, occasions.map(({ e }) => OCCASIONS[e.kind]![0])); // prettier-ignore
  if (k < 0) return;
  const { e } = occasions[k];
  // Where the realm that had cause sits, or the town it happened at.
  const ref = e.who.find(
    (w) => w.role === 'victor' || w.role === 'realm' || w.role === 'party',
  )?.ref;
  const live = ref?.startsWith('realm/') ? sim.realms[Number(ref.slice(6))] : null;
  const at = live && live.rec.died < 0 ? live.capital : sim.seatOf(e.region);
  if (at < 0 || sim.settlements[at].state === 'ruined' || sim.culture[sim.settlements[at].rec.region] < 0) return; // prettier-ignore
  const culture = sim.culture[sim.settlements[at].rec.region];
  const kind = KINDS[draw(r, KINDS.map((x) => x.weight))]; // prettier-ignore
  const maker = makePerson(sim, { culture, age: 30 + r.int(35) });
  const list = of(sim).list;
  const id = list.length;
  const event = sim.events.length;
  const name = sim.names.coin({
    entity: `treasure/${id}`,
    type: 'heirloom',
    language: sim.tongue(culture),
    year: sim.year,
    reason: { event },
    licensed: kind.like.map((c) => [c, 1] as const),
  }).id;
  const t: Treasure = { id, kind: kind.kind, name, culture, maker: maker.rec.id, made: sim.year, event, places: [] }; // prettier-ignore
  list.push({
    rec: t,
    taken: null,
    lord: sim.lastOwnerEvent[sim.settlements[at].rec.region],
    told: new Set(),
  });
  const line = phrase(sim, `made ${kind.kind}`, kind.made);
  tell(sim, 'treasure-made', t, at, fill(line, { it: treasureWords(t), maker: `{person/${maker.rec.id}}`, at: `{settlement/${at}}` }), [{ event: e.id, how: OCCASIONS[e.kind]![1] }], [['maker', `person/${maker.rec.id}`]]); // prettier-ignore
  put(sim, t, 'kept', at, event);
}

/** The town it was kept in has been taken: it is carried off, or somebody was quicker. */
function plunder(sim: Sim, l: Live, e: HistoryEvent): void {
  const t = l.rec;
  if (now(t).event >= e.id || now(t).state !== 'kept') return;
  const attacker = e.who.find((w) => w.role === 'attacker')?.ref;
  const live = attacker ? sim.realms[Number(attacker.slice(6))] : null;
  const s = sim.settlements[now(t).settlement];
  // A siege that failed takes nothing.
  if (!live || (e.kind !== 'settlement-sacked' && !e.effects.some((x) => x.what === 'gained'))) return; // prettier-ignore
  const r = sim.rng('treasures');
  const it = treasureWords(t);
  const from = `{settlement/${s.rec.id}}`;
  const because: Cause[] = [{ event: e.id, how: e.kind === 'settlement-sacked' ? `${from} had been sacked` : `${from} had been taken` }, before(t)]; // prettier-ignore
  const u = r.nextFloat();
  const to = live.capital;
  if (u < 0.5 && live.rec.died < 0 && sim.settlements[to].state !== 'ruined' && to !== s.rec.id) {
    const lines = [
      `{to} had {it} carried off from {from} to {cap}, [on a cart drawn by prisoners|under a load of hay|wrapped in the banner of the town]`,
      `The soldiers of {to} took {it} from {from}, and it was shown to the people of {cap} [for a copper a head|on a pole|as if it had always been theirs]`,
    ];
    const old = now(t).realm;
    const x = tell(sim, 'treasure-moved', t, to, fill(phrase(sim, 'carried off', lines), { it, from, to: `{realm/${live.id}}`, cap: `{settlement/${to}}` }), because, [['realm', `realm/${live.id}`]]); // prettier-ignore
    put(sim, t, 'kept', to, x.id);
    l.taken = old >= 0 && old !== live.id ? { from: old, at: s.rec.id, event: x.id, year: sim.year } : null; // prettier-ignore
    if (l.taken && sim.isAlive(old)) sim.relation(old, live.id).opinion -= 0.15;
    return;
  }
  if (u < 0.86) {
    hide(sim, l, s, because, [
      'When the gate of {from} went, {it} was not in its place, and [two priests swore they had never heard of it|the one who had the key had swallowed it|only one person knew why]',
      'Somebody at {from} hid {it} before the soldiers came up the stairs, and was killed on the way down',
      'The keepers of {it} at {from} put it away by night and drew lots for who should know where; [the one who drew the short straw was dead by morning|they are all in one grave]',
    ]); // prettier-ignore
    return;
  }
  const x = tell(sim, 'treasure-lost', t, s.rec.id, fill(phrase(sim, 'destroyed', [
    'Soldiers broke up {it} at {from} and [shared it by weight|threw what was left of it at the dogs]', '{it} was burned at {from}, by somebody who [was cold|could not read|had been told not to touch it]',
  ]), { it, from }), because); // prettier-ignore
  put(sim, t, 'gone', s.rec.id, x.id);
}

function hide(
  sim: Sim,
  l: Live,
  s: LiveSettlement,
  because: readonly Cause[],
  lines: readonly string[],
): void {
  const t = l.rec;
  const from = `{settlement/${s.rec.id}}`;
  const x = tell(sim, 'treasure-lost', t, s.rec.id, fill(phrase(sim, `hid ${lines[0].slice(0, 20)}`, lines), { it: treasureWords(t), from }), because); // prettier-ignore
  put(
    sim,
    t,
    'hidden',
    s.rec.id,
    x.id,
    fill(
      phrase(
        sim,
        'hiding',
        HIDING.map(([w]) => w),
      ),
      { at: from },
    ),
  );
  l.taken = null;
}

/** Its town has been left. */
function leftBehind(sim: Sim, l: Live, s: LiveSettlement): void {
  const t = l.rec;
  const r = sim.rng('treasures');
  const from = `{settlement/${s.rec.id}}`;
  const end = s.rec.states[s.rec.states.length - 1].event;
  const because: Cause[] = [{ event: end, how: `${from} lay empty` }];
  const to = nearest(sim, s, 400);
  if (to >= 0 && r.chance(0.5)) {
    const x = tell(sim, 'treasure-moved', t, to, fill(phrase(sim, 'taken along', [
      'Those who left {from} took {it} along, and it was hung up at {to}', 'The last cart from {from} had {it} on it, and came to {to} [after dark|with one wheel gone]',
      '{to} took in the people of {from} on condition that they brought {it}',
    ]), { it: treasureWords(t), from, to: `{settlement/${to}}` }), because); // prettier-ignore
    put(sim, t, 'kept', to, x.id);
    return;
  }
  hide(sim, l, s, because, [
    'Nobody could carry {it} away from {from}, and those who left last buried it',
    'It came out only years later that each half of {from} had thought the other half had {it}',
    '{it} was left at {from} by somebody who meant to come back for it',
  ]);
}

/** The largest town within so many kilometers. */
export function nearest(sim: Sim, s: LiveSettlement, most: number): number {
  let best = -1;
  let score = 0;
  const { radius } = sim.land.s.source;
  const [x0, y0, z0] = s.rec.dir;
  // Nearly all of the world is too far, which the straight line through the planet shows at once.
  const chord = (most * 1000) / radius;
  const { spots } = sim;
  for (let id = 0, k = 0; k < spots.length; id++, k += 3) {
    const a = spots[k] - x0;
    const b = spots[k + 1] - y0;
    const c = spots[k + 2] - z0;
    const off = a * a + b * b + c * c;
    if (off > chord * chord) continue;
    const x = sim.settlements[id];
    if (x === s || x.state === 'ruined' || x.people < 100) continue;
    // The straight line is the shorter: what is not near enough by it is not near enough.
    if (Math.sqrt(x.people) / (20 + (Math.sqrt(off) * radius) / 1000) <= score) continue;
    const km = apartKm(x.rec.dir, s.rec.dir, radius);
    const v = km > most ? 0 : Math.sqrt(x.people) / (20 + km);
    if (v > score) [best, score] = [id, v];
  }
  return best;
}

/**
 * What was drawn to be told of a treasure (`said`, of the list `lines`), or something else where the
 * same has been told of it before: one of `more`, or of the list itself.
 */
function unheard(
  sim: Sim,
  l: Live,
  said: string,
  lines: readonly string[],
  more: readonly string[] = [],
): string {
  const raw = lines.find((x) => said.startsWith(x.split('[')[0]))!;
  if (!l.told.has(raw)) {
    l.told.add(raw);
    return said;
  }
  const left = [...lines, ...more].filter((x) => !l.told.has(x));
  if (left.length === 0) return said;
  // A stream of its own: what is told changes nothing else.
  const r = sim.rng('treasure tales');
  const line = r.pick(left);
  l.told.add(line);
  return choose(r, line);
}

/** It goes on in peace: given, lent, sold, stolen, or mislaid. */
function goOn(sim: Sim, l: Live, s: LiveSettlement): void {
  const t = l.rec;
  const r = sim.rng('treasures');
  const to = nearest(sim, s, 1200);
  const from = `{settlement/${s.rec.id}}`;
  const it = treasureWords(t);
  if (to < 0 || r.chance(0.3)) {
    const x = tell(sim, 'treasure-lost', t, s.rec.id, fill(phrase(sim, 'mislaid', [
      '{it} was sent from {from} to be mended, and neither it nor the one who carried it was seen again', 'It was noticed at {from} that {it} had gone, though nobody could say [in which year|who had seen it last]',
      '{it} was carried round the fields of {from} for rain; it rained, and in the mud they lost it',
    ]), { it, from }), [before(t)]); // prettier-ignore
    put(
      sim,
      t,
      'lost',
      s.rec.id,
      x.id,
      fill(
        phrase(
          sim,
          'losing',
          LOSING.map(([w]) => w),
        ),
        { at: from },
      ),
    );
    l.taken = null;
    return;
  }
  const lines = [
    [
      '{from} lent {it} to {to} for a feast, and {to} [has it still|never found the day to bring it back]',
      'nothing had been put in writing',
    ],
    [
      'A thief from {to} took {it} from {from} [through the roof|dressed as a bride|in a barrel of herring]',
      'its keepers had been asked to a wedding',
    ],
    [
      '{from} sold {it} to {to} and told its own people that it was being [cleaned|counted]',
      'the roof of its temple had to be paid for',
    ],
    [
      '{it} went from {from} to {to} with a bride, who [had asked for nothing else|gave it to the first beggar she met, who sold it back to the town]',
      'two families there had agreed at last',
    ],
    [
      '{to} won {it} from {from} at [dice|a horse race|a contest of riddles], and there are still people who call it cheating',
      'somebody had been drinking',
    ],
  ];
  const all = lines.map(([a, b]) => `${a}#${b}`);
  const said = phrase(sim, 'goes on', all);
  const debt = (x: string): boolean => OWED.has(x.split('#')[1]);
  // What is told instead has to leave the same debt behind it.
  const alike = (list: readonly string[]): string[] => list.filter((x) => debt(x) === debt(said));
  const line = unheard(sim, l, said, alike(all), alike(ALSO)).split('#');
  const x = tell(sim, 'treasure-moved', t, to, fill(line[0], { it, from, to: `{settlement/${to}}` }), [before(t), { fact: line[1] }]); // prettier-ignore
  const was = sim.owner[s.rec.region];
  const is = sim.owner[sim.settlements[to].rec.region];
  put(sim, t, 'kept', to, x.id);
  // A sale and a bride's gift are given away; a loan, a theft and a lost bet are owed.
  const owed = OWED.has(line[1]) && was >= 0 && is >= 0 && was !== is;
  l.taken = owed ? { from: was, at: s.rec.id, event: x.id, year: sim.year } : null;
  if (owed) sim.relation(was, is).opinion -= 0.1;
}
/** Why it went, where its first keepers would have it back. */
const OWED: ReadonlySet<string> = new Set([
  'nothing had been put in writing',
  'its keepers had been asked to a wedding',
  'somebody had been drinking',
  'both had told the same story for too long',
  'the one who should have watched it had fallen in love',
]);
/** More ways to go, for one that has been through the others: what is told, and why, after `#`. */
const ALSO: readonly string[] = [
  '{to} took {it} from {from} as a pledge for a debt of [eleven sheep|a new roof], and would not take the sheep#nothing had been put in writing',
  '{to} said that {it} had always been theirs, sent [twenty people|an old deed|a choir] to {from}, and came home with it#both had told the same story for too long',
  'A novice of {from} ran away to {to} with a [glassblower|drummer] and {it}#the one who should have watched it had fallen in love',
  '{from} gave {it} to {to} in thanks for [grain|firewood] in a bad winter#there had been nothing else left to give',
  '{from} and {to} agreed to keep {it} for a year each; the cart has not been mended since#two families there had agreed at last',
  'The keepers of {it} moved from {from} to {to} for the sake of [their lungs|a better kitchen], and took it along#the roof of its temple had let the rain in',
]; // prettier-ignore
/** Tales that can be told of any. */
const TALES_OF_ANY: readonly string[] = [
  '{it} was locked away at {at}, and [two|three] keys were made, and each keeper believed to have the only one',
  'A child at {at} was found asleep with {it} in its arms, and nobody has explained the [locked door|muddy feet]',
  'The town of {at} pays one old [man|woman] to look at {it} every evening and say that it is still there',
  '{it} fell into the well at {at} and was fetched up by the thinnest person in town, who dined on it for years',
  'It is bad luck at {at} to speak of {it} before noon, and [traders|children] have to be told',
  'A learned visitor explained to {at} what {it} really was; the town thanked them and forgot it on purpose',
  'Whoever is married at {at} touches {it} first, with the left hand, and some come from two days away for it',
  'A lodger at {at} drew {it} from memory on a wall, and the drawing is better known by now',
]; // prettier-ignore

function story(sim: Sim, l: Live, s: LiveSettlement): void {
  const t = l.rec;
  const { tale } = KINDS.find((k) => k.kind === t.kind)!;
  const line = unheard(sim, l, phrase(sim, `tale ${t.kind}`, tale), tale, TALES_OF_ANY);
  tell(sim, 'treasure-tale', t, s.rec.id, fill(line, { it: treasureWords(t), at: `{settlement/${s.rec.id}}` }), [before(t)]); // prettier-ignore
}

/** What is hidden comes to light: by chance, or because somebody has put the `clues` together. */
export function find(sim: Sim, t: Treasure, clues: readonly Cause[] = []): void {
  const p = now(t);
  const s = sim.settlements[p.settlement];
  const to = s.state === 'ruined' ? nearest(sim, s, 500) : s.rec.id;
  if (to < 0) return;
  const x = tell(sim, 'treasure-found', t, to, fill(phrase(sim, 'found', [
    '{it} was found {where} by [a boy looking for eggs|two people who should not have been there|a dog], and brought to {to}',
    'Somebody dug {where} for [another reason altogether|worms], and {it} came up; it is at {to}', '{it} turned up {where}; the finder asked at {to} what it was worth, and was told to sit down',
  ]), { it: treasureWords(t), where: p.where!.split(',')[0], to: `{settlement/${to}}` }), [...clues, { event: p.event, how: p.state === 'hidden' ? 'somebody had put it there' : 'it had been lost there' }]); // prettier-ignore
  put(sim, t, 'kept', to, x.id);
}

/** Whoever won takes back what the other had carried off. */
function comeHome(sim: Sim, list: readonly Live[], e: HistoryEvent): void {
  const winner = e.who.find((w) => w.role === 'victor')?.ref;
  if (!winner) return;
  const id = Number(winner.slice(6));
  const live = sim.realms[id];
  for (const l of list) {
    const p = now(l.rec);
    if (l.taken?.from !== id || p.state !== 'kept' || live.rec.died >= 0 || p.settlement === live.capital) continue; // prettier-ignore
    if (!e.who.some((w) => w.role === 'party' && w.ref === `realm/${sim.owner[p.region]}`) && sim.owner[p.region] !== id) continue; // prettier-ignore
    const old = sim.settlements[l.taken.at];
    const to =
      old.state !== 'ruined' && sim.owner[old.rec.region] === id ? l.taken.at : live.capital;
    const x = tell(sim, 'treasure-moved', l.rec, to, fill(phrase(sim, 'home', [
      '{it} came home to {to}, [and the town stood in the rain to see it|with a dent in it|and was smaller than people had said]', '{realm} had {it} brought back to {to}, [and three people claimed to have saved it|and would not say what it had cost]',
    ]), { it: treasureWords(l.rec), to: `{settlement/${to}}`, realm: `{realm/${id}}` }), [{ event: e.id, how: 'it was in the terms of the peace' }, { event: l.taken.event, how: 'it had never been given back' }], [['realm', `realm/${id}`]]); // prettier-ignore
    put(sim, l.rec, 'kept', to, x.id);
    l.taken = null;
  }
}

/** What one realm still has that was carried off from another, as a cause of a war for it. */
export function stolenBy(
  sim: Sim,
  wants: LiveRealm,
  has: LiveRealm,
): { because: Cause; what: string }[] {
  for (const { rec, taken } of of(sim).list) {
    const p = now(rec);
    if (taken?.from !== wants.id || p.state !== 'kept' || sim.owner[p.region] !== has.id) continue;
    if (sim.year - taken.year > TREASURE_TUNING.wanted) continue;
    const what = treasureWords(rec);
    return [{ because: { event: taken.event, how: `{realm/${has.id}} still had ${what}` }, what }];
  }
  return [];
}
