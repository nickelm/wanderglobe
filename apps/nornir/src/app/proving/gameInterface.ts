/**
 * The game's interface on the proving ground (P-084, WP-2.262): it fills the read-only state that the
 * interface draws (`interface/view.ts`) from the fight, the foes and the ground, and answers the named
 * actions that keys and clicks ask for. The rules are asked here and nowhere in `interface/`.
 *
 * The two targets stand apart: the enemy is the rules' (`Fighter.target`), the friend the player's own
 * choice (`Deeds.chosen`), and neither is let go for the other. Escape lets the enemy go, and with no
 * enemy the friend.
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import { CLASSES } from '../../game/classes';
import type { Care } from '../../game/classes';
import { itemOf } from '../../game/bars';
import type { Deed, Whom } from '../../game/bars';
import type { CombatEvent, Fighter } from '../../game/combat';
import type { ProvingGround } from '../../game/proving';
import { TabWatch, toggleFullScreen } from '../input/fullScreen';
import { keysAt } from '../input/keymap';
import { FRIEND_ACTIONS, PLACE_ACTIONS, withInterface } from '../input/actions';
import type { Action } from '../input/actions';
import type { InputManager } from '../input/inputManager';
import { comboName } from '../input/keyNames';
import { loadFonts } from '../interface/fonts';
import { Interface, WHOLE } from '../interface/interface';
import { MESSAGES } from '../interface/notes';
import { PLATES } from '../interface/plates';
import { barNames, capOf, firstKeys, offer, Quickbinds } from '../interface/quickbinds';
import { isSkin } from '../interface/skin';
import type { SkinId } from '../interface/skin';
import { SlotButton } from '../interface/slot';
import type { SlotLook } from '../interface/slot';
import { tileOf } from '../interface/mainWindow';
import { KeyStore, LayoutStore, ScaleStore, SkinStore } from '../interface/stores';
import type { Keeper } from '../interface/stores';
import type {
  EffectView,
  GameView,
  MapView,
  MarkView,
  MemberView,
  PlateView,
  TargetView,
  UnitView,
} from '../interface/view';
import type { BarsHost, PlaceButton } from './barsView';
import { WHOM_NAMES } from './barsView';
import { lookOf } from './deedLook';
import { PLAYER } from './fight';
import type { ProvingFight, Trained } from './fight';
import { castOf } from './fightHud';
import type { Bag } from './bag';
import { currentCharacter } from '../character/current';
import { itemLook } from './itemLook';
import { mainHost, MainPages } from './mainPages';
import { signsOn } from './icons';
import type { Sign, SignId } from './icons';
import { provingMap } from './provingMap';
import { swingLook } from './styleText';

/** The page's other hosts, as far as the interface asks them. */
export interface Company {
  /** Where one's feet are drawn, planet-centered (m), as of the last frame. */
  feetOf(id: string): Readonly<Vec3d> | undefined;
  /** Whether one that is there is not to be seen: a draug in its ground. */
  hides(id: string): boolean;
  /** Whether one leads others. */
  leads(id: string): boolean;
}

const HARMS: ReadonlySet<SignId> = new Set<SignId>([
  'strength',
  'dexterity',
  'sluggish',
  'slow',
  'stun',
  'sleep',
  'root',
  'bleed',
  'sick',
  'diseased',
  'blight',
]);
/** What stands over a head while it lasts. */
const HOLDS: readonly SignId[] = ['sleep', 'stun', 'root'];
const HELD = { sleep: 'Sleep', stun: 'Stun', root: 'Root' } as const;
const LETTERS: Readonly<Record<Care, string>> = { guard: 'G', protect: 'P', intercept: 'I' };
/** How long what was said last stands in the main window (s). */
const NEWS = 4;
/** How far over the feet of a body a name stands, beside its height (m). */
const OVER = 0.3;
/** How many are looked at a frame for whether they are in sight. */
const LOOKS = 4;

