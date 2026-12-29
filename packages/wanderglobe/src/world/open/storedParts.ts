/**
 * What the browser's cache keeps beside a world's own record (WP-2.175), so that a stored world opens
 * without making it again:
 *
 * - its **ground**: the drawn ground and the water plan (`water/packedWater.ts`, some 54 MB), which
 *   take the exact kernels' compilation, the bare ground of the whole world and ten seconds of
 *   planning to make;
 * - its **roads round the big forms** (`?bigForms=1`): the forms themselves and the roads, seams and
 *   terraces laid on the ground with them. The world's own record holds the usual ones, and neither
 *   ever stands in for the other.
 *
 * Every key begins with the world's, by which a deleted world's parts go, and then names all that
 * would make another record: a part under any other key is not looked at.
 */
import { SHORES_VERSION } from '../settlements/storedShore';
import type { PackedShores } from '../settlements/storedShore';
import { hashString64 } from '../../core/rng';
import { Vec3d } from '../../core/vec3d';
import type { TerraceFlight } from '../edits/terrace';
import { TERRACE } from '../edits/terrace';
import { TERRACE_PLAN, TERRACES_VERSION } from '../farmland/terraces';
import { BIG_FORMS_VERSION, BigForms, MESA_COUNTRY } from '../forms/bigForms';
import type { BigForm, FormCountry } from '../forms/bigForms';
import { FORM_SHAPE } from '../forms/formShape';
import type { ExactMode } from '../gpu/exact/exactLib';
import type { Alignments } from '../networks/alignments';
import type { StoredSeams } from '../networks/seamBake';
import { DRAWN_GROUND } from '../water/drawnGround';
import { PACKED_WATER_VERSION } from '../water/packedWater';
import type { PackedGround } from '../water/packedWater';

/** A world's drawn ground and water plan. */
export interface StoredGround {
  key: string;
  /** The world's key. */
  world: string;
  savedAt: number;
  /** The mode of the exact kernels that made the ground. */
  kernels: ExactMode;
  packed: PackedGround;
}

/** The terraces planned beside a record of roads. */
export interface StoredTerraces {
  /** `terracesVersion`. */
  version: string;
  /** The version of the roads they keep out of, as `StoredSeams` has it. */
  alignment: number;
  flights: TerraceFlight[];
}

/** The forms of a world as plain data. */
export interface StoredForms {
  countries: FormCountry[];
  forms: BigForm[];
}

/** The roads, seams and terraces of a world with its big forms. */
export interface StoredRoads {
  key: string;
  /** The world's key. */
  world: string;
  savedAt: number;
  forms: StoredForms;
  alignments: Alignments;
  seams?: StoredSeams;
  terraces?: StoredTerraces;
}

/** Tuning values as a word of a key: no one has to remember to count a version up for them. */
const mark = (...tuning: object[]): string =>
  hashString64(JSON.stringify(tuning)).toString(16).padStart(16, '0').slice(0, 8);

/** The key of a world's ground; `water` is its rivers' version (`waterVersion`). */
export const groundKey = (world: string, water: number): string =>
  `${world}/${[PACKED_WATER_VERSION, DRAWN_GROUND.version, water].join('.')}`;

/** The key of a world's roads round its big forms, which are placed by its rivers. */
export const formRoadsKey = (world: string, water: number): string =>
  `${world}/forms-${BIG_FORMS_VERSION}-${mark(MESA_COUNTRY, FORM_SHAPE)}-${water}`;

/** What stored terraces were planned with. */
export const terracesVersion = (): string => {
  const { enabled: _, ...plan } = TERRACE_PLAN;
  return `${TERRACES_VERSION}-${mark(plan, TERRACE)}`;
};

/** A direction as the cache gives it back, without its class. */
const directed = (v: Readonly<Vec3d>): Vec3d => new Vec3d(v.x, v.y, v.z);

export const storedForms = ({ countries, forms }: BigForms): StoredForms => ({
  countries: [...countries],
  forms: [...forms],
});

export const formsOf = ({ countries, forms }: StoredForms): BigForms =>
  new BigForms(
    countries.map((c) => ({ ...c, at: directed(c.at) })),
    forms.map((f) => ({ ...f, at: directed(f.at) })),
  );

/** The flights of stored terraces; null where they were planned otherwise or beside other roads. */
export function flightsOf(
  t: StoredTerraces | undefined,
  alignment: number,
): TerraceFlight[] | null {
  if (!t || t.version !== terracesVersion() || t.alignment !== alignment) return null;
  return t.flights.map((f) => ({ ...f, center: directed(f.center) }));
}

/** The shores a world's settlements are planned by (`settlements/storedShore.ts`). */
export interface StoredShores {
  key: string;
  world: string;
  shores: PackedShores;
}

export const shoresKey = (world: string): string => `${world}/shores-${SHORES_VERSION}`;

/** Bump whenever a check of a world changes (`networks/worldChecks.ts`). */
const CHECKS_VERSION = 1;

/** What the checks said of a world's roads and edits; they are the same at every visit. */
export interface StoredChecks {
  key: string;
  world: string;
  title: string;
  text: string;
}

export const checksKey = (roads: string): string => `${roads}/checks-${CHECKS_VERSION}`;
