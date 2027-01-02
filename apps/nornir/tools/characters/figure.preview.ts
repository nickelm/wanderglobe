/**
 * The characters as the game draws them (P-051), on Dawn: a cast of every people in the engine's
 * world view and in a plain scene, near and at the distances of the coarser meshes. Writes PNGs
 * to `tools/out/figures/`.
 *
 * Env: VIEWS=noon,peoples,low,shade,back,face,close,far,bare,troll,walk,effects,run,runBack,plain
 * and axes.ready, axes.readyRear, axes.front, axes.side and axes.rear for two axes on every people,
 * and armed.ready, armed.strike and armed.back (.1 and .2) for how large what is held is drawn,
 * and ghosts.night and ghosts.noon, and skins or faces at .noon, .dusk or .night for some of them (all by default); heads,
 * heads.back, heads.far and eyes are the ones to look at after a change to the textures of hair,
 * brows and eyes; bear, bear.head, bear.furs, bear.far, bear.acts, bear.fight and bear.levels a
 * shape's, bear.sizes, bear.huge, bear.huge.far, bear.small, bear.blades and bear.wild.troll at the
 * sizes of those who take it, wolf, boar and stag the same, and shapes and shapes.far all of them
 * (`figureShapes.ts`); W and H the size; SIZE=touch the textures of a touch screen, SURFACE=512 the
 * surfaces at that size; DRAFT=1 the shapes that `beasts.preview.ts` made last instead of the
 * committed ones; OUT another folder.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { CharacterFigure } from '../../src/app/character/figure';
import { defaultAppearance } from '../../src/game/character/appearance';
import { FACE_SHAPES } from '../../src/game/character/face';
import type { BodyFrame } from '../../src/game/character/peoples';
import { PEOPLES } from '../../src/game/character/peoples';
import type { DriveEvent, GroundProbe } from '../../src/game/animation';
import { cast, openAssets, openStage, plainHost, worldHost } from './figureStage';
import type { Cast, Host, View } from './figureStage';
import { SHAPE_SHOTS } from './figureShapes';

const env = process.env;
const OUT = env.OUT ?? join(import.meta.dirname, '../out/figures');
const W = Number(env.W ?? 1600);
const H = Number(env.H ?? 800);

const NOON = [52, 215] as const;
const LOW = [7, 250] as const;

/** Heads of firbolgs at one height, in these styles and beards. */
const firbolgs = (
  list: readonly (readonly [BodyFrame, string, string])[],
  more: (i: number) => Partial<Cast> = () => ({ bare: true }),
): Cast[] =>
  list.map(([frame, style, facialHair], i) => ({
    people: 'firbolg',
    frame,
    key: `firbolg/${i}`,
    ...more(i),
    look: {
      ...defaultAppearance(PEOPLES.find((p) => p.id === 'firbolg')!),
      body: { frame },
      height: 2.4,
      skin: { index: [9, 7, 5, 10][i], light: 0, warm: 0 },
      hair: { style, color: ['#8f3f1f', '#8f3f1f', '#3f6b46', '#6a4a86'][i] },
      facialHair,
      eyes: '#2f8a4a',
    },
  }));
const FIRBOLG_HEADS = firbolgs([
  ['feminine', 'buns', 'none'],
  ['masculine', 'buzzed', 'none'],
  ['feminine', 'long', 'none'],
  ['masculine', 'long', 'beard'],
]);
const FIRBOLG_PLAIN = firbolgs([
  ['feminine', 'none', 'none'],
  ['masculine', 'none', 'greatbeard'],
  ['feminine', 'parted', 'none'],
  ['masculine', 'parted', 'none'],
]);
const FIRBOLG_HATS = firbolgs(
  [
    ['feminine', 'long', 'none'],
    ['masculine', 'buzzed', 'beard'],
    ['feminine', 'buns', 'none'],
    ['masculine', 'long', 'none'],
  ],
  (i) => ({ weight: (['plate', 'mail', 'leather', 'cloth'] as const)[i] }),
);
const TOWN: Cast[] = [
  { people: 'dvarg', frame: 'masculine', weight: 'plate', weapon: 'oneHanded', drawn: true },
  { people: 'human', frame: 'feminine', weight: 'leather', weapon: 'bow', drawn: true },
  { people: 'alv', frame: 'masculine', weight: 'cloth', weapon: 'staff', drawn: true },
  { people: 'vatte', frame: 'feminine', weight: 'mail', weapon: 'oneHanded' },
  { people: 'troll', frame: 'masculine', weight: 'leather', weapon: 'twoHanded', drawn: true },
  { people: 'alv', frame: 'feminine', weight: 'plate', weapon: 'twoHanded' },
  { people: 'dvarg', frame: 'feminine', weight: 'cloth', weapon: 'staff' },
  { people: 'human', frame: 'masculine', weight: 'mail', weapon: 'twoHanded', drawn: true },
  { people: 'vatte', frame: 'masculine', weight: 'leather', weapon: 'oneHanded', drawn: true },
];
const BARE: Cast[] = ['dvarg', 'human', 'vatte', 'alv', 'troll'].flatMap((people) =>
  (['feminine', 'masculine'] as const).map((frame) => ({ people, frame, bare: true })),
);

