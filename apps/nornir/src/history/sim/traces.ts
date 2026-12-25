/**
 * What the past left on the ground and under it: ruins, battlefields, tombs, old roads, monuments,
 * scars and mines, halls and dwellings, those lived in too, and caves that were used, each as a proposed change to the terrain with its place, age, builder and cause. The
 * record proposes; the edit writer of P-047 is what will one day apply them.
 */
import { counted, splitRef } from '../chronicle/prose';
import { ramp } from '../maths';
import type {
  CaveHistory,
  ProposedEdit,
  Settlement,
  Trace,
  TraceKind,
  TraceState,
} from '../record/types';
import { burialForm } from './burials';
import { outside } from './under';
import { again } from './wars';
import type { LiveSettlement, Sim } from './state';

export const TRACE_TUNING = {
  /** Least peak of people for a ruin, and of fallen for a field that is still known. */
  ruin: 90,
  fallen: 250,
} as const;

type Dir = [number, number, number];

function between(a: Dir, b: Dir, t: number): Dir {
  const x = a[0] + (b[0] - a[0]) * t;
  const y = a[1] + (b[1] - a[1]) * t;
  const z = a[2] + (b[2] - a[2]) * t;
  const n = Math.sqrt(x * x + y * y + z * z);
  return [x / n, y / n, z / n];
}

/** How a work looks after so many years, in this climate. */
function weathering(sim: Sim, region: number, age: number, kept: boolean): TraceState {
  if (kept) return 'standing';
  const s = sim.land.s.regions;
  // Wet warmth covers and frost breaks; dry cold land keeps things.
  const speed = 0.7 + 0.7 * s.moisture[region] + 0.3 * ramp(s.temperature[region], 8, 24);
  const felt = age * speed;
  if (felt < 120) return 'standing';
  if (felt < 420) return 'weathered';
  if (felt < 1000) return 'broken';
  return sim.land.isDry(region) || s.forest[region] < 0.15 ? 'buried' : 'overgrown';
}

