/**
 * What the past left on the ground and under it: ruins, battlefields, tombs, old roads, monuments,
 * scars and mines, halls and dwellings, those lived in too, caves that were used, and the great works,
 * done or not, each as a proposed change to the terrain with its place, age, builder and cause. The
 * record proposes; the edit writer of P-047 is what will one day apply them.
 */
import { log, ramp } from '../maths';
import { counted, splitRef, thousands } from '../chronicle/prose';
import type {
  CaveHistory,
  FallCause,
  HallFall,
  FloorState,
  GreatWork,
  HallHistory,
  ProposedEdit,
  Settlement,
  Trace,
  TraceKind,
  TraceState,
} from '../record/types';
import { aqueductsOf } from './aqueducts';
import { burialForm } from './burials';
import { estatesOf } from './estates';
import { floorsOf } from './halls';
import { ordinal } from './peoples';
import { outside } from './under';
import { isBuried, weathered, weatherSpeed } from './weathering';
import type { LiveWork } from './greatWorks';
import { beside, between } from './spots';
import type { Dir } from './spots';
import { again } from './wars';
import type { LiveSettlement, Sim } from './state';

export const TRACE_TUNING = {
  /** Least peak of people for a ruin, and of fallen for a field that is still known. */
  ruin: 90,
  fallen: 250,
} as const;

/** How tall a town's temple was, from 10 m where 400 lived to 30 m where 10,000 did. */
const tallOf = (people: number): number =>
  Math.round(10 + 20 * ramp(log(people), log(400), log(10_000)));

