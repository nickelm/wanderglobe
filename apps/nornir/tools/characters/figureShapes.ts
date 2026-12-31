/** The shots of `figure.preview.ts` that show someone in a shape (P-056, `shapes.ts`). */
import { SHAPES } from '../../src/game/character/shapes';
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
/** The five of them, from the smallest kobold to the largest troll, with where a pair stands (m). */
const FIVE = [
  ['vatte', 0.95, -6.6, 0.9],
  ['dvarg', undefined, -4.4, 1.1],
  ['human', undefined, -1.7, 1.3],
  ['alv', undefined, 1.35, 1.4],
  ['troll', 3.2, 5.5, 2.9],
] as const;
const armed = { drawn: true } as const;
/** The plain one of each shape. */
const EACH: Cast[] = SHAPES.map((s) => ({ ...MAN, shape: { id: s.id } }));

/** What it goes through in a fight and after. */
const FIGHT: Doing[] = [
  { told: [{ type: 'attack', windup: 0.35, variant: 1 }], after: 0.22 },
  { told: [{ type: 'attack', windup: 0.35, variant: 1 }], after: 0.42 },
  { told: [{ type: 'attack', windup: 0.35, variant: 2 }], after: 0.4 },
  { told: [{ type: 'block', on: true }], after: 0.5 },
  { told: [{ type: 'hit', x: 0, z: 1, severity: 0.9 }], after: 0.12 },
  { told: [{ type: 'death' }], after: 2.5 },
];

const WILD: Doing[] = [
  {},
  { speed: 6, facing: 110 },
  ...([1, 2, 3] as const).map((variant): Doing => ({
    told: [{ type: 'attack', windup: 0.35, variant }],
    after: 0.35,
  })),
  ...[0.5, 1.1, 1.4].map((after): Doing => ({
    told: [{ type: 'frenzy', phase: 'roar' }],
    after,
    facing: 135,
  })),
];