/** An item one does not carry any more. */
const NO_ITEM: SlotLook = { icon: 'bag', tile: 'plain', aim: 'none' };
/** Quests until there are some; the interface says that they are samples. */
const SAMPLE_QUESTS: GameView['quests'] = [
  { name: 'The Miller’s Debt', line: 'Drive the raiders off, 3 of 6' },
  { name: 'A Blade for Hedda', line: 'Search the barrow above Kessmoor' },
];

const effectOf = ({ id, text }: Sign): EffectView => ({
  id: `sign.${id}`,
  text,
  harms: HARMS.has(id),
});

export class GameInterface implements BarsHost {
  private readonly skins: SkinStore;
  private readonly layouts: LayoutStore;
  private readonly scales: ScaleStore;
  private readonly keysKept: KeyStore;
  private readonly buttons: SlotButton[] = [];
  private quick: Quickbinds | null = null;
  private bag: Bag | null = null;
  /** The names of the keys of each place, for its title. */
  private keyWords: string[] = [];
  private rows: readonly HTMLElement[] = [];
  private ui: Interface | null = null;
  private fight!: ProvingFight;
  private company!: Company;
  private ground!: ProvingGround;
  private zone = '';
  private readonly said: { text: string; at: number }[] = [];
  /** The page's clock (s), for the messages. */
  private now = 0;
  private readonly inSight = new Map<string, boolean>();
  private looked = 0;
  private map: MapView | null = null;
  private readonly spot = new Vec3d();
  /** When the whole of it was drawn last (ms). */
  private drawn = -Infinity;

  constructor(
    private readonly input: InputManager,
    keep: Keeper,
    skin: string | null = null,
  ) {
    this.skins = new SkinStore(keep);
    if (isSkin(skin)) this.skins.skin = skin;
    this.layouts = new LayoutStore(keep);
    this.scales = new ScaleStore(keep);
    this.keysKept = new KeyStore(keep, withInterface(input.bindings));
    input.bindings = this.keysKept.map;
    void loadFonts();
  }

  // ---- What the bars ask (`BarsHost`).

  button(at: number, act: (e: PointerEvent) => void): PlaceButton {
    return (this.buttons[at] = new SlotButton('', '', act));
  }

  keys(at: number): string {
    return this.keyWords[at];
  }

  /** Shows the keys as they are now: in the corners of the slots, in their titles, over the bars. */
  private showKeys(): void {
    const { map } = this.keysKept;
    this.buttons.forEach((b, at) => (b.cap = capOf(map, at)));
    this.keyWords = PLACE_ACTIONS.map((a) => keysAt(map, a).map(comboName).join(', '));
    this.ui?.nameBars(barNames(map));
  }

  dress(button: PlaceButton, deed: Deed | null): void {
    (button as SlotButton).dress(deed && this.lookAt(deed));
  }

  private lookAt(deed: Deed): SlotLook {
    const item = itemOf(deed);
    if (item === null) return lookOf(deed);
    const own = this.bag?.find(item);
    return own ? itemLook(own) : NO_ITEM;
  }

  picture(deed: Deed): HTMLElement {
    return tileOf(this.lookAt(deed));
  }

  follows(at: Element): boolean {
    return at.closest('.ni-main-foot') !== null;
  }

  lay(rows: readonly HTMLElement[]): void {
    this.rows = rows;
  }

  ask(at: number): void {
    this.input.ask(PLACE_ACTIONS[at]);
  }

  shows(bar: number): boolean {
    const { bars } = this.layouts.layout;
    return bar === 0 || (bar === 1 ? bars.ctrl : bars.alt);
  }

  // ---- The page's.

