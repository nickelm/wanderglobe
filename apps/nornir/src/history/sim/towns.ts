/**
 * The lives of towns (WP-3.17). Every settlement has a run of events of its own beside the great
 * ones: what it raises, what strikes it, how it gets over that, whom it quarrels with and whom it
 * remembers. A tale most often follows from an earlier one or from something that struck the land
 * (`tales.ts`), so that whoever asks why finds a story behind it. The more of the past lies behind a
 * town, the longer the years between two tales, and the last generations remember more.
 *
 * It also lets a place come to its end slowly: the first sign, what its people did about it, and then
 * the leaving. Tales change little: a fire or a flood costs some lives, and that is all.
 */
import type { Rng } from '@nickelm/wanderglobe/core';
import { exp } from '../maths';
import type { Cause, Effect, EventKind, HistoryEvent, Participant } from '../record/types';
import { lives, makePerson, die, OLD } from './persons';
import { leave } from './peoples';
import { draw } from './state';
import type { LiveSettlement, Sim } from './state';
import { CHOSEN, DOOMS, SAVED, TALES, WORDS } from './tales';
import type { Asks, Tale } from './tales';

export const TOWN_TUNING = {
  /** Years from a founding to the first tale, and how the gap to the next grows. */
  first: [25, 90],
  grows: 3,
  /** The longest gap between two tales of a small place, and how much shorter a large town's is. */
  most: 900,
  large: 0.45,
  /** At most so many places tell of one blow, and one in so many of those it struck. */
  echoes: 4,
  echo: 0.16,
  /** The most places of the world that tell of blows in one year. */
  atOnce: 8,
  /** How much likelier a tale is that follows from another. */
  follows: 3.5,
  /** Years over which a tale that was told somewhere becomes worth telling again. */
  worn: 30,
  /** Years a place has between a sign of its end, a stand against it and the end. */
  sign: [5, 20],
  stand: [5, 25],
} as const;

interface Told {
  event: number;
  year: number;
}
export interface Doom {
  key: string;
  /** What completes "because …" when it is left. */
  how: string;
  event: number;
  stood: boolean;
  people: number;
}
export interface TownLife {
  /** Years between its last two tales. */
  gap: number;
  told: Map<string, Told>;
  /** Whoever its tale of a child is about. */
  child: number;
  doom: Doom | null;
  /** Words its tales keep once one has been drawn: its craft, and the beast its law is about. */
  kept: Map<string, string>;
}
/** The life of a place that begins now, or begins again. */
export function newLife(sim: Sim, id: number, r: Rng): TownLife {
  sim.wakes[id] = sim.year + r.range(TOWN_TUNING.first[0], TOWN_TUNING.first[1]);
  return { gap: 30, told: new Map(), child: -1, doom: null, kept: new Map() };
}

interface Wear {
  heat: number;
  year: number;
  line: number;
  times: number;
}
/** How often each tale has been told of late, in the whole world, and which of its lines last. */
const wearOf = new WeakMap<Sim, Map<string, Wear>>();
function worn(sim: Sim, key: string): Wear {
  let all = wearOf.get(sim);
  if (!all) wearOf.set(sim, (all = new Map()));
  let w = all.get(key);
  if (!w) all.set(key, (w = { heat: 0, year: sim.year, line: -1, times: 0 }));
  if (w.year < sim.year) {
    w.heat *= exp((w.year - sim.year) / TOWN_TUNING.worn);
    w.year = sim.year;
  }
  return w;
}

/** The town a tale is told of, and whatever its sentences may name. */
interface Scene {
  sim: Sim;
  s: LiveSettlement;
  region: number;
  words: Partial<Record<string, string>>;
  near: number;
}

