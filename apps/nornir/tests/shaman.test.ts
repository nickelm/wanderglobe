/** The Shaman (WP-2.242; D-1443): its spells against the original's, blight, disease, renewal and cure. */
import { describe, expect, it } from 'vitest';
import {
  build,
  CLASSES,
  healsOf,
  holdsOf,
  illsOf,
  placed,
  placedSecond,
  RENEWAL,
  spellsOf,
  strengthsOf,
} from '../src/game/classes';
import type { Build, Gifts, LineId, Spell, SpellId, Strengthening } from '../src/game/classes';
import { arm, COMBAT } from '../src/game/combat';
import type { CombatEvent, CombatNumbers } from '../src/game/combat';
import { attributeFactor } from '../src/game/rules';
import { foesArena } from './foesArena';

/** No blow breaks off a cast. */
const CALM: CombatNumbers = {
  ...COMBAT,
  casting: { ...COMBAT.casting, interrupted: { ...COMBAT.casting.interrupted, chance: -1 } },
};
const shaman = (level: number, trains: LineId = 'caverns'): Build => ({
  class: 'shaman',
  level,
  trains,
});
const all = (of: Build): Spell[] => [
  ...spellsOf(of),
  ...healsOf(of),
  ...holdsOf(of),
  ...illsOf(of),
  ...strengthsOf(of),
];
const spell = (of: Build, id: SpellId): Spell => {
  const s = all(of).find((x) => x.id === id);
  if (!s) throw new Error(`no ${id} at ${of.level}`);
  return s;
};
const mean = ([a, b]: readonly [number, number]): number => (a + b) / 2;

/** A fighter of a class that stands before a foe, and a friend beside it. */
function field(of: Build = shaman(50), far = 12) {
  const a = foesArena(undefined, { combat: CALM });
  a.place(0, 0, 0);
  const { combat: c, player } = a;
  arm(c, 'player', of, { weapons: ['mace'], shield: false, armor: null } as never);
  c.learn('player', all(of), 9999, false, 999);
  player.mana = 9999;
  const plain = c.playerSpec('x', 'X');
  const put = (id: string, side: 'hostile' | undefined, east: number, north: number) => {
    c.add({ ...plain, id, name: id, level: 50, health: 5000, ...(side ? { side } : {}) });
    const at = player.feet.clone().addScaled(player.forward, north);
    at.x += east;
    c.pose(id, at, Math.PI);
    return c.get(id);
  };
  const foe = put('foe', 'hostile', 0, far);
  a.run(0.5);
  c.select('player', 'foe');
  a.events.length = 0;
  const told = <T extends CombatEvent['type']>(type: T) =>
    a.events.filter((e): e is Extract<CombatEvent, { type: T }> => e.type === type);
  const cast = (id: SpellId, friend: string | null = null) => {
    a.runUntil(4, () => c.checkSpell('player', id, friend) === null);
    expect(c.cast('player', id, friend), id).toBe(true);
    a.runUntil(6, () => player.casting === null);
  };
  return { ...a, c, me: player, foe, put, told, cast };
}

