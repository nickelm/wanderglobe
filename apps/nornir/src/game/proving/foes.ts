/**
 * Where the first foes stand on the proving ground (WP-2.161): a spot for each kind on its open
 * ground, in the patch's local meters (x east, y north), clear of the pieces of `layout.json`, the
 * dozen that the package's budget is measured on, the rövare and the bärsärkar of the other
 * peoples, and the ulvhednar, the galtbärsärkar and the huskarlar of all five. Suggestions for the
 * page: no mesh marks a camp or a ruin yet.
 */
import type { FoeKindId } from '../foes';

/** A group of foes at a place of the patch. */
export interface ProvingFoeSpot {
  kind: FoeKindId;
  /** The people of their bodies where it is not the kind's usual one. */
  people?: string;
  /** How many of the kind. */
  count: number;
  /** For a jättevarg: the vargar of its pack beside it. */
  pack?: number;
  x: number;
  y: number;
  /** The radius (m) round the spot that is the group's ruin (the draug's). */
  ruin?: number;
  /** What the spot stands for. */
  label: string;
}

/** The spots by name: the wolves' den is the layout's own (`den`, at 30, 60). */
export const PROVING_FOE_SPOTS = {
  /** A camp in the north, where the rövare sit. */
  camp: { x: -20, y: 75 },
  /** The camp's edge, 16 m off: the troll keeps to itself. */
  campEdge: { x: -34, y: 84 },
  /** A stretch of road in the west, the bärsärkar's. */
  road: { x: -78, y: 5 },
  /** A ruin in the east, the draugar's, 12 m round. */
  ruin: { x: 75, y: 20, radius: 12 },
  /** The other roads, a bärsärk of another people on each: in the north, the east, the south and west. */
  northRoad: { x: 8, y: 86 },
  eastRoad: { x: 78, y: -20 },
  southRoad: { x: 10, y: -84 },
  westRoad: { x: -78, y: -25 },
  /** A field in the southwest, the bjära's. */
  field: { x: -75, y: -60 },
  /** A quarry's edge in the northeast, where dvärgar rob. */
  quarry: { x: 75, y: 78 },
  /** A grove in the southeast, where frostalver rob. */
  grove: { x: 78, y: -62 },
  /** A lane in the south, the kobolds'. */
  lane: { x: -36, y: -80 },
  /** A stand of hazels south of the start, where firbolgs rob. */
  hazels: { x: 0, y: -48 },
  /** The ulvhednar's, away from every road: birches in the northwest, a moor in the south, … */
  birches: { x: -84, y: 62 },
  moor: { x: 48, y: -84 },
  clearing: { x: -36, y: -36 },
  hollow: { x: 4, y: 40 },
  ridge: { x: 86, y: 49 },
  /** The galtbärsärkar's, with open ground round each to charge over: a mire by the pool, … */
  mire: { x: 37, y: -41 },
  scree: { x: 45, y: 89 },
  oakwood: { x: -67, y: 89 },
  thicket: { x: -41, y: 1 },
  wallow: { x: -89, y: -89 },
  /** The huskarlar's, in the open: a heath by the stairs, … */
  heath: { x: 34, y: 11 },
  glade: { x: 56, y: 44 },
  meadow: { x: -48, y: 48 },
  brake: { x: -24, y: 27 },
  fell: { x: -89, y: 33 },
  /** The layout's varg den, the jättevarg's pack's. */
  den: { x: 30, y: 60 },
} as const;

const S = PROVING_FOE_SPOTS;

/**
 * The mixed dozen (WP-2.161's _done when_): a jättevarg over three vargar, two bärsärkar, two
 * draugar, two människor and a troll who rob, and a bjära.
 */
