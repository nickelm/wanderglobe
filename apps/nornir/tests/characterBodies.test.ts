/**
 * How bodies that are not the clips' own stand and move (P-051), on the committed files: the troll
 * with its long weapons, short legs on a slope, everyone at ease, and who falls in the water.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { CharacterAssets, CharacterFrame } from '../src/app/character/assets';
import { bodyProportions, carriageOf } from '../src/app/character/carriage';
import type { MeshLibrary } from '../src/app/character/library';
import { CharacterAnimator, createDrive } from '../src/game/animation';
import type { ActorDrive, ClipSet } from '../src/game/animation';
import { defaultAppearance } from '../src/game/character/appearance';
import type { Appearance } from '../src/game/character/appearance';
import { PEOPLES, peopleById } from '../src/game/character/peoples';
import type { People } from '../src/game/character/peoples';
import { shapeBody, shapeById, SHAPES } from '../src/game/character/shapes';
import { SHAPE_GIFTS } from '../src/game/combat';
import { FOES, foeSwing, foeVariant } from '../src/game/foes';
import { hasted } from '../src/game/rules';
import { checkClothes } from '../tools/characters/checksClothes';
import { plainBody, shapedBody } from '../tools/characters/checksBodies';
import { moveSlidesOf } from '../tools/characters/checksFeet';
import { heldGrips } from '../tools/characters/checksGrip';
import {
  antlersHit,
  armsInHead,
  heldDepths,
  heldFound,
  pressed,
  tusksHit,
} from '../tools/characters/checksHeld';
import { loadForChecks } from '../tools/characters/checksLoad';
import { touchingPairs } from '../tools/characters/checksOutfits';

const DT = 1 / 60;
/** The clips a body plays: its people's own, or everyone's. */
const clipsFor = (f: CharacterFrame, a: Appearance): ClipSet => f.own[a.people] ?? f.clips;
let assets: CharacterAssets;
let library: MeshLibrary;
beforeAll(async () => {
  ({ assets, library } = await loadForChecks());
}, 60_000);

/** A people's body on ground that rises by these much a meter to its left and ahead. */
function body(people: People, slope: readonly [number, number] = [0, 0]) {
  const a = defaultAppearance(people, assets.available);
  const frame = assets.frames[a.body.frame];
  const set = clipsFor(frame, a);
  const actor = new CharacterAnimator(set, {
    proportions: bodyProportions(frame.rig, a, people, frame.measures),
    carriage: carriageOf(frame.rig, people) ?? undefined,
  });
  const drive = createDrive();
  const [x0, z0] = slope;
  const l = Math.hypot(1, x0, z0);
  drive.probe = (x, z, o) => {
    o.height = x * x0 + z * z0;
    [o.nx, o.ny, o.nz] = [-x0 / l, 1 / l, -z0 / l];
    return true;
  };
  const run = (s: number, each?: () => void) => {
    for (let k = 0; k < Math.round(s / DT); k++) {
      actor.update(drive, DT);
      each?.();
    }
  };
  return { actor, drive, run };
}

const at = (a: CharacterAnimator, bone: number): number[] =>
  [0, 1, 2].map((k) => a.model.t[bone * 3 + k]);
const angle = (a: number[], b: number[], c: number[]): number => {
  const [u, v] = [b.map((x, k) => x - a[k]), c.map((x, k) => x - b[k])];
  const dot = u.reduce((s, x, k) => s + x * v[k], 0);
  return (Math.acos(dot / Math.hypot(...u) / Math.hypot(...v)) * 180) / Math.PI;
};
/** How far each knee is bent (degrees). */
const knees = (a: CharacterAnimator): number[] =>
  (['L', 'R'] as const).map((s) => {
    const { thigh, calf, foot } = a.rig.legs[s];
    return angle(at(a, thigh), at(a, calf), at(a, foot));
  });

