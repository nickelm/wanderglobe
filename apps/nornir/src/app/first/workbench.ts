/**
 * The first screen's workbench (P-094), `/first.html`: the screen over made-up worlds and heroes, with
 * nothing of the engine behind it. `?skin=`, `?portraits` draws the heroes' portraits (it takes a GPU), `?empty` begins without any world, `?arrival` has the cover
 * over a world whose ground settles, until `window.asked` has a word in it. What is asked for stands in
 * `window.asked`, which the pictures' tool (`tools/interface/first.mjs`) reads.
 */
import { defaultPlayer, recordOf } from '../../game/character/player';
import type { ClassId } from '../../game/classes';
import { trainingOf } from '../../game/hero';
import type { HeroRecord } from '../../game/hero';
import type { CastWish } from '../character/gallery/cast';
import { el } from '../interface/dom';
import { loadFonts } from '../interface/fonts';
import { isSkin, SKINS, skinVars } from '../interface/skin';
import { Arrival } from './arrival';
import { FirstScreen } from './firstScreen';
import { Portraits } from './portraits';
import type { ListedHero, WorldRecord } from './worldList';

const query = new URLSearchParams(location.search);
const NOW = Date.parse('2027-01-02T18:00:00') / 1000;
const DAY = 86_400;

const hero = (
  name: string,
  people: string,
  id: ClassId | null,
  level: number,
  seed: string | null,
  ago: number,
): ListedHero => {
  const c = recordOf(defaultPlayer());
  const record: HeroRecord = {
    v: 1,
    id: name,
    savedAt: NOW - ago,
    played: 5400 * level,
    character: { ...c, appearance: { ...c.appearance, name, people } },
    ...(id ? { training: trainingOf({ class: id, level }) } : {}),
    ...(seed
      ? {
          realm: 'norse' as const,
          place: {
            v: 1,
            world: { params: { seed }, tectonicN: 1, globalN: 1, generatorVersion: 1 },
            position: [1, 0, 0],
            heading: 0,
            near: { name: 'Freksolm', off: 90 * level } as never,
            time: 0,
            weather: 'live',
            health: 1,
            vigor: 1,
          },
        }
      : {}),
  } as HeroRecord;
  return { ok: true, hero: record, notes: [], id: name } as unknown as ListedHero;
};

/** A globe of a few colors in place of the picture. */
const globe = (sea: string, land: string): string => {
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const x = c.getContext('2d')!;
  x.fillStyle = sea;
  x.fillRect(0, 0, 96, 96);
  x.fillStyle = land;
  for (const [a, b, r] of [
    [30, 34, 20],
    [48, 40, 14],
    [66, 68, 18],
  ]) {
    x.beginPath();
    x.arc(a, b, r, 0, 7);
    x.fill();
  }
  return c.toDataURL();
};

let worlds: WorldRecord[] = query.has('empty')
  ? []
  : [
      { seed: '1983', v: 1, madeAt: NOW - 9 * DAY, picture: globe('#5f8fa8', '#8fa35a') },
      { seed: 'Aarhus', v: 1, madeAt: NOW - 3 * DAY, picture: globe('#4f7f9c', '#b99a62') },
      { seed: '4', v: 1, madeAt: NOW - 30 * DAY },
    ];
let heroes: ListedHero[] = query.has('empty')
  ? []
  : [
      hero('Ingrid', 'human', 'tank', 12, '1983', 4000),
      hero('Brokk', 'dvarg', 'priest', 7, '1983', DAY),
      hero('Skimra', 'alv', 'archer', 3, '1983', 40 * DAY),
      hero('Tove', 'vatte', 'assassin', 21, 'Aarhus', 2 * DAY),
      hero('Gorm', 'troll', 'shaman', 9, 'Aarhus', 5 * DAY),
    ];

/** What the sample heroes wear and hold, as the gallery dresses its rows, once the pieces are there. */
const WORN: Readonly<
  Record<string, readonly [outfit: string, weapon: string, offHand?: 'shield' | 'oneHanded']>