export function leaveTraces(sim: Sim): Trace[] {
  const out: Trace[] = [];
  const { land } = sim;
  const add = (
    t: Omit<Trace, 'id' | 'name' | 'age' | 'state' | 'edit'> & {
      template: string;
      base: number;
      edit: (state: TraceState) => ProposedEdit;
    },
  ): void => {
    const { template, base, edit, ...rest } = t;
    const id = out.length;
    const age = sim.end - (rest.left >= 0 ? rest.left : rest.made);
    const state = weathering(sim, rest.region, age, rest.left < 0);
    const culture = rest.culture >= 0 ? rest.culture : nearestCulture(sim, rest.region);
    const name = sim.compose(
      `trace/${id}`,
      nameType(rest.kind),
      culture,
      { event: rest.origin },
      again(sim, template, sim.names.names[base].text),
      [{ name: base }],
    );
    out.push({ id, name, age, state, edit: edit(state), ...rest });
  };

  for (const s of sim.settlements) {
    const stands = s.state !== 'ruined';
    if ((stands && !s.rec.under) || s.rec.peak < TRACE_TUNING.ruin) continue;
    const first = s.rec.states[0];
    const last = s.rec.states[s.rec.states.length - 1];
    /** What of it stood in the open: all of it, or the gate village of a hall. */
    const open =
      s.rec.peak * (s.rec.under ? outside(s.site.dwelling, land.quality(s.site), 0.5) : 1);
    const radius = Math.round(18 + 2.1 * Math.sqrt(open));
    const stone = sim.cultures[s.rec.culture].rec.stone;
    const ore = land.s.regions.ore[s.rec.region];
    const common = {
      region: s.rec.region,
      dir: [...s.rec.dir] as Dir,
      made: first.year,
      left: stands ? -1 : last.year,
      culture: s.rec.culture,
      realm: stands ? sim.owner[s.rec.region] : s.leftBy,
      person: -1,
      settlement: s.rec.id,
      cause: stands ? first.event : last.event,
      origin: first.event,
      stone,
    };
    if (s.rec.under) add(rooms(sim, s, common));
    if (ore > 0.5 && s.rec.peak >= 250 && (!stands || s.site.dwelling === 'hall')) add(mine());
    if (stands) continue;
    if (open >= TRACE_TUNING.ruin / 2)
      add({
        ...common,
        dir: s.rec.under
          ? beside(sim, s.rec.region, `${last.event}/gate`, s.rec.dir, 0.02, 0.05)
          : common.dir,
        kind: 'ruin',
        template: 'the Ruins of {0}',
        base: sim.settlementName(s.rec.id),
        text: s.rec.under
          ? `The houses of {settlement/${s.rec.id}} that stood ${s.site.dwelling === 'hall' ? 'outside the gate' : 'on the hill'}, built by the {culture/${s.rec.culture}} in ${stone}${leftWords(sim, last.event)}`
          : `{settlement/${s.rec.id}}, built by the {culture/${s.rec.culture}} in ${stone}, ${stoodWords(s.rec)}${leftWords(sim, last.event)}`,
        edit: (state) => ({
          call: 'addRuin',
          radius,
          walls: open >= 1000 ? 2 : open >= 300 ? 1 : 0,
          state,
        }),
      });
    function mine(): Parameters<typeof add>[0] {
      return {
        ...common,
        dir: beside(sim, s.rec.region, `${stands ? first.event : last.event}/mine`, s.rec.dir),
        kind: 'mine',
        template: 'the Mines of {0}',
        base: sim.settlementName(s.rec.id),
        text: `The people of {settlement/${s.rec.id}} ${stands ? 'dig' : 'dug'} ore here`,
        edit: () => ({
          call: 'addMine',
          depth: Math.round(20 + 60 * ore),
          radius: Math.round(3 + ore * 4),
        }),
      };
    }
    const below = (
      kind: 'crypt' | 'cistern',
      template: string,
      text: string,
      depth: number,
      wide: number,
    ): void =>
      add({
        ...common,
        dir: beside(sim, s.rec.region, `${last.event}/${kind}`, s.rec.dir, 0.02, 0.07),
        kind,
        template,
        base: sim.settlementName(s.rec.id),
        text,
        edit: () => ({
          call: 'addUnderground',
          form: kind,
          depth,
          radius: Math.round(wide * Math.sqrt(s.rec.peak)),
        }),
      });
    const { burial } = sim.cultures[s.rec.culture].rec;
    const what = `{settlement/${s.rec.id}}`;
    if (land.isDry(s.rec.region) && s.rec.peak >= 500)
      below(
        'cistern',
        'the Cisterns of {0}',
        `The people of ${what} kept the water of the wet years here, for the dry`,
        12,
        0.5,
      );
    if (burialForm(burial).word === 'chamber' && s.rec.peak >= 400)
      below(
        'crypt',
        'the Crypts of {0}',
        `The families of ${what} laid their dead here ${burial}`,
        9,
        0.4,
      );
  }

  for (const c of [...sim.caves.values()].sort((a, b) => a.cave - b.cave)) {
    const cave = land.caves[c.cave];
    // A cave that was only ever a settlement's is that settlement's halls or rooms.
    if (c.uses.every((u) => u.use === 'home')) continue;
    const first = c.uses[0];
    const last = c.uses[c.uses.length - 1];
    // The mouth of a cave that a settlement opens in lies in that settlement.
    const shared = c.uses.some((u) => u.use === 'home');
    const id = out.length;
    const age = sim.end - (last.to >= 0 ? last.to : first.from);
    const by = first.by ? splitRef(first.by) : ['', -1];
    out.push({
      id,
      kind: 'cave',
      name: c.names[c.names.length - 1].name,
      region: c.region,
      dir: shared ? beside(sim, c.region, `cave/${c.cave}`, c.dir, 0.01, 0.03) : [...c.dir],
      made: first.from,
      left: last.to,
      age,
      culture: by[0] === 'culture' ? Number(by[1]) : -1,
      realm: -1,
      person: -1,
      settlement: -1,
      cause: last.to >= 0 ? last.end : last.event,
      origin: first.event,
      stone: cave.rock,
      state: weathering(sim, c.region, age, last.to < 0),
      edit: {
        call: 'addUnderground',
        form: 'cave',
        depth: Math.round(Math.min(cave.overhead, 12 * cave.levels)),
        radius: Math.round(4 + Math.sqrt(cave.length) / 4),
        levels: cave.levels,
        cave: c.cave,
      },
      text: `A ${cave.kind} in ${cave.rock}: ${usesWords(c)}`,
    });
  }

  for (const [id, field] of sim.fields) {
    const e = sim.events[id];
    const fallen = e.effects.find((x) => x.text === 'fallen')?.amount ?? 0;
    if (fallen < TRACE_TUNING.fallen || field.place < 0 || e.kind !== 'battle') continue;
    const attacker = Number(e.who.find((w) => w.role === 'attacker')!.ref.slice(6));
    add({
      kind: 'battlefield',
      region: e.region,
      dir: between(land.dir(e.region), land.dir(field.from), 0.33),
      made: e.year,
      left: e.year,
      culture: field.culture,
      realm: attacker,
      person: -1,
      settlement: -1,
      cause: id,
      origin: id,
      stone: '',
      template: 'the Field of {0}',
      base: field.place,
      text: `About ${Math.round(fallen / 50) * 50} fell here in {war/${e.war}}; the mound over them is still grazed round, not on`,
      edit: (state) => ({
        call: 'addMound',
        height: Math.round((1.5 + Math.sqrt(fallen) / 14) * 10) / 10,
        radius: Math.round(6 + Math.sqrt(fallen) / 2.5),
        state,
        kerb: false,
      }),
    });
  }

  for (const m of sim.monuments) {
    const e = sim.events[m.event];
    const realm = sim.realms[m.realm].rec;
    const gone = realm.died >= 0;
    const tomb = m.form === 'tomb';
    const grave = burialForm(m.burial);
    const forms = {
      tomb: grave.name,
      pillar: 'the Pillar of {0}',
      arch: 'the Arch of {0}',
      stones: 'the Stones of {0}',
      temple: 'the Temple of {0}',
    };
    const seat = sim.settlements[realm.capitals[0].settlement];
    add({
      kind: tomb ? 'tomb' : 'monument',
      region: m.region,
      dir: beside(sim, m.region, String(m.event)),
      made: e.year,
      left: gone ? realm.died : -1,
      culture: m.culture,
      realm: m.realm,
      person: m.person,
      settlement: -1,
      cause: gone ? realm.endEvent : m.event,
      origin: m.event,
      stone: sim.cultures[m.culture].rec.stone,
      template: forms[m.form],
      base: tomb ? sim.persons[m.person].rec.name : seat ? sim.realms[m.realm].country : 0,
      text: tomb
        ? grave.sign
          ? `${grave.sign} for {person/${m.person}}, who was laid to rest ${m.burial}`
          : `{person/${m.person}} was laid to rest here ${m.burial}`
        : `{person/${m.person}} of {realm/${m.realm}} had ${m.what} raised here`,
      edit: (state) =>
        tomb
          ? grave.edit(m.height, state)
          : {
              call: 'addMonument',
              form: m.form,
              height: Math.round(m.height),
              radius: Math.round(
                3 + m.height * (m.form === 'temple' || m.form === 'stones' ? 0.9 : 0.25),
              ),
              state,
            },
    });
  }

  // Where both its towns stand, and its realm or another holds the land between, people still walk it.
  const walked = sim.roads.map(
    (road) =>
      road.ends.every((id) => sim.settlements[id].state !== 'ruined') &&
      (sim.realms[road.realm].rec.died < 0 || road.path.every((i) => sim.owner[i] >= 0)),
  );
  /**
   * Stretches a road has asked for already, by their two ends. Roads of today ask first, so that
   * together they are whole, and what an old road shares with them is a road of today.
   */
  const laid = new Set<string>();
  const ways = new Map<number, { legs: number[][]; kept: number[][] }>();
  for (const today of [true, false])
    sim.roads.forEach((road, n) => {
      if (walked[n] === today) ways.set(n, layOut(road));
    });
  function layOut(road: (typeof sim.roads)[number]): { legs: number[][]; kept: number[][] } {
    const legs: number[][] = [];
    const kept: number[][] = [];
    const point = (k: number): Dir =>
      k === 0
        ? sim.settlements[road.ends[0]].rec.dir
        : k === road.path.length - 1
          ? sim.settlements[road.ends[1]].rec.dir
          : land.dir(road.path[k]);
    let runs: number[][] | null = null;
    for (let k = 1; k < road.path.length; k++) {
      // The same stretch only if it ends at the same spots: a town lies off its district's middle.
      const spots = [point(k - 1).join(), point(k).join()].sort().join('|');
      const into = laid.has(spots) ? kept : legs;
      laid.add(spots);
      if (into !== runs) into.push([...point(k - 1)]);
      runs = into;
      into[into.length - 1].push(...point(k));
    }
    return { legs, kept };
  }
  sim.roads.forEach((road, n) => {
    const { legs, kept } = ways.get(n)!;
    const realm = sim.realms[road.realm].rec;
    const used = walked[n];
    // It ends with its realm, or before that with the first of its towns.
    const lost = road.ends
      .filter((id) => sim.settlements[id].state === 'ruined')
      .map((id) => ({ id, ...sim.settlements[id].rec.states.at(-1)! }))
      .sort((a, b) => a.year - b.year || a.id - b.id)
      .find((x) => realm.died < 0 || x.year < realm.died);
    const mid = road.path[road.path.length >> 1];
    add({
      kind: 'road',
      region: mid,
      dir: land.dir(mid),
      made: road.year,
      left: used ? -1 : (lost?.year ?? realm.died),
      culture: road.culture,
      realm: road.realm,
      person: -1,
      settlement: -1,
      cause: used ? road.event : (lost?.event ?? realm.endEvent),
      origin: road.event,
      stone: sim.cultures[road.culture].rec.stone,
      template: used ? 'the {0} Road' : 'the Old {0} Road',
      base: sim.realms[road.realm].country,
      text: used
        ? `{realm/${road.realm}} laid it, and it is walked to this day`
        : lost
          ? `{realm/${road.realm}} laid it, and nobody mended it once {settlement/${lost.id}} lay empty`
          : `{realm/${road.realm}} laid it, and nobody mended it once {realm/${road.realm}} was gone`,
      edit: (state) => ({
        call: 'addRoad',
        class: used ? 'road' : 'track',
        ends: [road.ends[0], road.ends[1]],
        legs,
        kept,
        width: used ? 5 : 3.5,
        state,
      }),
    });
  });

  for (const shard of sim.shards) {
    const { rec } = shard;
    rec.events.forEach((id, k) => {
      const e = sim.events[id];
      const power = k === 0 ? 1.6 : (shard.surges.get(id) ?? 1);
      add({
        kind: 'scar',
        region: rec.region,
        dir: k === 0 ? [...rec.dir] : beside(sim, rec.region, String(id)),
        made: e.year,
        left: e.year,
        culture: -1,
        realm: k === 0 ? -1 : holderAt(rec.keepers, e.year),
        person: -1,
        settlement: -1,
        cause: id,
        origin: id,
        stone: '',
        template: k === 0 ? 'the Fall of {0}' : 'the Scar of {0}',
        base: rec.name,
        text:
          k === 0
            ? `Here {shard/${rec.id}} struck the ground`
            : `Here {shard/${rec.id}} broke out in ${e.year}`,
        edit: () => ({
          call: 'addScar',
          aspect: rec.aspect,
          radius: Math.round(260 * power * (k === 0 ? 2 : 1)),
          depth: Math.round(14 * power),
        }),
      });
    });
  }
  return out;
}

