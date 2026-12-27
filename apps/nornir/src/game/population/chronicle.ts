/**
 * A life in plain sentences: what the record, the deeds and the sightings say of a hero. A seen hero's
 * record holds one sighting, the last, so whoever wants them all keeps them: the chronicle panel later,
 * the soak tool now.
 */
import { CLASSES } from '../classes';
import { FOLLOWED, keyFromId, PLAYED, SHOWN } from './heroes';
import { TRADES } from './lives';
import type { Entry } from './lives';
import { Pasts, TRAITS } from './past';
import type { HeroView, Population } from './population';

export type Sighting = Pick<HeroView, 'hour' | 'level' | 'cell' | 'place'>;

const day = (hour: number): string =>
  hour < 0
    ? `${Math.ceil(-hour / 24)} days before the beginning`
    : `on day ${Math.floor(hour / 24) + 1}`;
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export function lifeOf(p: Population, id: string, sightings: readonly Sighting[] = []): string[] {
  const { heroes: h, region, ledger, places } = p;
  const i = h.find(keyFromId(id));
  const view = p.hero(id);
  if (i < 0 || !view) return [];
  const past = p.pasts.of(i);
  const first = h.first[i];
  const [they, their] = view.sex === 'f' ? ['she', 'her'] : ['he', 'his'];
  const people = region.cultures[past.home.culture];
  const traits = TRAITS.map((words, axis) => ({ words, x: p.lives.trait(i, axis) }))
    .filter(({ x }) => Math.abs(x) > 0.5)
    .sort((a, b) => Math.abs(b.x) - Math.abs(a.x))
    .slice(0, 3)
    .map(({ words, x }) => words[x > 0 ? 1 : 0]);
  const { faith } = region.cells[past.homeCell];
  const out: string[] = [];
  const known =
    traits.length > 0 ? `, ${traits.join(' and ').replace(/ and (?=.* and )/g, ', ')}` : '';
  out.push(
    `${view.name}, ${CLASSES[view.role].name.one} of ${region.sides[view.side].name}${known}. Born in ${past.born} in ${past.home.name}, of the ${people.name} (${people.kind})${faith ? `, where they follow ${faith}` : ''}.`,
  );

  // What happened, in the order of time; the quiet years count as hours long before the beginning.
  const told: { at: number; text: string }[] = [];
  const yearly = (year: number): number => (year - region.year - 1) * 365 * 24;
  const { setOut } = past;
  if ('year' in setOut)
    told.push({
      at: yearly(setOut.year) - 1,
      text: `${capital(they)} set out in ${setOut.year}, aged ${setOut.year - past.born}, and had reached level ${Math.floor(past.start)} when the game began.`,
    });
  else
    told.push({
      at: setOut.hour - 0.5,
      text: `${capital(they)} set out from ${places.near(region.sides[view.side].start)} ${day(setOut.hour)}, aged ${region.year + 1 - past.born}.`,
    });
  for (const n of ledger.byHero.get(i) ?? []) {
    const d = ledger.deed(n);
    const at = d.year !== undefined ? yearly(d.year) : d.hour!;
    const when = d.year !== undefined ? `In ${d.year}` : capital(day(at));
    const level =
      d.year !== undefined
        ? Pasts.inYear(past, d.year, region.year)
        : d.hour! < first
          ? Pasts.atHour(past, d.hour!, first)
          : 0;
    const beside = d.room > 1 ? `, with ${d.room === 2 ? 'another' : 'others'},` : '';
    told.push({
      at,
      text: `${when}${beside} ${they} ${d.what.charAt(0).toLowerCase()}${d.what.slice(1)}${level ? `, at level ${level}` : ''}.`,
    });
  }
  const mourned = ledger.mourned.get(i);
  if (mourned !== undefined) {
    const l = ledger.losses[mourned];
    told.push({ at: l.hour, text: `${capital(day(l.hour))} a friend of ${view.sex === 'f' ? 'hers' : 'his'} fell near ${places.near(l.cell)}.` }); // prettier-ignore
  }
  // Of the sightings, the first of a day, and only if they had moved on or learned something since.
  let lastTold: Sighting | undefined;
  for (const s of sightings) {
    const isNews =
      !lastTold ||
      (Math.floor(s.hour / 24) > Math.floor(lastTold.hour / 24) &&
        (s.cell !== lastTold.cell || s.level >= lastTold.level + 3));
    if (!isNews) continue;
    lastTold = s;
    told.push({
      at: s.hour + 0.2,
      text: `${capital(day(s.hour))} ${they} was seen at level ${s.level}, ${s.place}.`,
    });
  }
  for (const e of p.lives.of.get(i)?.log ?? []) {
    const text = happened(p, e, they, their);
    if (text) told.push({ at: e.hour + 0.3, text: `${capital(day(e.hour))} ${text}.` });
  }
  const level = view.level;
  // Who was told to retire was told so in an hour the log has.
  const end = view.status === 'retired' ? (p.lives.of.get(i)?.log.findLast((e) => e.what === 'order')?.hour ?? h.moved[i]) : h.moved[i]; // prettier-ignore
  const where =
    h.from[i] !== h.cell[i]
      ? `on the road from ${places.near(h.from[i])} to ${places.near(h.cell[i])}`
      : `near ${places.near(h.cell[i], places.base(i))}`;
  if (view.status === 'dead')
    told.push({
      at: end + 0.4,
      text: `${capital(day(end))} ${they} fell at level ${level}, ${where}.`,
    });
  if (view.status === 'retired') {
    const trade = p.lives.of.get(i)?.trade ?? -1;
    told.push({
      at: end + 0.4,
      text: `${capital(day(end))} ${they} laid down ${their} arms at level ${level}, ${where}${trade >= 0 ? `, and ${TRADES[trade].name} there` : ''}.`,
    });
  }
  told.sort((a, b) => a.at - b.at);
  out.push(...told.map((t) => t.text));
  const s = h.status[i];
  const life = p.lives.of.get(i);
  const today = `on day ${Math.floor(p.hour / 24) + 1}`;
  if (s <= SHOWN)
    out.push(`${capital(today)} ${they} is still out there, at level ${level}, ${where}.`);
  if (s === PLAYED) out.push(`${capital(they)} is the player's own ${today}, at level ${level}.`);
  else if (s === FOLLOWED && life) {
    const does = { adventure: `goes ${their} own way`, rest: 'rests at the inn', settle: life.trade >= 0 ? TRADES[life.trade].name : 'has settled', retire: 'has retired' }[life.order]; // prettier-ignore
    out.push(
      `${capital(today)} ${they} ${does}, at level ${level}, ${where}, and the player follows ${view.sex === 'f' ? 'her' : 'him'}.`,
    );
  }
  return out;
}

function happened(p: Population, e: Entry, they: string, their: string): string {
  switch (e.what) {
    case 'followed':
      return `the player began to follow ${they === 'she' ? 'her' : 'him'}`;
    case 'level':
      return e.value % 5 === 0 ? `${they} reached level ${e.value}` : '';
    case 'journey':
      return `${they} set out for ${p.places.near(e.cell)}`;
    case 'escape':
      return `${they} lost a fight near ${p.places.near(e.cell)} and got away with ${their} life`;
    case 'order':
      return `the player left ${they === 'she' ? 'her' : 'him'}${['to go on alone', 'to rest at the inn', 'to settle down', 'to retire'].map((x) => ` ${x}`)[e.value]}`;
  }
}
