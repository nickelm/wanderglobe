/**
 * The game's interface over a fight (P-084, WP-2.262), on whatever ground (WP-3.22b): it fills the
 * read-only state that the interface draws (`interface/view.ts`) from the fight and whoever is in it, and
 * answers what of the keys and clicks is the fight's; the rest is `PlayerInterface`'s. The rules are asked
 * here and nowhere in `interface/`. Each page says where one is: the proving ground
 * (`provingInterface.ts`) and the world (`world/worldInterface.ts`).
 *
 * The two targets stand apart: the enemy is the rules' (`Fighter.target`), the friend the player's own
 * choice (`Deeds.chosen`), and neither is let go for the other. Escape lets the enemy go, and with no
 * enemy the friend.
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import { localFrame } from '@nickelm/wanderglobe/edits';
import { callingOf } from '../../game/classes';
import type { Care } from '../../game/classes';
import { conTo } from '../../game/combat';
import type { CombatEvent, Fighter } from '../../game/combat';
import { FRIEND_ACTIONS } from '../input/actions';
import type { Action } from '../input/actions';
import { PLATES } from '../interface/plates';
import type {
  EffectView,
  GameView,
  MarkView,
  MemberView,
  LearnedView,
  Motion,
  PlateView,
  TargetView,
  UnitView,
} from '../interface/view';
import { PLAYER } from './fight';
import type { Fight } from './fight';
import { castOf } from './fightHud';
import { currentCharacter } from '../character/current';
import { signsOn } from './icons';
import type { Sign, SignId } from './icons';
import { classWords, PlayerInterface } from './playerInterface';
import type { Raised } from './playerInterface';
import { swingLook } from './styleText';
import { combatWords } from './combatText';

/** The page's other hosts, as far as the interface asks them. */
export interface Company {
  /** Where one's feet are drawn, planet-centered (m), as of the last frame. */
  feetOf(id: string): Readonly<Vec3d> | undefined;
  /** How tall one is drawn (m), where that is not what the rules have. */
  tallOf(id: string): number | undefined;
  /** Whether one that is there is not to be seen: a draug in its ground. */
  hides(id: string): boolean;
  /** Whether one leads others. */
  leads(id: string): boolean;
  /** Whether one, though an enemy, lets the player be for now. */
  calm?(id: string): boolean;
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
const LETTERS: Readonly<Record<Care, string>> = { guard: 'G', protect: 'P', intercept: 'I' };
/** How far over the feet of a body a name stands, beside its height (m). */
const OVER = 0.3;
/** What the target's line says of one that does not attack unasked. */
const CALM = 'neutral';
/** How many are looked at a frame for whether they are in sight. */
const LOOKS = 4;

const effectOf = ({ id, text }: Sign): EffectView => ({
  id: `sign.${id}`,
  text,
  harms: HARMS.has(id),
});

/** Where one is, and what of it the interface shows. */
export type Here = Pick<GameView, 'zone' | 'place' | 'marks' | 'quests' | 'sample' | 'map' | 'sky'>;

export abstract class GameInterface extends PlayerInterface {
  protected fight!: Fight;
  protected company!: Company;
  private readonly inSight = new Map<string, boolean>();
  private looked = 0;
  private readonly spot = new Vec3d();

  /** Where one is this frame. */
  protected abstract here(): Here;
  /** Where the camera looks, clockwise from north (rad). */
  protected abstract heading(forward: Readonly<Vec3d>): number;

  /** Opens it over the page, once the fight is there. */
  protected over(
    fight: Fight,
    company: Company,
    /** What the main window's pages ask of the page, and its own keys, which a slot may take. */
    more: Pick<Raised, 'bag' | 'train' | 'script' | 'others' | 'keyLines'>,
  ): void {
    this.fight = fight;
    this.company = company;
    const { deeds, bars, refusal, fallen, floatLayer } = fight.hud;
    this.raise({ fight, deeds, bars, ...more }).el.append(refusal, fallen);
    floatLayer.classList.add('ni-floats');
  }

  protected get me(): Fighter {
    return this.fight.combat.get(PLAYER);
  }

  /** Tells what happened, in the tabs that show its kind. */
  take(e: Readonly<CombatEvent>): void {
    const { combat, hud } = this.fight;
    const { group } = hud.deeds;
    const words = combatWords(e, {
      id: PLAYER,
      ours: (id) => id === PLAYER || group?.has(id) === true,
      nameOf: (id) => combat.fighters.get(id)?.name ?? '',
    });
    if (words) this.say(words.text, words.kind, words.strong);
  }

