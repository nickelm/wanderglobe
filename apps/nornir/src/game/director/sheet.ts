/**
 * The sheet of a starting area (P-093, WP-3.22c): everything that lives round its village, on one page.
 * Nothing lives there that its sheet does not name, and where no sheet is, nothing lives yet.
 *
 * So far there is one, Freksolm's of seed 1983, laid by hand on its land to find the rules by which the
 * director will lay the others. A place is east and north (m) of the village's middle; the ground there puts
 * each animal a little aside. An animal of a camp is a group of its own, so that one fight is with one, and
 * it comes back by itself.
 */
import { latLonToDirection, rng, Vec3d } from '@nickelm/wanderglobe/core';
import type { WorldSeed } from '@nickelm/wanderglobe/core';
import { offsetPoint } from '@nickelm/wanderglobe/edits';
import type { Triple } from '../../history/homes';
import type { SureId } from '../finds';
import { BEASTS, isBeast } from '../wolves';
import type { Temper } from '../wolves';
import type { Haunt, Haunts, HauntBy } from './haunts';
import type { Ground } from './hunting';
import { span } from './near';

/** East and north of the village (m). */
type Spot = readonly [east: number, north: number];

export interface SheetPlace {
  id: string;
  /** What it is called on the sheet. */
  title: string;
  /** Who lives there, in a word or two: what stands under its mark. */
  who: string;
  kind: Haunt['kind'];
  by: HauntBy;
  people?: string;
  /** How many groups of how many, over so wide a round place (m, its radius). */
  groups: number;
  each: number;
  over: number;
  at: Spot;
  /** The lowest and the highest level. */
  levels: readonly [number, number];
  temper?: Temper;
  range?: number;
  /** A fire burns in the middle. */
  fire?: boolean;
  /** The place it leads, by its id: its first fall counts for more (WP-3.38). */
  leads?: string;
  /** What the first of them to fall surely leaves, once to each hero (WP-3.39). */
  find?: SureId;
  /** One that roams goes round these in place of staying `at`. */
  round?: readonly Spot[];
}

export interface Sheet {
  seed: string;
  village: string;
  /** Degrees. */
  lat: number;
  lon: number;
  /** The level a hero begins at here. */
  begins: number;
  places: readonly SheetPlace[];
}

export const SHEET = {
  /** A village this near (m) to a sheet's middle is the sheet's. */
  near: 400,
  /** And its area reaches this far from there. */
  area: 2_500,
  /** One that was killed is back after this (s), an animal and a person, while the hero is this far off (m). */
  again: { animal: 240, person: 480 },
  unseen: 70,
  /** One has found a place this near its edge (m). */
  found: 30,
  /** How fast one that roams goes round (m/s): slower than it walks, for it grazes on the way. */
  pace: 0.6,
};