describe('the Shaman', () => {
  it('has the spells of the original, within a tenth and a half of a point', () => {
    // OpenDAoC's Subterranean, Mending and Augmentation: [rank or level, figure].
    const near = (of: (l: number) => number, versions: [number, number][], off = 1.5) => {
      for (const [l, x] of versions)
        expect(Math.abs(of(l) - x), `${l}: ${of(l)} for ${x}`).toBeLessThan(Math.max(off, 0.1 * x));
    };
    const does = (id: SpellId, trains?: LineId) => (l: number) => {
      const of = shaman(l, trains);
      // Without what piety gives, and what little training leaves to chance.
      const s = spell(of, id) as Spell & { damage: readonly [number, number] };
      return mean(s.damage) / attributeFactor(build(of).attributes.piety);
    };
    near(does('stoneBolt'), [
      [7, 45],
      [11, 63],
      [15, 89],
      [20, 114],
      [25, 145],
      [30, 169],
      [35, 201],
      [41, 232],
    ]);
    near(does('stoneStrike'), [
      [7, 29],
      [11, 40],
      [15, 57],
      [20, 73],
      [25, 92],
      [30, 108],
      [35, 128],
      [41, 148],
    ]);
    near(does('blight'), [
      [7, 13],
      [11, 19],
      [15, 27],
      [20, 35],
      [30, 53],
      [41, 73],
      [48, 87],
    ]);
    near(does('blightCloud'), [
      [17, 31],
      [23, 41],
      [29, 53],
      [36, 65],
      [46, 83],
    ]);
    const lasts = (id: SpellId) => (l: number) => {
      const d = spell(shaman(l), id).does as { lasts: number };
      return d.lasts;
    };
    near(lasts('disease'), [
      [5, 60],
      [16, 90],
      [27, 120],
      [37, 150],
      [47, 180],
    ]);
    near(lasts('root'), [
      [6, 24],
      [10, 30],
      [14, 36],
      [19, 43],
      [26, 54],
      [32, 63],
      [39, 73],
      [46, 84],
    ]);
    near(lasts('rootCrowd'), [
      [22, 38],
      [31, 50],
      [39, 60],
      [49, 73],
    ]);
    const heals = (id: SpellId) => (l: number) => spell(shaman(l, 'healing'), id).heals!.points![1];
    near(
      heals('renewal'),
      [
        [9, 30],
        [16, 51],
        [27, 84],
        [43, 132],
      ],
      0.5,
    );
    near(
      heals('groupRenewal'),
      [
        [26, 81],
        [35, 108],
        [46, 141],
      ],
      0.5,
    );
    const gives = (id: SpellId, gift: keyof Gifts, trains: LineId) => (l: number) =>
      (spell(shaman(l, trains), id).does as Strengthening).gives[gift]!;
    near(
      gives('lendInsight', 'acuity', 'strengthening'),
      [
        [12, 22],
        [22, 32],
        [31, 41],
        [42, 52],
      ],
      0.5,
    );
    near(
      gives('lendEdge', 'edge', 'strengthening'),
      [
        [8, 1.3],
        [15, 2],
        [27, 3],
        [44, 4.6],
      ],
      0.12,
    );
    near(
      gives('lendThorns', 'thorns', 'caverns'),
      [
        [5, 1.1],
        [16, 2.1],
        [33, 3.6],
        [43, 4.5],
      ],
      0.12,
    );
  });

  it('has what its sheet says at 50, and none of the Healer’s own', () => {
    const ids = (trains: LineId) => new Set(all(shaman(50, trains)).map((s) => s.id));
    expect([...ids('healing')].sort()).toEqual(
      [
        ...['smallHeal', 'heal', 'groupHeal', 'raise', 'renewal', 'groupRenewal', 'cure'],
        ...['blight', 'disease', 'root'],
        ...['lendArmor', 'lendStrength', 'lendConstitution', 'lendDexterity'],
      ].sort(),
    );
    const cave = ['stoneBolt', 'stoneStrike', 'blightCloud', 'rootCrowd', 'diseaseCloud'];
    for (const id of [...cave, 'lendThorns'] as SpellId[]) expect(ids('caverns')).toContain(id);
    for (const id of ['lendMight', 'lendGrace', 'lendInsight'] as SpellId[])
      expect(ids('strengthening')).toContain(id);
    // Below its class's level it is a seer, who heals and lends.
    expect(all(shaman(4)).some((s) => s.damage || s.does?.kind === 'disease')).toBe(false);
    expect(CLASSES.shaman.role).toBe('healer');
    // Every spell but what it lends has a place on one of the two bars.
    for (const trains of ['healing', 'strengthening', 'caverns'] as const) {
      const spells = all(shaman(50, trains));
      const shown = [...placed(spells), ...placedSecond(spells)];
      for (const s of spells) if (s.does?.kind !== 'strengthen') expect(shown, s.id).toContain(s);
    }
  });

  it('raises less well than a Healer of the same rank', () => {
    const raised = (id: 'priest' | 'shaman') =>
      healsOf({ class: id, level: 50, trains: 'healing' }).find((s) => s.raises)!.raises;
    expect(raised('shaman')).toEqual({ health: 0.3, mana: 0.1 });
    expect(raised('priest')).toEqual({ health: 1, mana: 0.5 });
  });
});

