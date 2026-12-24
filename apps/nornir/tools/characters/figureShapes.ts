/** The shots of `figure.preview.ts` that show someone in a shape (P-056, `shapes.ts`). */
import type { Doing, Shot } from './figure.preview';
import type { Cast } from './figureStage';

const NOON = [52, 215] as const;
const MAN: Cast = {
  people: 'human',
  frame: 'masculine',
  weight: 'leather',
  weapon: 'oneHanded',
  offHand: 'none',
  key: 'shape/man',
};
const TROLL: Cast = { people: 'troll', frame: 'masculine', weight: 'leather', key: 'shape/troll' };
const bear = (fur = 'brown', more: Partial<Cast> = {}): Cast => ({
  ...MAN,
  shape: { id: 'bear', fur },
  ...more,
});
/** A bärsärk of a people, itself or as the bear, as tall as said or as its seed draws it. */
const barsark = (people: string, shaped: boolean, height?: number, drawn = false): Cast => ({
  people,
  frame: 'masculine',
  key: `barsark/${people}`,
  foe: { kind: 'barsark', shaped },
  drawn,
  ...(height ? { look: { height } } : {}),
});
/** The five of them, from the smallest vätte to the largest troll, with where a pair stands (m). */
const FIVE = [
  ['vatte', 0.95, -6.6, 0.9],
  ['dvarg', undefined, -4.4, 1.1],
  ['human', undefined, -1.7, 1.3],
  ['alv', undefined, 1.35, 1.4],
  ['troll', 3.2, 5.5, 2.9],
] as const;
const armed = { drawn: true } as const;

/** What it goes through in a fight and after. */
const FIGHT: Doing[] = [
  { told: [{ type: 'attack', windup: 0.35, variant: 1 }], after: 0.22 },
  { told: [{ type: 'attack', windup: 0.35, variant: 1 }], after: 0.42 },
  { told: [{ type: 'attack', windup: 0.35, variant: 2 }], after: 0.4 },
  { told: [{ type: 'block', on: true }], after: 0.5 },
  { told: [{ type: 'hit', x: 0, z: 1, severity: 0.9 }], after: 0.12 },
  { told: [{ type: 'death' }], after: 2.5 },
];