/** How a work looks after so many years, in this climate. */
function weathering(
  sim: Sim,
  region: number,
  age: number,
  kept: boolean,
  lost = false,
): TraceState {
  if (kept) return 'standing';
  const { regions } = sim.land.s;
  return weathered(age * weatherSpeed(regions, region), isBuried(regions, region), lost);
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
    // Halls are of the rock they are cut into, whatever their people build of elsewhere.
    if (s.rec.under)
      add(rooms(sim, s, s.site.dwelling === 'hall' ? { ...common, stone: land.rockOf(s.site) } : common)); // prettier-ignore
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
          ? `The ${s.site.dwelling === 'hall' ? 'village outside the gate' : 'yard on the hill over the rooms'} of {settlement/${s.rec.id}}, built by the {culture/${s.rec.culture}} in ${stone}${leftWords(sim, last.event, sim.halls.get(s.rec.id)?.rec.falls.at(-1))}`
          : `{settlement/${s.rec.id}}, built by the {culture/${s.rec.culture}} in ${stone}, ${stoodWords(s.rec)}${leftWords(sim, last.event)}`,
        edit: (state) => ({
          call: 'addRuin',
          radius,
          walls: open >= 1000 ? 2 : open >= 300 ? 1 : 0,
          temple: open >= 400 ? tallOf(open) : 0,
          guild: open >= 1000 ? Math.round(0.7 * tallOf(open)) : 0,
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
      text: `About ${thousands(Math.round(fallen / 50) * 50)} fell here in {war/${e.war}}; the mound over them is still grazed round, not on`,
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

  for (const v of estatesOf(sim)) {
    const { died, endEvent } = sim.realms[v.realm].rec;
    const left = v.left ?? (died >= 0 ? { year: died, event: endEvent } : null);
    add({
      kind: 'villa',
      region: v.region,
      dir: v.dir,
      made: v.year,
      left: left?.year ?? -1,
      culture: v.culture,
      realm: v.realm,
      person: v.person,
      settlement: -1,
      cause: left?.event ?? v.event,
      origin: v.event,
      stone: sim.cultures[v.culture].rec.stone,
      template: 'the House of {0}',
      base: sim.persons[v.person].rec.name,
      text: `{person/${v.person}}, ${v.owner} of {realm/${v.realm}}, had this house, with ${v.with}`,
      edit: (state) => ({
        call: 'addVilla',
        width: v.size[0],
        depth: v.size[1],
        radius: Math.ceil(0.5 * Math.sqrt(v.size[0] * v.size[0] + v.size[1] * v.size[1])),
        state,
      }),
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

  for (const w of sim.works) {
    const { rec } = w;
    // Where a later work took up an older one, the ground shows the later.
    if (sim.works.some((x) => x.rec.after === rec.id)) continue;
    const kept = rec.fate === 'building' || (rec.fate === 'standing' && !w.left);
    const e = rec.endedEvent >= 0 ? rec.endedEvent : rec.finishedEvent;
    const left = kept ? -1 : rec.ended >= 0 ? rec.ended : (w.left?.year ?? rec.finished);
    rec.trace = out.length;
    const state = weathering(sim, rec.region, sim.end - Math.max(left, 0), kept, rec.fate === 'failed'); // prettier-ignore
    out.push({
      id: out.length,
      kind: rec.kind === 'mound' ? 'tomb' : rec.kind,
      name: rec.name,
      region: rec.region,
      dir: [...rec.dir],
      made: rec.begun,
      left,
      age: sim.end - (left >= 0 ? left : rec.begun),
      culture: rec.culture,
      realm: rec.realm,
      person: rec.person >= 0 ? rec.person : rec.builders[0].person,
      settlement: -1,
      cause: e >= 0 ? e : rec.begunEvent,
      origin: rec.begunEvent,
      stone: sim.cultures[rec.culture].rec.stone,
      state,
      edit: editOf(sim, w, state),
      text: workWords(rec),
    });
  }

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

  // Last, so that every other trace has the number it had before there were any.
  for (const a of aqueductsOf(sim)) {
    const town = sim.settlements[a.settlement].rec;
    add({
      kind: 'aqueduct',
      region: a.region,
      dir: [...town.dir],
      made: a.year,
      left: a.left?.year ?? -1,
      culture: a.culture,
      realm: a.realm,
      person: a.person,
      settlement: a.settlement,
      cause: a.left?.event ?? a.event,
      origin: a.built,
      stone: sim.cultures[a.culture].rec.stone,
      template: 'the Aqueduct of {0}',
      base: sim.settlementName(a.settlement),
      text: `{person/${a.person}} of {realm/${a.realm}} had water brought to {settlement/${a.settlement}} from the hills${
        !a.left
          ? ', and it still runs'
          : a.left.why === 'war'
            ? ', until an army cut it'
            : a.left.why === 'age'
              ? ', until it failed and nobody mended it'
              : ', and it ran until nobody lived there to drink it'
      }`,
      edit: (state) => ({ call: 'addAqueduct', to: a.settlement, state }),
    });
  }
  return out;
}

/** What a work asks of the ground, as much of it as was ever made. */
function editOf(sim: Sim, w: LiveWork, state: TraceState): ProposedEdit {
  const { rec, plan } = w;
  const built = Math.round(100 * Math.min(1, rec.done / rec.need)) / 100;
  const { length, height } = rec;
  const line = [...rec.line];
  switch (rec.kind) {
    case 'canal':
      return { call: 'addCanal', neck: rec.neck, line, length, width: 22, depth: height, built, state }; // prettier-ignore
    case 'dam':
      return { call: 'addDam', dam: rec.dam, height, built, holds: rec.fate === 'standing', state };
    case 'wall':
      return {
        call: 'addWall',
        line,
        out: sim.land.dir(plan.bars![plan.bars!.length >> 1][1]),
        length,
        height,
        ditch: Math.round(height * 5) / 10,
        built,
        state,
      };
    case 'mound':
      // A heap half done is as wide as it was laid out, and lower.
      return {
        call: 'addMound',
        height: Math.max(2, Math.round(height * built)),
        radius: length,
        state,
        kerb: true,
        ...(plan.steps ? { steps: plan.steps } : {}),
      };
    case 'causeway':
      return { call: 'addCauseway', line, length, width: 9, built, state };
    case 'terraces':
      return { call: 'addTerraces', radius: length, step: height, built, state };
    case 'drain':
      return { call: 'addDrains', radius: length, spacing: 120, depth: height, built, state };
  }
}

const WORK_WORDS: Readonly<Record<GreatWork['kind'], string>> = {
  canal: 'A canal for ships',
  dam: 'A dam',
  wall: 'A wall and its ditch',
  mound: 'A great mound',
  causeway: 'A causeway',
  terraces: 'Steps of field',
  drain: 'Ditches through the marsh',
};
function workWords(rec: GreatWork): string {
  const by = `{person/${rec.builders[0].person}} of {realm/${rec.realm}}`;
  const what = `${WORK_WORDS[rec.kind]}${rec.person >= 0 ? ` for {person/${rec.person}}` : ''}, begun by ${by} in ${rec.begun}`;
  switch (rec.fate) {
    case 'building':
      return `${what} and not yet done`;
    case 'given up':
      return `${what} and never finished; the work stopped in ${rec.ended}`;
    case 'standing':
      return `${what} and done in ${rec.finished}`;
    case 'failed':
      return `${what}, done in ${rec.finished} and lost in ${rec.ended}`;
  }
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
  const h = sim.halls.get(rec.id)?.rec;
  const fell = h?.falls.at(-1);
  const lies = fell && fell.again < 0 ? fell : undefined;
  const holder = lies?.holders.at(-1);
  const eachFloor = floorsOf(h, rec.levels);
  return {
    ...common,
    kind: hall ? 'hall' : 'dwelling',
    template: hall ? 'the Halls of {0}' : 'the Rooms of {0}',
    base: sim.settlementName(rec.id),
    text: hall
      ? `The ${people} of ${what} ${stands ? 'live here in' : 'cut'} halls on ${floors} into the ${sim.land.rockOf(s.site)}${cave}${h ? hallWords(sim, h, rec.levels) : ''}`
      : `The ${people} of ${what} ${stands ? 'live' : 'lived'} here in rooms on ${floors} under the hill${cave}`,
    edit: () => ({
      call: 'addUnderground',
      form: hall ? 'hall' : 'dwelling',
      depth: rec.depth,
      // Floor for each of them, over as many levels as there are.
      radius: Math.round(5 + Math.sqrt((4 * rec.peak) / rec.levels)),
      levels: rec.levels,
      ...(rec.cave >= 0 ? { cave: rec.cave } : {}),
      ...(eachFloor.some((f) => f !== 'open')
        ? {
            floors: eachFloor.flatMap((state, k) =>
              state === 'open' ? [] : [{ level: k + 1, state }],
            ),
          }
        : {}),
      ...(h
        ? {
            gates: h.gates.map((g) => ({
              kind: g.kind,
              state: g.states[g.states.length - 1].state,
              ...(g.cave === undefined ? {} : { cave: g.cave }),
              ...(g.road === undefined
                ? {}
                : { to: sim.deepRoads[g.road].ends.find((x) => x !== rec.id)! }),
            })),
          }
        : {}),
      ...(lies ? { fell: lies.cause } : {}),
      ...(holder && holder.to < 0
        ? { holder: { being: holder.being, name: holder.words, levels: holder.levels } }
        : {}),
    }),
  };
}

const FELL: Readonly<Record<FallCause, string>> = {
  water: 'the water took them',
  collapse: 'the roof came down',
  greed: 'they were lost to their own riches',
  siege: 'an army left them dark',
  plague: 'a sickness emptied them',
  vein: 'the vein ran out',
};

const BEHIND: Readonly<Record<FallCause, string>> = {
  water: 'water had taken the halls behind it',
  collapse: 'the roof had come down in the halls behind it',
  greed: 'the halls behind it had been lost to their own riches',
  siege: 'an army had plundered the halls behind it and left them dark',
  // The event says which.
  plague: '',
  vein: 'the vein under the halls behind it had run out',
};

/** What a hall's floors and gates are like today, how it fell, and what lives in it. */
function hallWords(sim: Sim, h: HallHistory, levels: number): string {
  const floors = floorsOf(h, levels);
  const out: string[] = [];
  const which = (state: FloorState): string => {
    const list = floors.flatMap((f, k) => (f === state ? [k + 1] : []));
    if (list.length === 0) return '';
    if (list.length === levels) return 'every level is';
    const names = list.map(ordinal);
    const run = list.length > 2 && list.at(-1)! - list[0] === list.length - 1;
    return run
      ? `the ${names[0]} to the ${names.at(-1)} level are`
      : names.length > 1
        ? `the ${names.slice(0, -1).join(', ')} and ${names.at(-1)} levels are`
        : `the ${names[0]} level is`;
  };
  const fell = h.falls.at(-1);
  if (fell && fell.again < 0) out.push(`${FELL[fell.cause]} in ${fell.year}`);
  for (const [state, words] of [
    ['drowned', 'under water'],
    ['collapsed', 'full of rock'],
    ['dark', 'dark'],
  ] as const)
    if (which(state)) out.push(`${which(state)} ${words}`);
  for (const g of h.gates) {
    const { state, by, year } = g.states[g.states.length - 1];
    if (g.kind === 'gate' && state === 'sealed')
      out.push(
        `${by ? `${by.startsWith('culture/') ? 'the ' : ''}{${by}}` : 'its people'} walled up the gate in ${year}`,
      );
    if (g.kind === 'gate' && state === 'broken') out.push('the gate is broken');
    if (g.kind === 'second mouth')
      out.push(
        state === 'sealed'
          ? `the second mouth was walled up in ${year}`
          : g.cave === undefined
            ? 'an air shaft leads in on the far side of the mountain'
            : `there is a second way in through ${sim.caves.has(g.cave) ? `{cave/${g.cave}}` : 'a cave'}`,
      );
    if (g.kind === 'deep road') {
      const to = sim.deepRoads[g.road!].ends.find((x) => x !== h.settlement)!;
      out.push(
        state === 'sealed'
          ? `the deep road to {settlement/${to}} was walled up in ${year}`
          : `a deep road leads to {settlement/${to}}`,
      );
    }
  }
  if (fell && fell.again < 0) {
    const x = fell.holders.at(-1);
    if (x && x.to < 0) {
      const [a, b] = x.levels;
      out.push(
        `${x.words} ${/^(a|an) /.test(x.words) ? 'has' : 'have'} had ${a === b ? `the ${ordinal(a)} level` : `the ${ordinal(a)} to the ${ordinal(b)} level`} since ${x.from}`,
      );
    } else if (x) out.push(`nothing has lived there since ${x.to}`);
    else out.push('nothing is known to live there');
  }
  return out.length > 0 ? `; ${out.join('; ')}` : '';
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
function leftWords(sim: Sim, event: number, fall?: HallFall): string {
  const e = sim.events[event];
  // The village before a gate was left for what befell the hall behind it.
  if (fall?.event === event && BEHIND[fall.cause]) return `; it was left because ${BEHIND[fall.cause]}`; // prettier-ignore
  if (e.kind === 'settlement-sacked') {
    const by = e.who.find((w) => w.role === 'attacker')!.ref;
    return `; {${by}} plundered it, and nobody lived there after`;
  }
  const [why] = e.because;
  return `; it was left because ${'fact' in why ? why.fact : why.how}`;
}