/** A row of figures 1.35 m apart, facing the eye in the south. */
const row = (n: number, i: number, step = 1.35) => (i - (n - 1) / 2) * step;

/** The same three walking: each a little further in its stride than the one before. */
const WALK: Cast[] = ['dvarg', 'dvarg', 'dvarg', 'troll', 'troll', 'troll', 'alv', 'alv'].map(
  (people): Cast => ({ people, frame: 'masculine', weight: 'leather', key: `walk/${people}` }),
);

/** Heads of one build: six across the skin palette, or one in each face shape. */
const HEADS = (n: number, tone: (i: number) => number, key: string): Cast[] =>
  Array.from({ length: n }, (_, i): Cast => {
    const frame = i % 2 ? 'feminine' : 'masculine';
    const people = PEOPLES[0];
    return {
      people: 'human',
      frame,
      weight: 'cloth',
      key: `${key}/${i}`,
      look: {
        ...defaultAppearance(people),
        body: { frame },
        height: 1.72,
        skin: { index: tone(i), light: 0, warm: 0 },
        face: FACE_SHAPES[(key === 'faces' ? i : i * 2 + 1) % FACE_SHAPES.length].id,
        hair: { style: ['parted', 'buns', 'buzzed', 'long'][i % 4], color: people.hairColors[i] },
        eyes: people.eyeColors[i],
      },
    };
  });
const headShots = (sky: string, sun: readonly [number, number]): Record<string, Shot> =>
  Object.fromEntries(
    [
      ['skins', HEADS(6, (i) => [0, 2, 4, 6, 8, 11][i], 'skins')],
      ['faces', HEADS(9, () => 8, 'faces')],
    ].map(([name, cast]) => [
      `${name as string}.${sky}`,
      {
        host: 'world',
        cast: (cast as Cast[]).map((c) => ({ ...c, bare: true })),
        // The observer keeps 2 m over the ground: from there, and from far, it looks level enough.
        view: { eye: [0, 2, -9], at: [0, 1.54, 0], fov: 3.1, sun },
        step: 0.29,
        facing: 180,
      } satisfies Shot,
    ]),
  );

/**
 * Heads for a close look at what is painted on hair, brows and eyes: two styles of each of the
 * packs' hair sheets and a beard, in light colors, which show the paint.
 */
const PAINTED: Cast[] = (
  [
    ['masculine', 'parted', 'beard', '#c79a5b', '#4a7391'],
    ['feminine', 'long', 'none', '#a8703a', '#5f6b3a'],
    ['masculine', 'buzzed', 'none', '#8f3f1f', '#7c5b2b'],
    ['feminine', 'buns', 'none', '#e0c48a', '#6f7f8a'],
  ] as const
).map(([frame, style, facialHair, color, eyes], i): Cast => ({
  people: 'human',
  frame,
  bare: true,
  key: `painted/${i}`,
  look: {
    ...defaultAppearance(PEOPLES[0]),
    body: { frame },
    height: 1.72,
    skin: { index: 3, light: 0, warm: 0 },
    hair: { style, color },
    facialHair,
    eyes,
  },
}));
/** The observer keeps 2 m over the ground and its lens is 5° at the narrowest: draw them large (W, H). */
const painted = (distance: number, facing: number): Shot => ({
  host: 'world',
  cast: PAINTED,
  view: { eye: [0, 2, -distance], at: [0, 1.58, 0], fov: 5, sun: NOON },
  step: 0.36,
  facing,
});
const PAINTED_SHOTS: Record<string, Shot> = {
  heads: painted(9, 180),
  'heads.back': painted(9, 325),
  // The coarsest meshes.
  'heads.far': painted(30, 325),
  // Under the proving ground's lights, where the eye may come as close as it likes.
  eyes: {
    host: 'plain',
    cast: PAINTED.slice(0, 2),
    view: { eye: [0, 1.62, -2], at: [0, 1.6, 0], fov: 8, sun: NOON },
    step: 0.36,
    facing: 180,
  },
};

