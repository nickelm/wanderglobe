/**
 * The interface's workbench (P-084), `/interface.html`: the interface over a plain ground with a made-up
 * group of eight and thirty names over heads, and nothing of the game behind it. It needs no WebGPU. The
 * screenshots and the cost are taken here (`tools/interface/`), and a change to a skin is judged here. The
 * bars and the main window are the game's own, for a Healer (`workbenchGame.ts`).
 *
 * `?ground=grass|snow|night`, `?skin=`, `?back=0..1` thins every window, `?still` holds all in place,
 * `?plates=30`, `?bare` leaves the switches out, `?class=tank` is another class. The keys are the game's.
 */
import './workbench.css';
import { PLACE_ACTIONS, withInterface } from '../input/actions';
import type { Action, Keymap } from '../input/actions';
import { toggleFullScreen } from '../input/fullScreen';
import { InputManager } from '../input/inputManager';
import { keysAt } from '../input/keymap';
import { comboName } from '../input/keyNames';
import { itemOf } from '../../game/bars';
import type { Deed } from '../../game/bars';
import { classOf } from '../proving/classRow';
import { lookOf } from '../proving/deedLook';
import { itemLook } from '../proving/itemLook';
import { mainHost } from '../proving/mainPages';
import type { ConId } from './conSign';
import { el } from './dom';
import { loadFonts } from './fonts';
import { Interface, WHOLE } from './interface';
import { WINDOW_IDS, withWindow } from './layout';
import { tileOf } from './mainWindow';
import { keyList } from './keyList';
import { Sayings } from './talk';
import type { MessageKind } from './talk';
import { barNames, capOf, firstKeys, Quickbinds } from './quickbinds';
import { isSkin, SKIN_IDS, SKINS } from './skin';
import { SlotButton } from './slot';
import type { SlotLook } from './slot';
import { browserStorage, KeyStore, LayoutStore, ScaleStore, SkinStore } from './stores';
import type {
  CastView,
  EffectView,
  GameView,
  MapView,
  MemberView,
  PlateView,
  TargetView,
} from './view';
import { workbenchGame } from './workbenchGame';

const query = new URLSearchParams(location.search);
const GROUND_IDS = ['grass', 'snow', 'night'] as const;
const still = query.has('still');

const effect = (id: EffectView['id'], text: string, harms = true): EffectView => ({
  id,
  text,
  harms,
});
const member = (
  id: string,
  health: number,
  mana: number | null,
  more: Partial<MemberView> = {},
): MemberView => ({
  id,
  name: id,
  level: 50,
  health,
  mana,
  fallen: false,
  effects: [],
  leads: false,
  cares: '',
  ...more,
});

/** Eight as in the design, each in another state. */
const GROUP: readonly MemberView[] = [
  member('Ketil', 0.94, null, { leads: true, cares: 'G' }),
  member('Ragna', 0.71, 0.62, { effects: [effect('sign.diseased', '14')] }),
  member('Orm', 0.33, null, { effects: [effect('sign.bleed', '8'), effect('sign.slow', '5')] }),
  member('Hedda', 1, 0.9),
  member('Åsa', 0.88, 0.2),
  member('Leif', 0.56, 0.7, { effects: [effect('sign.root', '11')] }),
  member('Yrsa', 0, 0, { fallen: true }),
  member('Torvald', 0.79, null),
];
const SELF = { points: 1728, full: 2101 };

/** What stands in the slots: a Healer's things. */
const DEEDS: readonly (Deed | null)[] = [
  'engage',
  'spell:smallHeal',
  'spell:sleep',
  'spell:stun',
  'spell:instantHeal',
  'spell:heal',
  'spell:greatHeal',
  'spell:groupHeal',
  'spell:raise',
  'spell:spreadHeal',
  'spell:cure',
  'spell:travel',
  'spell:wake',
  'spell:lendArmor',
  'spell:lendStrength',
  ...Array<null>(5).fill(null),
  'spell:instantGroupHeal',
  'buffs',
  'face',
  'ability:secondWind',
  ...Array<null>(6).fill(null),
];

const count = Math.max(0, Math.min(60, Number(query.get('plates') ?? 6)));
const PLATE_AT = [
  [0.45, 0.33],
  [0.57, 0.31],
  [0.64, 0.35],
  [0.35, 0.43],
  [0.29, 0.37],
  [0.71, 0.42],
];
const plateAt = (i: number, now: number) => {
  const sway = still ? 0 : now / 900 + i;
  const [x, y] = PLATE_AT[i] ?? [0.05 + 0.9 * ((i * 0.618) % 1), 0.24 + 0.4 * ((i * 0.382) % 1)];
  return {
    x: innerWidth * x + 14 * Math.sin(sway),
    y: innerHeight * y + 5 * Math.cos(1.7 * sway),
  };
};