describe('a beast on two legs', () => {
  it.each([
    ['bear', 'vatte', 0.95],
    ['bear', 'human', 1.75],
    ['bear', 'troll', 3.2],
    ['wolf', 'alv', 2.05],
    ['wolf', 'troll', 3.2],
    ['boar', 'vatte', 0.95],
    ['boar', 'human', 1.75],
    ['boar', 'troll', 3.2],
    ['stag', 'vatte', 0.95],
    ['stag', 'human', 1.75],
    ['stag', 'troll', 3.2],
  ])(
    'keeps what a bärsärk swings out of its belly and its legs: a %s, %s, %f m',
    async (shape, people, tall) => {
      for (const weapon of ['oneHanded', 'twoHanded', 'staff'] as const)
        for (const h of await heldDepths(
          assets,
          library,
          shapedBody(shape, people, tall),
          weapon,
        )) {
          const what = `${weapon}, ${h.doing}, ${h.at.toFixed(2)} s, ${h.bone}`;
          // On its way to the hip and back a blade goes through the fur of the flank, 0.05 thick
          // where the beast is as it was made and thicker on a larger one: 0.167 at the most, as
          // the largest sheathes one sword, which no bärsärk does.
          const fur = Math.max(1, tall / shapeById(shape)!.made);
          const most = /draw|sheathe/.test(h.doing) ? 0.125 : 0.045;
          expect(h.depth, what).toBeLessThan(most * fur);
        }
    },
    120_000,
  );

  it.each(
    SHAPES.flatMap((s) =>
      (
        [
          ['vatte', 0.95],
          ['dvarg', 1.25],
          ['human', 1.75],
          ['human', 1.8],
          ['alv', 2.05],
          ['troll', 3.2],
        ] as const
      ).map(([people, tall]) => [s.id, people, tall] as const),
    ),
  )(
    'does not slide on its feet at the pace of whoever took it: a %s, %s, %f m',
    (shape, people, tall) => {
      // Up to 0.2 m a step before a body broke into a run or did not, and stayed between the two.
      for (const m of moveSlidesOf(assets, shapedBody(shape, people, tall)))
        expect(m.mean, m.move).toBeLessThan(0.05);
    },
  );

  it.each([
    ['bear', 'vatte', 0.95],
    ['bear', 'human', 1.75],
    ['bear', 'troll', 3.2],
    ['wolf', 'vatte', 0.95],
    ['wolf', 'human', 1.75],
    ['wolf', 'troll', 3.2],
    ['boar', 'vatte', 0.95],
    ['boar', 'human', 1.75],
    ['boar', 'troll', 3.2],
    ['stag', 'vatte', 0.95],
    ['stag', 'human', 1.75],
    ['stag', 'troll', 3.2],
  ])(
    'keeps two weapons out of its arms and its head, as a bärsärk fights, and of each other: a %s, %s, %f m',
    async (shape, people, tall) => {
      const who = shapedBody(shape, people, tall);
      const fur = Math.max(1, tall / shapeById(shape)!.made);
      for (const weapon of ['axes', 'swords'] as const) {
        const { depths, pairs } = await heldFound(assets, library, who, weapon);
        for (const h of depths) {
          const what = `${weapon}, ${h.hand}, ${h.doing}, ${h.at.toFixed(2)} s, ${h.bone}`;
          // It changes with them in its hands. Only one drawn to look at in the shape takes them from
          // its hips, across a trunk twice as thick as what the clip was made on: 0.31 on the largest (D-1219).
          const most = /draw|sheathe/.test(h.doing) ? 0.23 : 0.045;
          expect(h.depth, what).toBeLessThan(most * fur);
          // The weapons go up past its head and come down into a blow past it. Two places are known
          // where they do not: the breath before the roar, 0.24 on the largest, which is the
          // person's and never seen of the beast, and a long blade in the guard, which no bärsärk
          // puts up.
          if (!/breath|block/.test(h.doing)) expect(h.head, what).toBeLessThan(0.02);
        }
        for (const p of pairs) {
          expect(p.passes, `${weapon}, ${p.doing}`).toBe(0);
          expect(p.stretch, `${weapon}, ${p.doing}`).toBeLessThan(0.06);
        }
      }
      // Nor do its arms go into its head as they are thrust up.
      const arms = await armsInHead(assets, library, who);
      expect(arms.depth, `${arms.doing}, ${arms.at.toFixed(2)} s`).toBeLessThan(0.02);
    },
    120_000,
  );

  it.each([
    ['vatte', 0.95],
    ['troll', 3.2],
  ])(
    'keeps two weapons off its tusks as a boar strikes and roars: %s, %f m',
    async (people, tall) => {
      for (const weapon of ['axes', 'swords'] as const) {
        const hits = await tusksHit(assets, library, shapedBody('boar', people, tall), weapon);
        // The same two places as for its head: the breath before the roar and the guard.
        const known = /^(breath|block|unblock)$/;
        expect(hits.filter((h) => !known.test(h.doing))).toEqual([]);
        // It does find one where there is one.
        expect(hits.some((h) => h.doing === 'block')).toBe(true);
      }
    },
    60_000,
  );

  it.each([
    ['vatte', 0.95],
    ['troll', 3.2],
  ])(
    'keeps its antlers off its weapons, its arms and its back, as a stag: %s, %f m',
    async (people, tall) => {
      const who = shapedBody('stag', people, tall);
      // With two weapons in the roar and in each blow out of it as well, which only they have.
      for (const weapon of ['shielded', 'axes', 'swords'] as const)
        expect(await antlersHit(assets, library, who, weapon), weapon).toEqual([]);
      // The broad head of a mace, at the size it is drawn (D-1219), brushes them for a frame.
      for (const h of await antlersHit(assets, library, who, 'mace'))
        expect(h.touch, `mace, ${h.doing}`).toBeLessThan(0.02);
      // A long haft goes over the middle of the head as its third blow is drawn back, where no
      // antlers have room: a known fault, for a moment and nowhere else.
      const long = await antlersHit(assets, library, who, 'twoHanded');
      expect(long.map((h) => h.doing)).toEqual(['attack 3']);
      expect(long[0].touch).toBeLessThan(0.1);
    },
    240_000,
  );

  it.each([
    ['vatte', 0.95],
    ['dvarg', 1.25],
    ['human', 1.75],
    ['alv', 2.05],
    ['troll', 3.2],
  ])(
    'keeps them out of itself and of each other as a wolf that strikes at its rage’s pace: %s, %f m',
    async (people, tall) => {
      // The quickest there is: a sword and a dagger, in the shape's haste (WP-2.172).
      const n = FOES.variants[foeVariant('ulvhedin', people, 'human')];
      const { interval, windup } = foeSwing(n, peopleById(people)!, ['sword', 'dagger']);
      const every = hasted(interval, SHAPE_GIFTS.wolf.swift!);
      const who = shapedBody('wolf', people, tall);
      const fur = Math.max(1, tall / shapeById('wolf')!.made);
      for (const weapon of ['swords', 'daggered'] as const) {
        const acts = pressed(every, windup);
        const { depths, pairs } = await heldFound(assets, library, who, weapon, undefined, acts);
        expect(pairs).toHaveLength(acts.length);
        // As at the calm pace: what goes over from a blow into the next goes through nothing either.
        for (const h of depths.filter((d) => d.doing !== 'draw')) {
          const what = `${weapon}, ${h.hand}, ${h.doing}, ${h.at.toFixed(2)} s, ${h.bone}`;
          expect(h.depth, what).toBeLessThan(0.045 * fur);
          expect(h.head, what).toBeLessThan(0.02);
        }
        for (const p of pairs) {
          expect(p.passes, `${weapon}, ${p.doing}`).toBe(0);
          expect(p.stretch, `${weapon}, ${p.doing}`).toBeLessThan(0.06);
        }
      }
    },
    60_000,
  );

  it.each(
    SHAPES.flatMap((s) =>
      (
        [
          ['vatte', 0.95],
          ['human', 1.8],
          ['troll', 3.2],
        ] as const
      ).map(([people, tall]) => [s.id, people, tall] as const),
    ),
  )(
    'closes its fingers over what it holds: a %s, %s, %f m',
    async (shape, people, tall) => {
      for (const weapon of ['oneHanded', 'twoHanded', 'staff', 'bow'] as const) {
        const grips = await heldGrips(assets, library, shapedBody(shape, people, tall), weapon);
        expect(grips.length, weapon).toBeGreaterThan(0);
        // The bow stood 27 mm out of the largest wolf's fingers before they were as thick as they are.
        for (const g of grips) expect(g.cover, `${weapon}, ${g.hand}`).toBeGreaterThan(0.003);
      }
    },
    60_000,
  );

  it('howls as a wolf, its muzzle to the sky, and roars as a bear, a boar and a stag', () => {
    /** How far up the head looks 1.1 s into the roar, and where it has ended (degrees). */
    const looksUp = (id: string): number[] => {
      const { actor, drive, run } = body(shapeBody(shapeById(id)!));
      drive.stance = 'combat';
      drive.offHand = 'dual';
      drive.drawn = true;
      run(1.5);
      drive.events.push({ type: 'frenzy', phase: 'roar' });
      const o = actor.rig.role.head * 16;
      const up = () => {
        const ahead = actor.palette.subarray(o + 8, o + 11);
        return (Math.asin(ahead[1] / Math.hypot(...ahead)) * 180) / Math.PI;
      };
      run(1.1);
      const cry = up();
      run(1.5);
      return [cry, up()];
    };
    const [wolf, wolfAfter] = looksUp('wolf');
    const [bear] = looksUp('bear');
    const [boar] = looksUp('boar');
    expect(wolf).toBeGreaterThan(55);
    expect(wolf).toBeLessThan(65);
    expect(Math.abs(wolfAfter)).toBeLessThan(10);
    expect(bear).toBeLessThan(35);
    expect(boar).toBeLessThan(35);
    expect(boar).toBeGreaterThan(5);
    // A stag bells with its muzzle up, but no farther than its antlers have room behind it.
    const [stag] = looksUp('stag');
    expect(stag).toBeGreaterThan(20);
    expect(stag).toBeLessThan(35);
  });

  it.each(SHAPES)('stands on its feet with its eyes where its record has them: a $id', (shape) => {
    const { actor, run } = body(shapeBody(shape));
    run(2);
    const [head] = [actor.rig.role.head];
    const feet = (['L', 'R'] as const).map((s) => at(actor, actor.rig.legs[s].foot)[1]);
    expect(Math.abs(feet[0] - feet[1])).toBeLessThan(0.03);
    expect(Math.abs(at(actor, head)[1] - shape.eyeHeight)).toBeLessThan(0.15);
  });
});