const SHAPES_OF: readonly Record<string, Shot>[] = SHAPES.map(({ id, furs }) => {
  const beast = (fur = furs[0].id, more: Partial<Cast> = {}): Cast => ({
    ...MAN,
    shape: { id, fur },
    ...more,
  });
  /** A bärsärk of a people, itself or as the beast, as tall as said or as its seed draws it. */
  const barsark = (people: string, shaped: boolean, height?: number, drawn = false): Cast => ({
    people,
    frame: 'masculine',
    key: `barsark/${people}`,
    foe: { kind: 'barsark', shaped },
    shape: { id },
    drawn,
    ...(height ? { look: { height } } : {}),
  });
  const shots: Record<string, Shot> = {
    // Each people's bärsärk and, to its right, the same one as the beast.
    sizes: {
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
    huge: {
      host: 'world',
      cast: [MAN, barsark('troll', true, 3.2, true)],
      places: [
        [-1.5, 0],
        [0.7, 0],
      ],
      facing: 180,
      view: { eye: [0, 2, -5], at: [0, 1.7, 0], fov: 50, sun: NOON },
    },
    'huge.far': {
      host: 'world',
      cast: [MAN, barsark('troll', true, 3.2, true)],
      places: [
        [-1.5, 0],
        [0.7, 0],
      ],
      facing: 180,
      view: { eye: [0, 2, -30], at: [0, 1.7, 0], fov: 20, sun: NOON },
    },
    small: {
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
    blades: {
      host: 'world',
      cast: FIVE.flatMap(([p, h]) => [barsark(p, false, h, true), barsark(p, true, h, true)]),
      places: FIVE.flatMap(([, , x, apart]) => [
        [x - apart / 2, 0] as const,
        [x + apart / 2, 0] as const,
      ]),
      facing: 165,
      view: { eye: [0.4, 2.2, -23], at: [0.4, 1.5, 0], fov: 20, sun: NOON },
    },
    '': {
      host: 'world',
      cast: [MAN, beast(), beast(), beast(), beast(), TROLL],
      doing: [180, 180, 135, 90, 20, 180].map((facing) => ({ facing })),
      view: { eye: [0, 1.9, -13], at: [0.35, 1.25, 0], fov: 23, sun: NOON },
      step: 1.7,
    },
    head: {
      host: 'world',
      cast: [beast(), beast(), beast()],
      doing: [180, 140, 90].map((facing) => ({ facing })),
      view: { eye: [0, 2.2, -4.6], at: [0, 1.95, 0], fov: 24, sun: NOON },
      step: 1.12,
    },
    paws: {
      host: 'world',
      cast: [
        beast(undefined, { ...armed, offHand: 'oneHanded' }),
        beast(undefined, { ...armed, weapon: 'twoHanded' }),
        beast(undefined, { ...armed, offHand: 'shield' }),
      ],
      doing: [150, 165, 190].map((facing) => ({ facing })),
      view: { eye: [0, 1.6, -6], at: [0, 1.1, 0], fov: 26, sun: NOON },
      step: 1.7,
    },
    furs: {
      host: 'world',
      cast: furs.map((f) => beast(f.id)),
      doing: [165, 175, 185, 195].map((facing) => ({ facing })),
      view: { eye: [0, 1.9, -11], at: [0, 1.2, 0], fov: 18, sun: NOON },
      step: 1.7,
    },
    far: {
      host: 'world',
      cast: [MAN, beast(), ...furs.slice(1).map((f) => beast(f.id)), TROLL],
      view: { eye: [0, 1.8, -30], at: [0, 1.4, 0], fov: 20, sun: NOON },
      step: 2.2,
    },
    acts: {
      host: 'world',
      cast: [beast(), beast(undefined, armed), beast(), beast(), beast(undefined, armed)],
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
    fight: {
      host: 'world',
      cast: FIGHT.map(() => beast(undefined, armed)),
      doing: FIGHT.map((d) => ({ facing: 150, ...d })),
      view: { eye: [0, 2.1, -14], at: [0, 1.15, 0], fov: 27, sun: NOON },
      step: 2.1,
    },
    levels: {
      host: 'world',
      cast: [beast(), beast(), beast()],
      doing: [2, 20, 60].map((away) => ({ facing: 155, away })),
      view: { eye: [0, 1.9, -9], at: [0, 1.2, 0], fov: 18, sun: NOON },
      step: 1.8,
    },
  };
  // How the paws hold a long haft, a staff, a bow and a shield, at the ready.
  for (const [people, height, x, y] of [
    ['vatte', 0.95, 0.53, -0.4],
    ['human', 1.8, 1, 0.55],
    ['troll', 3.2, 1.75, 1.55],
  ] as const) {
    const holds = (more: Partial<Cast>): Cast =>
      beast(undefined, { ...armed, people, look: { height }, ...more });
    shots[`grips.${people}`] = {
      host: 'world',
      cast: [
        holds({ weapon: 'twoHanded' }),
        holds({ weapon: 'staff' }),
        holds({ weapon: 'bow' }),
        holds({ offHand: 'shield' }),
      ],
      doing: [165, 165, 200, 190].map((facing) => ({ facing })),
      view: { eye: [0, 1.4 * x, -7 * x], at: [0, y, 0], fov: 21, sun: NOON },
      step: 1.45 * x,
    };
  }
  // From its four sides a few steps off, at the size of those who take it.
  for (const [people, height, x] of [
    ['vatte', 0.95, 0.53],
    ['human', 1.8, 1],
    ['troll', 3.2, 1.75],
  ] as const)
    shots[`near.${people}`] = {
      host: 'world',
      cast: [1, 2, 3, 4].map(() => beast(undefined, { people, look: { height } })),
      doing: [190, 140, 85, 355].map((facing) => ({ facing })),
      // The observer keeps 2 m over the ground.
      view: {
        eye: [0, Math.max(2, 1.5 * x), -5 * x],
        at: [0, 0.82 * height * 0.6, 0],
        fov: 30,
        sun: NOON,
      },
      step: 1.25 * x,
    };
  // Each coat from before, from the side and from behind, 30 m off.
  shots['furs.far'] = {
    host: 'world',
    cast: [1, 2, 3].flatMap(() => furs.map((f) => beast(f.id))),
    doing: [180, 90, 0].flatMap((facing) => furs.map(() => ({ facing }))),
    view: { eye: [0, 1.8, -30], at: [0, 1.4, 0], fov: 20, sun: NOON },
    step: 1.45,
  };
  // With a weapon in each hand: at ease, running, its three blows as they land, and the roar.
  for (const [people, height, x] of [
    ['vatte', 0.95, 0.72],
    ['human', 1.8, 1],
    ['troll', 3.2, 1.75],
  ] as const)
    shots[`wild.${people}`] = {
      host: 'world',
      cast: WILD.map(() => barsark(people, true, height, true)),
      doing: WILD.map((d) => ({ facing: 150, ...d })),
      view: {
        eye: [0, 1.3 * x, -13 * x],
        at: [0, 1.05 * x, 0],
        fov: 26,
        sun: NOON,
      },
      step: 1.45 * x,
    };
  return Object.fromEntries(Object.entries(shots).map(([n, s]) => [n ? `${id}.${n}` : id, s]));
});

/** Every shape's shots, `bear.head`, and those of the shapes beside each other, `shapes.far`. */
export const SHAPE_SHOTS: Record<string, Shot> = {
  ...Object.assign({}, ...SHAPES_OF),
  // Someone and what he may become, from the four sides.
  shapes: {
    host: 'world',
    cast: [0, 1, 2, 3].flatMap(() => [MAN, ...EACH]),
    doing: [180, 90, 0, 135].flatMap((facing) => [MAN, ...EACH].map(() => ({ facing }))),
    view: { eye: [0, 1.9, -23], at: [0, 1.15, 0], fov: 22, sun: NOON },
    step: 1.22,
  },
  // By their outlines alone.
  'shapes.far': {
    host: 'world',
    cast: [180, 90, 0].flatMap(() => EACH),
    doing: [180, 90, 0].flatMap((facing) => EACH.map(() => ({ facing }))),
    view: { eye: [0, 1.8, -30], at: [0, 1.4, 0], fov: 20, sun: NOON },
    step: 1.8,
  },
};
