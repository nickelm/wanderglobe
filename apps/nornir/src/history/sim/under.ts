/**
 * Life under the ground: which peoples dig, where they can, and what they eat there.
 *
 * Dvärgar live in halls inside a mountain. Its slopes feed few, so a hall has a table of its own:
 * herds on the high pastures, fungus in the warm galleries, blind fish where a cave holds water. The
 * rest it buys, for metal, salt and stone, from the farmland a few days off, over ways that a war can
 * cut. The folk of the banks live under low hills and banks and take their share of the harvest above them.
 */
import { clamp01, ramp } from '../maths';
import { PEOPLES, wayOf } from '../record/types';
import type { PeopleKind, Way } from '../record/types';
import type { Dwelling } from './land';
import { hungry } from './halls';
import type { Sim } from './state';

/** How each people lives. */
export const DWELLS = Object.fromEntries(
  PEOPLES.map((k) => [
    k,
    ({ hall: 'hall', bank: 'bank' } as Partial<Record<Way, Dwelling>>)[wayOf(k)] ?? 'above',
  ]),
) as Readonly<Record<PeopleKind, Dwelling>>;

export const UNDER_TUNING = {
  /** People the high pastures feed (per km²), and each place for a hall, and a cave full of water. */
  pasture: 1,
  hall: 400,
  fish: 500,
  /** The share of the harvest of a hall's own fields that people who live inside get in. */
  fields: 0.5,
  /** How far bread is carried to a hall (km of easy walking), and what share of a harvest is for sale. */
  carts: 160,
  sold: 0.14,
  /** The least people a district has who sell bread. */
  farmers: 300,
  /** How laid waste a district is that sends none and lets none through. */
  burned: 0.25,
  /** A tick's share of the way to the bread there is, up and down. */
  more: 0.12,
  less: 0.45,
  /** Loss of bread that is told of: at least this many mouths, and this share of all it bought. */
  told: [120, 0.35],
  /** The share of a mixed district that shifts in a tick toward what each of its peoples can live on. */
  shift: 0.02,
  /** What folk of the banks are of a district of others, once they have a home there. */
  lodgers: 0.24,
} as const;

interface Supplier {
  region: number;
  /** The regions its carts pass, its own first. */
  path: readonly number[];
}

export class UnderLand {
  /** People a region's own mountain feeds in halls, in the best state. */
  readonly table: Float32Array;
  /** Whether people can live in each way in a region. */
  readonly can: Readonly<Record<Dwelling, Uint8Array>>;
  /** People fed in the halls of a region by bread they bought. */
  readonly bread: Float32Array;
  /** Regions whose halls live on a vein that has grown thin. */
  readonly poor = new Set<number>();
  /** The districts each hall's bread comes from this year, and how many people each feeds there. */
  readonly eats = new Map<number, { region: number; people: number }[]>();
  private suppliers: Supplier[][] = [];
  private surveyed = -1;