describe('a troll', () => {
  it('keeps a long haft and a long blade out of its belly', async () => {
    const troll = peopleById('troll')!;
    for (const weapon of ['staff', 'twoHanded'] as const)
      for (const h of await heldDepths(assets, library, plainBody(troll), weapon)) {
        const what = `${weapon}, ${h.doing}, ${h.at.toFixed(2)} s, ${h.bone}`;
        expect(h.depth, what).toBeLessThan(0.045);
      }
  }, 120_000);

  it('has blows of its own, which take longer to end than a person’s', () => {
    const own = (id: string) => {
      const a = defaultAppearance(peopleById(id)!, assets.available);
      return clipsFor(assets.frames[a.body.frame], a);
    };
    for (const role of ['attack.twoHanded.1', 'attack.staff.1', 'attack.oneHanded.1'] as const) {
      const [mine, theirs] = [own('troll').get(role)!, own('dvarg').get(role)!];
      expect(mine.name).toMatch(/^Troll_/);
      expect(theirs.name).not.toMatch(/^Troll_/);
      const after = (c: typeof mine) => c.duration - (c.markers.impact ?? 0);
      expect(after(mine), role).toBeGreaterThan(1.15 * after(theirs));
      // Another blow follows in 2.4 s at the soonest, 0.35 s of them its wind-up.
      expect(after(mine), role).toBeLessThan(2.05);
    }
  });
});

