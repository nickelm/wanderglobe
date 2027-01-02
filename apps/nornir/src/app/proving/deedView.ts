/**
 * What a place of the bars does and how it looks (WP-2.244): for each thing one can do, its name, its
 * color, its state as the rules have it now, its wait, and the doing itself. It also holds whom the
 * player has chosen among friends, for that is who a heal or a care goes to.
 */
import { spellName, tending } from '../../game/classes';
import type { Care, LineStyleId, Spell, SpellId } from '../../game/classes';
import { casts, has, itemOf } from '../../game/bars';
import type { Deed, Having, Whom } from '../../game/bars';
import { charmOffered, charmSlotOf, SPELL_COLORS, wanting, isStyle } from '../../game/combat';
import type { AbilityId, CharmSlot, Combat, Fighter, StyleSlot, Wanting } from '../../game/combat';
import { roleOf } from '../../game/group';
import type { Company } from '../../game/group';
import type { PursuitKind } from '../../game/character/pursuit';
import {
  abilityLook,
  heldColor,
  lineStyle,
  SLOT_NAMES,
  slotLook,
  spellLook,
  styleColor,
  styleLook,
} from './styleText';
import type { AbilityLook } from './styleText';
import { itemFacts } from './itemLook';
import type { Bag } from './bag';

const CARE_NAMES: Readonly<Record<Care, string>> = {
  guard: 'Guard',
  protect: 'Protect',
  intercept: 'Intercept',
};
const CARE_TITLES: Readonly<Record<Care, string>> = {
  guard: 'Your shield blocks for your friend',
  protect: 'You take a share of your friend’s threat',
  intercept: 'You take your friend’s next blow',
};
const CHARM_NAMES: Readonly<Record<CharmSlot, string>> = {
  curse: 'Curse',
  ward: 'Ward',
  travel: 'Travel',
};

/** The ways to move by oneself, and what a title says of each. */
export type Moving = 'face' | PursuitKind;
const MOVES: Readonly<Record<Moving | 'engage', readonly [name: string, title: string]>> = {
  face: ['Face', 'you stop, and turn to the enemy'],
  stick: ['Stick', 'you keep near the enemy and face it, until you move'],
  follow: ['Follow', 'you go after your friend, or else the enemy, until you move'],
  engage: ['Stick or face', 'Stick with a melee weapon; Face with spells or a bow'],
};

/** What is said where a key's person is not there. */
const NOBODY: Readonly<Partial<Record<Whom, string>>> = {
  chosen: 'No friend chosen',
  tank: 'No tank in the group',
};
/** What the book calls what chooses for itself, whatever it would choose now. */
const CHOOSES: Readonly<Partial<Record<Deed, string>>> = {
  'charm:curse': 'Any curse',
  'charm:ward': 'Any ward',
  'charm:travel': 'For the road',
  rally: 'For the group',
  buffs: 'All buffs',
  'slot:plain': SLOT_NAMES.plain,
  'slot:place': SLOT_NAMES.place,
  'slot:answer': SLOT_NAMES.answer,
  'slot:follow': SLOT_NAMES.follow,
};

/** How a thing one can do looks now. */
export interface DeedView {
  name: string;
  /** Its color; null for the plain one. */
  color: string | null;
  look: AbilityLook;
  /** The seconds left of its wait, and the whole of it. */
  left: number;
  of: number;
}

export const PLAIN: AbilityLook = {
  cost: '',
  held: false,
  badge: '',
  short: false,
  out: false,
  title: '',
};

const isCurse = (s: Spell): boolean => charmSlotOf(s) === 'curse';

/** Whether a spell goes to an enemy who is one's target. */
const harms = (s: Spell): boolean =>
  !s.own &&
  !!(s.damage || s.shot || s.does?.kind === 'hold' || s.does?.kind === 'disease' || isCurse(s));

/** The name of a spell or a style that one has no more. */
const nameOf = (kind: string, id: string): string =>
  kind === 'spell' ? spellName(id as SpellId) : (lineStyle(id)?.name ?? id);

export class Deeds {
  /** The player's group (WP-2.220). */
  group: Company | null = null;
  /** Who was chosen for the player's heals and cares: a member, or the player; null for none. */
  chosen: string | null = null;
  /** Whose frame the mouse is over, null for none. */
  under: () => string | null = () => null;
  /** Whether the player gives the strengthenings that are wanting, one after another. */
  giving = false;
  /** What the player carries (WP-2.264); null where there is no bag. */
  bag: Bag | null = null;
  /** The weapon the player may change to, for who has two; null for who has not. */
  other: string | null = null;