type Made = Omit<Trace, 'id' | 'name' | 'age' | 'state' | 'edit'>;

/** The halls or the rooms of a settlement under the ground, lived in or left. */
function rooms(
  sim: Sim,
  s: LiveSettlement,
  common: Omit<Made, 'kind' | 'text'>,
): Made & { template: string; base: number; edit: () => ProposedEdit } {
  const { rec } = s;
  const hall = s.site.dwelling === 'hall';
  const what = `{settlement/${rec.id}}`;
  const floors = counted(rec.levels, 'level');
  const cave = rec.cave >= 0 ? `, begun in {cave/${rec.cave}}` : '';
  const stands = common.left < 0;
  const people = sim.cultures[rec.culture].rec.people;
  return {
    ...common,
    kind: hall ? 'hall' : 'dwelling',
    template: hall ? 'the Halls of {0}' : 'the Rooms of {0}',
    base: sim.settlementName(rec.id),
    text: hall
      ? `The ${people} of ${what} ${stands ? 'live here in' : 'cut'} halls on ${floors} into the ${sim.land.rockOf(s.site)}${cave}`
      : `The ${people} of ${what} ${stands ? 'live' : 'lived'} here in rooms on ${floors} under the hill${cave}`,
    edit: () => ({
      call: 'addUnderground',
      form: hall ? 'hall' : 'dwelling',
      depth: rec.depth,
      // Floor for each of them, over as many levels as there are.
      radius: Math.round(5 + Math.sqrt((4 * rec.peak) / rec.levels)),
      levels: rec.levels,
      ...(rec.cave >= 0 ? { cave: rec.cave } : {}),
    }),
  };
}