describe('a blight', () => {
  it('does its damage at once and five times more, four seconds apart', () => {
    const f = field();
    f.cast('blight');
    const [first] = f.told('hit');
    expect(first.spell).toBe('blight');
    const from = f.c.time;
    f.run(30);
    const ticks = f.told('bleed');
    expect(ticks.map((t) => t.amount)).toEqual(Array(5).fill(first.amount));
    ticks.forEach((t, i) => expect(t.time - from).toBeCloseTo(4 * (i + 1), 1));
    expect(f.foe.ails.blight).toBeNull();
  });

  it('is one alone: the same again begins anew, and a weaker of another does not take', () => {
    const f = field();
    f.cast('blight');
    f.run(3);
    f.cast('blight');
    const { points } = f.foe.ails.blight!;
    const other = f.put('other', undefined, 1, 0);
    f.c.learn('other', [spell(shaman(10), 'blight')], 999);
    other.target = 'foe';
    f.c.pose('other', other.feet, 0);
    f.run(0.5);
    expect(f.c.cast('other', 'blight')).toBe(true);
    f.run(4);
    expect(f.foe.ails.blight!.points).toBe(points);
    expect(f.foe.ails.blight!.by).toBe('player');
  });

  it('comes to a crowd, as strong at the edge as in the middle', () => {
    const f = field();
    const near = f.put('near', 'hostile', 5, 12);
    const far = f.put('far', 'hostile', 9, 12);
    f.run(0.2);
    f.cast('blightCloud');
    expect(near.ails.blight?.points).toBe(f.foe.ails.blight?.points);
    expect(far.ails.blight).toBeNull();
  });
});

describe('a disease', () => {
  it('slows, weakens, halves heals and keeps health from coming back; no damage ends it', () => {
    const f = field();
    f.cast('disease');
    const { foe, c } = f;
    expect(foe.ails.ill(c.time)).toBe(true);
    expect(foe.speedFactor(c.time)).toBeCloseTo(0.85);
    expect(foe.ails.weaker(c.time)).toBe(0.075);
    f.cast('stoneBolt');
    expect(foe.speedFactor(c.time)).toBeCloseTo(0.85);
    // Out of the fight it stays as hurt as it is.
    const { health } = foe;
    f.run(20);
    expect(foe.inCombat).toBe(false);
    expect(foe.health).toBe(health);
    foe.ails.cure(c.time);
    f.run(1);
    expect(foe.health).toBeGreaterThan(health);
  });

  it('halves what a heal gives a friend, until it is cured', () => {
    const f = field(shaman(50, 'healing'));
    const friend = f.put('friend', undefined, 2, 0);
    const heal = () => {
      friend.health = 1000;
      f.cast('heal', 'friend');
      return friend.health - 1000;
    };
    friend.ails.diseased = f.c.time + 100;
    const ill = heal();
    expect(f.c.cast('player', 'cure', 'friend')).toBe(true);
    f.run(3);
    expect(friend.ails.ill(f.c.time)).toBe(false);
    const [lo, hi] = spell(shaman(50, 'healing'), 'heal').heals!.points!;
    expect(ill).toBeLessThanOrEqual(hi / 2);
    expect(heal()).toBeGreaterThanOrEqual(Math.floor(lo));
  });

  it('comes to all round its caster at once, moving or not, every eight seconds', () => {
    const f = field(shaman(50), 5);
    expect(f.c.cast('player', 'diseaseCloud')).toBe(true);
    expect(f.foe.ails.ill(f.c.time)).toBe(true);
    expect(f.c.checkSpell('player', 'diseaseCloud')?.reason).toBe('cooldown');
  });

  it('ends with breaking free', () => {
    const f = field();
    f.cast('disease');
    f.cast('blight');
    f.foe.spec.breaksFree = true;
    expect(f.c.breakFree('foe')).toBe(true);
    expect([f.foe.ails.ill(f.c.time), f.foe.ails.blight]).toEqual([false, null]);
  });
});