const CONS: readonly ConId[] = ['yellow', 'gray', 'red', 'blue', 'purple', 'orange', 'green'];
const foes = Array.from({ length: count }, (_, i) => ({
  id: `foe${i}`,
  name: i === 1 ? 'Raider Chief' : i % 6 === 3 ? 'Ketil' : 'Raider',
  side: (i % 6 === 3 ? 'friend' : 'enemy') as PlateView['side'],
  chief: i === 1,
  health: [1, 0.83, 0.57, 0.94, 0.4, 0.72][i % 6],
  away: 6 + 1.7 * i,
  con: i % 6 === 3 ? null : CONS[(5 * i) % CONS.length],
  calm: i % 6 === 2,
}));

let friend: string | null = 'Ragna';
let enemy: string | null = count > 1 ? 'foe1' : null;
const said = new Sayings();
/** Nothing fades while all is still. */
const clock = (now: number): number => (still ? 0 : now / 1000);
const say = (text: string, kind: MessageKind = 'game', strong = false): void =>
  said.say(text, kind, clock(performance.now()), strong);

/** Hills and a river, drawn: a ground from above for the round map. */
function sampleMap(): MapView {
  const picture = document.createElement('canvas');
  picture.width = picture.height = 256;
  const c = picture.getContext('2d')!;
  c.fillStyle = '#86a054';
  c.fillRect(0, 0, 256, 256);
  c.fillStyle = '#a9b478';
  for (const [x, y, r] of [
    [70, 80, 42],
    [190, 60, 30],
    [180, 190, 48],
  ]) {
    c.beginPath();
    c.arc(x, y, r, 0, 7);
    c.fill();
  }
  c.strokeStyle = '#6096b2';
  c.lineWidth = 9;
  c.beginPath();
  c.moveTo(0, 150);
  c.bezierCurveTo(90, 110, 130, 190, 256, 130);
  c.stroke();
  return { picture, across: 500, x: 0.5, y: 0.5 };
}
const map = sampleMap();

const headingAt = (now: number): number => -0.7 + (still ? 0 : 0.4 * Math.sin(now / 4000));
/** The character runs where it will, whatever the camera looks at. */
const facingAt = (now: number): number => headingAt(now) + 1.1;
const selfAt = () => ({ x: innerWidth * 0.5, y: innerHeight * 0.44 });
const swingAt = (now: number): number => (still ? 0.5 : (now / 3000) % 1);
function castAt(now: number): CastView | null {
  const done = still ? 0.6 : (now / 2500) % 1.6;
  return done < 1
    ? { text: `Heal, Ragna ${(2.5 * (1 - done)).toFixed(1)} s`, done, color: '#5fae4a' }
    : null;
}

function view(now: number): GameView {
  const unitOf = (id: string | null): TargetView | null => {
    const m = GROUP.find((x) => x.id === id);
    if (m) return { ...m, line: '12 m', con: null };
    const f = foes.find((x) => x.id === id);
    if (!f) return null;
    return {
      ...member(f.name, f.health, null),
      id: f.id,
      line: 'on Ketil · 21 m',
      con: f.con,
      effects: [effect('sign.sluggish', '9')],
    };
  };
  return {
    self: {
      ...member('Sigrun', SELF.points / SELF.full, 0.86, {
        effects: [effect('sign.strong', '9', false)],
      }),
      ...SELF,
      endurance: 0.64,
      fighting: true,
      attacking: true,
      learned: { level: 3, into: 1110, need: 3000 },
      cast: castAt(now),
      swing: { done: swingAt(now), goes: true, color: null },
    },
    friend: unitOf(friend),
    enemy: unitOf(enemy),
    group: GROUP,
    plates: [
      {
        ...foes[0],
        id: 'self',
        name: 'Sigrun Laeknir',
        under: ['Battle Enforcer', '<Guild of the Ford>'],
        side: 'self' as const,
        con: null,
        away: 0,
        target: false,
        holds: [],
        at: selfAt(),
      },
      ...foes.map((f, i) => ({
        ...f,
        target: f.id === enemy,
        holds: i === 2 ? [effect('sign.sleep', '18')] : [],
        at: plateAt(i, now),
      })),
    ],
    heading: headingAt(now),
    facing: facingAt(now),
    zone: 'The Ashen Ford',
    place: 'Skarholm · Levels 24–27',
    marks: [
      { kind: 'goal', bearing: -0.45, away: 260 },
      { kind: 'inn', bearing: -1.15, away: 40, tag: 'Inn', label: 'The Silver Stag · 40 m' },
      {
        kind: 'center',
        bearing: -0.73,
        away: 70,
        tag: 'Center',
        label: 'The middle of Skarholm · 70 m',
      },
      { kind: 'guild', bearing: -0.1, away: 90, tag: 'Guild hall' },
      { kind: 'temple', bearing: 0, away: 95, tag: 'Temple' },
      {
        kind: 'ruin',
        bearing: 0.25,
        away: 800,
        tag: 'Ruin',
        label: 'The Ruins of Darecrof · 800 m',
      },
      { kind: 'enemy', bearing: -0.95, away: 21, target: true },
      { kind: 'friend', bearing: 1.2, away: 9 },
      { kind: 'enemy', bearing: -0.2, away: 60 },
    ],
    quests: [
      { name: 'The Miller’s Debt', line: 'Drive the raiders off, 3 of 6' },
      { name: 'A Blade for Hedda', line: 'Search the barrow above Kessmoor' },
    ],
    sample: true,
    sky: {
      hour: 14.34,
      date: 'Aug 15, summer',
      night: false,
      air: 'rain',
      words: 'Light rain',
      warmth: 12.4,
      wind: { to: 0.9, words: 'strong wind', told: '12 m/s from the southwest' },
    },
    messages: said.all,
    time: clock(now),
    map,
  };
}