  constructor(
    private readonly combat: Combat,
    private readonly playerId: string,
    /** Takes the other weapon in hand; says a refusal that no rule told. */
    private readonly host: {
      swap(): void;
      refuse(text: string, action: string): void;
      /** Turns the player to somebody, or sends it after them; and whom it goes after now, if anybody. */
      go?(how: Moving, id: string): void;
      goes?(): { kind: PursuitKind; id: string } | null;
    },
  ) {}

  private get me(): Fighter {
    return this.combat.get(this.playerId);
  }

  private get target(): Fighter | null {
    const { target } = this.me;
    return target === null ? null : this.combat.get(target);
  }

  /** The members of the group, without the player. */
  get friends(): Fighter[] {
    return this.group?.members.map((m) => m.fighter) ?? [];
  }

  /** The member that was chosen, if one was. */
  get picked(): Fighter | null {
    return this.friends.find((f) => f.id === this.chosen) ?? null;
  }

  /** Chooses who the player's heals and cares go to; the same again leaves it to the rule. */
  choose(id: string): void {
    this.chosen = this.chosen === id ? null : id;
  }

  /** Whom the player guards, protects and steps in for: the chosen, or whoever is struck most easily. */
  get caredFor(): string | null {
    const { friends, picked, me } = this;
    if (picked) return picked.id;
    return (
      (this.group?.byWeakness(me)[0] ?? friends.find((f) => !f.dead) ?? friends[0])?.id ?? null
    );
  }

  /** What the player has, for the bars and the book. */
  get having(): Having {
    return {
      spec: this.me.spec,
      lines: this.combat.styles === 'lines',
      swap: this.other !== null,
      items: this.bag?.ids,
    };
  }

  /**
   * Whom a heal for one goes to: the friendly target, else the player (null, D-1511). What one cannot
   * do to oneself goes on to who needs it: a raise to who has fallen, one's own health to who is hurt worst.
   */
  private mended({ raises, heals }: Spell): string | null {
    const { friends, picked } = this;
    if (raises)
      return (picked?.dead ? picked : (friends.find((f) => f.dead) ?? friends[0]))?.id ?? null;
    if (picked || !heals?.own) return picked?.id ?? null;
    const share = (f: Fighter) => f.health / f.full;
    const [most] = friends.filter((f) => !f.dead).sort((a, b) => share(a) - share(b));
    return most?.id ?? null;
  }

  /** The friend that _Wake_ goes to: the chosen, or the first that sleeps; null for none. */
  private sleeper(): string | null {
    const sleeps = (f: Fighter | null) => f?.holds.on('sleep', this.combat.time) === true;
    const { picked } = this;
    return (sleeps(picked) ? picked : this.friends.find(sleeps))?.id ?? null;
  }

  /** The friend a spell goes to; null for one that goes to the target or the player, or for none. */
  private friendFor(spell: Spell): string | null {
    const { does } = spell;
    if (spell.heals || spell.raises) return this.mended(spell);
    if (does?.kind === 'wake') return this.sleeper();
    // A cure and one strengthening, as a heal: to the friendly target, or to oneself.
    const one = does?.kind === 'cure' || (does?.kind === 'strengthen' && !spell.own);
    return one ? (this.picked?.id ?? null) : null;
  }

  /** What is cast for the whole group now, null for who has none. */
  private rallying(): Spell | null {
    const { me, target } = this;
    const { spells = [] } = me.spec;
    if (!tending(spells)) return null;
    const fights = me.inCombat || (target !== null && !target.dead);
    const haste = spells.find((s) => s.id === 'groupHaste');
    return (fights ? haste : undefined) ?? spells.find((s) => s.id === 'travel') ?? haste ?? null;
  }

  /** The strengthening that is wanting next, null for none. */
  private wanting(): Wanting | null {
    return wanting(this.me, this.friends, this.combat.time);
  }

  private spellOf(id: SpellId): Spell | undefined {
    return this.me.spec.spells?.find((s) => s.id === id);
  }

