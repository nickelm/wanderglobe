/** The ages of the world, told from the present: what began each, and what it is called for. */
import { counted } from '../chronicle/prose';
import type { NamePart } from '../../naming/types';
import type { Age, HistoryEvent } from '../record/types';
import type { Sim } from './state';

/** Fewest years between two turns of an age. */
const APART = 190;

/** How much of a landmark each kind of event makes, against its weight. */
const WORTH: Partial<Record<HistoryEvent['kind'], number>> = {
  'empire-proclaimed': 1,
  'realm-falls': 0.9,
  plague: 1,
  corruption: 1,
  'cold-years': 1.1,
  schism: 1.2,
  'war-ends': 1.3,
  'faith-founded': 1.4,
};

export function tellAges(sim: Sim): Age[] {
  const crown = sim.events.find((e) => e.kind === 'crown-taken');
  const turns: HistoryEvent[] = [];
  const free = (e: HistoryEvent): boolean =>
    e.year >= APART &&
    e.year <= sim.end - APART * 0.6 &&
    turns.every((t) => Math.abs(t.year - e.year) >= APART);
  if (crown && free(crown)) turns.push(crown);
  const worth = (e: HistoryEvent): number =>
    e.weight >= (e.kind === 'faith-founded' ? 0.2 : e.kind === 'war-ends' ? 0.3 : 0.5)
      ? (WORTH[e.kind] ?? 0) * e.weight
      : 0;
  const great = sim.events.filter((e) => worth(e) > 0);
  const told = new Map<string, number>();
  while (turns.length < 9) {
    // An age called for a plague makes the next plague less of a landmark.
    let best: HistoryEvent | null = null;
    let most = 0;
    for (const e of great) {
      const w = worth(e) * [1, 0.55, 0.3, 0.1][Math.min(3, told.get(e.kind) ?? 0)];
      if (w > most && free(e)) [best, most] = [e, w];
    }
    if (!best) break;
    turns.push(best);
    told.set(best.kind, (told.get(best.kind) ?? 0) + 1);
  }
  turns.sort((a, b) => a.id - b.id);

  const start = sim.events[0];
  const out: Age[] = [];
  [start, ...turns].forEach((e, k, all) => {
    const to = all[k + 1]?.year ?? sim.end;
    // The present year belongs to the last age.
    const until = all[k + 1]?.year ?? sim.end + 1;
    const wars = sim.wars.filter((w) => w.start >= e.year && w.start < until).length;
    const born = sim.realms.filter((r) => r.rec.born >= e.year && r.rec.born < until).length;
    const fell = sim.realms.filter((r) => r.rec.died >= e.year && r.rec.died < until).length;
    out.push({
      name: nameAge(sim, e, k),
      from: e.year,
      to,
      text:
        `It began ${k === 0 ? 'with the sundering' : `in ${e.year}`}: ${e.text.replace(/^[A-Z](?=[a-z]* )/, (c) => c.toLowerCase())}. ` +
        `${out.length + 1 < all.length ? 'Before the next' : 'Since then'}, ${counted(born, 'realm')} ${born === 1 ? 'was' : 'were'} founded, ` +
        `${counted(fell, 'realm')} ended, and ${counted(wars, 'war')} ${wars === 1 ? 'was' : 'were'} fought`,
    });
  });
  return out;
}

function nameAge(sim: Sim, e: HistoryEvent, k: number): number {
  const refs = (role: string, kind: string): number => {
    const w = e.who.find((x) => x.role === role && x.ref.startsWith(`${kind}/`));
    return w ? Number(w.ref.split('/')[1]) : -1;
  };
  const make = (template: string, name?: number): number => {
    // In the spelling of its own year, as its text has it.
    const said = (id: number): NamePart => {
      const text = sim.names.formAt(id, e.year);
      const { text: now, translation } = sim.names.names[id];
      return text === now ? { name: id } : { text, gloss: translation };
    };
    const culture = Math.max(0, sim.living[0]?.rec.culture ?? 0);
    return sim.compose(
      `age/${k}`,
      'age',
      culture,
      { event: e.id },
      template,
      name === undefined ? [] : [said(name)],
    );
  };
  switch (e.kind) {
    case 'sundering':
      return make('the Dark');
    case 'crown-taken':
      return make('the Age of Crowns');
    case 'empire-proclaimed':
      return make('the Age of {0}', sim.realms[refs('realm', 'realm')].country);
    case 'realm-falls':
      return make('the Years after {0}', sim.realms[refs('fallen', 'realm')].country);
    case 'plague':
      return make('the Years of {0}', e.name);
    case 'corruption':
      return make('the Years of {0}', sim.shards[refs('shard', 'shard')].rec.name);
    case 'cold-years':
      return make('the Pale Age');
    case 'war-ends': {
      const war = sim.wars.find((w) => w.end === e.year && w.events.includes(e.id));
      return make('the Years of {0}', war!.name);
    }
    default:
      return make('the Age of {0}', sim.faiths[refs('faith', 'faith')].rec.name);
  }
}