const ground = el('wb-ground');
const setGround = (id: string): void => void (ground.dataset.ground = id);
setGround(query.get('ground') ?? 'grass');
document.body.append(ground);

const input = new InputManager({ window, element: ground, document });
const keys = new KeyStore(browserStorage, withInterface(input.bindings));
input.bindings = keys.map;
void loadFonts();

function keyOf(a: Action): string {
  const [first] = keysAt(input.bindings, a);
  return first ? comboName(first) : '';
}

/** One of each state that a slot can be in, shown in the main view whatever the rules say. */
const OFF: Readonly<Record<number, 'far' | 'turn' | 'hidden'>> = { 2: 'far', 3: 'turn', 21: 'far' };
const slots: SlotButton[] = [];
let rows: readonly HTMLElement[] = [];
let keyWords: string[] = [];
const game = workbenchGame(
  {
    button: (at, act) => (slots[at] = new SlotButton('', '', act)),
    dress: (button, deed) => (button as SlotButton).dress(deed && look(deed)),
    picture: (deed) => tileOf(look(deed)),
    follows: (at) => at.closest('.ni-main-foot') !== null,
    keys: (at) => keyWords[at],
    lay: (all) => (rows = all),
    ask: (at) => input.ask(PLACE_ACTIONS[at]),
    shows: (bar) => bar === 0 || layouts.layout.bars[bar === 1 ? 'ctrl' : 'alt'],
  },
  browserStorage,
  classOf(new URLSearchParams({ class: 'priest', ...Object.fromEntries(query) })),
  query.has('class') ? [] : DEEDS,
  (deed) =>
    game.bars
      .placesOf(deed)

      .map((at) => firstKeys(keys.map, at))
      .join(', '),
  {
    act: () => undefined,
    say,
    ask: (a) => input.ask(a),
    keyOf: (a) => keyOf(a),
    isOn: (a) => ui.isOn(a),
    keys: () => keyList(keys.map),
  },
);
function look(deed: Deed): SlotLook {
  const item = itemOf(deed);
  const own = item && game.deeds.bag?.find(item);
  return own ? itemLook(own) : lookOf(deed);
}
function showSlots(): void {
  game.bars.update();
  if (ui.tab) return;
  slots.forEach((slot, at) => {
    const deed = game.bars.on(at);
    slot.show({
      held: at === 0,
      badge: at === 0 ? 'on' : '',
      short: at === 9 || at === 7,
      off: OFF[at],
      lacks: at === 7 || at === 13 ? 'mana' : at === 23 ? 'endurance' : undefined,
      open: at === 1,
      title: deed ? game.deeds.title(deed) : '',
    });
  });
}

let drawn = -Infinity;
const skins = new SkinStore(browserStorage);
const skin = query.get('skin');
if (isSkin(skin)) skins.skin = skin;
const layouts = new LayoutStore(browserStorage);
const scales = new ScaleStore(browserStorage);
const scale = query.get('scale');
if (scale !== null) scales.scale = Number(scale);
const back = query.get('back');
if (back !== null)
  layouts.layout = WINDOW_IDS.reduce(
    (l, id) => withWindow(l, id, { back: Number(back) }),
    layouts.layout,
  );