  /** For whom a key can do it: the ways to choose that make a difference, none but the usual for most. */
  whoms(deed: Deed): Whom[] {
    const [kind, what] = deed.split(':');
    const friends: Whom[] = ['chosen', 'tank', 'weakest', 'under'];
    if (kind === 'care') return ['usual', ...friends];
    if (kind === 'style' || kind === 'slot' || deed === 'charm:curse') return ['usual', 'assist'];
    if (kind === 'ability') return isStyle(what as AbilityId) ? ['usual', 'assist'] : ['usual'];
    if (kind !== 'spell') return ['usual'];
    const s = this.spellOf(what as SpellId);
    if (!s) return ['usual'];
    const does = s.does?.kind;
    const one =
      s.raises || (s.heals && s.heals.to !== 'group') || does === 'wake' || does === 'cure';
    if (one || (does === 'strengthen' && !s.own))
      return ['usual', ...friends, ...(s.raises || s.heals?.own ? [] : (['me'] as const))];
    return harms(s) ? ['usual', 'assist'] : ['usual'];
  }

  /** Who that is now, null for nobody. */
  private person(on: Whom, deed: Deed): string | null {
    const { friends, me, picked, playerId } = this;
    switch (on) {
      case 'chosen':
        return picked?.id ?? null;
      case 'me':
        return playerId;
      case 'tank':
        return friends.find((f) => roleOf(f) === 'tank')?.id ?? null;
      case 'under':
        return this.under();
      default: {
        // Whoever is hurt worst; for a care, never oneself.
        const share = (f: Fighter) => f.health / f.full;
        const all = deed.startsWith('care:') ? friends : [me, ...friends];
        return all.filter((f) => !f.dead).sort((a, b) => share(a) - share(b))[0]?.id ?? null;
      }
    }
  }

  /** Does what a key was given to do, for whom it was meant. */
  press(deed: Deed, on: Whom): void {
    if (on === 'usual' || !this.whoms(deed).includes(on)) return this.act(deed);
    if (on === 'assist') {
      const { assist } = this.group ?? {};
      const target = assist && assist !== this.me ? assist.target : null;
      if (target === null) return this.host.refuse('The main assist has no target', deed);
      this.combat.select(this.playerId, target);
      return this.act(deed);
    }
    const who = this.person(on, deed);
    // With the mouse over no frame it is as it always is.
    if (who === null && on === 'under') return this.act(deed);
    if (who === null) return this.host.refuse(NOBODY[on] ?? 'Nobody to help', deed);
    this.act(deed, who);
  }

  /** What _Stick or face_ is for the player now: to stand for who shoots or has spells to cast. */
  private get engages(): 'face' | 'stick' {
    const { spells } = this.me.spec;
    return casts(spells) || spells?.some((s) => s.shot) ? 'face' : 'stick';
  }

  /** What a deed is for the player now: _Stick or face_ is one of the two. */
  as(deed: Deed): Deed {
    return deed === 'engage' ? this.engages : deed;
  }

  /** Whom one would turn to or go after: the enemy; to follow, first the friend. */
  private quarry(how: Moving): Fighter | null {
    return (how === 'follow' ? this.picked : null) ?? this.target;
  }

  private move(how: Moving): void {
    const to = this.quarry(how);
    if (!to) return this.host.refuse('No target', how);
    if (to.dead && how !== 'face') return this.host.refuse('The target is down', how);
    this.host.go?.(how, to.id);
  }

  /** Does what stands on a place, or says why not; to `who` in place of whom it would choose. */
  act(deed: Deed, who: string | null = null): void {
    const { combat: c, playerId: id } = this;
    const [kind, what] = deed.split(':');
    const cast = (s: Spell | null | undefined) => {
      if (s) c.cast(id, s.id, who ?? this.friendFor(s));
    };
    if (!has(this.having, deed)) return this.host.refuse('You cannot do that now', deed);
    switch (kind) {
      case 'spell':
        return cast(this.spellOf(what as SpellId));
      case 'charm':
        return cast(charmOffered(this.me, this.target, what as CharmSlot, c.time));
      case 'rally':
        return cast(this.rallying());
      case 'style':
        return void c.useStyle(id, what as LineStyleId);
      case 'slot': {
        const { style } = slotLook(c, id, what as StyleSlot, '');
        if (style) c.useStyle(id, style.id);
        else c.takeUp(id);
        if (!style) this.host.refuse('No opening for that now', what);
        return;
      }
      case 'ability':
        return void c.use(id, what as AbilityId);
      case 'care': {
        const friend = who ?? this.caredFor;
        if (friend !== null) c.care(id, what as Care, friend);
        else this.host.refuse('Nobody to care for', what);
        return;
      }
      case 'quick':
        return void c.quicken(id);
      case 'surge':
        return void c.surge(id);
      case 'sprint':
        return void c.sprint(id);
      case 'free':
        return void c.breakFree(id);
      case 'target':
        return void c.tab(id);
      case 'attack':
        return void c.attack(id);
      case 'buffs':
        this.giving = !this.giving;
        return;
      case 'swap':
        return this.host.swap();
      case 'item': {
        const no = this.bag!.wear(what);
        if (no) this.host.refuse(no, deed);
        return;
      }
      case 'face':
      case 'stick':
      case 'follow':
        return this.move(kind);
      case 'engage':
        return this.move(this.engages);
    }
  }