  /** Opens it over the page, once the fight is there. */
  open(
    fight: ProvingFight,
    company: Company,
    ground: ProvingGround,
    zone: string,
    /** What the main window's pages ask of the page. */
    more: { bag: Bag; train(of: Trained): void; script(): void },
    /** The page's own keys, which a slot may take. */
    others: Readonly<Record<string, string>> = {},
  ): void {
    this.fight = fight;
    this.company = company;
    this.ground = ground;
    this.zone = zone;
    this.bag = fight.hud.deeds.bag = more.bag;
    const pages = new MainPages({
      ...more,
      fight,
      character: currentCharacter,
      keysOf: (deed) =>
        fight.hud.bars
          .placesOf(deed)
          .map((at) => firstKeys(this.keysKept.map, at))
          .filter(Boolean)
          .join(', '),
      refuse: (text) => this.say(text),
    });
    this.ui = new Interface(
      document.body,
      {
        ask: (a) => this.input.ask(a),
        keyOf: (a) => this.keyOf(a),
        say: (text) => this.say(text),
        rows: this.rows,
        main: mainHost(
          pages,
          fight.hud,
          () => {
            const last = this.said.at(-1);
            return last && this.now - last.at < NEWS ? last.text : '';
          },
          () => (this.drawn = -Infinity),
        ),
        shut: () => (fight.combat.get(PLAYER).inCombat ? 'Not in a fight' : null),
      },
      this.skins,
      this.layouts,
      this.scales,
    );
    const { bars, refusal, fallen, floatLayer, deeds } = fight.hud;
    this.quick = new Quickbinds({
      input: this.input,
      store: this.keysKept,
      ask: (a) => this.input.ask(a),
      say: (text) => this.say(text),
      nameAt: (at) => {
        const deed = bars.on(at);
        return deed && deeds.title(deed);
      },
      whomAt: (at) => {
        const { on, of } = bars.whom(at);
        return { on, of: of.map((w) => [w, WHOM_NAMES[w]] as const) };
      },
      aim: (at, on) => bars.aim(at, on as Whom),
      picks: (take) => (bars.picks = take),
      others,
      changed: () => this.showKeys(),
    });
    this.showKeys();
    this.ui.el.append(this.quick.el, bars.ghost, refusal, fallen);
    // Where the browser keeps Ctrl and a number for its tabs, Shift may go with the second bar.
    new TabWatch(window, document, () => {
      if (barNames(this.keysKept.map)[1] === 'Ctrl')
        this.ui!.el.append(
          offer(
            'Did your browser change tabs? It may keep Ctrl and a number for that. Shift and a number can press the second bar instead.',
            ['Use Shift', () => this.quick!.useSecond('shift')],
            'Keep Ctrl',
          ),
        );
    });
    floatLayer.classList.add('ni-floats');
    deeds.under = () => this.ui!.under;
  }

  /** Whether the main window is open; it shuts as a fight begins. */
  get reading(): boolean {
    if (!this.ui?.tab) return false;
    if (!this.fight.combat.get(PLAYER).inCombat) return true;
    this.ui.tab = null;
    this.say('A fight: the main window shuts.');
    return false;
  }

  get skin(): SkinId {
    return this.skins.skin;
  }

  set skin(id: SkinId) {
    if (this.ui) this.ui.skin = id;
    else this.skins.skin = id;
  }

  /** Off while the free camera flies. */
  set shown(on: boolean) {
    if (!this.ui || this.ui.el.hidden !== on) return;
    if (!on) this.ui.tab = null;
    this.ui.el.hidden = !on;
  }

  private keyOf(a: Action): string {
    const [keys] = keysAt(this.input.bindings, a);
    return keys ? comboName(keys) : '';
  }

  /** Puts a few words into the messages. */
  say(text: string): void {
    const last = this.said.at(-1);
    if (last?.text === text) last.at = this.now;
    else this.said.push({ text, at: this.now });
    if (this.said.length > MESSAGES.most) this.said.shift();
  }

  /** Tells what happened, where neither a number nor a sign does. */
  take(e: Readonly<CombatEvent>): void {
    const { combat } = this.fight;
    const { group } = this.fight.hud.deeds;
    const name = (id: string) => combat.fighters.get(id)?.name ?? '';
    const ours = (id: string) => id === PLAYER || group?.has(id) === true;
    switch (e.type) {
      case 'death':
        if (e.id !== PLAYER) this.say(`${name(e.id)} falls.`);
        break;
      case 'revive':
        if (e.by) this.say(`${name(e.id)} is raised.`);
        break;
      case 'sleep':
      case 'stun':
      case 'root':
        if (ours(e.id) || ours(e.target)) this.say(`${HELD[e.type]} holds ${name(e.target)}.`);
        break;
      case 'intercept':
        if (ours(e.id)) this.say(`${name(e.id)} takes the blow for ${name(e.friend)}.`);
        break;
    }
  }