function sceneOf(sim: Sim, s: LiveSettlement): Scene {
  const { region } = s.rec;
  const mine =
    sim.shareOf(region, s.site.dwelling) > 0 && sim.kindIn(region) !== undefined
      ? sim.culture[region]
      : -1;
  const culture = mine >= 0 ? mine : s.rec.culture;
  const { customs } = sim.cultures[culture].rec;
  const near = neighborOf(sim, s);
  const realm = sim.owner[region];
  const ruler = realm >= 0 ? sim.realms[realm].ruler : -1;
  const river = sim.land.features[region].find((f) => sim.land.s.features[f].kind === 'river');
  const faith = sim.faith[region];
  const words: Scene['words'] = {
    at: `{settlement/${s.rec.id}}`,
    folk: `the {culture/${culture}}`,
    feast: customs.feast,
    fears: customs.fears,
    against: customs.against,
  };
  if (near >= 0) words.near = `{settlement/${near}}`;
  if (realm >= 0) words.realm = `{realm/${realm}}`;
  if (ruler >= 0 && lives(sim, ruler)) words.lord = `{person/${ruler}}`;
  if (faith >= 0) words.faith = `the {faith/${faith}}`;
  if (river !== undefined && sim.features.some((f) => f.feature === river))
    words.river = `the {feature/${river}}`;
  return { sim, s, region, words, near };
}

/** Another town close by: of the same district, or the seat of one beside it. */
function neighborOf(sim: Sim, s: LiveSettlement): number {
  const { region, id } = s.rec;
  let best = -1;
  let most = 0;
  const look = (other: number): void => {
    const x = sim.settlements[other];
    if (other === id || x.site.dwelling !== s.site.dwelling || x.people <= most) return;
    best = other;
    most = x.people;
  };
  for (const other of sim.standing[region]) look(other);
  if (best < 0)
    for (const w of sim.ground.ways[region]) if (!w.bySea) for (const o of sim.standing[w.to]) look(o); // prettier-ignore
  return best;
}

function fits(x: Scene, a: Asks): boolean {
  const { sim, s, region } = x;
  const { regions } = sim.land.s;
  const culture = sim.cultures[Math.max(0, sim.culture[region])].rec;
  if (a.people && (s.people < a.people[0] || s.people > (a.people[1] ?? Infinity))) return false;
  if (a.dwelling && s.site.dwelling !== a.dwelling) return false;
  if (a.river && !s.site.river) return false;
  if (a.coast && !s.site.coast) return false;
  if (a.port && !sim.ground.isPort(s.site)) return false;
  if (a.dry && !sim.land.isDry(region)) return false;
  if (a.cold && regions.temperature[region] > 6) return false;
  if (a.warm && !(regions.temperature[region] > 12 && regions.temperature[region] < 21)) return false; // prettier-ignore
  if (a.wood && regions.forest[region] < 0.3) return false;
  if (a.steep && regions.relief[region] < 25) return false;
  if (a.shakes && !['volcanic arc', 'hotspot', 'rift', 'young collision range'].includes(sim.land.province[region])) return false; // prettier-ignore
  if (a.ore && regions.ore[region] < 0.4) return false;
  if (a.from !== undefined && sim.year < a.from * sim.end) return false;
  if (a.raises && culture.customs.raises !== a.raises) return false;
  if (a.watermills && !culture.crafts.some((c) => c.craft === 'watermills')) return false;
  if (a.arches && !culture.crafts.some((c) => c.craft === 'masonry arches')) return false;
  return true;
}

/** Kinds of word that come of another. */
const DERIVED = new Set(['maker', 'makers', 'rivals']);
/** What a line names outside its choices, and each choice with what that names. */
interface Parsed {
  needs: readonly string[];
  choices: readonly (readonly string[])[][];
}
const parsed = new Map<string, Parsed>();
const namesIn = (text: string): string[] =>
  [...text.matchAll(/\{([a-z]+)\}/g)].map((m) => m[1]).filter((k) => !(k in WORDS) && !DERIVED.has(k)); // prettier-ignore