/** The plain members of the peoples, both bodies, as a player first meets them. */
const PLAIN: Cast[] = (
  [
    ['vatte', 'feminine', 'forest', 'staff', 'ochre', 9],
    ['dvarg', 'masculine', 'watch', 'axe', 'madder', 7],
    ['human', 'feminine', 'road', 'bow', 'moss', 3],
    ['troll', 'masculine', 'vest', 'none', 'woad', 3],
    ['human', 'masculine', 'road', 'sword', 'rust', 8],
    ['alv', 'feminine', 'study', 'staff', 'woad', 10],
    ['dvarg', 'feminine', 'field', 'none', 'ochre', 5],
    ['alv', 'masculine', 'cloak', 'sword', 'pine', 1],
    ['vatte', 'masculine', 'road', 'sword', 'plum', 6],
  ] as const
).map(([people, frame, set, arms, dye, tone]) => ({
  people,
  frame,
  start: { set, arms, dyes: { main: `cloth.${dye}` } },
  ...(people === 'troll' ? {} : { look: { skin: { index: tone, light: 0, warm: 0 } } }),
}));

/** Every weight of gear on both bodies, at a run. */
const RUN: Cast[] = (['cloth', 'leather', 'mail', 'plate'] as const).flatMap((weight, i) =>
  (['masculine', 'feminine'] as const).map((frame): Cast => ({
    people: 'human',
    frame,
    weight,
    weapon: (['staff', 'bow', 'oneHanded', 'twoHanded'] as const)[i],
    key: `run/${weight}/${frame}`,
  })),
);

/** What one of a shot does besides standing there. */
export interface Doing {
  /** Where it faces (degrees), in place of the shot's. */
  facing?: number;
  /** How fast it goes (m/s). */
  speed?: number;
  /** What it is told once it stands, and the seconds until the picture. */
  told?: readonly DriveEvent[];
  after?: number;
  /** From how far its level of detail is picked (m). */
  away?: number;
}

export interface Shot {
  host: 'world' | 'plain';
  cast: Cast[];
  view: View;
  /** Of each of the cast, where it differs. */
  doing?: readonly Doing[];
  facing?: number;
  /** Where the row stands. */
  north?: number;
  step?: number;
  /** Or where each stands (m, east and north). */
  places?: readonly (readonly [number, number])[];
  /** Each a little further gone, and the last ones struck. */
  effects?: boolean;
  /** Walks at this speed (m/s), up a slope unless it runs. */
  speed?: number;
}

const SLOPE = 0.15;
const slope: GroundProbe = (_x, z, out) => {
  out.height = SLOPE * z;
  out.nx = 0;
  out.nz = -SLOPE;
  out.ny = 1;
  return true;
};

const front = (h: number, d: number, fov: number): Omit<View, 'sun'> => ({
  eye: [0, h, -d],
  at: [0, h * 0.72, 0],
  fov,
});

