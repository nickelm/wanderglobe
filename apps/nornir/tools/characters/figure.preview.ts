/**
 * The characters as the game draws them (P-051), on Dawn: a cast of every people in the engine's
 * world view and in a plain scene, near and at the distances of the coarser meshes. Writes PNGs
 * to `tools/out/figures/`.
 *
 * Env: VIEWS=noon,peoples,low,shade,back,face,close,far,bare,troll,walk,effects,run,runBack,plain and skins or faces at
 * .noon, .dusk or .night for some of them (all by default);
 * W and H the size; SIZE=touch the textures of a touch screen.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { CharacterFigure } from '../../src/app/character/figure';
import { defaultAppearance } from '../../src/game/character/appearance';
import { FACE_SHAPES } from '../../src/game/character/face';
import { PEOPLES } from '../../src/game/character/peoples';
import type { GroundProbe } from '../../src/game/animation';
import { cast, openAssets, openStage, plainHost, worldHost } from './figureStage';
import type { Cast, Host, View } from './figureStage';

const OUT = join(import.meta.dirname, '../out/figures');
const env = process.env;
const W = Number(env.W ?? 1600);
const H = Number(env.H ?? 800);

const NOON = [52, 215] as const;
const LOW = [7, 250] as const;

const TOWN: Cast[] = [
  { people: 'hill', frame: 'masculine', weight: 'plate', weapon: 'oneHanded', drawn: true },
  { people: 'lowland', frame: 'feminine', weight: 'leather', weapon: 'bow', drawn: true },
  { people: 'forest', frame: 'masculine', weight: 'cloth', weapon: 'staff', drawn: true },
  { people: 'river', frame: 'feminine', weight: 'mail', weapon: 'oneHanded' },
  { people: 'troll', frame: 'masculine', weight: 'leather', weapon: 'twoHanded', drawn: true },
  { people: 'forest', frame: 'feminine', weight: 'plate', weapon: 'twoHanded' },
  { people: 'hill', frame: 'feminine', weight: 'cloth', weapon: 'staff' },
  { people: 'lowland', frame: 'masculine', weight: 'mail', weapon: 'twoHanded', drawn: true },
  { people: 'river', frame: 'masculine', weight: 'leather', weapon: 'oneHanded', drawn: true },
];
const BARE: Cast[] = ['hill', 'lowland', 'river', 'forest', 'troll'].flatMap((people) =>
  (['feminine', 'masculine'] as const).map((frame) => ({ people, frame, bare: true })),
);

/** A row of figures 1.35 m apart, facing the eye in the south. */
const row = (n: number, i: number, step = 1.35) => (i - (n - 1) / 2) * step;

/** The same three walking: each a little further in its stride than the one before. */
const WALK: Cast[] = ['hill', 'hill', 'hill', 'troll', 'troll', 'troll', 'forest', 'forest'].map(
  (people): Cast => ({ people, frame: 'masculine', weight: 'leather', key: `walk/${people}` }),
);

/** Heads of one build: six across the skin palette, or one in each face shape. */
const HEADS = (n: number, tone: (i: number) => number, key: string): Cast[] =>
  Array.from({ length: n }, (_, i): Cast => {
    const frame = i % 2 ? 'feminine' : 'masculine';
    const people = PEOPLES[0];
    return {
      people: 'lowland',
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

/** The plain members of the peoples, both bodies, as a player first meets them. */
const PLAIN: Cast[] = (
  [
    ['river', 'feminine', 'forest', 'staff', 'ochre', 9],
    ['hill', 'masculine', 'watch', 'axe', 'madder', 7],
    ['lowland', 'feminine', 'road', 'bow', 'moss', 3],
    ['troll', 'masculine', 'vest', 'none', 'woad', 3],
    ['lowland', 'masculine', 'road', 'sword', 'rust', 8],
    ['forest', 'feminine', 'study', 'staff', 'woad', 10],
    ['hill', 'feminine', 'field', 'none', 'ochre', 5],
    ['forest', 'masculine', 'cloak', 'sword', 'pine', 1],
    ['river', 'masculine', 'road', 'sword', 'plum', 6],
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
    people: 'lowland',
    frame,
    weight,
    weapon: (['staff', 'bow', 'oneHanded', 'twoHanded'] as const)[i],
    key: `run/${weight}/${frame}`,
  })),
);

interface Shot {
  host: 'world' | 'plain';
  cast: Cast[];
  view: View;
  facing?: number;
  /** Where the row stands. */
  north?: number;
  step?: number;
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
      { people: 'lowland', frame: 'masculine', weight: 'plate', weapon: 'oneHanded', drawn: true },
      { people: 'river', frame: 'feminine', weight: 'leather', weapon: 'twoHanded' },
      { people: 'forest', frame: 'feminine', weight: 'mail', weapon: 'bow' },
      { people: 'lowland', frame: 'feminine', weight: 'cloth', weapon: 'staff' },
    ],
    view: { eye: [-0.4, 1.5, -3.4], at: [0, 1.12, 0], fov: 26, sun: [38, 225] },
    step: 0.85,
  },
  troll: {
    host: 'world',
    cast: [
      { people: 'troll', frame: 'masculine', bare: true, key: 'troll/a' },
      { people: 'troll', frame: 'feminine', weight: 'cloth', key: 'troll/b' },
      { people: 'lowland', frame: 'masculine', weight: 'leather', weapon: 'oneHanded' },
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
    cast: TOWN.slice(1, 6).map((c) => ({ ...c, people: 'lowland' })),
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
  ...headShots('noon', NOON),
  ...headShots('dusk', [3, 235]),
  ...headShots('night', [-18, 215]),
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
  plain: { host: 'plain', cast: TOWN, view: { ...front(1.6, 9, 27), sun: NOON } },
};

it('draws the figures', async () => {
  mkdirSync(OUT, { recursive: true });
  const only = env.VIEWS?.split(',') ?? Object.keys(SHOTS);
  const assets = await openAssets(env.SIZE === 'touch' ? 'touch' : 'full');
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
        const f = new CharacterFigure(assets, host.surface, { ...cast(assets, c, i), stagger: i });
        if (f.equipment.drawn) f.drive.stance = 'combat';
        return f;
      });
      await Promise.all(figures.map((f) => f.ready));
      const [ex, , ez] = shot.view.eye;
      figures.forEach((f, i) => {
        const east = row(figures.length, i, shot.step);
        const north = shot.north ?? 0;
        host.stand(f, east, north, shot.facing ?? 180 + (i % 3) * 12 - 12);
        const distance = Math.hypot(east - ex, north - ez);
        // A second and a half in, past the first blends.
        if (shot.effects) [f.dissolve, f.flash] = i < 3 ? [0.25 + 0.25 * i, 0] : [0, (i - 2) / 2];
        if (shot.speed !== undefined) {
          f.drive.velocity.forward = shot.speed;
          if (shot.speed < 5) f.drive.probe = slope;
        }
        for (let k = 0; k < 45 + (shot.speed === undefined ? 0 : (i % 3) * 5); k++)
          f.update(1 / 30, { distance, visible: true });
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