function parse(line: string): Parsed {
  let p = parsed.get(line);
  if (!p) {
    const choices: string[][][] = [];
    const rest = line.replace(/\[([^\]]+)\]/g, (_, all: string) => {
      choices.push(all.split('|').map(namesIn));
      return '';
    });
    parsed.set(line, (p = { needs: namesIn(rest), choices }));
  }
  return p;
}
const has = (x: Scene, names: readonly string[]): boolean => {
  for (const k of names) if (x.words[k] === undefined) return false;
  return true;
};
/** Whether everything a line without choices names is there to be named. */
const canSay = (x: Scene, line: string): boolean => has(x, parse(line).needs);
/** Whether a line can be told there, with one at least of each of its choices. */
const tellable = (x: Scene, line: string): boolean => {
  const { needs, choices } = parse(line);
  return has(x, needs) && choices.every((c) => c.some((names) => has(x, names)));
};

/** Words a place keeps for its later tales, once a tale has been told with them. */
const KEEPS: Readonly<Record<string, readonly string[]>> = {
  'known for': ['goods'],
  'known no more': ['goods'],
  case: ['beast'],
  'case told': ['beast'],
};

/** A line with one of each choice, the names of the place, and a word for each kind of thing. */
function say(x: Scene, r: Rng, line: string, key = ''): string {
  const { kept } = x.s.life;
  const chosen = line.replace(/\[([^\]]+)\]/g, (_, all: string) => {
    const can = all.split('|').filter((part) => canSay(x, part));
    return can.length > 0 ? r.pick(can) : '';
  });
  const drawn = new Map<string, string>();
  const word = (kind: string): string => {
    let w = drawn.get(kind);
    if (w === undefined && KEEPS[key]?.includes(kind)) w = kept.get(kind);
    w ??= r.pick(WORDS[kind]);
    if (KEEPS[key]?.includes(kind)) kept.set(kind, w);
    drawn.set(kind, w);
    return w;
  };
  return chosen
    .replace(/\{([a-z]+)\}/g, (_, kind: string) => {
      if (x.words[kind] !== undefined) return x.words[kind];
      // Who makes the goods of the place; another craft than the one already named.
      if (kind === 'maker' || kind === 'makers') return word('goods').split(':')[kind === 'maker' ? 0 : 1]; // prettier-ignore
      if (kind === 'goods') return word('goods').split(':')[2];
      if (kind === 'rivals') {
        const others = WORDS.trades.filter((t) => t !== word('trades'));
        return r.pick(others);
      }
      return word(kind);
    })
    .replace(/\b([Aa]) (?=[aeio])/g, '$1n ');
}

/** What a tale follows from there now: its causes, or null where it follows from nothing yet. */
function causesFor(
  x: Scene,
  t: Tale,
  heard: { event: number; how: string } | null,
): Cause[] | null {
  const { sim, s, region } = x;
  const out: Cause[] = [];
  if (t.echo) {
    const blow =
      heard ??
      sim
        .blowsOn(region, s.site.dwelling)
        .findLast((b) => sim.year - b.year <= 20 && t.echo!.includes(sim.events[b.event].kind));
    if (!blow || !t.echo.includes(sim.events[blow.event].kind)) return null;
    // Nobody fled from itself.
    if (sim.events[blow.event].settlement === s.rec.id && t.key === 'refugees') return null;
    out.push({ event: blow.event, how: blow.how });
    if (sim.events[blow.event].kind === 'realm-falls') {
      const gone = sim.events[blow.event].who.find((w) => w.role === 'fallen' || w.role === 'realm')?.ref; // prettier-ignore
      if (gone) x.words.realm = `{${gone}}`;
    }
  } else if (heard) return null;
  if (t.since) {
    const since = sinceOf(x, t.since);
    if (!since) return null;
    out.push(since);
  }
  if (t.after) {
    const [least, most] = t.within ?? [1, 100];
    let found: Cause | null = null;
    let last = -1;
    for (const [key, how] of Object.entries(t.after)) {
      const told = s.life.told.get(key);
      const ago = told ? sim.year - told.year : -1;
      // It may follow from this, or for some tales from a blow: either is enough where both are asked
      // of a tale that is told of one only.
      if (told && ago >= least && ago <= most && told.event > last) {
        found = { event: told.event, how: said(x, how) };
        last = told.event;
      }
    }
    if (!found) return null;
    out.unshift(found);
  }
  return out;
}
const said = (x: Scene, how: string): string =>
  how.replace(/\{([a-z]+)\}/g, (_, key: string) => x.words[key] ?? 'somebody');