/** What a cave was, in order: "a refuge from 312 to 320, then the lair of a lindorm since 2950". */
function usesWords(c: CaveHistory): string {
  const words = c.uses.map((u) => {
    const what =
      u.use === 'lair' ? `the lair of ${u.being}` : u.use === 'shrine' ? `a shrine of {${u.by!}}` : u.use === 'home' ? `the home of {${u.by!}}` : u.use === 'refuge' ? 'a refuge' : 'a place for the dead'; // prettier-ignore
    return `${what} ${u.to < 0 ? `since ${u.from}` : u.to > u.from ? `from ${u.from} to ${u.to}` : `in ${u.from}`}`;
  });
  // The long story of a busy cave is in its page; here its beginning and its last two uses.
  return (words.length > 4 ? [words[0], 'others', ...words.slice(-2)] : words).join(', then ');
}

const holderAt = (keepers: { year: number; realm: number }[], year: number): number => {
  let out = -1;
  for (const k of keepers) if (k.year <= year) out = k.realm;
  return out;
};

const nameType = (kind: TraceKind): 'ruin' | 'monument' | 'battle' | 'land' =>
  ['ruin', 'mine', 'crypt', 'hall', 'dwelling', 'cistern'].includes(kind)
    ? 'ruin'
    : kind === 'battlefield'
      ? 'battle'
      : kind === 'scar'
        ? 'land'
        : 'monument';