/** What each kind of held thing looks like at the size it is drawn (D-1219), at the ready and stowed. */
const ARMED: Cast[] = (
  [
    ['human', { weapon: 'oneHanded', offHand: 'shield', weight: 'mail', key: 'large/shield' }],
    ['human', { foe: { kind: 'barsark' }, key: 'large/axes' }],
    ['human', { weapon: 'twoHanded', weight: 'leather', key: 'large/b' }],
    ['human', { weapon: 'twoHanded', weight: 'plate', key: 'large/great' }],
    ['human', { weapon: 'bow', weight: 'leather', key: 'large/bow' }],
    ['human', { weapon: 'staff', weight: 'cloth', key: 'large/staff' }],
    ['vatte', { weapon: 'oneHanded', offHand: 'shield', weight: 'leather', key: 'large/vatte' }],
    ['dvarg', { weapon: 'twoHanded', weight: 'mail', key: 'large/dvarg' }],
    ['human', { foe: { kind: 'ulvhedin', shaped: true }, key: 'large/wolf' }],
    ['troll', { weapon: 'twoHanded', weight: 'leather', key: 'large/troll' }],
  ] as [string, Partial<Cast>][]
).map(([people, more]) => ({ people, frame: 'masculine', ...more }));
const ARMED_SHOTS: Record<string, Shot> = Object.fromEntries(
  [ARMED.slice(0, 5), ARMED.slice(5)].flatMap((cast, half) =>
    (['ready', 'strike', 'back'] as const).map((how): [string, Shot] => [
      `armed.${how}.${half + 1}`,
      {
        host: 'world',
        cast: cast.map((c) => ({ ...c, drawn: how !== 'back' })),
        doing: cast.map((): Doing =>
          how === 'strike'
            ? { told: [{ type: 'attack', windup: 0.35, variant: 1 }], after: 0.4 }
            : {},
        ),
        view: { eye: [0, 2, -14], at: [0, 1.35, 0], fov: 14, sun: NOON },
        facing: how === 'back' ? 25 : 200,
        step: 2.1,
      },
    ]),
  ),
);

/** Two axes on every people (WP-2.241): at the ready, and at the hips from the front, the side and behind. */
const AXES_SHOTS: Record<string, Shot> = Object.fromEntries(
  (
    [
      ['ready', 180],
      ['readyRear', 0],
      ['front', 180],
      ['side', 270],
      ['rear', 20],
    ] as const
  ).map(([how, facing]): [string, Shot] => [
    `axes.${how}`,
    {
      host: 'plain',
      cast: ['vatte', 'dvarg', 'human', 'alv', 'troll'].map((people): Cast => ({
        people,
        frame: people === 'human' ? 'feminine' : 'masculine',
        foe: { kind: 'barsark' },
        drawn: how.startsWith('ready'),
        key: 'axes',
      })),
      view: { eye: [0, 1.8, -13], at: [0, 1.3, 0], fov: 16, sun: NOON },
      facing,
      places: [
        [2.9, 0],
        [1.7, 0],
        [0.35, 0],
        [-1.05, 0],
        [-2.8, 0],
      ],
    },
  ]),
);