  constructor(private readonly sim: Sim) {
    const { land } = sim;
    const n = land.count;
    const s = land.s.regions;
    const T = UNDER_TUNING;
    const can = { above: new Uint8Array(n), hall: new Uint8Array(n), bank: new Uint8Array(n) };
    this.can = can;
    this.table = new Float32Array(n);
    this.bread = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      can.above[i] = 1;
      let halls = 0;
      for (const x of land.sites[i]) {
        can[x.dwelling][i] = 1;
        if (x.dwelling === 'hall') halls++;
      }
      if (halls === 0) continue;
      let water = 0;
      for (const c of land.cavesIn[i])
        if (land.caves[c].kind === 'karst cave') water = Math.max(water, land.caves[c].water);
      const grass = 0.25 + 0.75 * ramp(s.temperature[i], -10, 4) * ramp(s.moisture[i], 0.05, 0.35);
      this.table[i] =
        T.pasture * Math.min(1200, s.area[i]) * grass + T.hall * halls + T.fish * water;
    }
  }

  /** People of a way of life a region feeds from fields that would feed so many farmers. */
  feeds(region: number, fields: number, way: Way | undefined): number {
    const { sim } = this;
    const own = this.table[region] * sim.skill + this.bread[region];
    const less = sim.minority[region] >= 0 ? sim.minorityShare[region] : 0;
    const other = less > 0 ? wayOf(sim.cultures[sim.minority[region]].rec.people) : way;
    // A people of the other sort beside them lives on what they leave, the more the more they are.
    if (way === 'hall')
      return own + fields * (other === way ? UNDER_TUNING.fields : 0.5 + Math.min(0.5, less));
    return other === 'hall' ? fields + own * Math.min(1, 2 * less) : fields;
  }

  /** Whether a kind can live in a region at all. */
  suits(region: number, kind: PeopleKind): boolean {
    return this.can[DWELLS[kind]][region] === 1;
  }

  /**
   * What a hall has to sell, 0..1: metal by how much ore there is, salt, marble; and a little cut
   * stone and smiths' work, which every hall has.
   */
  private wares(region: number): number {
    const { ore, salt } = this.sim.land.s.regions;
    const marble = this.sim.ground.goods(region).includes('marble') ? 0.3 : 0;
    const vein = this.poor.has(region) ? 0.15 : 0.7;
    return clamp01(0.15 + vein * ore[region] + 0.4 * salt[region] + marble);
  }

  /** The farmland within a few days of each region with room for halls, by the ways as they are. */
  private survey(): void {
    const { sim } = this;
    const { ground, land } = sim;
    if (this.surveyed === ground.revision) return;
    this.surveyed = ground.revision;
    const came = new Int32Array(land.count);
    this.suppliers = Array.from({ length: land.count }, (_, i) => {
      if (!this.can.hall[i]) return [];
      const far = ground.reach([i], UNDER_TUNING.carts, undefined, 1, came);
      const out: Supplier[] = [];
      for (let j = 0; j < land.count; j++) {
        if (j === i || far[j] === Infinity) continue;
        const path = [j];
        for (let at = j; came[at] !== i;) path.push((at = came[at]));
        out.push({ region: j, path });
      }
      return out;
    });
  }

  /** Every few years: what the halls bought, and hunger where the carts no longer come. */
  buy(): void {
    const { sim, bread } = this;
    const T = UNDER_TUNING;
    this.survey();
    const n = sim.land.count;
    const halls: number[] = [];
    const share = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      share[i] = this.can.hall[i] ? sim.shareOf(i, 'hall') : 0;
      if (share[i] > 0) halls.push(i);
      else bread[i] = 0;
    }
    const wares = new Map(halls.map((i) => [i, this.wares(i) * Math.min(1, 2 * share[i])]));
    /** The wars that keep each hall's carts from the road, by the region they are stopped in. */
    const cut = new Map<number, Map<number, number>>();
    const asked = new Float64Array(n);
    const open = new Map<number, Supplier[]>();
    for (const i of halls) {
      const own = sim.owner[i];
      const wars = own >= 0 ? sim.realms[own].wars : null;
      const stops = new Map<number, number>();
      const list = this.suppliers[i].filter(({ region, path }) => {
        // What a district carries changes with the works on it, and so is asked anew each time.
        if (sim.ground.capacity[region] < T.farmers || sim.people[region] < T.farmers) return false;
        if (sim.shareOf(region, 'hall') > 0.5) return false;
        for (const at of path) {
          if (sim.corruption[at] > 0.5) return false;
          if (!wars || wars.size === 0) continue;
          const other = sim.owner[at];
          const war = other === own || other < 0 ? this.burned(at, wars) : [...sim.realms[other].wars].find((w) => wars.has(w) && this.foes(w, own, other)); // prettier-ignore
          if (war === undefined) continue;
          stops.set(war, (stops.get(war) ?? 0) + 1);
          return false;
        }
        return true;
      });
      cut.set(i, stops);
      open.set(i, list);
      for (const { region } of list) asked[region] += wares.get(i)!;
    }
    this.eats.clear();
    for (const i of halls) {
      let to = 0;
      const from: { region: number; people: number }[] = [];
      for (const { region } of open.get(i)!) {
        const harvest = sim.ground.capacity[region] * sim.skill * sim.harvest[region];
        const people =
          (T.sold * harvest * (1 - 0.6 * sim.waste[region]) * wares.get(i)!) /
          Math.max(1, asked[region]);
        to += people;
        from.push({ region, people });
      }
      this.eats.set(i, from);
      const was = bread[i];
      bread[i] += (to - was) * (to > was ? T.more : T.less);
      this.hunger(i, was, cut.get(i)!);
    }
  }

  /** The war of ours that laid a district waste, so that no cart comes from it or through it. */
  private burned(at: number, wars: ReadonlySet<number>): number | undefined {
    const { sim } = this;
    if (sim.waste[at] < UNDER_TUNING.burned) return undefined;
    for (const b of sim.blows[at]) {
      const { war } = sim.events[b.event];
      if (war !== undefined && wars.has(war)) return war;
    }
    return undefined;
  }

  private foes(war: number, a: number, b: number): boolean {
    const w = this.sim.wars[war];
    return (
      (w.attackers.includes(a) && w.defenders.includes(b)) ||
      (w.attackers.includes(b) && w.defenders.includes(a))
    );
  }

  /** Tells of a hall that went hungry when a war stopped its carts. */
  private hunger(i: number, was: number, stops: ReadonlyMap<number, number>): void {
    const { sim } = this;
    const lost = was - this.bread[i];
    const [least, share] = UNDER_TUNING.told;
    const seat = sim.standingOf(i, 'hall')[0];
    if (stops.size === 0 || seat === undefined || lost < least || lost < share * was) return;
    // Where the granaries still feed all who live there, nobody goes hungry.
    if (sim.people[i] < sim.carries(i)) return;
    const war = [...stops].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
    const begun = sim.wars[war].events[0];
    if (begun === undefined || !sim.isNews(`hunger/${i}`, 40)) return;
    const realm = sim.owner[i];
    const e = sim.emit(
      'famine',
      i,
      sim.rng('hall hunger').pick(HUNGER).replace('{at}', `{settlement/${seat}}`),
      {
        who: [
          ['place', `settlement/${seat}`],
          ...(realm >= 0 ? ([['sufferer', `realm/${realm}`]] as const) : []),
        ],
        because: [
          { event: begun, how: `{war/${war}} had closed the roads from the farmland` },
          { fact: 'a mountain does not feed all who live in it' },
        ],
        effects: [
          {
            what: 'lost',
            ref: `region/${i}`,
            text: `${Math.round((100 * lost) / was)}% of the bread its halls bought`,
          },
        ],
        weight: 0.12 + Math.min(0.2, lost / 4000),
        settlement: seat,
        war,
      },
    );
    // The farms outside have their own harvest: this is the halls' trouble alone.
    sim.strike(i, e.id, 'no grain had come up to the halls', 0.5, 'hall');
    hungry(sim, seat, e.id);
  }
}