function nearestCulture(sim: Sim, region: number): number {
  if (sim.culture[region] >= 0) return sim.culture[region];
  const far = sim.ground.reach([region]);
  let best = 0;
  let least = Infinity;
  for (let i = 0; i < sim.land.count; i++)
    if (sim.culture[i] >= 0 && far[i] < least) [best, least] = [sim.culture[i], far[i]];
  return best;
}

/** How long people lived in a ruin, the years it stood empty left out. */
function stoodWords(s: Settlement): string {
  let years = 0;
  let spells = 0;
  s.states.forEach((x, k) => {
    if (x.state === 'ruined') return;
    years += s.states[k + 1].year - x.year;
    if (k === 0 || s.states[k - 1].state === 'ruined') spells++;
  });
  if (years < 1) return 'stood less than a year';
  return spells > 1
    ? `was lived in for ${counted(years, 'year')}, in ${counted(spells, 'spell')}`
    : `stood ${counted(years, 'year')}`;
}

/** Why a place was left, from the event that emptied it. */
function leftWords(sim: Sim, event: number): string {
  const e = sim.events[event];
  if (e.kind === 'settlement-sacked') {
    const by = e.who.find((w) => w.role === 'attacker')!.ref;
    return `; {${by}} plundered it, and nobody lived there after`;
  }
  const [why] = e.because;
  return `; it was left because ${'fact' in why ? why.fact : why.how}`;
}

/** A place beside a region's seat or `start`, a little toward a neighbor, the same for the same key. */
function beside(
  sim: Sim,
  region: number,
  key: string,
  start = sim.land.dir(region),
  near = 0.06,
  far = 0.3,
): Dir {
  const all = sim.ground.ways[region];
  const ways = all.filter((w) => !w.bySea);
  if (all.length === 0) return start;
  const r = sim.rng('beside').fork(key);
  // On an islet, a step toward the far shore and no farther.
  const t = r.range(near, far) * (ways.length > 0 ? 1 : 0.1);
  return between(start, sim.land.dir(r.pick(ways.length > 0 ? ways : all).to), t);
}