const SHOTS: Record<string, Shot> = {
  noon: { host: 'world', cast: TOWN, view: { ...front(1.6, 9, 27), sun: NOON } },
  peoples: {
    host: 'world',
    cast: PLAIN,
    view: { eye: [0, 2, -11], at: [0, 1.35, 0], fov: 22, sun: [42, 220] },
    step: 1.18,
  },
  low: { host: 'world', cast: TOWN, view: { ...front(1.6, 9, 27), sun: LOW } },
  shade: { host: 'world', cast: TOWN, view: { ...front(1.6, 9, 27), sun: [40, 20] } },
  back: { host: 'world', cast: TOWN, view: { ...front(1.6, 9, 27), sun: NOON }, facing: 20 },
  'firbolg.dressed': {
    host: 'world',
    cast: [
      { people: 'human', frame: 'feminine', start: { set: 'watch', arms: 'axe' } },
      {
        people: 'firbolg',
        frame: 'feminine',
        start: { set: 'watch', arms: 'axe' },
        look: { hair: { style: 'buns', color: '#8f3f1f' } },
      },
      {
        people: 'firbolg',
        frame: 'masculine',
        start: { set: 'road', arms: 'axe' },
        look: { hair: { style: 'long', color: '#8f3f1f' }, facialHair: 'beard' },
      },
      { people: 'troll', frame: 'masculine', start: { set: 'vest', arms: 'axe' } },
      { people: 'human', frame: 'masculine', start: { set: 'road', arms: 'axe' } },
    ],
    view: { ...front(1.5, 11, 24), sun: NOON },
    step: 1.75,
  },
  ...Object.fromEntries(
    [180, 215, 300].map((facing) => [
      `firbolg.close.${facing}`,
      {
        host: 'world',
        cast: [FIRBOLG_HEADS[0], FIRBOLG_PLAIN[1]],
        view: { eye: [0, 2.2, -9], at: [0, 2.2, 0], fov: 4, sun: NOON },
        step: 0.6,
        facing,
      } satisfies Shot,
    ]),
  ),
  ...Object.fromEntries(
    Object.entries({ faces: FIRBOLG_HEADS, plain: FIRBOLG_PLAIN, hats: FIRBOLG_HATS }).flatMap(
      ([name, cast]) =>
        [180, 225, 270].map((facing) => [
          `firbolg.${name}.${facing}`,
          {
            host: 'world',
            cast,
            view: { eye: [0, 2.2, -9], at: [0, 2.2, 0], fov: 7.4, sun: NOON },
            step: 0.72,
            facing,
          } satisfies Shot,
        ]),
    ),
  ),
  bare: { host: 'world', cast: BARE, view: { ...front(1.6, 9, 29), sun: NOON }, step: 1.3 },
  face: {
    host: 'world',
    cast: TOWN.slice(1, 4),
    view: { eye: [0, 1.65, -3.2], at: [0, 1.5, 0], fov: 18, sun: NOON },
    step: 0.7,
  },
  close: {
    host: 'world',
    cast: [
      { people: 'human', frame: 'masculine', weight: 'plate', weapon: 'oneHanded', drawn: true },
      { people: 'vatte', frame: 'feminine', weight: 'leather', weapon: 'twoHanded' },
      { people: 'alv', frame: 'feminine', weight: 'mail', weapon: 'bow' },
      { people: 'human', frame: 'feminine', weight: 'cloth', weapon: 'staff' },
    ],
    view: { eye: [-0.4, 1.5, -3.4], at: [0, 1.12, 0], fov: 26, sun: [38, 225] },
    step: 0.85,
  },
  troll: {
    host: 'world',
    cast: [
      { people: 'troll', frame: 'masculine', bare: true, key: 'troll/a' },
      { people: 'troll', frame: 'feminine', weight: 'cloth', key: 'troll/b' },
      { people: 'human', frame: 'masculine', weight: 'leather', weapon: 'oneHanded' },
    ],
    view: { ...front(2.1, 8, 28), sun: NOON },
    step: 2.1,
  },
  trollface: {
    host: 'plain',
    cast: [{ people: 'troll', frame: 'masculine', weight: 'cloth', key: 'troll/b' }],
    view: { eye: [1.2, 2.5, -3], at: [0, 2.3, 0], fov: 25, sun: NOON },
  },
  far: {
    host: 'world',
    cast: TOWN,
    view: { ...front(2.2, 22, 26), sun: NOON },
  },
  effects: {
    host: 'world',
    cast: TOWN.slice(1, 6).map((c) => ({ ...c, people: 'human' })),
    view: { ...front(1.5, 6, 34), sun: NOON },
    effects: true,
  },
  walk: {
    host: 'plain',
    cast: WALK,
    view: { ...front(1.7, 10, 32), sun: NOON },
    facing: 90,
    step: 1.6,
    speed: 1.5,
  },
  ...PAINTED_SHOTS,
  ...SHAPE_SHOTS,
  ...headShots('noon', NOON),
  ...headShots('dusk', [3, 235]),
  ...headShots('night', [-18, 215]),
  // A gast of each people by night and by day, and a människa beside them (D-1715).
  ...Object.fromEntries(
    (
      [
        ['ghosts.night', [-20, 215]],
        ['ghosts.noon', NOON],
      ] as const
    ).map(([name, sun]) => [
      name,
      {
        host: 'world',
        cast: [
          ...['human', 'dvarg', 'alv', 'vatte', 'firbolg', 'troll'].map((people): Cast => ({
            people,
            frame: 'masculine',
            foe: { kind: 'gast' },
          })),
          { people: 'human', frame: 'masculine' },
        ],
        view: { ...front(2, 11, 28), sun },
        step: 1.9,
      } satisfies Shot,
    ]),
  ),
  run: {
    host: 'plain',
    cast: RUN,
    view: { ...front(1.9, 10, 30), sun: NOON },
    facing: 125,
    step: 1.5,
    speed: 9,
  },
  runBack: {
    host: 'plain',
    cast: RUN,
    view: { ...front(1.9, 10, 30), sun: NOON },
    facing: 30,
    step: 1.5,
    speed: 9,
  },
  ...ARMED_SHOTS,
  ...AXES_SHOTS,
  'armed.guard': {
    host: 'world',
    cast: ['human', 'dvarg', 'alv', 'troll'].map((people) => ({
      people,
      frame: 'masculine',
      drawn: true,
      foe: { kind: 'barsark', people },
      key: 'large/guard',
    })),
    doing: [0, 1, 2, 3].map((): Doing => ({ told: [{ type: 'block', on: true }], after: 0.7 })),
    view: { eye: [0, 2, -11], at: [0, 1.35, 0], fov: 16, sun: NOON },
    facing: 200,
    step: 2.1,
  },
  plain: { host: 'plain', cast: TOWN, view: { ...front(1.6, 9, 27), sun: NOON } },
};