function sinceOf(x: Scene, what: 'lord' | 'faith' | 'road'): Cause | null {
  const { sim, s, region } = x;
  const { year } = sim;
  if (what === 'road') {
    const road = sim.roads.findLast((o) => o.ends.includes(s.rec.id));
    return road && year - road.year <= 90
      ? { event: road.event, how: 'the road had come to it' }
      : null;
  }
  const event = what === 'lord' ? sim.lastOwnerEvent[region] : sim.lastFaithEvent[region];
  const value = what === 'lord' ? sim.owner[region] : sim.faith[region];
  if (event < 0 || value < 0 || year - sim.events[event].year > (what === 'lord' ? 15 : 80))
    return null;
  return what === 'lord'
    ? { event, how: `{realm/${value}} had come to rule there` }
    : { event, how: `the {faith/${value}} had come to that country` };
}

/** Tells one tale of a place, if there is one to tell; `heard` is a blow it must be about. */
function tell(
  sim: Sim,
  s: LiveSettlement,
  heard: { event: number; how: string } | null,
): HistoryEvent | null {
  const r = sim.rng('towns');
  const x = sceneOf(sim, s);
  const { told } = s.life;
  const child = s.life.child >= 0 && lives(sim, s.life.child) ? s.life.child : -1;
  const struck = sim.blows[x.region].some((b) => sim.year - b.year <= 20);
  const can: { t: Tale; because: Cause[]; weight: number }[] = [];
  for (const t of TALES) {
    const before = told.get(t.key);
    if (before && (t.again === undefined || sim.year - before.year < t.again)) continue;
    if (heard ? !t.echo : t.echo && !struck) continue;
    if (t.after && !Object.keys(t.after).some((key) => told.has(key))) continue;
    if (t.child === 'goes' ? child >= 0 : t.child !== undefined && child < 0) continue;
    if (t.asks && !fits(x, t.asks)) continue;
    const realm = x.words.realm;
    const because = causesFor(x, t, heard);
    x.words.realm = realm;
    if (!because) continue;
    if (t.child !== 'goes' && !t.tells.some((line) => tellable(x, line)) && t.child === undefined)
      continue;
    const { heat, times } = worn(sim, t.key);
    // Those it may still be told of are spread over the years that are left.
    if (t.most !== undefined && times >= Math.ceil((t.most * sim.year) / sim.end) + 1) continue;
    const weight = (t.weight * (t.after ? TOWN_TUNING.follows : 1)) / (1 + heat);
    can.push({ t, because, weight });
  }
  const at = draw(r, can.map((c) => c.weight)); // prettier-ignore
  if (at < 0) return null;
  const { t } = can[at];
  if (t.child !== undefined) nameChild(x, t, child);
  // Asked again, so that a fallen realm is named in the sentence as well.
  const because = causesFor(x, t, heard)!;
  const wear = worn(sim, t.key);
  const lines = t.tells.map((line, k) => ({ line, k })).filter((l) => tellable(x, l.line));
  const others = lines.length > 1 ? lines.filter((l) => l.k !== wear.line) : lines;
  if (others.length === 0) return null;
  const { line, k } = r.pick(others);
  wear.heat += 1;
  wear.times += 1;
  wear.line = k;
  const facts = (t.because ?? []).filter((f) => tellable(x, f));
  if (facts.length > 0 && because.length < 2)
    because.push({ fact: say(x, r, r.pick(facts), t.key) });
  if (because.length === 0) because.push(foundingOf(s));
  const effects: Effect[] = [];
  if (t.harm) {
    const lost = s.people * t.harm * r.range(0.5, 1.5);
    sim.people[x.region] = Math.max(5, sim.people[x.region] - lost);
    if (lost >= 5)
      effects.push({ what: 'lost', ref: `settlement/${s.rec.id}`, amount: Math.round(lost), text: 'people' }); // prettier-ignore
  }
  const e = write(x, t.kind, say(x, r, line, t.key), because, effects, 0.03 + (t.matters ?? 0));
  told.set(t.key, { event: e.id, year: sim.year });
  if (t.child === 'dies') {
    const p = sim.persons[s.life.child].rec;
    e.effects.push({ what: 'died', ref: `person/${p.id}` });
    die(sim, p.id, e.id, sim.year - p.born >= OLD ? 'of age' : 'of a fever');
    s.life.child = -1;
  }
  return e;
}