export const FREKSOLM: Sheet = {
  seed: '1983',
  village: 'Freksolm',
  lat: 51.3231,
  lon: 113.8415,
  begins: 1,
  places: [
    {
      id: 'rav',
      title: 'Foxes by the road',
      who: 'Foxes',
      kind: 'rav',
      by: 'pasture',
      groups: 10,
      each: 1,
      over: 120,
      at: [-280, 205],
      levels: [1, 1],
      range: 20,
    },
    {
      id: 'bjara',
      title: 'Bjäror behind the barns',
      who: 'Bjäror',
      kind: 'bjara',
      by: 'fields',
      groups: 5,
      each: 1,
      over: 75,
      at: [-150, -230],
      levels: [2, 3],
    },
    {
      id: 'hind',
      title: "The deer's clearing",
      who: 'Deer',
      kind: 'hind',
      by: 'pasture',
      groups: 2,
      each: 4,
      over: 45,
      at: [131, 658],
      levels: [2, 2],
      range: 30,
    },
    {
      id: 'hjort',
      title: 'The stag of the clearing',
      who: 'Stag',
      kind: 'kronhjort',
      by: 'pasture',
      groups: 1,
      each: 1,
      over: 20,
      at: [150, 690],
      levels: [3, 3],
      find: 'cloak',
      range: 35,
    },
    {
      id: 'uroxe',
      title: "The aurochs' pasture",
      who: 'Aurochs',
      kind: 'uroxe',
      by: 'pasture',
      groups: 5,
      each: 1,
      over: 120,
      at: [-1195, 109],
      levels: [3, 3],
      range: 25,
    },
    {
      id: 'varg',
      title: "The wolves' wood",
      who: 'Wolves',
      kind: 'varg',
      by: 'den',
      groups: 4,
      each: 2,
      over: 170,
      at: [-920, 728],
      levels: [4, 4],
      temper: 'night',
    },
    {
      id: 'hast',
      title: 'The bäckahäst at the bend',
      who: 'Bäckahäst',
      kind: 'backahast',
      by: 'pasture',
      groups: 1,
      each: 1,
      over: 10,
      at: [-380, -335],
      levels: [5, 5],
      find: 'arms',
      range: 15,
    },
    {
      id: 'lager',
      title: "The robbers' camp",
      who: 'Robbers',
      kind: 'rovare',
      by: 'camp',
      people: 'human',
      groups: 5,
      each: 1,
      over: 27,
      at: [1751, 397],
      levels: [5, 5],
      fire: true,
    },
    {
      id: 'hovding',
      title: 'Their leader by the fire',
      who: 'Leader',
      kind: 'rovare',
      by: 'camp',
      people: 'human',
      groups: 1,
      each: 1,
      over: 8,
      at: [1751, 397],
      levels: [6, 6],
      find: 'chest',
      leads: 'lager',
    },
    {
      id: 'rav-kant',
      title: "Foxes at the wood's edge",
      who: 'Foxes',
      kind: 'rav',
      by: 'pasture',
      groups: 5,
      each: 1,
      over: 55,
      at: [320, 570],
      levels: [1, 2],
      range: 20,
    },
    {
      id: 'rav-glanta',
      title: "The foxes' glade",
      who: 'Foxes',
      kind: 'rav',
      by: 'pasture',
      groups: 4,
      each: 1,
      over: 55,
      at: [-470, 760],
      levels: [2, 2],
      range: 20,
    },
    {
      id: 'hind-vag',
      title: 'Deer by the west road',
      who: 'Deer',
      kind: 'hind',
      by: 'pasture',
      groups: 2,
      each: 3,
      over: 50,
      at: [-730, 230],
      levels: [2, 3],
      range: 25,
    },
    {
      id: 'bjara-skog',
      title: 'Bjäror in the wood',
      who: 'Bjäror',
      kind: 'bjara',
      by: 'fields',
      groups: 4,
      each: 1,
      over: 70,
      at: [-560, -110],
      levels: [3, 3],
    },
    {
      id: 'varg-ung',
      title: "The young wolves' glade",
      who: 'Young wolves',
      kind: 'varg',
      by: 'den',
      groups: 4,
      each: 1,
      over: 60,
      at: [-810, 1020],
      levels: [3, 3],
      temper: 'night',
    },
    {
      id: 'hjort-glanta',
      title: "The stags' glade",
      who: 'Stags',
      kind: 'kronhjort',
      by: 'pasture',
      groups: 4,
      each: 1,
      over: 55,
      at: [408, 900],
      levels: [4, 4],
      range: 25,
    },
    {
      id: 'hjort-gammal',
      title: "The old stags' hollow",
      who: 'Old stags',
      kind: 'kronhjort',
      by: 'pasture',
      groups: 3,
      each: 1,
      over: 45,
      at: [148, 1200],
      levels: [5, 5],
      range: 25,
    },
    {
      id: 'uroxe-hed',
      title: 'The bulls on the moor',
      who: 'Bulls',
      kind: 'uroxe',
      by: 'pasture',
      groups: 4,
      each: 1,
      over: 110,
      at: [1500, 1230],
      levels: [4, 5],
      range: 25,
    },
    {
      id: 'utkik',
      title: "The robbers' lookout",
      who: 'Lookout',
      kind: 'rovare',
      by: 'camp',
      people: 'human',
      groups: 2,
      each: 1,
      over: 15,
      at: [1448, 626],
      levels: [5, 5],
    },
    {
      id: 'roams-hjort',
      title: 'A stag that roams the woods',
      who: 'Stag',
      kind: 'kronhjort',
      by: 'pasture',
      groups: 1,
      each: 1,
      over: 0,
      at: [-430, 760],
      levels: [3, 3],
      find: 'cloak',
      range: 14,
      round: [
        [-430, 760],
        [-60, 1180],
        [390, 1240],
        [620, 900],
        [180, 480],
      ],
    },
    {
      id: 'roams-rav',
      title: 'A fox on its round',
      who: 'Fox',
      kind: 'rav',
      by: 'pasture',
      groups: 1,
      each: 1,
      over: 0,
      at: [-90, 330],
      levels: [2, 2],
      range: 10,
      round: [
        [-90, 330],
        [260, 590],
        [60, 860],
        [-380, 560],
      ],
    },
    {
      id: 'roams-varg',
      title: 'Two wolves on the move',
      who: 'Wolves',
      kind: 'varg',
      by: 'den',
      groups: 1,
      each: 2,
      over: 0,
      at: [-1500, 820],
      levels: [4, 5],
      temper: 'night',
      range: 14,
      round: [
        [-1500, 820],
        [-1000, 1230],
        [-420, 1420],
        [-820, 960],
      ],
    },
  ],
};