it('draws the figures', async () => {
  mkdirSync(OUT, { recursive: true });
  const only = env.VIEWS?.split(',') ?? Object.keys(SHOTS);
  const assets = await openAssets(
    env.SIZE === 'touch' ? 'touch' : 'full',
    env.SURFACE ? Number(env.SURFACE) : undefined,
  );
  console.log(assets.report);
  for (const kind of ['world', 'plain'] as const) {
    const shots = only.filter((n) => SHOTS[n]?.host === kind);
    if (shots.length === 0) continue;
    const stage = await openStage(W, H);
    if (!stage) throw new Error('no GPU adapter');
    const host: Host = kind === 'world' ? worldHost(stage, assets) : plainHost(stage, assets);
    let first = true;
    for (const name of shots) {
      const shot = SHOTS[name];
      const figures = shot.cast.map((c, i) => {
        const f = new CharacterFigure(assets, host.surface, {
          shape: c.shape ?? null,
          ...cast(assets, c, i),
          stagger: i,
        });
        if (f.equipment.drawn) f.drive.stance = 'combat';
        return f;
      });
      await Promise.all(figures.map((f) => f.ready));
      figures.forEach((f, i) => (f.ghost = shot.cast[i].foe?.kind === 'gast'));
      const [ex, , ez] = shot.view.eye;
      figures.forEach((f, i) => {
        const [east, north] = shot.places?.[i] ?? [
          row(figures.length, i, shot.step),
          shot.north ?? 0,
        ];
        const does = shot.doing?.[i] ?? {};
        host.stand(f, east, north, does.facing ?? shot.facing ?? 180 + (i % 3) * 12 - 12);
        const distance = does.away ?? Math.hypot(east - ex, north - ez);
        // A second and a half in, past the first blends.
        if (shot.effects) [f.dissolve, f.flash] = i < 3 ? [0.25 + 0.25 * i, 0] : [0, (i - 2) / 2];
        if (shot.speed !== undefined) {
          f.drive.velocity.forward = shot.speed;
          if (shot.speed < 5) f.drive.probe = slope;
        }
        for (let k = 0; k < 45 + (shot.speed === undefined ? 0 : (i % 3) * 5); k++)
          f.update(1 / 30, { distance, visible: true });
        if (does.speed !== undefined) {
          f.drive.velocity.forward = does.speed;
          for (let k = 0; k < 40; k++) f.update(1 / 30, { distance, visible: true });
        }
        if (does.told) f.drive.events.push(...does.told);
        for (let k = 0; k < (does.after ?? 0) * 60; k++)
          f.update(1 / 60, { distance, visible: true });
      });
      const t0 = performance.now();
      await host.draw(shot.view, first ? 3 : 2);
      first = false;
      const path = join(OUT, `${name}.png`);
      await stage.save(path);
      console.log(
        path,
        `${Math.round(performance.now() - t0)} ms`,
        figures.map((f) => `L${f.stats.level} ${f.stats.triangles}`).join(', '),
      );
      if (stage.errors.length > 0) throw new Error(stage.errors.slice(0, 3).join('\n'));
      figures.forEach((f) => f.dispose());
    }
  }
}, 600_000);