/** Someone new who goes out from the place, or the one who did. */
function nameChild(x: Scene, t: Tale, child: number): void {
  const { sim, s } = x;
  const r = sim.rng('towns');
  let id = child;
  if (t.child === 'goes') {
    const p = makePerson(sim, {
      culture: Math.max(0, sim.culture[x.region] >= 0 ? sim.culture[x.region] : s.rec.culture),
      age: 11 + r.int(8),
    });
    // Whoever is told of lived long enough to be.
    p.ends = Math.max(p.ends, sim.year + 30 + r.int(35));
    id = p.rec.id;
    s.life.child = id;
  }
  const { sex } = sim.persons[id].rec;
  x.words.child = `{person/${id}}`;
  [x.words.she, x.words.her, x.words.object] = sex === 'f' ? ['she', 'her', 'her'] : ['he', 'his', 'him']; // prettier-ignore
}

const foundingOf = (s: LiveSettlement): Cause => ({
  event: s.rec.states[0].event,
  how: CHOSEN[s.site.kind],
});

/** Writes an event of the place, for whoever is named in it. */
function write(
  x: Scene,
  kind: EventKind,
  text: string,
  because: readonly Cause[],
  effects: readonly Effect[],
  weight: number,
): HistoryEvent {
  const { sim, s } = x;
  const at = `settlement/${s.rec.id}` as const;
  const who: [string, Participant['ref']][] = [['place', at]];
  const named = (key: string, role: string): void => {
    const ref = x.words[key]?.match(/\{([a-z]+\/\d+)\}/)?.[1] as Participant['ref'] | undefined;
    if (ref && text.includes(`{${ref}}`)) who.push([role, ref]);
  };
  named('near', 'neighbor');
  named('lord', 'ruler');
  named('child', 'person');
  if (x.words.realm && sim.isAlive(Number(x.words.realm.slice(7, -1)))) named('realm', 'realm');
  const e = sim.emit(kind, x.region, text.charAt(0).toUpperCase() + text.slice(1), {
    who,
    because,
    effects,
    weight,
    settlement: s.rec.id,
  });
  s.rec.events.push(e.id);
  // A quarrel is as much the other town's.
  if (x.near >= 0 && who.some(([role]) => role === 'neighbor') && kind === 'town-quarrel')
    sim.settlements[x.near].rec.events.push(e.id);
  return e;
}

/** The years until a place has something to tell again. */
function rest(sim: Sim, s: LiveSettlement): void {
  const T = TOWN_TUNING;
  const r = sim.rng('towns');
  const { life } = s;
  const large = s.people > 900 ? T.large : s.people > 400 ? 0.75 : 1;
  life.gap = Math.min(T.most, life.gap * T.grows);
  // A tale whose next step is due is told on within living memory.
  const open = [...life.told.values()].some((x) => sim.year - x.year < 5) && r.chance(0.3);
  sim.wakes[s.rec.id] = sim.year + (open ? r.range(5, 25) : life.gap * large * r.range(0.6, 1.4));
}