/** How it is told that a war starved a hall. */
const HUNGER = [
  'No carts of grain came up to {at}, and there was hunger in the halls',
  'The granaries of {at} were swept bare, and the halls lived on fungus and blind fish',
  'The road to {at} was closed, and by spring there was bread there for the children only',
  'The bakers of {at} let their fires go out one after another, for want of flour',
] as const;

// ---- Rooms under the ground ----

/** How much harder than sandstone a rock is to cut. */
const HARD: Readonly<Record<string, number>> = {
  granite: 1.7,
  gneiss: 1.6,
  quartzite: 1.9,
  basalt: 1.5,
  marble: 1.1,
  limestone: 0.9,
  dolomite: 1,
  tuff: 0.6,
};

/** From one floor of a hall to the next (m). */
const LEVEL = 11;

export interface Rooms {
  levels: number;
  /** From the door down to the lowest floor (m). */
  depth: number;
}

/** What so many years of so many people's digging have made of a place. */
export function roomsOf(o: {
  dwelling: Dwelling;
  dug: number;
  rock: string;
  /** Levels of the cave it began in, 0 for none. */
  cave: number;
  /** How far down from the door the rock stands and is dry (m). */
  deep: number;
}): Rooms {
  if (o.dwelling === 'above') return { levels: 0, depth: 0 };
  const hard = HARD[o.rock] ?? 1;
  if (o.dwelling === 'bank') {
    const room = Math.max(1, Math.floor((o.deep - 1) / 3));
    const levels = Math.min(3, room, 1 + Math.floor(Math.sqrt(o.dug / 450_000)));
    return { levels, depth: 1 + 3 * levels };
  }
  // Past the rock that stands and the height of the sea they dig along the mountain, not down.
  const room = Math.max(1, Math.floor(o.deep / LEVEL));
  const dug = 1 + Math.floor(Math.sqrt(o.dug / (90_000 * hard)) + o.cave / 2);
  const levels = Math.min(14, room, dug);
  return { levels, depth: LEVEL * levels };
}

/**
 * The share of a settlement under the ground that lives over it: at the forge yards and stalls by a
 * hall's gate, in the yard over a dwelling. More where the ground outside is good, and later on.
 */
export const outside = (dwelling: Dwelling, quality: number, late: number): number =>
  dwelling === 'above'
    ? 0
    : clamp01((dwelling === 'hall' ? 0.04 + 0.16 * quality : 0.06 + 0.18 * quality) * (0.7 + 0.6 * late)); // prettier-ignore