> = {
  Ingrid: ['mail.5', 'oneHanded', 'shield'],
  Brokk: ['mail.3', 'staff'],
  Skimra: ['leather.2', 'bow'],
  Tove: ['leather.5', 'oneHanded', 'oneHanded'],
  Gorm: ['mail.4', 'staff'],
};
async function dressed(all: readonly ListedHero[]): Promise<ListedHero[]> {
  const { castRow } = await import('../character/gallery/cast');
  const stock = await (await import('../character/assets')).loadCharacterAssets();
  return all.map((h): ListedHero => {
    if (!h.ok || !WORN[h.id]) return h;
    const [outfit, weapon, offHand] = WORN[h.id];
    const { people, name } = h.hero.character.appearance;
    const frame = name === 'Ingrid' || name === 'Tove' ? 'feminine' : 'masculine';
    const wish = { people: [people], frame, builds: [0], outfit, weapon, offHand, drawn: false };
    const { appearance, equipment } = castRow(wish as CastWish, stock)[0];
    const character = recordOf({ appearance: { ...appearance, name }, equipment });
    return { ...h, hero: { ...h.hero, character } };
  });
}

const asked: string[] = ((window as unknown as { asked: string[] }).asked = []);
const ask = (...words: unknown[]) => void asked.push(words.join(' '));
const portraits = new Portraits(
  async () => (await import('../character/portrait')).portraitPainter(),
  () => screen.repaint(),
  () => query.has('portraits'),
);
const screen: FirstScreen = new FirstScreen(
  {
    portrait: (id) => portraits.of(id),
    heroes: {
      goOn: (id) => ask('play', id),
      make: () => ask('make'),
      looks: () => ask('looks'),
      save: (id) => ask('save', id),
      read: (f) => ask('read', f.name),
      remove: (id) => {
        ask('remove', id);
        heroes = heroes.filter((h) => h.id !== id);
        screen.set({ heroes });
        return Promise.resolve();
      },
      copies: () => Promise.resolve([]),
      gone: () => Promise.resolve([]),
      restore: () => ask('restore'),
    },
    take: (id) => (ask('take', id), Promise.resolve(true)),
    open: (seed) => {
      ask('open', seed);
      if (!worlds.some((w) => w.seed === seed)) worlds = [...worlds, { seed, v: 1, madeAt: NOW }];
      screen.set({ worlds });
      screen.setRealms(
        [
          { way: 0, realm: 'Hallmark', kind: 'Norse', village: 'Freksolm', levels: 'Levels 1–4' },
          { way: 1, realm: 'Caer Lenn', kind: 'Celtic', village: 'Dunavel', levels: 'Levels 1–4' },
          { way: 2, realm: 'Westmere', kind: 'English', village: 'Ashby', levels: 'Levels 1–4' },
        ],
        '',
      );
      return Promise.resolve(true);
    },
    forget: (seed) => {
      ask('forget', seed);
      worlds = worlds.filter((w) => w.seed !== seed);
      screen.set({ worlds });
      return Promise.resolve();
    },
    beginNew: (way) => (ask('new', way), Promise.resolve()),
    begin: (way) => ask('begin', way),
  },
  () => NOW,
);
const skin = query.get('skin');
const arrival = new Arrival();
for (const e of [screen.el, arrival.el])
  for (const [k, v] of Object.entries(skinVars(SKINS[isSkin(skin) ? skin : 'vellum'])))
    e.style.setProperty(k, v);
document.body.append(screen.el, arrival.el);
if (query.has('arrival')) {
  screen.visible = false;
  const canvas = el('', 'canvas');
  canvas.width = canvas.height = 800;
  const x = canvas.getContext('2d')!;
  x.fillStyle = '#e3cf9f';
  x.fillRect(20, 20, 760, 760);
  arrival.say('Laying the ground…');
  arrival.begin('Freksolm', 2, ({ onStep }) => {
    onStep({ canvas, refresh: () => Promise.resolve(false) });
    return Promise.resolve();
  });
  const step = (now: number) => {
    if (asked.length) arrival.say(null);
    arrival.frame(now, { standing: false, pending: 3 });
    if (arrival.covers) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
screen.set({ worlds, heroes });
if (query.has('portraits'))
  void dressed(heroes).then((all) => {
    heroes = all;
    screen.set({ heroes });
    return portraits.want(all);
  });
void loadFonts();