export const PROVING_DOZEN: readonly ProvingFoeSpot[] = [
  { kind: 'jattevarg', count: 1, pack: 3, ...S.den, label: 'den' },
  { kind: 'barsark', people: 'human', count: 2, ...S.road, label: 'road' },
  { kind: 'draug', count: 2, x: S.ruin.x, y: S.ruin.y, ruin: S.ruin.radius, label: 'ruin' },
  { kind: 'rovare', count: 2, ...S.camp, label: 'camp' },
  { kind: 'rovare', people: 'troll', count: 1, ...S.campEdge, label: 'camp' },
  { kind: 'bjara', count: 1, ...S.field, label: 'field' },
];

/** The rövare of the peoples that the dozen leaves out, each at a spot of its own. */
export const PROVING_ROVARE: readonly ProvingFoeSpot[] = [
  { kind: 'rovare', people: 'dvarg', count: 2, ...S.quarry, label: 'quarry' },
  { kind: 'rovare', people: 'alv', count: 2, ...S.grove, label: 'grove' },
  { kind: 'rovare', people: 'vatte', count: 2, ...S.lane, label: 'lane' },
  { kind: 'rovare', people: 'firbolg', count: 1, ...S.hazels, label: 'hazels' },
];

/** The bärsärkar of the peoples that the dozen leaves out: whoever asks for just one gets the road. */
export const PROVING_BARSARK: readonly ProvingFoeSpot[] = [
  { kind: 'barsark', people: 'dvarg', count: 1, ...S.northRoad, label: 'north road' },
  { kind: 'barsark', people: 'alv', count: 1, ...S.southRoad, label: 'south road' },
  { kind: 'barsark', people: 'vatte', count: 2, ...S.westRoad, label: 'west road' },
  { kind: 'barsark', people: 'troll', count: 1, ...S.eastRoad, label: 'east road' },
];

/** The ulvhednar, who are not in the dozen: whoever asks for just one gets the birches. */
export const PROVING_ULVHEDIN: readonly ProvingFoeSpot[] = [
  { kind: 'ulvhedin', people: 'human', count: 1, ...S.birches, label: 'birches' },
  { kind: 'ulvhedin', people: 'dvarg', count: 1, ...S.moor, label: 'moor' },
  { kind: 'ulvhedin', people: 'alv', count: 1, ...S.clearing, label: 'clearing' },
  { kind: 'ulvhedin', people: 'vatte', count: 2, ...S.hollow, label: 'hollow' },
  { kind: 'ulvhedin', people: 'troll', count: 1, ...S.ridge, label: 'ridge' },
];

/** The galtbärsärkar, who are not in the dozen either: whoever asks for just one gets the mire. */
export const PROVING_GALTBARSARK: readonly ProvingFoeSpot[] = [
  { kind: 'galtbarsark', people: 'human', count: 1, ...S.mire, label: 'mire' },
  { kind: 'galtbarsark', people: 'dvarg', count: 1, ...S.scree, label: 'scree' },
  { kind: 'galtbarsark', people: 'alv', count: 1, ...S.oakwood, label: 'oakwood' },
  { kind: 'galtbarsark', people: 'vatte', count: 2, ...S.thicket, label: 'thicket' },
  { kind: 'galtbarsark', people: 'troll', count: 1, ...S.wallow, label: 'wallow' },
];

/** The huskarlar, who are not in the dozen either: whoever asks for just one gets the heath. */
export const PROVING_HUSKARL: readonly ProvingFoeSpot[] = [
  { kind: 'huskarl', people: 'human', count: 1, ...S.heath, label: 'heath' },
  { kind: 'huskarl', people: 'dvarg', count: 1, ...S.glade, label: 'glade' },
  { kind: 'huskarl', people: 'alv', count: 1, ...S.meadow, label: 'meadow' },
  { kind: 'huskarl', people: 'vatte', count: 2, ...S.brake, label: 'brake' },
  { kind: 'huskarl', people: 'troll', count: 1, ...S.fell, label: 'fell' },
];

/** How many fighters a list of spots puts on the ground. */
export function provingFoeCount(spots: readonly ProvingFoeSpot[] = PROVING_DOZEN): number {
  return spots.reduce((n, s) => n + s.count + (s.pack ?? 0), 0);
}