const ui = new Interface(
  document.body,
  {
    ask: (a) => input.ask(a),
    keyOf,
    say,
    rows,
    main: mainHost(
      game.pages,
      { deeds: game.deeds, bars: game.bars },
      () => {
        const last = said.all.at(-1);
        return last && !still && clock(performance.now()) - last.at < 4 ? last.text : '';
      },
      () => (drawn = -Infinity),
    ),
    shut: () => null,
  },
  skins,
  layouts,
  scales,
);

const showKeys = (map: Keymap): void => {
  slots.forEach((slot, at) => (slot.cap = capOf(map, at)));
  keyWords = PLACE_ACTIONS.map((a) => keysAt(map, a).map(comboName).join(', '));
  ui.nameBars(barNames(map));
};
showKeys(keys.map);
showSlots();
const nameOf = (at: number): string | null => {
  const deed = game.bars.on(at);
  return deed && game.deeds.title(deed);
};
const quick = new Quickbinds({
  input,
  store: keys,
  ask: (a) => input.ask(a),
  say,
  nameAt: nameOf,
  whomAt: () => ({ on: 'usual', of: [] }),
  aim: () => undefined,
  picks: (take) => (game.bars.picks = take),
  others: {},
  changed: () => showKeys(keys.map),
});
ui.el.append(quick.el, game.bars.ghost);

const choice = (names: readonly (readonly [string, string])[], pick: (id: string) => void) => {
  const select = document.createElement('select');
  for (const [id, name] of names) select.append(new Option(name, id));
  select.addEventListener('change', () => {
    pick(select.value);
    select.blur();
  });
  return select;
};
const grounds = choice(
  GROUND_IDS.map((g) => [g, g]),
  setGround,
);
grounds.value = ground.dataset.ground!;
const skinChoice = choice(
  SKIN_IDS.map((id) => [id, SKINS[id].name]),
  (id) => isSkin(id) && (ui.skin = id),
);
skinChoice.value = ui.skin;
const switches = el('wb-switches', 'div', grounds, skinChoice);
switches.hidden = query.has('bare');
document.body.append(switches);

for (const text of ['You face the Raider Chief.', 'Orm: I need a heal!']) say(text);
say('Ragna learns Root.', 'lesson');
say('You hit Raider Chief for 112.', 'dealt');
say('Raider Chief parries your blow.', 'dealt');
say('Raider hits you for 45.', 'taken');
say('Raider hits you for 98, a critical hit.', 'taken', true);
say('Root holds Raider.', 'effect');
say('Ketil hits Raider for 61.', 'group');
say('You enter The Ashen Ford.', 'place');

function press(pressed: ReadonlySet<Action>): void {
  if (pressed.size === 0) return;
  const was = ui.tab;
  ui.act(pressed);
  if (was || ui.tab) {
    const at = PLACE_ACTIONS.findIndex((a) => pressed.has(a));
    if (at >= 0 && game.bars.held) game.bars.placeHeld(at);
    if (pressed.has('quickbinds')) quick.open = !quick.open;
    return showSlots();
  }
  GROUP.forEach((m, i) => {
    if (pressed.has(`friend${i + 1}` as Action)) friend = m.id;
  });
  if (pressed.has('targetNext')) {
    const all = foes.filter((f) => f.side === 'enemy');
    enemy = all[(all.findIndex((f) => f.id === enemy) + 1) % all.length]?.id ?? null;
  }
  if (pressed.has('clearTarget')) {
    if (enemy) enemy = null;
    else friend = null;
  }
  if (pressed.has('clearFriend')) friend = null;
  PLACE_ACTIONS.forEach((a, i) => {
    if (pressed.has(a) && nameOf(i)) say(`${nameOf(i)}.`);
  });
  if (pressed.has('quickbinds')) quick.open = !quick.open;
  if (pressed.has('fullScreen')) void toggleFullScreen();
}

function frame(now: number): void {
  const intent = input.sample('ground');
  press(intent.pressed);
  if (ui.tab) {
    if (now - drawn >= WHOLE || intent.pressed.size > 0) {
      drawn = now;
      showSlots();
      ui.showMain();
    }
    return void requestAnimationFrame(frame);
  }
  if (!still) {
    slots[4].cooldown(9 - ((now / 1000) % 9), 9);
    slots[13].cooldown(30 - ((now / 1000) % 30), 30);
  } else slots[4].cooldown(5.4, 9);
  if (now - drawn >= WHOLE || intent.pressed.size > 0) {
    drawn = now;
    ui.show(view(now), now);
  } else
    ui.move({
      heading: headingAt(now),
      facing: facingAt(now),
      cast: castAt(now),
      swing: swingAt(now),
      head: (id) =>
        id === 'self'
          ? selfAt()
          : plateAt(
              foes.findIndex((f) => f.id === id),
              now,
            ),
    });
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
Object.assign(window, { ui, layouts, keys, quick, game });
