/**
 * The styles in the fight's interface (WP-2.173, `styleText.ts`), without a page: the switch and the
 * address, what a button and the line of the swing show under each rule, a hit's number and its
 * parts; and what else listens to the fight, that one blow with a style is drawn as one.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { StyleTraces } from '../src/app/fx/styleTraces';
import { FightView } from '../src/app/proving/fightView';
import { asksFresh } from '../src/app/proving/session';
import { styleRow } from '../src/app/proving/styleRow';
import {
  abilityHelp,
  abilityHelpTouch,
  abilityLook,
  hitWords,
  styleColor,
  stylesOf,
  swingLook,
  withStyles,
} from '../src/app/proving/styleText';
import { CombatDrive } from '../src/game/animation';
import type { ActorDrive } from '../src/game/animation';
import { Combat, playerSwing, SHAPE_RULE, ShapeClock } from '../src/game/combat';
import type { AbilityId, CombatEvent, StyleMode } from '../src/game/combat';

const DT = 1 / 60;
type Hit = Extract<CombatEvent, { type: 'hit' }>;

/** The player and one that never strikes, `y` m north of it. */
function duel(styles: StyleMode, y = 1.4) {
  const combat = new Combat({ seed: 1983, attempt: 1, styles });
  const player = combat.add(combat.playerSpec());
  combat.add({
    id: 'foe',
    name: 'Foe',
    side: 'hostile',
    health: 1e6,
    radius: 0.35,
    height: 1.8,
    regen: 0,
  });
  const stand = (d: number) => {
    combat.pose('player', new Vec3d(0, 0, 1e6), 0);
    combat.pose('foe', new Vec3d(0, d, 1e6), Math.PI);
  };
  stand(y);
  const events: CombatEvent[] = [];
  const run = (seconds: number) => {
    for (let k = 0; k < Math.round(seconds / DT); k++) combat.step(DT);
    events.push(...combat.drain());
  };
  const look = (a: AbilityId) => abilityLook(combat, 'player', a, '1');
  return { combat, player, stand, events, run, look };
}

describe('the switch between the rules', () => {
  it('is the lines’ unless the address asks for another, and begins no new attempt', () => {
    const of = (q: string) => stylesOf(new URLSearchParams(q));
    expect(['', 'styles=once', 'styles=', 'styles=x', 'styles=swing'].map(of)).toEqual([
      'lines',
      'atOnce',
      'lines',
      'lines',
      'swing',
    ]);
    expect(asksFresh(new URLSearchParams('styles=swing'))).toBe(false);
  });

  it('goes into a copied address as it is now, whatever the page was opened with', () => {
    const copied = (from: string, mode: StyleMode) => {
      const url = new URL(`https://x.y/proving.html${from}`);
      withStyles(url, mode);
      return url.search;
    };
    expect(copied('', 'lines')).toBe('');
    expect(copied('', 'atOnce')).toBe('?styles=once');
    expect(copied('?seed=7', 'swing')).toBe('?seed=7&styles=swing');
    expect(copied('?styles=swing', 'swing')).toBe('?styles=swing');
    expect(copied('?styles=swing', 'atOnce')).toBe('?styles=once');
    expect(copied('?styles=swing', 'lines')).toBe('?styles=lines');
  });

  it('is told in the help line', () => {
    expect(abilityHelp('lines')).toMatch(/^1 to 4 hold a style/);
    expect(abilityHelp('atOnce')).toBe('1 2 3 abilities');
    expect(abilityHelp('swing')).toMatch(/1 2 hold a style for the next swing, again to let it go/);
    // The other buttons a thumb has are not the styles'.
    expect(abilityHelpTouch('atOnce')).toBe('Strike and Hamstring cut strike at once');
    expect(abilityHelpTouch('swing')).toMatch(/^Tap Strike or Hamstring cut to hold it/);
  });
});