const SHEETS: readonly Sheet[] = [FREKSOLM];

/** The sheet of a village, if it has one. */
export const sheetOf = (
  seed: WorldSeed,
  village: Readonly<{ x: number; y: number; z: number }>,
  radius: number,
): Sheet | null =>
  SHEETS.find(
    (s) =>
      s.seed === String(seed) &&
      span(...middleOf(s), village.x, village.y, village.z) * radius < SHEET.near,
  ) ?? null;

const middleOf = (s: Sheet): Triple => {
  const d = latLonToDirection((s.lat * Math.PI) / 180, (s.lon * Math.PI) / 180);
  return [d.x, d.y, d.z];
};

/** Who lives on a sheet, as `Wake` asks for it. */
export class SheetHaunts implements Pick<Haunts, 'near'> {
  readonly all: readonly Haunt[];
  /** Where its camps' fires are. */
  readonly fires: readonly Pick<Haunt, 'id' | 'dir'>[];
  /** Its grounds, for an interface. */
  readonly grounds: readonly Ground[];
  private readonly middle: Vec3d;

  constructor(
    readonly sheet: Sheet,
    private readonly radius: number,
  ) {
    this.middle = new Vec3d(...middleOf(sheet));
    const on = (spot: Spot): Triple => {
      const d = this.at(spot);
      return [d.x, d.y, d.z];
    };
    this.grounds = this.groundsOf();
    this.fires = sheet.places.filter((p) => p.fire).map((p) => ({ id: p.id, dir: on(p.at) }));
    this.all = sheet.places.flatMap((p) => {
      const rolls = rng(sheet.seed, 'nornir-sheet').fork(`${sheet.village} ${p.id}`);
      return Array.from({ length: p.groups }, (_, k): Haunt => {
        const r = rolls.fork(String(k));
        const [low, high] = p.levels;
        const points = p.round?.map(on);
        return {
          id: `s.${p.id}.${k}`,
          dir: points?.[0] ?? on(scattered(p, k, r.nextFloat(), r.nextFloat())),
          by: p.by,
          kind: p.kind,
          ...(p.people ? { people: p.people } : {}),
          count: p.each,
          level: low + r.int(high - low + 1),
          hard: false,
          ...(p.temper ? { temper: p.temper } : {}),
          ...(p.range ? { range: p.range } : {}),
          ...(points ? { beat: { points, pace: SHEET.pace } } : {}),
          again: p.people ? SHEET.again.person : SHEET.again.animal,
          unseen: SHEET.unseen,
        };
      });
    });
  }

