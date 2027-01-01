/**
 * The game's interface on the proving ground (P-084, WP-2.262): it fills the read-only state that the
 * interface draws (`interface/view.ts`) from the fight, the foes and the ground, and answers what of the
 * keys and clicks is the fight's; the rest is `PlayerInterface`'s. The rules are asked here and nowhere in `interface/`.
 *
 * The two targets stand apart: the enemy is the rules' (`Fighter.target`), the friend the player's own
 * choice (`Deeds.chosen`), and neither is let go for the other. Escape lets the enemy go, and with no
 * enemy the friend.
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import { CLASSES } from '../../game/classes';
import type { Care } from '../../game/classes';
import { conTo } from '../../game/combat';
import type { CombatEvent, Fighter, SprintEnd } from '../../game/combat';
import type { ProvingGround } from '../../game/proving';
import { FRIEND_ACTIONS } from '../input/actions';
import type { Action } from '../input/actions';
import { PLATES } from '../interface/plates';
import type {
  EffectView,
  GameView,
  MapView,
  MarkView,
  MemberView,
  Motion,
  PlateView,
  TargetView,
  UnitView,
} from '../interface/view';
import { PLAYER } from './fight';
import type { ProvingFight, Trained } from './fight';
import { castOf } from './fightHud';
import type { Bag } from './bag';
import { signsOn } from './icons';
import type { Sign, SignId } from './icons';
import { classWords, PlayerInterface } from './playerInterface';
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
const SPRINT: Readonly<Record<'on' | SprintEnd, string>> = {
  on: 'You sprint.',
  asked: 'You run on.',
  spent: 'You are out of breath.',
  rested: 'You run on.',
  death: '',
};
const LETTERS: Readonly<Record<Care, string>> = { guard: 'G', protect: 'P', intercept: 'I' };
/** How far over the feet of a body a name stands, beside its height (m). */
const OVER = 0.3;
/** How many are looked at a frame for whether they are in sight. */
const LOOKS = 4;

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

export class GameInterface extends PlayerInterface {
  private fight!: ProvingFight;
  private company!: Company;
  private ground!: ProvingGround;
  private zone = '';
  private readonly inSight = new Map<string, boolean>();
  private looked = 0;
  private map: MapView | null = null;
  private readonly spot = new Vec3d();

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
    const { deeds, bars, refusal, fallen, floatLayer } = fight.hud;
    this.raise({ fight, deeds, bars, ...more, others }).el.append(refusal, fallen);
    floatLayer.classList.add('ni-floats');
  }

  protected get me(): Fighter {
    return this.fight.combat.get(PLAYER);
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
      case 'sprint':
        if (e.id === PLAYER) this.say(SPRINT[e.on ? 'on' : e.how]);
        break;
      case 'intercept':
        if (ours(e.id)) this.say(`${name(e.id)} takes the blow for ${name(e.friend)}.`);
        break;
    }
  }

  /** Does what was asked for; before the fight's own frame. */
  override act(pressed: ReadonlySet<Action>): boolean {
    if (!this.ui || pressed.size === 0) return false;
    const { deeds } = this.fight.hud;
    const read = super.act(pressed);
    if (!read && pressed.has('clearTarget') && this.me.target === null) deeds.chosen = null;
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
    return read;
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

  protected view(forward: Readonly<Vec3d>): GameView {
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
      f && { ...unit(f), line, con: c.hostile(me, f) ? conTo(me, f) : null };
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
        con: side === 'enemy' ? conTo(me, f) : null,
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
        name: classWords(one, fight.playerClass.level),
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
      messages: this.messages,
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

  protected motion(forward: Readonly<Vec3d>): Motion {
    const { combat } = this.fight;
    return {
      heading: this.heading(forward),
      cast: castOf(combat, combat.get(PLAYER)),
      swing: combat.swingShare(PLAYER),
      head: this.head,
    };
  }
}

/** A few words on a friend: how far, and what it does. */
function friendWords(c: ProvingFight['combat'], me: Fighter, f: Fighter): string {
  const cast = castOf(c, f);
  const target = f.target === null ? null : c.fighters.get(f.target);
  const does = f.dead ? '' : cast ? f.casting!.spell.name : target ? `→ ${target.name}` : '';
  return [`${c.distance(me, f).toFixed(0)} m`, does].filter(Boolean).join(' · ');
}