describe('at ease', () => {
  const fist = (a: CharacterAnimator): number => {
    const [hand, tip] = ['hand_l', 'middle_03_l'].map((n) => a.rig.names.indexOf(n));
    const d = at(a, tip).map((v, k) => v - at(a, hand)[k]);
    return Math.hypot(...d);
  };
  const apart = (a: CharacterAnimator): number => {
    const [l, r] = [at(a, a.rig.legs.L.foot), at(a, a.rig.legs.R.foot)];
    return Math.hypot(l[0] - r[0], l[2] - r[2]);
  };

  it('stands with open hands and its feet under it, and on guard in a fight', () => {
    for (const p of PEOPLES) {
      const { actor, drive, run } = body(p);
      run(3);
      const [open, near] = [fist(actor), apart(actor)];
      drive.stance = 'combat';
      run(3);
      expect(open, p.id).toBeGreaterThan(1.12 * fist(actor));
      expect(near, p.id).toBeLessThan(0.8 * apart(actor));
      drive.stance = 'relaxed' as ActorDrive['stance'];
      run(4);
      expect(apart(actor), p.id).toBeLessThan(1.15 * near);
    }
  });

  it('puts its weight on the other leg now and then, slowly, with its feet where they are', () => {
    const { actor, run } = body(PEOPLES[0]);
    run(1);
    const pelvis = actor.rig.role.pelvis;
    const feet = [actor.rig.legs.L.foot, actor.rig.legs.R.foot];
    const [first, was] = [feet.map((f) => at(actor, f)), at(actor, pelvis)];
    const side: number[] = [];
    let quick = 0;
    run(60, () => {
      const now = at(actor, pelvis);
      quick = Math.max(quick, Math.hypot(...now.map((v, k) => v - was[k])) / DT);
      now.forEach((v, k) => (was[k] = v));
      side.push(now[0]);
      feet.forEach((f, k) =>
        expect(Math.hypot(...at(actor, f).map((v, c) => v - first[k][c]))).toBeLessThan(0.02),
      );
    });
    expect(Math.max(...side) - Math.min(...side)).toBeGreaterThan(0.05);
    expect(quick).toBeLessThan(0.16);
    // Over and back more than once in a minute.
    const mid = (Math.max(...side) + Math.min(...side)) / 2;
    let over = 0;
    side.forEach((x, k) => (over += k > 0 && x > mid !== side[k - 1] > mid ? 1 : 0));
    expect(over).toBeGreaterThanOrEqual(3);
    expect(over).toBeLessThan(12);
  });

  it('steps from one stance into the other, a foot at a time', () => {
    const { actor, drive, run } = body(PEOPLES[0]);
    run(1);
    drive.stance = 'combat';
    const { L, R } = actor.rig.legs;
    const low = [L.foot, R.foot].map((f) => at(actor, f)[1]);
    const last = [L.foot, R.foot].map((f) => at(actor, f));
    let dragged = 0;
    run(3, () =>
      [L.foot, R.foot].forEach((f, k) => {
        const now = at(actor, f);
        const way = Math.hypot(now[0] - last[k][0], now[2] - last[k][2]);
        if (now[1] < low[k] + 0.004) dragged += way;
        last[k] = now;
      }),
    );
    // Dragged all the way it is 0.31 m.
    expect(dragged).toBeLessThan(0.12);
  });
});