  /** The next strengthening that is wanting, until none is, or something ends the round. */
  give(): void {
    const { combat: c, me, playerId } = this;
    if (!this.giving || me.casting) return;
    const next = this.wanting();
    const waits = next && c.checkSpell(playerId, next.spell.id, next.friend)?.reason;
    // Between two casts it stands still for a moment.
    if (waits === 'moving' && me.velocity.length() < 0.1) return;
    this.giving = next !== null && c.cast(playerId, next.spell.id, next.friend);
  }

  /** Its name in the book, where nothing else is called the same. */
  title(deed: Deed): string {
    return CHOOSES[deed] ?? this.view(deed, '').name;
  }

  /** How it looks now, with the key it is on; dim with its name where one cannot do it any more. */
  view(deed: Deed, key: string): DeedView {
    const { combat: c, playerId: id, me } = this;
    const [kind, what] = deed.split(':');
    const plain = (name: string, look: Partial<AbilityLook>, left = 0, of = 1): DeedView => ({
      name,
      color: null,
      look: { ...PLAIN, title: key ? `${name} (${key})` : name, ...look },
      left,
      of,
    });
    const said = (name: string, text: string) => `${name}${key && ` (${key})`}: ${text}`;
    switch (kind) {
      case 'spell': {
        const spell = this.spellOf(what as SpellId);
        return spell ? this.spellView(spell, key) : plain(nameOf(kind, what), { short: true });
      }
      case 'charm': {
        const spell = charmOffered(me, this.target, what as CharmSlot, c.time);
        const name = CHARM_NAMES[what as CharmSlot];
        return spell ? this.spellView(spell, key) : plain(name, { short: true });
      }
      case 'rally': {
        const spell = this.rallying();
        return spell ? this.spellView(spell, key) : plain('Rally', { short: true });
      }
      case 'style': {
        const style = me.spec.styles?.find((s) => s.id === what);
        if (!style) return plain(nameOf(kind, what), { short: true });
        const look = styleLook(c, id, style, key);
        return { ...plain(style.name, look), color: heldColor(style.id) };
      }
      case 'slot': {
        const { name, style, ...look } = slotLook(c, id, what as StyleSlot, key);
        return { ...plain(name, look), color: style && heldColor(style.id) };
      }
      case 'ability': {
        const a = what as AbilityId;
        const left = c.cooldown(id, a);
        const { name, cooldown } = c.n.abilities[a];
        const of = left > c.n.globalCooldown ? cooldown : Math.max(c.n.globalCooldown, cooldown);
        const view = plain(name, abilityLook(c, id, a, key), left, of);
        return { ...view, color: isStyle(a) ? styleColor(a) : null };
      }
      case 'care': {
        const care = what as Care;
        const friend = this.caredFor;
        const on = me.cares[care] !== null;
        const no = on || friend === null ? null : c.checkCare(id, care, friend);
        const look = {
          held: on,
          short: !on && (friend === null || no !== null || !me.spec.cares?.[care]),
          out: no?.reason === 'friendFar',
          title: said(CARE_NAMES[care], CARE_TITLES[care]),
        };
        return care === 'intercept'
          ? plain(CARE_NAMES[care], look, me.interceptAt - c.time, c.n.care.intercept.wait)
          : plain(CARE_NAMES[care], look);
      }
      case 'quick': {
        const { lasts, waits, ready } = c.n.casting.quick;
        const look = {
          held: me.quick || me.casting?.quick === true,
          badge: me.quick ? 'next' : '',
          short: !me.spec.quickCast || c.checkQuick(id) !== null,
          title: said(
            'Quick Cast',
            `a spell within ${ready} s takes ${lasts} s, not interrupted · every ${waits} s`,
          ),
        };
        // What is left of it first, then the wait.
        return me.quick
          ? plain('Quick Cast', look, me.quickUntil - c.time, ready)
          : plain('Quick Cast', look, me.quickAt - c.time, waits);
      }
      case 'surge': {
        const { lasts, speed } = c.n.surge;
        const run = me.surging === null ? 0 : me.surging - c.time;
        const look = {
          held: run > 0,
          short: !me.spec.surge || (run <= 0 && c.checkSurge(id) !== null),
          title: said(
            'Charge',
            `+${Math.round(100 * (speed - 1))}% speed · ${lasts} s · no slow, no stun`,
          ),
        };
        // What is left of the run first, then the wait.
        return run > 0
          ? plain('Charge', look, run, lasts)
          : plain('Charge', look, me.surgeAt - c.time, c.surgeWait(id));
      }
      case 'sprint': {
        const { speed, costs } = c.n.sprint;
        const share = Math.round(100 * (speed - 1));
        return plain('Sprint', {
          held: me.sprinting,
          short: !me.sprinting && c.checkSprint(id) !== null,
          title: said('Sprint', `+${share}% speed · ${costs} endurance a second while you run`),
        });
      }
      case 'attack':
        return plain('Attack', {
          held: me.attacking,
          badge: me.attacking ? 'on' : '',
          title: said('Attack', 'you swing at your target by yourself, or leave off'),
        });
      case 'free': {
        const { waits } = c.n.free;
        const look = {
          short: !me.spec.breaksFree || c.checkFree(id) !== null,
          title: said(
            'Break free',
            `ends sleep, stun, root, slows, curses, wounds and illness · every ${waits / 60} min`,
          ),
        };
        return plain('Break free', look, me.freeAt - c.time, waits);
      }
      case 'buffs':
        return this.buffsView(key);
      case 'swap':
        return plain(this.other ?? 'Other weapon', { short: !this.other });
      case 'item': {
        const item = this.bag?.find(itemOf(deed)!);
        if (!item) return plain('An item you no longer have', { short: true });
        const held = this.bag!.wears(item.id);
        return plain(item.name, { held, title: said(item.name, itemFacts(item).join(' · ')) });
      }
      case 'face':
      case 'stick':
      case 'follow':
      case 'engage': {
        const [name, title] = MOVES[kind];
        const how = kind === 'engage' ? this.engages : kind;
        const now = this.host.goes?.() ?? null;
        const held = now?.kind === how;
        const after = held ? ` · now ${c.get(now.id).name}` : '';
        return plain(name, { held, title: said(name, title) + after });
      }
      default:
        return plain('Target', {});
    }
  }

