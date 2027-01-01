/**
 * A simulated hero on the sheet of Freksolm, from level 1 to the chapter's last (WP-3.38): it goes from foe
 * to foe by what each teaches for its way, fights in the game's own rules, rests, and falls where it must.
 * Not a test file itself.
 */
import type { Vec3d } from '@nickelm/wanderglobe/core';
import type { ClassId } from '../src/game/classes';
import { arm } from '../src/game/combat/arm';
import { FREKSOLM, SHEET, SheetHaunts } from '../src/game/director';
import type { Haunt } from '../src/game/director';
import type { KindId } from '../src/game/foes';
import { CLIMB, killWorth, learn } from '../src/game/hero/climb';
import { BEASTS, isBeast } from '../src/game/wolves';
import type { ArmorId, WeaponTypeId } from '../src/game/rules';
import { fightBack, foesArena, testLayout } from './foesArena';

const R = 500_000;

export interface Climber {
  class: ClassId;
  people: string;
  weapons: WeaponTypeId[];
  shield: boolean;
  armor: ArmorId;
}

export interface Ways {
  /** A run from foe to foe is this much longer than the straight line. */
  round: number;
  /** Seconds after each fight: a look about, and what there is to take up. */
  breath: number;
  /** It rests until so much of its health is back. */
  rested: number;
  /** One whose color is worth more than this is left alone. */
  dares: number;
}

export interface Climbed {
  /** Seconds at which each level was reached, from the second on. */
  at: number[];
  kills: number;
  falls: number;
  /** Seconds in fights, on the way and at rest. */
  fighting: number;
  walking: number;
  resting: number;
  waiting: number;
  kinds: Record<string, number>;
  /** Before whom it fell, each with its level and the hero's. */
  before: string[];
}

export function climb(who: Climber, seed: number, ways: Ways, limit = 4 * 3600): Climbed {
  const haunts = new SheetHaunts(FREKSOLM, R);
  const a = foesArena(testLayout(), { seed, chances: true, styles: 'lines' });
  const back = new Map<string, number>();
  const out: Climbed = {
    at: [],
    kills: 0,
    falls: 0,
    fighting: 0,
    walking: 0,
    resting: 0,
    waiting: 0,
    kinds: {},
    before: [],
  };
  let level: number = 1;
  let into = 0;
  let here: Vec3d = haunts.at([0, 0]);
  const home = here.clone();
  const seen = new Set<string>();
  const dress = () =>
    arm(
      a.combat,
      'player',
      { class: who.class, level, people: who.people as never },
      { weapons: who.weapons, shield: who.shield, armor: who.armor },
    );
  const gain = (points: number) => {
    const to = learn(level, into, points);
    for (let l = level; l < to.level; l++) out.at.push(a.combat.time);
    const rose = to.level > level;
    ({ level, into } = to);
    if (rose) {
      dress();
      a.combat.mend('player');
    }
  };
  dress();
  a.combat.mend('player');
  const dirOf = (h: Haunt) => h.dir;
  while (level < CLIMB.last && a.combat.time < limit) {
    const now = a.combat.time;
    const worth = (h: Haunt) => killWorth(level, h.level) * h.count;
    const open = haunts.all
      .filter((h) => !h.beat && (back.get(h.id) ?? 0) <= now)
      .map((h) => {
        const [x, y, z] = dirOf(h);
        const away = Math.hypot(x - here.x, y - here.y, z - here.z) * R * ways.round;
        return { h, away, worth: worth(h) };
      })
      .filter((c) => c.worth > 0 && killWorth(level, c.h.level) <= ways.dares)
      .sort((p, q) => q.worth / (q.away / 9 + 25) - p.worth / (p.away / 9 + 25));
    const next = open[0];
    if (!next) {
      a.run(5);
      out.waiting += 5;
      continue;
    }
    a.place(0, 0, 0);
    a.run(next.away / 9);
    out.walking += next.away / 9;
    here.set(...dirOf(next.h));
    const place = next.h.id.split('.')[1];
    if (!seen.has(place)) {
      seen.add(place);
      gain(CLIMB.place);
    }
    const { kind, count, people, level: theirs } = next.h;
    const from = a.combat.time;
    const events = a.events.length;
    const script = fightBack(a, { pursue: true });
    const over = (all: readonly { alive: boolean }[]) =>
      a.runUntil(180, () => a.player.dead || all.every((w) => !w.alive), script);
    if (isBeast(kind) || kind === 'varg' || kind === 'jattevarg') {
      // Of a herd one turns on who strikes it and the others run: the hunter takes them one by one.
      const herd = isBeast(kind) && BEASTS[kind].shy;
      for (let k = 0; k < (herd ? count : 1) && !a.player.dead; k++) {
        a.place(0, 0, 0);
        if (k > 0) a.run(ways.breath);
        const pack = a.wolves.spawn(a.ground.direction(0, 3), herd ? 1 : count, {
          level: theirs,
          ...(isBeast(kind) ? { beast: kind } : {}),
        });
        a.wolves.observe([
          { type: 'hit', time: from, id: 'player', target: pack.wolves[0].id } as never,
        ]);
        over(pack.wolves);
        a.wolves.dismissPack(pack);
      }
    } else {
      const group = a.spawn(kind as KindId, 0, 5, { count, level: theirs, people });
      over(group.foes);
      a.foes.dismissGroup(group);
    }
    a.stand();
    out.fighting += a.combat.time - from;
    const fell = a.events.slice(events).filter((e) => e.type === 'death' && e.id !== 'player');
    out.kills += fell.length;
    out.kinds[kind] = (out.kinds[kind] ?? 0) + fell.length;
    back.set(next.h.id, a.combat.time + (next.h.people ? SHEET.again.person : SHEET.again.animal));
    if (a.player.dead) {
      out.falls++;
      out.before.push(`${kind} ${theirs} at ${level}`);
      a.combat.revive('player');
      a.combat.clear('player');
      dress();
      a.combat.mend('player');
      here = home.clone();
      a.run(30);
      continue;
    }
    for (const _ of fell) gain(killWorth(level, theirs));
    a.events.length = 0;
    a.run(ways.breath);
    const rest = a.runUntil(120, () => a.player.health >= ways.rested * a.player.full);
    out.resting += ways.breath + (Number.isFinite(rest) ? rest : 120);
  }
  return out;
}