export function liveTowns(sim: Sim): void {
  const T = TOWN_TUNING;
  const r = sim.rng('towns');
  const quiet = new Set<number>();
  const byEvent = new Map<number, { region: number; how: string }[]>();
  for (const h of sim.heard) {
    const list = byEvent.get(h.event);
    if (list) list.push(h);
    else byEvent.set(h.event, [h]);
  }
  sim.heard.length = 0;
  for (const [event, list] of byEvent) {
    const places = list.flatMap((h) => sim.standing[h.region].map((id) => ({ id, how: h.how })));
    const p = Math.min(T.echo, T.echoes / Math.max(1, places.length));
    for (const { id, how } of places) {
      const s = sim.settlements[id];
      if (!r.chance(p) || quiet.size >= T.atOnce || quiet.has(id) || s.life.doom || s.people < 20)
        continue;
      if (tell(sim, s, { event, how })) {
        quiet.add(id);
        rest(sim, s);
      }
    }
  }
  const { wakes } = sim;
  for (let id = 0; id < wakes.length; id++) {
    if (sim.year < wakes[id] || quiet.has(id)) continue;
    const s = sim.settlements[id];
    if (s.life.doom) goOn(sim, s, s.life.doom);
    else if (s.people >= 15 && tell(sim, s, null)) rest(sim, s);
    else wakes[id] = sim.year + 15;
  }
}

// ---- The end of a place ----

/**
 * A place begins to come to its end by the ending named: its first sign. `why` is what is said when it
 * is left, and its event, if it has one, is what brought the sign.
 */
export function beginEnd(sim: Sim, id: number, key: string, why: Cause): void {
  const s = sim.settlements[id];
  const doom = DOOMS[key];
  const x = sceneOf(sim, s);
  const r = sim.rng('endings');
  const lines = doom.omen.filter((line) => tellable(x, line));
  const text = say(x, r, lines.length > 0 ? r.pick(lines) : doom.omen[0]);
  const because: Cause[] = 'event' in why ? [why] : [];
  for (const [before, how] of Object.entries(doom.after ?? {})) {
    const told = s.life.told.get(before);
    if (told && because.length === 0) because.push({ event: told.event, how });
  }
  because.push(foundingOf(s));
  const e = write(x, 'town-fails', text, because, [], 0.03);
  s.life.doom = {
    key,
    how: 'event' in why ? why.how : why.fact,
    event: e.id,
    stood: false,
    people: s.people,
  };
  sim.wakes[id] = sim.year + r.range(TOWN_TUNING.sign[0], TOWN_TUNING.sign[1]);
}

function goOn(sim: Sim, s: LiveSettlement, doom: Doom): void {
  const r = sim.rng('endings');
  const x = sceneOf(sim, s);
  if (!doom.stood) {
    const { stand, so } = DOOMS[doom.key];
    const lines = stand.filter((line) => tellable(x, line));
    if (lines.length > 0) {
      const e = write(x, 'town-fails', say(x, r, r.pick(lines)), [{ event: doom.event, how: so }], [], 0.03); // prettier-ignore
      doom.event = e.id;
    }
    doom.stood = true;
    sim.wakes[s.rec.id] = sim.year + r.range(TOWN_TUNING.stand[0], TOWN_TUNING.stand[1]);
    return;
  }
  if (leave(sim, s.rec.id, doom)) return;
  s.life.doom = null;
  const text = say(x, r, r.pick(SAVED));
  write(x, 'town-mends', text, [{ event: doom.event, how: 'it had held out as long as anybody could ask' }], [], 0.03); // prettier-ignore
  rest(sim, s);
}
