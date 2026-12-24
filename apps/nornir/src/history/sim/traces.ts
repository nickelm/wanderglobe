/**
 * What the past left on the ground: ruins, battlefields, tombs, old roads, monuments, scars and
 * mines, each as a proposed change to the terrain with its place, age, builder and cause. The
 * record proposes; the edit writer of P-047 is what will one day apply them.
 */
import { ramp } from '../maths';
import type { ProposedEdit, Trace, TraceKind, TraceState } from '../record/types';
import { again } from './wars';
import type { Sim } from './state';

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
    if (s.state !== 'ruined' || s.rec.peak < TRACE_TUNING.ruin) continue;
    const first = s.rec.states[0];
    const last = s.rec.states[s.rec.states.length - 1];
    const radius = Math.round(18 + 2.1 * Math.sqrt(s.rec.peak));
    const stone = sim.cultures[s.rec.culture].rec.stone;
    const ore = land.s.regions.ore[s.rec.region];
    const common = {
      region: s.rec.region,
      dir: [...s.rec.dir] as Dir,
      made: first.year,
      left: last.year,
      culture: s.rec.culture,
      realm: s.under,
      person: -1,
      settlement: s.rec.id,
      cause: last.event,
      origin: first.event,
      stone,
    };
    add({
      ...common,
      kind: 'ruin',
      template: 'the Ruins of {0}',
      base: sim.settlementName(s.rec.id),
      text: `{settlement/${s.rec.id}}, built by the {culture/${s.rec.culture}} in ${stone}, stood ${last.year - first.year} years`,
      edit: (state) => ({
        call: 'addRuin',
        radius,
        walls: s.rec.peak >= 1000 ? 2 : s.rec.peak >= 300 ? 1 : 0,
        state,
      }),
    });
    if (ore > 0.5 && s.rec.peak >= 250)
      add({
        ...common,
        dir: between(s.rec.dir, land.dir(s.rec.region), 0.35),
        kind: 'mine',
        template: 'the Mines of {0}',
        base: sim.settlementName(s.rec.id),
        text: `The people of {settlement/${s.rec.id}} dug ore here`,
        edit: () => ({
          call: 'addMine',
          depth: Math.round(20 + 60 * ore),
          radius: Math.round(3 + ore * 4),
        }),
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
      culture: sim.realms[attacker].rec.culture,
      realm: attacker,
      person: -1,
      settlement: -1,
      cause: id,
      origin: id,
      stone: '',
      template: 'the Field of {0}',
      base: field.place,
      text: `About ${Math.round(fallen / 50) * 50} fell here in {war/${e.war}}; the mound over them is still grazed round, not on`,
      edit: () => ({
        call: 'addMound',
        height: Math.round((1.5 + Math.sqrt(fallen) / 14) * 10) / 10,
        radius: Math.round(6 + Math.sqrt(fallen) / 2.5),
      }),
    });
  }

  for (const m of sim.monuments) {
    const e = sim.events[m.event];
    const realm = sim.realms[m.realm].rec;
    const gone = realm.died >= 0;
    const tomb = m.form === 'tomb';
    const forms = {
      tomb: 'the Tomb of {0}',
      pillar: 'the Pillar of {0}',
      arch: 'the Arch of {0}',
      stones: 'the Stones of {0}',
      temple: 'the Temple of {0}',
    };
    const seat = sim.settlements[realm.capitals[0].settlement];
    add({
      kind: tomb ? 'tomb' : 'monument',
      region: m.region,
      dir: beside(sim, m.region, m.event),
      made: e.year,
      left: gone ? realm.died : -1,
      culture: realm.culture,
      realm: m.realm,
      person: m.person,
      settlement: -1,
      cause: gone ? realm.endEvent : m.event,
      origin: m.event,
      stone: sim.cultures[realm.culture].rec.stone,
      template: forms[m.form],
      base: tomb ? sim.persons[m.person].rec.name : seat ? sim.realms[m.realm].country : 0,
      text: tomb
        ? `{person/${m.person}} was laid to rest here ${sim.cultures[realm.culture].rec.burial}`
        : `{person/${m.person}} of {realm/${m.realm}} had it raised`,
      edit: (state) =>
        tomb
          ? { call: 'addMound', height: Math.round(m.height), radius: Math.round(m.height * 2.4) }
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

  for (const road of sim.roads) {
    // Where most of it runs beside a road of today, people still walk it.
    let kept = 0;
    for (let k = 1; k < road.path.length; k++) {
      const way = land.ways[road.path[k - 1]].find((w) => w.to === road.path[k] && !w.bySea)!;
      if (land.s.edges.road[way.edge] > 0) kept++;
    }
    const realm = sim.realms[road.realm].rec;
    const used = kept >= (road.path.length - 1) * 0.6 || realm.died < 0;
    const line = road.path.flatMap((i) => land.dir(i));
    const mid = road.path[road.path.length >> 1];
    add({
      kind: 'road',
      region: mid,
      dir: land.dir(mid),
      made: road.year,
      left: used ? -1 : realm.died,
      culture: realm.culture,
      realm: road.realm,
      person: -1,
      settlement: -1,
      cause: used ? road.event : realm.endEvent,
      origin: road.event,
      stone: sim.cultures[realm.culture].rec.stone,
      template: used ? 'the {0} Road' : 'the Old {0} Road',
      base: sim.realms[road.realm].country,
      text: used
        ? `{realm/${road.realm}} laid it, and it is walked to this day`
        : `{realm/${road.realm}} laid it, and nobody mended it once {realm/${road.realm}} was gone`,
      edit: (state) => ({ call: 'addRoad', line, width: used ? 5 : 3.5, state }),
    });
  }

  for (const shard of sim.shards) {
    const { rec } = shard;
    rec.events.forEach((id, k) => {
      const e = sim.events[id];
      const power = k === 0 ? 1.6 : (e.effects.find((x) => x.text === 'stirred')?.amount ?? 1);
      add({
        kind: 'scar',
        region: rec.region,
        dir: k === 0 ? [...rec.dir] : beside(sim, rec.region, id),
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

const holderAt = (keepers: { year: number; realm: number }[], year: number): number => {
  let out = -1;
  for (const k of keepers) if (k.year <= year) out = k.realm;
  return out;
};

const nameType = (kind: TraceKind): 'ruin' | 'monument' | 'battle' | 'land' =>
  kind === 'ruin' || kind === 'mine'
    ? 'ruin'
    : kind === 'battlefield'
      ? 'battle'
      : kind === 'scar'
        ? 'land'
        : 'monument';

function nearestCulture(sim: Sim, region: number): number {
  if (sim.culture[region] >= 0) return sim.culture[region];
  const far = sim.land.reach([region]);
  let best = 0;
  let least = Infinity;
  for (let i = 0; i < sim.land.count; i++)
    if (sim.culture[i] >= 0 && far[i] < least) [best, least] = [sim.culture[i], far[i]];
  return best;
}

/** A place near a region's seat, a little toward one of its neighbors, the same for the same event. */
function beside(sim: Sim, region: number, event: number): Dir {
  const ways = sim.land.ways[region].filter((w) => !w.bySea);
  if (ways.length === 0) return sim.land.dir(region);
  const r = sim.rng('beside').fork(String(event));
  return between(sim.land.dir(region), sim.land.dir(r.pick(ways).to), r.range(0.06, 0.3));
}
