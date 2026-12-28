/**
 * Heirlooms (P-053, package 4): the weapons and gear the peoples tell of, each borne by someone of
 * the record in an event of the record. They are told from the present and change nothing.
 */
import type { ConceptId } from '../../naming/types';
import type { EventKind, Heirloom, HistoryEvent } from '../record/types';
import type { Sim } from './state';

/** The most one people tells of. */
const EACH = 14;
/** And the most of them from one kind of event. */
const OF_A_KIND = 5;

/** Events a piece is remembered from: whose it was, what is told of it, and what its name says. */
const TOLD: Partial<
  Record<
    EventKind,
    { role: string; because: (e: HistoryEvent, who: string) => string; like: ConceptId[] }
  >
> = {
  battle: {
    role: 'victor',
    because: (e) => `carried at {event/${e.id}}`,
    like: ['battle', 'victory', 'brave', 'swift', 'spear'],
  },
  siege: {
    role: 'victor',
    because: (e) => `carried at {event/${e.id}}`,
    like: ['wall', 'gate', 'long', 'strong'],
  },
  'realm-founded': {
    role: 'founder',
    because: (e, who) => `worn when ${who} founded {${ref(e, 'realm')}}`,
    like: ['first', 'oath', 'free', 'dawn'],
  },
  'empire-proclaimed': {
    role: 'ruler',
    because: (_, who) => `worn at the crowning of ${who}`,
    like: ['golden', 'great', 'king', 'bright'],
  },
  'hall-retaken': {
    role: 'ruler',
    because: (e) => `carried back into {settlement/${e.settlement}}`,
    like: ['deep', 'dark', 'stone', 'iron'],
  },
};

const ref = (e: HistoryEvent, role: string): string =>
  e.who.find((w) => w.role === role)?.ref ?? `event/${e.id}`;

export function rememberHeirlooms(sim: Sim): Heirloom[] {
  const r = sim.rng('heirlooms');
  const tales = new Map<number, { e: HistoryEvent; bearer: number }[]>();
  for (const e of sim.events) {
    const told = TOLD[e.kind];
    const who = told && e.who.find((w) => w.role === told.role && w.ref.startsWith('person/'));
    if (!who || ((e.kind === 'battle' || e.kind === 'siege') && e.name === undefined)) continue;
    const bearer = Number(who.ref.slice('person/'.length));
    const { culture } = sim.persons[bearer].rec;
    // A tongue gives no names after its people is gone.
    const { died } = sim.cultures[culture].rec;
    if (died >= 0 && e.year >= died) continue;
    tales.set(culture, [...(tales.get(culture) ?? []), { e, bearer }]);
  }
  const out: Heirloom[] = [];
  for (const culture of [...tales.keys()].sort((a, b) => a - b)) {
    const left = tales.get(culture)!;
    const borne = new Set<number>();
    const kinds = new Map<EventKind, number>();
    for (let n = 0; n < EACH && left.length > 0;) {
      // The greater the event, the likelier it is told of; nobody is known for two.
      const total = left.reduce((s, t) => s + t.e.weight * t.e.weight, 0);
      let x = r.nextFloat() * total;
      const at = left.findIndex((t) => (x -= t.e.weight * t.e.weight) < 0);
      const [{ e, bearer }] = left.splice(at < 0 ? left.length - 1 : at, 1);
      const known = kinds.get(e.kind) ?? 0;
      if (borne.has(bearer) || known >= OF_A_KIND) continue;
      borne.add(bearer);
      kinds.set(e.kind, known + 1);
      n++;
      const id = out.length;
      const told = TOLD[e.kind]!;
      const name = sim.names.coin({
        entity: `heirloom/${id}`,
        type: 'heirloom',
        language: sim.tongue(culture),
        year: e.year,
        reason: { event: e.id },
        licensed: told.like.map((c) => [c, 1] as const),
      }).id;
      const because = told.because(e, `{person/${bearer}}`);
      out.push({ id, name, bearer, culture, event: e.id, because });
    }
  }
  return out;
}