  /** Does what the keys and the clicks asked the interface for; before the fight's own frame. */
  act(pressed: ReadonlySet<Action>): void {
    if (!this.ui || pressed.size === 0) return;
    // What a key did shows at once.
    this.drawn = -Infinity;
    const { hud, combat } = this.fight;
    const { deeds, bars } = hud;
    const was = this.ui.tab;
    this.ui.act(pressed);
    if (was !== this.ui.tab && this.quick) this.quick.open = false;
    if (was) {
      // What is in the hand goes to the slot whose key is pressed.
      const at = PLACE_ACTIONS.findIndex((a) => pressed.has(a));
      if (at >= 0 && bars.held) bars.placeHeld(at);
    } else if (pressed.has('clearTarget') && combat.get(PLAYER).target === null)
      deeds.chosen = null;
    if (pressed.has('clearFriend')) deeds.chosen = null;
    if (pressed.has('friendSelf')) deeds.chosen = PLAYER;
    const all = deeds.group?.all ?? [];
    FRIEND_ACTIONS.forEach((a, i) => {
      if (pressed.has(a) && all[i]) deeds.chosen = all[i].id;
    });
    const { chosen } = deeds;
    if (chosen !== null) {
      if (pressed.has('assistFriend')) this.fight.assistWith(chosen);
      if (pressed.has('leadFriend') && chosen !== PLAYER) this.fight.follow(chosen);
    }
    const { quick } = this;
    if (quick && pressed.has('quickbinds')) quick.open = !quick.open;
    if (pressed.has('fullScreen')) void toggleFullScreen();
  }

  // ---- The state.

  private unit(f: Fighter): UnitView {
    return {
      id: f.id,
      name: f.name,
      level: f.spec.level ?? null,
      health: f.full > 0 ? f.health / f.full : 0,
      mana: f.spec.mana ? f.mana / f.fullMana : null,
      fallen: f.dead,
      effects: f.dead ? [] : signsOn(f, this.fight.combat.time).map(effectOf),
    };
  }