/** As much of a page's element as the panel's rows use. */
class El extends EventTarget {
  textContent = '';
  title = '';
  className = '';
  readonly children: El[] = [];
  readonly attributes = new Map<string, string>();
  readonly on = new Set<string>();
  readonly classList = {
    toggle: (c: string, on: boolean) => void (on ? this.on.add(c) : this.on.delete(c)),
  };
  append(...all: El[]) {
    this.children.push(...all);
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  /** Sends it an event; whether the browser goes on with what it does by itself. */
  send(type: string): boolean {
    return this.dispatchEvent(new Event(type, { cancelable: true }));
  }
}

describe('the panel’s row Styles', () => {
  afterEach(() => void vi.unstubAllGlobals());

  it('switches on a tap, and not where the touch scrolls the panel', () => {
    vi.stubGlobal('document', { createElement: () => new El() });
    const { combat, player } = duel('swing');
    const row = styleRow(combat) as unknown as El;
    const [, , once, swing] = row.children;
    const lit = () => [once, swing].map((b) => b.on.has('active'));
    expect([once.textContent, swing.textContent, ...lit()]).toEqual([
      'At once',
      'Swing',
      false,
      true,
    ]);
    combat.use('player', 'strike');

    // What a browser sends for a touch that becomes a scroll.
    for (const type of ['pointerdown', 'touchstart', 'pointermove', 'pointercancel'])
      once.send(type);
    expect([combat.styles, player.held, ...lit()]).toEqual(['swing', 'strike', false, true]);

    // A tap: the button takes no focus, or the next Space would press it again.
    once.send('pointerdown');
    expect(once.send('mousedown')).toBe(false);
    once.send('click');
    expect([combat.styles, player.held, ...lit()]).toEqual(['atOnce', null, true, false]);
    expect(once.attributes.get('aria-pressed')).toBe('true');

    // The rule that is on already, pressed again, lets nothing go.
    swing.send('click');
    combat.use('player', 'strike');
    swing.send('click');
    expect([combat.styles, player.held]).toEqual(['swing', 'strike']);
  });
});

describe('a style’s button with the swing', () => {
  it('is lit while it is held, says whether it goes or waits, and goes out again', () => {
    const a = duel('swing', 30);
    expect(a.look('strike')).toMatchObject({ held: false, badge: '', short: false, out: false });
    expect(a.look('strike').title).toBe(
      'Strike (1): goes with your next swing and adds 115–161, for 35 vigor as it lands',
    );
    a.combat.use('player', 'strike');
    // Nobody to strike, and then one too far off: it waits, and nothing is red.
    expect(a.look('strike')).toMatchObject({ held: true, badge: 'waits', out: false });
    a.combat.select('player', 'foe');
    expect(a.look('strike')).toMatchObject({ held: true, badge: 'waits', out: false });
    a.stand(1.4);
    expect(a.look('strike')).toMatchObject({ held: true, badge: 'next' });
    expect(a.look('strike').title).toMatch(/Press again to let it go$/);
    // Another takes its place.
    a.combat.use('player', 'hamstring');
    expect([a.look('strike').held, a.look('hamstring').held]).toEqual([false, true]);
    a.combat.use('player', 'hamstring');
    expect(a.look('hamstring')).toMatchObject({ held: false, badge: '' });
    expect(a.look('hamstring').title).toMatch(/next swing and slows, for 25 vigor/);
  });

  it('is dim only where the vigor will not suffice by the swing, whatever Second wind started', () => {
    const a = duel('swing');
    a.combat.select('player', 'foe');
    a.run(DT);
    a.combat.use('player', 'secondWind');
    expect(a.combat.cooldown('player', 'strike')).toBe(0);
    expect(a.look('strike').short).toBe(false);
    // 3.5 s to the next swing bring back 35.
    a.player.vigor = 1;
    expect(a.look('strike').short).toBe(false);
    a.run(1);
    a.player.vigor = 1;
    expect([a.look('strike').short, a.look('hamstring').short]).toEqual([true, false]);
    a.combat.use('player', 'strike');
    a.run(0);
    expect(a.events.findLast((e) => e.type === 'refused')).toMatchObject({
      text: 'Not enough vigor by the next swing',
    });
    a.combat.hurt('player', 1e6);
    expect(a.look('hamstring').short).toBe(true);
  });

  it('has the cost of the swing it would go with, by the weapon, the haste and the rule', () => {
    const a = duel('swing');
    const costs = () => [
      a.look('strike').cost,
      a.look('hamstring').cost,
      a.look('secondWind').cost,
    ];
    expect(costs()).toEqual(['35', '25', '']);
    a.combat.wield('player', playerSwing(['maul'], 'human'));
    expect(costs()).toEqual(['53', '38', '']);
    expect(a.look('strike').title).toMatch(/, for 53 vigor as it lands$/);
    new ShapeClock(SHAPE_RULE, a.player).take(0, 'wolf');
    expect(costs()).toEqual(['35', '25', '']);
    a.combat.wield('player', playerSwing(['dagger'], 'human'));
    expect(costs()).toEqual(['15', '11', '']);
    // At once it is one figure for every weapon and every haste.
    a.combat.setStyles('atOnce');
    expect(costs()).toEqual(['35', '25', '']);
  });

  it('says short where a heavier weapon has made the held style too dear for its swing', () => {
    const a = duel('swing');
    a.combat.select('player', 'foe');
    a.run(DT);
    a.player.vigor = 5;
    a.combat.use('player', 'strike');
    expect(a.look('strike')).toMatchObject({ held: true, badge: 'next', short: false });
    a.combat.wield('player', playerSwing(['maul'], 'human'));
    expect(a.look('strike')).toMatchObject({ held: true, badge: 'short', short: true, cost: '53' });
  });

  it('is as it was where styles strike at once', () => {
    const a = duel('atOnce', 30);
    expect(a.look('strike')).toMatchObject({ held: false, badge: '', short: false, out: true });
    a.combat.select('player', 'foe');
    expect(a.look('strike').out).toBe(true);
    a.stand(1.4);
    expect(a.look('strike').out).toBe(false);
    expect(a.look('strike').title).toBe(
      'Strike (1): strikes at once, beside the swing, for 35 vigor',
    );
    a.player.vigor = 20;
    expect(a.look('strike').short).toBe(true);
    expect(a.look('secondWind')).toMatchObject({ short: false, out: false });
  });
});

describe('the line of the swing', () => {
  it('has the color of the style that goes with it, and none otherwise', () => {
    const a = duel('swing');
    expect(swingLook(a.combat, 'player')).toEqual({ goes: false, trial: true, color: null });
    a.combat.select('player', 'foe');
    a.run(1);
    a.combat.use('player', 'hamstring');
    expect(swingLook(a.combat, 'player')).toEqual({
      goes: true,
      trial: true,
      color: styleColor('hamstring'),
    });
    expect(styleColor('strike')).not.toBe(styleColor('hamstring'));
    a.combat.setStyles('atOnce');
    expect(swingLook(a.combat, 'player')).toEqual({ goes: true, trial: false, color: null });
  });
});

describe('a hit in words', () => {
  const { combat } = duel('swing');
  const of = (e: Partial<Hit>) => hitWords({ amount: 67, ability: 'strike', ...e } as Hit, combat);

  it('is one number, with the style’s part beside it', () => {
    expect(of({ style: 35 })).toEqual({
      amount: '67',
      part: 'Strike +35',
      color: styleColor('strike'),
      log: 'Strike 67 (35 of it the style)',
    });
    expect(of({ style: 60, amount: 118, critical: true }).log).toBe(
      'Strike 118 (60 of it the style) critical',
    );
    // The cut adds nothing, and a plain blow has no style.
    expect(of({ ability: 'hamstring', amount: 32, style: 0 })).toMatchObject({
      part: '',
      log: 'Hamstring cut 32',
    });
    expect(of({ ability: 'auto', amount: 32 })).toMatchObject({
      part: '',
      color: null,
      log: 'Blow 32',
    });
    // At once a style is all of its hit.
    expect(of({ amount: 35 })).toMatchObject({ part: '', color: null, log: 'Strike 35' });
  });
});

describe('one blow is drawn as one', () => {
  /** Bursts at the struck and the attacker's acts over one swing with `ability`. */
  const drawn = (styles: StyleMode, ability: 'strike' | 'hamstring') => {
    const a = duel(styles);
    if (styles === 'swing') a.combat.use('player', ability);
    a.combat.select('player', 'foe');
    if (styles === 'atOnce') a.combat.use('player', ability);
    a.run(1);
    const body = (z: number) => ({
      feet: new Vec3d(0, 6e6, z),
      up: new Vec3d(0, 1, 0),
      radius: 0.35,
      height: 1.8,
    });
    const traces = new StyleTraces((id) => body(id === 'foe' ? 1.4 : 0));
    let bursts = 0;
    const inside = traces as unknown as { burst: (...args: unknown[]) => void };
    const burst = inside.burst.bind(traces);
    inside.burst = (...args) => {
      bursts++;
      burst(...args);
    };
    traces.frame(DT, a.events, a.combat.time);
    const acts = new CombatDrive({ id: 'player' });
    const drive = { events: [] as { type: string }[] } as unknown as ActorDrive;
    for (const e of a.events) acts.take(e, drive);
    traces.dispose();
    const view = new FightView(a.combat, []);
    view.apply(a.events, 'player');
    return {
      a,
      bursts,
      lunge: view.playerLean.v,
      blows: drive.events.filter((e) => e.type === 'attack'),
    };
  };

  it('a cut with the swing has one burst, though it tells of a hit and of a slow', () => {
    const { a, bursts, blows, lunge } = drawn('swing', 'hamstring');
    expect(a.events.filter((e) => e.type === 'hit').length).toBe(1);
    expect(a.events.filter((e) => e.type === 'slow')).toMatchObject([{ hit: true }]);
    expect(bursts).toBe(1);
    expect(lunge).toBe(drawn('swing', 'strike').lunge);
    // The clip of the style, and it lands with the swing.
    expect(blows).toEqual([{ type: 'attack', windup: 0.35, variant: 2 }]);
  });

  it('a Strike has one too, and at once the swing and the style are two blows as before', () => {
    expect(drawn('swing', 'strike')).toMatchObject({
      bursts: 1,
      blows: [{ type: 'attack', windup: 0.35, variant: 3 }],
    });
    const once = drawn('atOnce', 'hamstring');
    expect(once.a.events.find((e) => e.type === 'slow')).not.toHaveProperty('hit');
    expect([once.bursts, once.blows.length]).toEqual([1, 2]);
  });
});