  private spellView(spell: Spell, key: string): DeedView {
    const { combat: c, me, playerId } = this;
    const friend = this.friendFor(spell);
    const look = spellLook(c, playerId, spell, key, friend);
    const kind = spell.does?.kind;
    if (me.charmed.chant?.spell.id === spell.id) Object.assign(look, { held: true, badge: 'on' });
    // Nobody needs it.
    const ill = friend === null ? me : c.get(friend);
    if (kind === 'wake' && friend === null) look.short = true;
    if (spell.does?.kind === 'cure')
      look.short ||= !(ill.ails.ill(c.time) || (spell.does.blights && ill.ails.blight));
    const on = this.target;
    // Too far is told on the run too, where the spell waits for the feet first.
    const to = harms(spell) ? on : friend === null ? null : c.get(friend);
    if (!look.off && to && !to.dead && c.distance(me, to) > spell.range) look.off = 'far';
    if (kind === 'hold' && on && !on.dead && c.hostile(me, on) && c.wouldHold(on.id, spell) <= 0)
      Object.assign(look, { short: true, badge: 'immune' });
    // The wait after an interruption, which Quick Cast passes over, or the spell's own.
    const broken = spell.does || me.quick ? 0 : me.castAt - c.time;
    const own = (me.spellAt.get(spell.id) ?? 0) - c.time;
    const [left, of] =
      own > broken ? [own, spell.waits ?? 1] : [broken, c.n.casting.interrupted.waits];
    return { name: spell.name, color: SPELL_COLORS[spell.id].body, look, left, of };
  }

  private buffsView(key: string): DeedView {
    const { combat: c, me, playerId } = this;
    const next = this.wanting();
    const most = me.spec.concentration ?? 0;
    const look = next ? spellLook(c, playerId, next.spell, key, next.friend) : null;
    const to = next?.friend ? c.get(next.friend).name : 'yourself';
    return {
      name: 'Buffs',
      color: SPELL_COLORS.haste.body,
      look: {
        cost: most > 0 ? `${c.holding(playerId)}/${most}` : (look?.cost ?? ''),
        held: this.giving,
        badge: this.giving ? 'on' : next ? '' : 'all',
        short: !next || look!.short,
        out: look?.out ?? false,
        title: look ? `${look.title} · on ${to}` : `Nothing is wanting${key && ` (${key})`}`,
      },
      left: 0,
      of: 1,
    };
  }
}
