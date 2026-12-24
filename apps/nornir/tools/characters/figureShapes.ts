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