  /** So far east and north (m) of the village's middle. */
  at([east, north]: Spot): Vec3d {
    return offsetPoint(this.middle, 0, north, east, this.radius);
  }

  /** The place of the sheet whose haunt this is, if it is one of them. */
  placeOf(haunt: string): SheetPlace | null {
    return this.sheet.places.find((p) => haunt.startsWith(`s.${p.id}.`)) ?? null;
  }

  /** The places one can find: those that stay, each ground once. */
  private get finds(): readonly SheetPlace[] {
    const { places } = this.sheet;
    return places.filter((p, i) => !p.round && !places.slice(0, i).some((q) => within(p, q)));
  }

  /** The same as an interface shows them, each with the levels of all who live on it. */
  private groundsOf(): readonly Ground[] {
    return this.finds.map((p) => {
      const on = this.sheet.places.filter((q) => q === p || (!q.round && within(q, p)));
      return {
        id: p.id,
        title: p.title,
        who: p.who,
        at: this.at(p.at),
        over: p.over,
        low: Math.min(...on.map((q) => q.levels[0])),
        high: Math.max(...on.map((q) => q.levels[1])),
        temper: temperOf(p),
      };
    });
  }

  /** The place one has come to, if any. */
  foundAt(spot: Readonly<Vec3d>): SheetPlace | null {
    const away = (p: SheetPlace) => this.at(p.at).distanceTo(spot) * this.radius;
    return this.finds.find((p) => away(p) < p.over + SHEET.found) ?? null;
  }

  /** Whether a place is in the sheet's area. */
  covers(spot: Readonly<Vec3d>): boolean {
    return this.middle.distanceTo(spot) * this.radius < SHEET.area;
  }

  /** Those whose place, or some of whose round, is within `reach` (m). */
  near(x: number, y: number, z: number, reach: number): Haunt[] {
    const far = (p: Triple): number => span(...p, x, y, z) * this.radius;
    return this.all.filter((h) =>
      h.beat ? Math.min(...h.beat.points.map(far)) <= reach + ROUND : far(h.dir) <= reach,
    );
  }
}

/** Whether a place's middle lies in another. */
function within({ at: p }: SheetPlace, { at: q, over }: SheetPlace): boolean {
  const [e, n] = [p[0] - q[0], p[1] - q[1]];
  return e * e + n * n < over * over;
}

/** Whom those of a place attack unasked; a bjära runs from everybody. */
const temperOf = ({ kind, temper }: SheetPlace): Temper =>
  temper ?? (isBeast(kind) ? BEASTS[kind].temper : kind === 'bjara' ? 'neutral' : 'hostile');

/** Between two points of a round nothing is farther than this from both (m). */
const ROUND = 400;

/** The k-th of a place's groups: evenly over its disk by the golden angle, a little aside. */
function scattered(p: SheetPlace, k: number, a: number, b: number): Spot {
  const r = p.over * Math.sqrt((k + 0.5) / p.groups);
  const [c, s] = GOLDEN[k % GOLDEN.length]!;
  const aside = Math.min(12, p.over / 5);
  return [p.at[0] + r * c + aside * (2 * a - 1), p.at[1] + r * s + aside * (2 * b - 1)];
}

/** Cosine and sine of the multiples of the golden angle. */
const GOLDEN: readonly Spot[] = [
  [1, 0],
  [-0.737, 0.675],
  [0.087, -0.996],
  [0.608, 0.794],
  [-0.985, -0.174],
  [0.844, -0.537],
  [-0.26, 0.966],
  [-0.461, -0.887],
  [0.939, 0.343],
  [-0.924, 0.382],
  [0.424, -0.906],
  [0.299, 0.954],
  [-0.865, -0.501],
  [0.977, -0.215],
  [-0.575, 0.818],
  [-0.129, -0.992],
];