describe('short legs', () => {
  it('stand on a slope without a deep crouch', () => {
    for (const id of ['human', 'dvarg', 'alv', 'vatte', 'troll'])
      for (const slope of [
        [0, 0.47],
        [0, 0.84],
        [0.84, 0],
        [-0.84, 0],
      ] as const) {
        const { actor, run } = body(peopleById(id)!, slope);
        run(3);
        expect(Math.max(...knees(actor)), `${id} on ${slope.join()}`).toBeLessThan(80);
        // And stand they do: each sole is on the ground under it.
        for (const s of ['L', 'R'] as const) {
          const [x, y, z] = at(actor, actor.rig.legs[s].ball);
          expect(y - x * slope[0] - z * slope[1], `${id}, ${s}`).toBeLessThan(0.09);
        }
      }
  });
});

describe('who falls in the water', () => {
  it('turns on the back and floats, whatever the size', () => {
    for (const p of PEOPLES) {
      const { actor, drive, run } = body(p);
      drive.swimming = true;
      drive.onGround = false;
      drive.waterline = 1.3 * (p.id === 'troll' ? 1.6 : p.id === 'firbolg' ? 1.3 : 1);
      run(1.5);
      drive.events.push({ type: 'death' });
      run(2.2);
      expect(actor.state.base).toBe('dead');
      const { head, pelvis } = actor.rig.role;
      const [h, hips] = [at(actor, head), at(actor, pelvis)];
      const foot = at(actor, actor.rig.legs.L.foot);
      // Level, and near the surface, not on the bed.
      expect(Math.abs(h[1] - hips[1]), p.id).toBeLessThan(0.4 * Math.abs(h[2] - hips[2]));
      for (const y of [h[1], hips[1], foot[1]]) {
        expect(y, p.id).toBeGreaterThan(0.6 * drive.waterline);
        expect(y, p.id).toBeLessThan(1.25 * drive.waterline);
      }
      // On land it falls as before, though it swam before that.
      drive.events.push({ type: 'revive' });
      drive.swimming = false;
      drive.onGround = true;
      run(4);
      drive.events.push({ type: 'death' });
      run(3);
      expect(at(actor, pelvis)[1], p.id).toBeLessThan(0.35 * (p.id === 'troll' ? 1.8 : 1));
    }
  });
});

describe('a mantle', () => {
  it('hides the coat under it, with an arm raised too', () => {
    const over = touchingPairs(assets.catalog.parts, assets.available, 'masculine', 1).filter((o) =>
      /(cuirass|robe|tunic|jerkin|hauberk) \+ nornir\.mantle/.test(o.key),
    );
    expect(over).toHaveLength(5);
    const { outfits } = checkClothes(assets, library, over, { most: 1, share: 1 / 4 });
    // Square meters over a mean pose, and in the worst.
    for (const o of outfits) {
      expect(o.mean, o.key).toBeLessThan(0.0015);
      expect(o.worst, `${o.key}, ${o.clip}`).toBeLessThan(0.015);
    }
  }, 60_000);
});