describe('a renewal', () => {
  it('gives its figure five times, and three sevenths of it in a fight', () => {
    const of = shaman(50, 'healing');
    const f = field(of);
    const friend = f.put('friend', undefined, 2, 0);
    friend.spec.regen = 0;
    const [points] = spell(of, 'renewal').heals!.points!;
    friend.health = 1000;
    f.cast('renewal', 'friend');
    f.run(31);
    expect(friend.health).toBe(1000 + 5 * Math.floor(points));
    friend.health = 1000;
    f.cast('renewal', 'friend');
    for (let i = 0; i < 31; i++) {
      friend.lastFight = f.c.time;
      f.run(1);
    }
    expect(friend.health).toBe(1000 + 5 * Math.floor(points * RENEWAL.fighting));
  });
});

describe('what it lends', () => {
  it('makes a caster’s spells harder and its mana more', () => {
    const f = field({ class: 'mage', level: 50, trains: 'bolts' });
    const { me, c } = f;
    const before = me.fullMana;
    const lent = { ...spell(shaman(50, 'strengthening'), 'lendInsight') };
    me.charmed.strengths.lay(
      { ...lent, does: { kind: 'strengthen', gives: { acuity: 60 } } },
      'player',
      c.time,
    );
    expect(me.fullMana).toBe(before + 60);
    const strike = spellsOf({ class: 'mage', level: 50, trains: 'bolts' })[0];
    f.cast('shardStrike');
    const [hit] = f.told('hit');
    const more = attributeFactor(strike.by! + 60) / attributeFactor(strike.by!);
    expect(more).toBeGreaterThan(1.1);
    expect(hit.amount).toBeGreaterThanOrEqual(Math.floor(strike.damage[0] * more));
  });
});

describe('a Shaman in a group', () => {
  const group = (trains: LineId = 'caverns') => {
    const a = foesArena(undefined, { chances: true, styles: 'lines' });
    a.foes.night = true;
    a.place(0, 0, 0);
    a.combat.get('player').spec.health = 5000;
    a.combat.revive('player');
    const [mate] = a.spawn('shaman', 2, -2, {
      count: 1,
      level: 50,
      friendOf: 'player',
      trains,
      people: 'human',
    }).foes;
    a.run(60);
    const [foe] = a.spawn('barsark', 0, 10, { count: 1, level: 50, people: 'human' }).foes;
    const f = a.combat.get(foe.id);
    f.spec.health = f.health = 9000;
    a.events.length = 0;
    const casts = (id: SpellId) =>
      a.events.filter((e) => e.type === 'castEnd' && e.spell === id && e.how === 'done');
    return { a, mate: a.combat.get(mate.id), foe: f, casts };
  };

  it('lays its disease and its blight, and neither again while it lies there', () => {
    const { a, foe, casts } = group();
    a.foes.engage(a.foes.find(foe.id)!, 'player');
    a.combat.engage('player', foe.id);
    a.run(22);
    expect(foe.ails.ill(a.combat.time)).toBe(true);
    expect(casts('disease')).toHaveLength(1);
    expect(casts('blight')).toHaveLength(1);
  });

  it('cures a friend that is diseased', () => {
    const { a, casts } = group('healing');
    const me = a.combat.get('player');
    me.ails.diseased = a.combat.time + 500;
    a.runUntil(10, () => !me.ails.ill(a.combat.time));
    expect(casts('cure')).toHaveLength(1);
  });
});