  /** Whether Escape has nothing to let go of: nobody is chosen and nothing of the interface is open. */
  get idle(): boolean {
    return (
      this.ui?.still === true && this.me.target === null && this.fight.hud.deeds.chosen === null
    );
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

  /** Whether an enemy would not attack unasked, and is not in a fight now. */
  private calm(f: Fighter): boolean {
    return !f.dead && !f.inCombat && this.company.calm?.(f.id) === true;
  }

  protected view(forward: Readonly<Vec3d>): GameView {
    const { fight, company } = this;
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
      f && {
        ...unit(f),
        line: this.calm(f) ? [CALM, line].filter(Boolean).join(' · ') : line,
        con: c.hostile(me, f) ? conTo(me, f) : null,
      };
    const one = callingOf(fight.playerClass.class, fight.playerClass.level);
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
    const { east, north } = localFrame(me.up);
    const others = [...c.fighters.values()].filter((f) => f !== me && !f.dead);
    this.look(me, others);
    for (const f of others) {
      if (company.hides(f.id)) continue;
      const away = c.distance(me, f);
      const target = f === enemy || f === friend;
      if (away > PLATES.away && !target) continue;
      const side = c.hostile(me, f) ? 'enemy' : 'friend';
      const to = this.spot.copy(f.feet).sub(me.feet);
      const bearing = Math.atan2(to.dot(east), to.dot(north));
      marks.push({ kind: side, bearing, away, target });
      if (!this.inSight.get(f.id) && !target) continue;
      plates.push({
        id: f.id,
        name: f.name,
        side,
        chief: company.leads(f.id),
        con: side === 'enemy' ? conTo(me, f) : null,
        calm: this.calm(f),
        health: unit(f).health,
        away,
        target,
        holds: signsOn(f, c.time)
          .filter((s) => HOLDS.includes(s.id))
          .map(effectOf),
        at: this.head(f.id),
      });
    }

    if (!me.dead)
      plates.push({
        id: PLAYER,
        name: currentCharacter().appearance.name,
        side: 'self',
        chief: false,
        con: null,
        health: unit(me).health,
        away: 0,
        target: false,
        holds: [],
        at: this.head(PLAYER),
      });

    const here = this.here();
    return {
      ...here,
      self: {
        ...unit(me),
        name: classWords(one, fight.playerClass.level),
        points: me.health,
        full: me.full,
        endurance: me.vigor / c.n.vigor.max,
        fighting: me.inCombat,
        attacking: me.attacking,
        learned: this.learned,
        cast: castOf(c, me),
        swing: { done: c.swingShare(PLAYER), goes: swing.goes, color: swing.color },
      },
      friend: targetOf(friend, friend && friend !== me ? friendWords(c, me, friend) : ''),
      enemy: targetOf(enemy, enemy ? hud.targetWords(c, me, enemy) : ''),
      group: members,
      plates,
      heading: this.heading(forward),
      facing: me.heading,
      marks: [...here.marks, ...marks],
      messages: this.sayings.all,
      time: this.now,
    };
  }

  /** What the player learns here toward its next level, if anything. */
  protected get learned(): LearnedView | null {
    return null;
  }

  /** Where the point over a head is on the screen. */
  private readonly head = (id: string): PlateView['at'] => {
    const f = this.fight.combat.fighters.get(id);
    if (!f) return null;
    const tall = this.company.tallOf(id) ?? f.spec.height;
    this.spot.copy(this.company.feetOf(id) ?? f.feet).addScaled(f.up, tall + OVER);
    return this.fight.project(this.spot);
  };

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
      facing: combat.get(PLAYER).heading,
      cast: castOf(combat, combat.get(PLAYER)),
      swing: combat.swingShare(PLAYER),
      head: this.head,
    };
  }
}

/** A few words on a friend: how far, and what it does. */
function friendWords(c: Fight['combat'], me: Fighter, f: Fighter): string {
  const cast = castOf(c, f);
  const target = f.target === null ? null : c.fighters.get(f.target);
  const does = f.dead ? '' : cast ? f.casting!.spell.name : target ? `→ ${target.name}` : '';
  return [`${c.distance(me, f).toFixed(0)} m`, does].filter(Boolean).join(' · ');
}