  /** The state of this frame; the camera looks along `forward`, and `now` is the page's (s). */
  private view(forward: Readonly<Vec3d>, now: number): GameView {
    const { fight, ground, company } = this;
    const { combat: c, hud } = fight;
    const me = c.get(PLAYER);
    const { deeds } = hud;
    const { group } = deeds;
    const units = new Map<string, UnitView>();
    const unit = (f: Fighter): UnitView => {
      let u = units.get(f.id);
      if (!u) units.set(f.id, (u = this.unit(f)));
      return u;
    };
    const enemy = me.target === null ? null : c.get(me.target);
    const friend = deeds.chosen === PLAYER ? me : deeds.picked;
    const targetOf = (f: Fighter | null, line: string): TargetView | null =>
      f && { ...unit(f), line };
    const { one } = CLASSES[fight.playerClass.class].name;
    const swing = swingLook(c, PLAYER);
    const { assist } = group ?? {};
    const alone = (group?.members.length ?? 0) === 0;
    const members = alone
      ? []
      : group!.all.map((f): MemberView => ({
          ...unit(f),
          leads: assist === f,
          cares: (Object.keys(LETTERS) as Care[])
            .filter((k) => me.cares[k] === f.id)
            .map((k) => LETTERS[k])
            .join(' '),
        }));

    const plates: PlateView[] = [];
    const marks: MarkView[] = [];
    const here = ground.local(me.feet);
    const others = [...c.fighters.values()].filter((f) => f !== me && !f.dead);
    this.look(me, others);
    for (const f of others) {
      if (company.hides(f.id)) continue;
      const away = c.distance(me, f);
      const target = f === enemy || f === friend;
      if (away > PLATES.away && !target) continue;
      const side = c.hostile(me, f) ? 'enemy' : 'friend';
      const there = ground.local(f.feet);
      const bearing = Math.atan2(there.x - here.x, there.y - here.y);
      marks.push({ kind: side, bearing, away, target });
      if (!this.inSight.get(f.id) && !target) continue;
      plates.push({
        id: f.id,
        name: f.name,
        side,
        chief: company.leads(f.id),
        health: unit(f).health,
        away,
        target,
        holds: signsOn(f, c.time)
          .filter((s) => HOLDS.includes(s.id))
          .map(effectOf),
        at: this.head(f.id),
      });
    }

    this.map ??= provingMap(ground);
    const { half } = ground.layout;
    return {
      self: {
        ...unit(me),
        name: `${one[0].toUpperCase()}${one.slice(1)} ${fight.playerClass.level}`,
        points: me.health,
        full: me.full,
        endurance: me.vigor / c.n.vigor.max,
        fighting: me.inCombat,
        cast: castOf(c, me),
        swing: { done: c.swingShare(PLAYER), goes: swing.goes, color: swing.color },
      },
      friend: targetOf(friend, friend && friend !== me ? friendWords(c, me, friend) : ''),
      enemy: targetOf(enemy, enemy ? hud.targetWords(c, me, enemy) : ''),
      group: members,
      plates,
      heading: this.heading(forward),
      zone: this.zone,
      marks,
      quests: SAMPLE_QUESTS,
      sample: true,
      messages: this.said.map((m) => ({ text: m.text, age: now - m.at })),
      map: { ...this.map, x: (here.x + half) / (2 * half), y: (half - here.y) / (2 * half) },
    };
  }

  /** Where the point over a head is on the screen. */
  private readonly head = (id: string): PlateView['at'] => {
    const f = this.fight.combat.fighters.get(id);
    if (!f) return null;
    this.spot.copy(this.company.feetOf(id) ?? f.feet).addScaled(f.up, f.spec.height + OVER);
    return this.fight.project(this.spot);
  };

  private heading(forward: Readonly<Vec3d>): number {
    const { east, north } = this.ground;
    return Math.atan2(forward.dot(east), forward.dot(north));
  }

  /** Looks whether a few of them are in sight, and all of them within a few frames. */
  private look(me: Fighter, others: readonly Fighter[]): void {
    const { sight } = this.fight.combat;
    for (const f of others) if (!this.inSight.has(f.id)) this.inSight.set(f.id, sight(me, f));
    for (let i = 0; i < Math.min(LOOKS, others.length); i++) {
      const f = others[this.looked++ % others.length];
      this.inSight.set(f.id, sight(me, f));
    }
    if (this.inSight.size > 2 * others.length + 8) this.inSight.clear();
  }

  /** Draws it, after the frame's camera is known; `now` in ms. */
  draw(forward: Readonly<Vec3d>, now: number): void {
    if (!this.ui || this.ui.el.hidden) return;
    this.now = now / 1000;
    if (now - this.drawn >= WHOLE) {
      this.drawn = now;
      this.quick?.show();
      if (this.ui.tab) return this.ui.showMain();
      this.ui.show(this.view(forward, this.now), now);
      return;
    }
    if (this.ui.tab) return;
    const { combat } = this.fight;
    this.ui.move({
      heading: this.heading(forward),
      cast: castOf(combat, combat.get(PLAYER)),
      swing: combat.swingShare(PLAYER),
      head: this.head,
    });
  }
}

/** A few words on a friend: how far, and what it does. */
function friendWords(c: ProvingFight['combat'], me: Fighter, f: Fighter): string {
  const cast = castOf(c, f);
  const target = f.target === null ? null : c.fighters.get(f.target);
  const does = f.dead ? '' : cast ? f.casting!.spell.name : target ? `→ ${target.name}` : '';
  return [`${c.distance(me, f).toFixed(0)} m`, does].filter(Boolean).join(' · ');
}