export const SHAPE_SHOTS: Record<string, Shot> = {
  // Each people's bärsärk and, to its right, the same one as the bear.
  'bear.sizes': {
    host: 'world',
    cast: FIVE.flatMap(([p, h]) => [barsark(p, false, h), barsark(p, true, h)]),
    places: FIVE.flatMap(([, , x, apart]) => [
      [x - apart / 2, 0] as const,
      [x + apart / 2, 0] as const,
    ]),
    facing: 180,
    view: { eye: [0.4, 2.2, -23], at: [0.4, 1.5, 0], fov: 20, sun: NOON },
  },
  // The largest troll's beside a människa, 5 m from the eye and 30 m.
  'bear.huge': {
    host: 'world',
    cast: [MAN, barsark('troll', true, 3.2, true)],
    places: [
      [-1.5, 0],
      [0.7, 0],
    ],
    facing: 180,
    view: { eye: [0, 2, -5], at: [0, 1.7, 0], fov: 50, sun: NOON },
  },
  'bear.huge.far': {
    host: 'world',
    cast: [MAN, barsark('troll', true, 3.2, true)],
    places: [
      [-1.5, 0],
      [0.7, 0],
    ],
    facing: 180,
    view: { eye: [0, 2, -30], at: [0, 1.7, 0], fov: 20, sun: NOON },
  },
  'bear.small': {
    host: 'world',
    cast: [1, 2, 3].map(() => barsark('vatte', true, 0.95, true)).concat(MAN),
    doing: [
      { facing: 150, told: [{ type: 'attack', windup: 0.35, variant: 1 }], after: 0.22 },
      { facing: 150, told: [{ type: 'attack', windup: 0.35, variant: 1 }], after: 0.4 },
      { facing: 150, told: [{ type: 'attack', windup: 0.35, variant: 3 }], after: 0.4 },
      { facing: 180 },
    ],
    view: { eye: [0, 1.9, -5.5], at: [0, 0.8, 0], fov: 24, sun: NOON },
    step: 1.15,
  },
  // One in each hand at every size, ready.
  'bear.blades': {
    host: 'world',
    cast: FIVE.flatMap(([p, h]) => [barsark(p, false, h, true), barsark(p, true, h, true)]),
    places: FIVE.flatMap(([, , x, apart]) => [
      [x - apart / 2, 0] as const,
      [x + apart / 2, 0] as const,
    ]),
    facing: 165,
    view: { eye: [0.4, 2.2, -23], at: [0.4, 1.5, 0], fov: 20, sun: NOON },
  },
  bear: {
    host: 'world',
    cast: [MAN, bear(), bear(), bear(), bear(), TROLL],
    doing: [180, 180, 135, 90, 20, 180].map((facing) => ({ facing })),
    view: { eye: [0, 1.9, -13], at: [0.35, 1.25, 0], fov: 23, sun: NOON },
    step: 1.7,
  },
  'bear.head': {
    host: 'world',
    cast: [bear(), bear(), bear()],
    doing: [180, 140, 90].map((facing) => ({ facing })),
    view: { eye: [0, 2.2, -4.6], at: [0, 1.95, 0], fov: 24, sun: NOON },
    step: 1.12,
  },
  'bear.paws': {
    host: 'world',
    cast: [
      bear('brown', { ...armed, offHand: 'oneHanded' }),
      bear('brown', { ...armed, weapon: 'twoHanded' }),
      bear('brown', { ...armed, offHand: 'shield' }),
    ],
    doing: [150, 165, 190].map((facing) => ({ facing })),
    view: { eye: [0, 1.6, -6], at: [0, 1.1, 0], fov: 26, sun: NOON },
    step: 1.7,
  },
  'bear.furs': {
    host: 'world',
    cast: ['brown', 'black', 'gray', 'pale'].map((fur) => bear(fur)),
    doing: [165, 175, 185, 195].map((facing) => ({ facing })),
    view: { eye: [0, 1.9, -11], at: [0, 1.2, 0], fov: 18, sun: NOON },
    step: 1.7,
  },
  'bear.far': {
    host: 'world',
    cast: [MAN, bear(), bear('black'), bear('gray'), bear('pale'), TROLL],
    view: { eye: [0, 1.8, -30], at: [0, 1.4, 0], fov: 20, sun: NOON },
    step: 2.2,
  },
  'bear.acts': {
    host: 'world',
    cast: [bear(), bear('brown', armed), bear(), bear(), bear('brown', armed)],
    doing: [
      { facing: 150, speed: 1.5 },
      { facing: 150 },
      { facing: 130, speed: 6 },
      { facing: 130, speed: 9 },
      { facing: 160, told: [{ type: 'frenzy', phase: 'roar' }], after: 0.9 },
    ],
    view: { eye: [0, 1.9, -13], at: [0, 1.25, 0], fov: 25, sun: NOON },
    step: 2,
  },
  'bear.fight': {
    host: 'world',
    cast: FIGHT.map(() => bear('brown', armed)),
    doing: FIGHT.map((d) => ({ facing: 150, ...d })),
    view: { eye: [0, 2.1, -14], at: [0, 1.15, 0], fov: 27, sun: NOON },
    step: 2.1,
  },
  'bear.levels': {
    host: 'world',
    cast: [bear(), bear(), bear()],
    doing: [2, 20, 60].map((away) => ({ facing: 155, away })),
    view: { eye: [0, 1.9, -9], at: [0, 1.2, 0], fov: 18, sun: NOON },
    step: 1.8,
  },
};
