/**
 * What a character does in and out of a fight (P-051), on the committed files and without a GPU:
 * two hands on a haft on every body, a bow's string and arrow, blows that change, seats and rests,
 * and the order in which an action is done and broken off.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { DEG, Vec3d, rng } from '@nickelm/wanderglobe/core';
import type { CharacterAssets } from '../src/app/character/assets';
import { ARROW_MESH } from '../src/app/character/bow';
import { CharacterFigure } from '../src/app/character/figure';
import type { MeshLibrary } from '../src/app/character/library';
import { ARROW_ENTRY, STRING_ENTRY } from '../src/app/character/plan';
import { PLAYER_TUNING, PlayerFigure } from '../src/app/character/player';
import { actionsFor, CONTEXT_ACTIONS, DEFAULT_BINDINGS } from '../src/app/input/actions';
import { changed } from '../src/app/character/wardrobe';
import { playerBody } from '../src/app/character/playerBody';
import { ARMORY, armedWith, inArmory, nextArms } from '../src/app/proving/armory';
import { provingFloor } from '../src/app/proving/hero';
import { ProvingPlayer } from '../src/app/proving/player';
import { ACTS, Acts, CombatDrive, createDrive, partOf } from '../src/game/animation';
import type { AnimatorState, AnimClip, DriveEvent } from '../src/game/animation';
import { Combat } from '../src/game/combat';
import type { CombatEvent } from '../src/game/combat';
import { randomAppearance } from '../src/game/character/appearance';
import { PEOPLES, peopleById } from '../src/game/character/peoples';
import { defaultPlayer } from '../src/game/character/player';
import { deriveStyle, generateOutfit, phonemeNameSource, setDrawn } from '../src/game/items';
import type { Equipment, OffHandClass, WeaponClass } from '../src/game/items';
import { addProvingDummies, ProvingGround, provingObstacles } from '../src/game/proving';
import { bareSurface, loadForChecks } from '../tools/characters/checksLoad';

const SEED = 1983;
const DT = 1 / 60;
const ground = new ProvingGround();
const obstacles = provingObstacles(ground, () => true);
let assets: CharacterAssets;
let library: MeshLibrary;

beforeAll(async () => {
  ({ assets, library } = await loadForChecks());
}, 60_000);

const surface = () => bareSurface(assets);

async function armed(
  people: string,
  weapon: WeaponClass,
  key = 'a',
  offHand?: OffHandClass | 'oneHanded',
): Promise<CharacterFigure> {
  const p = peopleById(people)!;
  const { equipment } = generateOutfit(
    {
      stream: rng(SEED, `acts/outfit/${people}/${key}`),
      level: 15,
      style: deriveStyle(SEED, `acts/${key}`),
      weapon,
      ...(offHand ? { offHand } : {}),
      people: p,
    },
    assets.catalog,
    phonemeNameSource(SEED, 'acts'),
  );
  const look = randomAppearance(rng(SEED, `acts/${people}/${key}`), p, {
    ...assets.available,
    bodies: [{ frame: p.frames[0] }],
  });
  const f = new CharacterFigure(assets, surface(), {
    appearance: look,
    equipment: setDrawn(equipment, true),
  });
  await f.ready;
  f.drive.stance = 'combat';
  return f;
}

function run(f: CharacterFigure, seconds: number, each?: (t: number) => void): void {
  for (let k = 0; k < Math.round(seconds / DT); k++) {
    f.update(DT);
    each?.(k * DT);
  }
}

const paletteOf = (f: CharacterFigure): Float32Array =>
  (f as unknown as { skeleton: { palette: Float32Array } }).skeleton.palette;

/** The middle of a closed hand (m). */
function palm(f: CharacterFigure, side: 'L' | 'R'): number[] {
  const { rig, model } = f.animator;
  const [a, b] = [rig.role[`middle1${side}`], rig.role[`middle3${side}`]];
  return [0, 1, 2].map((k) => (model.t[a * 3 + k] + model.t[b * 3 + k]) / 2);
}

/** How far a point is from the haft of what the main hand holds (m). */
function offHaft(f: CharacterFigure, p: readonly number[]): number {
  const o = f.animator.rig.count * 16;
  const m = paletteOf(f);
  const axis = [m[o + 4], m[o + 5], m[o + 6]];
  const l = Math.hypot(...axis);
  const to = p.map((v, k) => v - m[o + 12 + k]);
  const along = to.reduce((s, v, k) => s + (v * axis[k]) / l, 0);
  return Math.hypot(...to.map((v, k) => v - (along * axis[k]) / l));
}

describe('two hands on a haft', () => {
  it('stay on it in the stance and through every blow, for every people', async () => {
    const apart: Record<string, number[]> = { twoHanded: [], staff: [] };
    for (const { id } of PEOPLES)
      for (const weapon of ['twoHanded', 'staff'] as const) {
        const f = await armed(id, weapon);
        run(f, 1.5);
        const [l, r] = [palm(f, 'L'), palm(f, 'R')];
        // The troll's own clips have the hands where its weapons' grips are.
        if (!assets.manifest.peopleClips[id])
          apart[weapon].push(
            Math.hypot(...l.map((v, k) => v - r[k])) / f.animator.proportions.scale,
          );
        // As far from the haft's middle as the right hand's own grip has it, which a thick palm
        // holds further out.
        const near = 0.02 + offHaft(f, palm(f, 'R'));
        expect(offHaft(f, palm(f, 'L')), `${id} ${weapon}`).toBeLessThan(near);
        for (const variant of [1, 2, 3] as const) {
          f.drive.events.push({ type: 'attack', windup: 0.35, variant });
          let worst = 0;
          run(f, 1.6, (t) => {
            if (t > 0.2) worst = Math.max(worst, offHaft(f, palm(f, 'L')));
          });
          expect(worst, `${id} ${weapon} ${variant}`).toBeLessThan(near + 0.03);
        }
        f.dispose();
      }
    // As far apart along it as the body is large.
    for (const [weapon, d] of Object.entries(apart)) {
      expect(Math.max(...d) / Math.min(...d), weapon).toBeLessThan(1.1);
    }
  }, 60_000);
});

describe('a bow', () => {
  it('has a string that can bend and an arrow of its own', () => {
    for (const id of ['bow.limbs.long', 'bow.limbs.recurve'])
      for (const level of [0, 1]) {
        const { position: p, index } = library.get(id, level)!;
        let longest = 0;
        for (let i = 0; i < index.length; i += 3)
          for (let k = 0; k < 3; k++)
            longest = Math.max(
              longest,
              Math.abs(p[index[i + k] * 3 + 1] - p[index[i + ((k + 1) % 3)] * 3 + 1]),
            );
        // No edge from end to end is left.
        expect(longest, id).toBeLessThan(0.9);
      }
    const arrow = library.get(ARROW_MESH, 0)!;
    expect(Math.max(...arrow.position)).toBeGreaterThan(0.6);
    expect(Math.max(...arrow.index)).toBeLessThan(arrow.vertices);
  });

  it('is drawn by the hand, let go on the blow, and strung again before the next', async () => {
    const f = await armed('human', 'bow');
    run(f, 1.5);
    const count = f.animator.rig.count;
    const at = (entry: number) => (count + entry) * 16;
    const rest = (f as unknown as { bow: { rest: number[] } }).bow.rest;
    expect(rest).not.toBeNull();
    const middle = (): number[] => {
      const m = paletteOf(f);
      const o = at(STRING_ENTRY);
      return [0, 1, 2].map(
        (k) => m[o + k] * rest[0] + m[o + 4 + k] * rest[1] + m[o + 8 + k] * rest[2] + m[o + 12 + k],
      );
    };
    const arrowSize = () =>
      Math.hypot(...paletteOf(f).subarray(at(ARROW_ENTRY), at(ARROW_ENTRY) + 3));
    const toHand = () => Math.hypot(...middle().map((v, k) => v - palm(f, 'R')[k]));
    // From its nock on the string to the side of the hand on the bow.
    const straight = () => {
      const m = paletteOf(f);
      const [a, b] = [at(ARROW_ENTRY), count * 16];
      const way = [0, 1, 2].map((k) => m[b + 12 + k] - m[a + 12 + k]);
      const dot = way.reduce((s, v, k) => s + v * m[a + 8 + k], 0);
      return dot / Math.hypot(...way) / Math.hypot(m[a + 8], m[a + 9], m[a + 10]);
    };
    for (const variant of [1, 2, 3] as const) {
      expect(toHand()).toBeLessThan(0.02);
      expect(arrowSize()).toBeGreaterThan(0.5);
      expect(straight()).toBeGreaterThan(0.95);
      f.drive.events.push({ type: 'attack', windup: 0.35, variant });
      let drawn = 0;
      let flew = -1;
      run(f, 2.2, (t) => {
        const m = paletteOf(f);
        const o = count * 16;
        const pull = Math.hypot(
          ...[0, 1, 2].map((k) => m[at(STRING_ENTRY) + 12 + k] - m[o + 12 + k]),
        );
        if (flew < 0) drawn = Math.max(drawn, pull);
        if (f.events.some((e) => e.type === 'release')) flew = t;
        // Once it flies the string is back and the arrow gone.
        if (flew >= 0 && t > flew + 0.02 && t < flew + 0.2) {
          expect(pull).toBeLessThan(1e-3);
          expect(arrowSize()).toBe(0);
        }
      });
      expect(drawn, `shot ${variant}`).toBeGreaterThan(0.25);
      expect(Math.abs(flew - 0.35)).toBeLessThan(2 * DT);
    }
    // Put away, the string is straight and the arrow gone.
    f.drive.stance = 'relaxed';
    f.drive.drawn = false;
    f.drive.events.push({ type: 'sheathe' });
    run(f, 2);
    expect(arrowSize()).toBe(0);
    // Taken up again it comes to the hand over some frames, not in one.
    f.drive.drawn = true;
    run(f, 1);
    f.drive.stance = 'combat';
    let before = middle();
    let most = 0;
    run(f, 1.5, () => {
      const now = middle();
      most = Math.max(most, Math.hypot(...now.map((v, k) => v - before[k])));
      before = now;
    });
    expect(toHand()).toBeLessThan(0.02);
    expect(most).toBeLessThan(0.12);
    f.dispose();
  });
});

describe('blows', () => {
  it('never come twice the same way, and an ability has its own', async () => {
    const f = await armed('human', 'oneHanded');
    run(f, 0.5);
    const seen: string[] = [];
    for (let i = 0; i < 12; i++) {
      f.drive.events.push({ type: 'attack', windup: 0.35 });
      run(f, 0.2);
      seen.push(f.animator.state.actionClip!);
      run(f, 1.6);
    }
    for (let i = 1; i < seen.length; i++) expect(seen[i]).not.toBe(seen[i - 1]);
    expect(new Set(seen).size).toBe(3);
    const acts = new CombatDrive({ id: 'me' });
    const windup = (ability: string) =>
      acts.take(
        { type: 'windup', time: 0, id: 'me', target: 'x', ability, duration: 0.3 } as CombatEvent,
        f.drive,
      );
    windup('strike');
    windup('hamstring');
    expect(f.drive.events.map((e) => 'variant' in e && e.variant)).toEqual([3, 2]);
    f.dispose();
  });

  it('are felt on the side they come from', async () => {
    const f = await armed('human', 'oneHanded');
    const from = { front: [0, 1], back: [0, -1], left: [1, 0.2], right: [-1, 0.2] } as const;
    for (const [side, [x, z]] of Object.entries(from)) {
      f.drive.events.push({ type: 'hit', x, z, severity: 1 });
      run(f, 0.05);
      const { flinches } = f.animator as unknown as { flinches: { clip: AnimClip | null }[] };
      const clip = f.animator.clips.get(`hit.${side as keyof typeof from}`);
      expect(clip).not.toBeNull();
      expect(
        flinches.filter((x) => x.clip).map((x) => x.clip!.name),
        side,
      ).toEqual([clip!.name]);
      run(f, 3);
    }
    f.dispose();
  });

  it('go with what the other hand holds', async () => {
    const clip = (f: CharacterFigure) => f.animator.state.actionClip;
    const names = new Set<string | null>();
    for (const off of ['shield', 'focus'] as const) {
      const f = await armed('human', 'oneHanded', 'b', off);
      expect(f.drive.offHand).toBe(off);
      run(f, 0.6);
      f.drive.events.push({ type: 'block', on: true });
      run(f, 0.3);
      names.add(clip(f));
      f.dispose();
    }
    expect(names).toEqual(new Set(['Shield_Block', 'Focus_Block']));
  });

  it('goes up for one blow it meets and comes down by itself, and not under one that is held', async () => {
    const f = await armed('human', 'oneHanded', 'b', 'shield');
    const acts = new CombatDrive({ id: 'me' });
    const missed = (reason: string) =>
      acts.take(
        { type: 'miss', time: 0, id: 'x', target: 'me', ability: 'auto', reason } as CombatEvent,
        f.drive,
      );
    const action = () => f.animator.state.action;
    run(f, 0.6);
    missed('missed');
    run(f, 0.1);
    expect(action()).toBe('none');
    missed('blocked');
    run(f, 0.2);
    expect(action()).toBe('block');
    run(f, 0.5);
    expect(action()).toBe('none');
    f.drive.events.push({ type: 'block', on: true });
    run(f, 0.2);
    missed('parried');
    run(f, 1);
    expect(action()).toBe('block');
    f.dispose();
  });
});

describe('the real rules', () => {
  it('land a blow in the frame the clip does, at any frame rate', async () => {
    for (const rate of [20, 45, 60, 144]) {
      const f = await armed('human', 'twoHanded');
      f.drive.stance = 'relaxed';
      f.drive.drawn = false;
      const combat = new Combat({ seed: SEED, attempt: 1 });
      combat.add(combat.playerSpec());
      const dummies = addProvingDummies(ground, combat);
      const near = new Vec3d()
        .copy(ground.direction(dummies[0].piece.x, dummies[0].piece.y + 1.8))
        .scale(ground.radius + ground.elevation);
      combat.pose('player', near, 180 * DEG);
      combat.select('player', dummies[0].spec.id);
      combat.get(dummies[0].spec.id).health = 1e6; // it stands through the test
      const acts = new CombatDrive({ id: 'player' });
      const [hits, swings]: number[][] = [[], []];
      for (let n = 0; n < 9 * rate; n++) {
        if (n % (3 * rate) === rate) combat.use('player', 'strike');
        combat.step(1 / rate);
        for (const e of combat.drain()) {
          acts.take(e, f.drive, combat.time);
          if (e.type === 'hit') hits.push(n);
        }
        f.update(1 / rate);
        if (f.events.some((e) => e.type === 'impact')) swings.push(n);
      }
      expect(hits.length).toBeGreaterThan(3);
      // Blows that overlap share a clip; every one that has its own lands with it.
      const own = swings.filter((n) => hits.some((h) => Math.abs(h - n) <= (rate > 100 ? 1 : 0)));
      expect(own.length, `${rate} fps: ${hits.join()} / ${swings.join()}`).toBe(swings.length);
      expect(swings.length).toBeGreaterThanOrEqual(hits.length - 3);
      f.dispose();
    }
  });
});

describe('circling at a walk', () => {
  it('is one gait to the side for every people, never a walk mixed with a run', async () => {
    for (const { id } of PEOPLES) {
      const f = await armed(id, 'oneHanded');
      const speed = playerBody(f.appearance).tuning.walk;

      f.drive.velocity.right = speed;
      run(f, 0.5);
      const { entries, count, moving } = f.animator['locomotion'];
      expect(moving, id).toBe(1);
      const runs = entries
        .slice(0, count)
        .reduce((sum, e) => sum + (e.clip.name.startsWith('Run') ? e.weight : 0), 0);
      expect(Math.min(runs, 1 - runs), `${id} at ${speed} m/s`).toBeLessThan(0.05);
      f.dispose();
    }
  });
});

describe('the armory', () => {
  it('has every weapon class in turn, for those who can hold it', () => {
    for (const { id } of PEOPLES) {
      const p = peopleById(id)!;
      let c = { ...defaultPlayer() };
      c = changed(c, { people: p.id });
      const seen = new Set<string>();
      let now = '';
      // The starting ones, the armory's and none: once round at the most.
      for (let i = 0; i < 16; i++) {
        const on = nextArms(c, now, assets.catalog);
        now = on.id;
        c = on.character;
        const { mainHand, offHand } = c.equipment.items;
        seen.add(`${mainHand?.weaponClass ?? 'unarmed'}`);
        if (offHand) seen.add(offHand.weaponClass ? 'dual' : offHand.type);
      }
      expect([...seen], id).toEqual(
        // No bow is made for a troll's hands.
        expect.arrayContaining([
          ...['unarmed', 'oneHanded', 'twoHanded', 'staff', 'shield', 'orb', 'tome', 'dual'],
          ...(id === 'troll' ? [] : ['bow']),
        ]),
      );
    }
  });
});

describe('a weapon in each hand', () => {
  /** What a figure tells of its blows in `seconds`, one line for each thing told. */
  const told = (f: CharacterFigure, seconds: number): string[] => {
    const out: string[] = [];
    run(f, seconds, () => {
      for (const e of f.events) if (e.type === 'impact') out.push(e.hand);
    });
    return out;
  };

  it('has a stance, a guard, a draw and a spell of its own on every people’s rig', async () => {
    for (const id of ['human', 'troll']) {
      const f = await armed(id, 'oneHanded', 'b', 'oneHanded');
      expect(f.drive.offHand).toBe('dual');
      run(f, 0.6);
      const own = id === 'troll' ? 'Troll_Dual_' : 'Dual_';
      const { clips } = f.animator;
      expect(clips.get('ready.dual')!.name).toBe(`${own}Ready`);
      const played = (event: DriveEvent) => {
        f.drive.events.push(event);
        run(f, 0.1);
        return f.animator.state.actionClip;
      };
      expect(played({ type: 'block', on: true })).toBe(`${own}Block`);
      f.drive.events.push({ type: 'block', on: false });
      run(f, 0.6);
      expect(played({ type: 'castStart' })).toBe(`${own}Cast_Enter`);
      run(f, 1);
      expect(f.animator.state.actionClip).toBe(`${own}Cast_Loop`);
      expect(played({ type: 'castRelease' })).toBe(`${own}Cast_Release`);
      run(f, 2);
      expect(f.animator.state.action).toBe('none');
      f.dispose();
    }
  });

  it('strikes with both in turn, and tells which hand each blow is of', async () => {
    for (const id of ['human', 'dvarg', 'troll']) {
      const f = await armed(id, 'oneHanded', 'b', 'oneHanded');
      run(f, 0.5);
      const names: string[] = [];
      const hands: string[] = [];
      for (let i = 0; i < 10; i++) {
        f.drive.events.push({ type: 'attack', windup: 0.5 });
        const by = told(f, 0.3);
        names.push(f.animator.state.actionClip!.replace(/.*_Cut/, ''));
        hands.push([...by, ...told(f, 2.2)].join());
      }
      // The right one opens, the left one follows it, and now and then both come at once.
      expect(names.slice(0, 2)).toEqual(['Right', 'Left']);
      names.forEach((n, i) => {
        if (n === 'Right') expect(names[i + 1] ?? 'Left').toBe('Left');
        if (n === 'Both') expect(names[i + 1] ?? 'Right').toBe('Right');
        expect(hands[i], `${id} ${n}`).toBe(n === 'Both' ? 'right,left' : n.toLowerCase());
      });
      expect(new Set(names)).toEqual(new Set(['Right', 'Left', 'Both']));
      f.dispose();
    }
  });

  it('is drawn and put away one after the other, each from the other side’s hip', async () => {
    const f = await armed('human', 'oneHanded', 'b', 'oneHanded');
    run(f, 0.5);
    const { animator: a } = f;
    expect([a.weaponInHand, a.otherInHand]).toEqual([true, true]);
    const change = (type: 'draw' | 'sheathe') => {
      f.drive.drawn = type === 'draw';
      f.drive.events.push({ type });
      const at: number[] = [];
      let was = [a.weaponInHand, a.otherInHand];
      run(f, 1.6, (t) => {
        const now = [a.weaponInHand, a.otherInHand];
        now.forEach((v, i) => v !== was[i] && (at[i] = t));
        was = now;
      });
      return at;
    };
    const away = change('sheathe');
    expect(away[0]).toBeGreaterThan(away[1] + 0.1);
    expect([a.weaponInHand, a.otherInHand]).toEqual([false, false]);
    const out = change('draw');
    expect(out[1]).toBeGreaterThan(out[0] + 0.1);
    expect([a.weaponInHand, a.otherInHand]).toEqual([true, true]);
    f.dispose();
  });

  it('comes by the address, any two of one hand’s', () => {
    const c = defaultPlayer();
    const types = (what: string) => {
      const items = armedWith(c, what, assets.catalog)?.equipment.items;
      return items && [items.mainHand?.type, items.offHand?.type];
    };
    expect(types('dual')).toEqual(['axe', 'axe']);
    // One of one hand's that no start has, alone too: the fastest weapon there is (D-1068).
    for (const one of ['dagger', 'mace']) expect(types(one), one).toEqual([one, undefined]);
    expect(types('sword.dagger')).toEqual(['sword', 'dagger']);
    expect(types('dagger.mace')).toEqual(['dagger', 'mace']);
    for (const not of ['sword.maul', 'sword.', 'sword.axe.mace', 'shield.sword', 'x.y'])
      expect(inArmory(not), not).toBe(false);
    for (const has of ARMORY) expect(inArmory(has), has).toBe(true);
  });
});

describe('part of a clip', () => {
  it('runs backward with its marks turned round', () => {
    const { clips } = assets.frames.masculine;
    const draw = clips.get('draw.oneHanded')!;
    const away = clips.get('sheathe.oneHanded')!;
    expect(away.duration).toBeCloseTo(draw.duration, 5);
    expect(away.markers.release! + draw.markers.release!).toBeCloseTo(draw.duration, 2);
    const half = partOf(draw, { from: 0.2, to: 0.5 });
    expect(half.duration).toBeCloseTo(0.3, 1);
    // A foot that comes down in it goes up as it runs back.
    const marked = { ...draw, markers: { ...draw.markers, release: 0.2, footDownL: [0.1] } };
    const back = partOf(marked, { reverse: true }).markers;
    expect(back.release).toBeCloseTo(draw.duration - 0.2, 5);
    expect(back.footUpL).toEqual([expect.closeTo(draw.duration - 0.1, 5)]);
    expect(partOf(marked, { from: 0.1 }).markers.release).toBeCloseTo(0.1, 1);
  });
});

// ---- Acts --------------------------------------------------------------------------------------

/** The player as the proving ground draws it, stepped by hand; `bench` is all round it (m). */
async function player(x = -30, y = -40, bench = 0) {
  const body = new ProvingPlayer(ground);
  body.controller.obstacles = obstacles;
  const drawn = { places: 0 };
  const floor = provingFloor(ground, obstacles);
  const floorAt: typeof floor = (d, feet, reach) => {
    const h = floor(d, feet, reach);
    const off = d.distanceTo(body.renderSpot) * ground.radius;
    return h !== null && bench > 0 && off > 0.35 && h + bench <= feet + reach ? h + bench : h;
  };
  const p = new PlayerFigure(
    {
      radius: ground.radius,
      floorAt,
      surface,
      add() {},
      place: () => void drawn.places++,
      turn: (h) => void (body.controller.heading = h),
    },
    { character: { ...defaultPlayer() }, load: () => Promise.resolve(assets) },
  );
  p.visible = true;
  body.place(x, y, 0);
  p.load();
  while (!p.figure && !p.problem) await new Promise((r) => setTimeout(r, 1));
  const view = { eye: new Vec3d(1, 0, 0), forward: new Vec3d(0, 0, 1), follows: false };
  const pose = { spot: body.renderSpot, heading: 0, height: 0, radius: ground.radius };
  const target = {
    pos: new Vec3d(),
    forward: new Vec3d(),
    up: new Vec3d(),
    velocity: new Vec3d(),
    onGround: true,
  };
  const step = (seconds: number, each?: () => void) => {
    for (let k = 0; k < Math.round(seconds / DT); k++) {
      body.advance(DT);
      body.pose(target);
      pose.heading = body.renderHeading;
      pose.height = body.renderHeight;
      p.update(body.controller, pose, view, DT);
      each?.();
    }
  };
  step(0.3);
  return { p, body, step, drawn, state: () => p.figure!.animator.state };
}

describe('an action', () => {
  it('waits for the weapon to be away, tells of the touch, and ends', async () => {
    const { p, step, state } = await player();
    expect(p.toggleWeapon()).toBe(true);
    step(1.5);
    expect(p.figure!.animator.weaponInHand).toBe(true);
    const told: string[] = [];
    expect(
      p.act('open', { touch: () => told.push('touch'), then: (done) => told.push(`then ${done}`) }),
    ).toBe(true);
    step(4, () => {
      if (state().action === 'life') expect(p.figure!.animator.weaponInHand).toBe(false);
    });
    expect(told).toEqual(['touch', 'then true']);
    expect(p.acting).toBeNull();
    p.dispose();
  });

  it('goes round as long as it is asked to, and touches each time', async () => {
    const { p, step } = await player();
    let touched = 0;
    p.act('gather', { seconds: 12, touch: () => touched++ });
    step(12);
    expect(p.acting).toBe('gather');
    expect(p.figure!.animator.state.action).toBe('life');
    expect(touched).toBeGreaterThan(3);
    step(4);
    expect(p.acting).toBeNull();
    p.dispose();
  });

  it('turns to its place first', async () => {
    const { p, body, step, state } = await player();
    const east = new Vec3d()
      .copy(ground.direction(-26, -40))
      .scale(ground.radius + ground.elevation);
    p.act('gather', { at: east });
    let began: number | null = null;
    step(2, () => {
      if (began === null && state().action === 'life') began = body.controller.heading;
    });
    expect(Math.abs(began! - 90 * DEG)).toBeLessThan(0.15);
    p.dispose();
  });

  it('is broken off by walking, a fight, a blow and a jump', async () => {
    const breaks: Record<string, (s: Awaited<ReturnType<typeof player>>) => void> = {
      walking: ({ body }) => (body.controller.input.forward = 1),
      'a fight': ({ p }) => (p.actor.stance = 'combat'),
      'a blow': ({ p }) => p.actor.events.push({ type: 'hit', x: 0, z: 1, severity: 1 }),
      'a jump': ({ body }) => (body.controller.input.jump = true),
    };
    for (const act of ['gather', 'sit', 'lie', 'dance'] as const)
      for (const [name, cut] of Object.entries(breaks)) {
        const s = await player();
        const told: boolean[] = [];
        expect(s.p.act(act, { then: (done) => told.push(done) })).toBe(true);
        s.step(2);
        expect(s.p.acting, `${act} by ${name}`).toBe(act);
        expect(told).toEqual([]);
        cut(s);
        s.step(0.4);
        expect(told, `${act} by ${name}`).toEqual([false]);
        expect(s.p.actor.sitting).toBe(false);
        if (name === 'walking') expect(s.state().base).toBe('locomotion');
        s.p.dispose();
      }
  }, 60_000);

  it('is refused in a fight and in the water', () => {
    const drive = createDrive();
    const acts = new Acts();
    drive.stance = 'combat';
    for (const a of ACTS) expect(acts.start(a, drive), a).toBe(false);
    drive.stance = 'relaxed';
    drive.swimming = true;
    for (const a of ACTS) expect(acts.start(a, drive), a).toBe(false);
  });

  it('gives way to the next one, and each is told of its end once', () => {
    const drive = createDrive();
    const acts = new Acts();
    const told: string[] = [];
    const state = { base: 'locomotion', action: 'none' } as AnimatorState;
    const body = { state, weaponInHand: false, touched: false };
    acts.start('dance', drive, { then: (d) => told.push(`dance ${d}`) });
    acts.update(drive, body, true, DT);
    const first: DriveEvent[] = drive.events.splice(0);
    expect(first).toEqual([{ type: 'emote', emote: 'dance' }]);
    acts.start('wave', drive, { then: (d) => told.push(`wave ${d}`) });
    acts.update(drive, body, true, DT);
    state.action = 'emote';
    acts.update(drive, body, true, DT);
    state.action = 'none';
    acts.update(drive, body, true, DT);
    acts.stop(drive);
    expect(told).toEqual(['dance false', 'wave true']);
  });
});

describe('what comes between', () => {
  it('a blow told while it talks is struck, and the talk is over', async () => {
    for (const act of ['talk', 'wave', 'gather'] as const) {
      const { p, step, state } = await player();
      const told: boolean[] = [];
      expect(p.act(act, { then: (d) => told.push(d) })).toBe(true);
      step(0.8);
      expect(p.acting).toBe(act);
      p.actor.stance = 'combat';
      p.actor.drawn = true;
      p.actor.events.push({ type: 'attack', windup: 0.5 });
      let blows = 0;
      step(0.6, () => {
        expect(state().action, act).toBe('attack');
        if (p.figure!.animator.impact) blows++;
      });
      expect([blows, ...told], act).toEqual([1, false]);
      p.dispose();
    }
  });

  it('a blow while the weapon is put away finds it in the hand', async () => {
    const { p, step, state } = await player();
    const drive = new CombatDrive({ id: 'player' });
    const tell = (e: object) => drive.take({ time: 0, id: 'player', ...e } as CombatEvent, p.actor);
    tell({ type: 'combat', on: true });
    step(1.5);
    for (const wait of [0.1, 0.3, 0.5]) {
      tell({ type: 'combat', on: false });
      step(wait);
      expect(state().action, `${wait}`).toBe('sheathe');
      tell({ type: 'windup', ability: 'attack', duration: 0.4 });
      step(DT);
      step(0.3, () => {
        expect(state().action, `${wait}`).toBe('attack');
        expect(p.figure!.animator.weaponInHand, `${wait}`).toBe(true);
      });
      step(1.5);
    }
    p.dispose();
  });

  it('a teleport, or the map, ends it for the clip as well', async () => {
    for (const act of ['gather', 'talk', 'sit'] as const)
      for (const how of ['teleport', 'map']) {
        const { p, step, state } = await player();
        const told: boolean[] = [];
        p.act(act, { then: (d) => told.push(d) });
        step(2);
        if (how === 'teleport') p.snap();
        else p.visible = false;
        expect(told, `${act}, ${how}`).toEqual([false]);
        step(0.2);
        p.visible = true;
        step(0.1);
        expect([state().base, state().action], `${act}, ${how}`).toEqual(['locomotion', 'none']);
        p.dispose();
      }
  }, 60_000);

  it('a fight out of sight is over when the map closes', async () => {
    const { p, step, state } = await player();
    p.visible = false;
    p.actor.events.push({ type: 'attack', windup: 0.3 }, { type: 'block', on: true });
    step(0.5);
    expect(p.actor.events).toEqual([]);
    p.actor.events.push({ type: 'block', on: false }, { type: 'death' });
    step(3);
    p.visible = true;
    step(0.1);
    expect(state().base).toBe('dead');
    // It lay there all the while.
    expect(state().baseTime).toBeGreaterThan(2.9);
    p.dispose();
  });

  it('the fallen and the dazed do nothing, and the fallen keeps its weapon', async () => {
    const { p, step } = await player();
    const { animator } = p.figure!;
    p.toggleWeapon();
    step(1.5);
    p.actor.events.push({ type: 'stun', on: true });
    step(0.2);
    expect([p.act('wave'), p.act('sit'), p.toggleWeapon()]).toEqual([false, false, false]);
    p.actor.events.push({ type: 'stun', on: false }, { type: 'death' });
    step(0.2);
    expect([p.act('wave'), p.act('sit'), p.toggleWeapon()]).toEqual([false, false, false]);
    // The rules end the fight some seconds after it fell.
    p.actor.drawn = false;
    p.actor.events.push({ type: 'sheathe' });
    step(1);
    expect(animator.weaponInHand).toBe(true);
    p.actor.events.push({ type: 'revive' });
    step(0.1);
    expect(animator.weaponInHand).toBe(false);
    p.dispose();
  });

  it('whoever is told may begin another, or do away with the figure', async () => {
    const { p, step, state } = await player();
    const told: string[] = [];
    // At the touch the next one begins, which has a touch and an end of its own.
    p.act('loot', {
      touch: () => {
        told.push('loot touched');
        p.act('open', {
          touch: () => told.push('open touched'),
          then: (d) => told.push(`open ${d}`),
        });
      },
      then: (d) => told.push(`loot ${d}`),
    });
    step(6);
    expect(told).toEqual(['loot touched', 'loot false', 'open touched', 'open true']);
    // One that is replaced asks for a third.
    p.act('dance', { then: () => p.act('sit') });
    step(1);
    p.act('wave', { then: (d) => told.push(`wave ${d}`) });
    expect(p.acting).toBe('sit');
    expect(told.at(-1)).toBe('wave false');
    step(3);
    expect(state().base).toBe('sit');
    for (const when of ['touch', 'then'] as const) {
      const s = await player();
      let places = 0;
      s.p.act('open', {
        [when]: () => {
          s.p.dispose();
          places = s.drawn.places;
        },
      });
      s.step(4);
      expect(s.p.figure, when).toBeNull();
      expect(places, when).toBeGreaterThan(0);
      expect(s.drawn.places, when).toBe(places);
    }
    // Who is done away with in the middle is told so.
    p.act('talk', { then: (d) => told.push(`talk ${d}`) });
    p.dispose();
    p.dispose();
    expect(told.at(-1)).toBe('talk false');
  });

  it('who falls at the touch has not done it', async () => {
    // Whoever dies of what was in the chest has not opened it.
    const { p, step } = await player();
    const told: boolean[] = [];
    p.act('open', {
      touch: () => p.actor.events.push({ type: 'death' }),
      then: (d) => told.push(d),
    });
    step(4);
    expect(told).toEqual([false]);
    p.dispose();
  });

  it('anything at any moment, and it comes to rest whole', async () => {
    const r = rng(SEED, 'acts/fuzz');
    const outfits: Equipment[] = [];
    for (const [w, off] of [
      ['oneHanded', 'shield'],
      ['bow', undefined],
      ['twoHanded', undefined],
      ['staff', undefined],
      ['none', undefined],
    ] as const) {
      const f = await armed('human', w as WeaponClass, 'fuzz', off);
      outfits.push(f.equipment);
      f.dispose();
    }
    for (let run = 0; run < 24; run++) {
      const { p, body, step, state } = await player();
      const c = defaultPlayer();
      let begun = 0;
      let over = 0;
      const { events } = p.actor;
      const things: (() => void)[] = [
        () => {
          const what = ACTS[r.int(ACTS.length)];
          if (p.act(what, { then: () => over++, seconds: r.range(0, 3) })) begun++;
        },
        () => p.stopAct(),
        () => void p.toggleWeapon(),
        () => p.become({ ...c, equipment: outfits[r.int(outfits.length)] }),
        () => events.push({ type: 'attack', windup: r.range(0, 0.7) }),
        () => events.push({ type: 'interrupt' }),
        () => events.push({ type: 'castStart' }),
        () => events.push({ type: 'castRelease' }),
        () => events.push({ type: 'block', on: r.chance(0.5) }),
        () => events.push({ type: 'stun', on: r.chance(0.5) }),
        () =>
          events.push({
            type: 'hit',
            x: r.nextFloat() - 0.5,
            z: r.nextFloat() - 0.5,
            severity: r.nextFloat(),
          }),
        () => events.push({ type: 'death' }),
        () => events.push({ type: 'revive' }),
        () => void (p.actor.stance = r.chance(0.5) ? 'combat' : 'relaxed'),
        () => void (body.controller.input.forward = r.chance(0.5) ? 1 : 0),
        () => void (body.controller.input.jump = r.chance(0.5)),
        () => p.snap(),
        () => void (p.visible = !p.visible),
        () => step(0),
      ];
      for (let k = 0; k < 40; k++) {
        things[r.int(things.length)]();
        step(r.range(0, 0.25));
        const { palette } = p.figure!.animator;
        expect(palette.every(Number.isFinite), `run ${run}, ${k}`).toBe(true);
      }
      p.visible = true;
      Object.assign(body.controller.input, { forward: 0, jump: false });
      events.push({ type: 'revive' }, { type: 'stun', on: false }, { type: 'block', on: false });
      events.push({ type: 'castRelease' });
      p.actor.stance = 'relaxed';
      p.stopAct();
      step(5);
      expect([state().base, state().action], `run ${run}`).toEqual(['locomotion', 'none']);
      expect(p.acting).toBeNull();
      expect(p.figure!.animator.weaponInHand, `run ${run}`).toBe(p.actor.drawn);
      expect(over, `run ${run}`).toBe(begun);
      p.dispose();
    }
  }, 120_000);
});

describe('rests', () => {
  it('on the ground, on the back, and gets up', async () => {
    for (const [act, height] of [
      ['sit', 0.35],
      ['lie', 0.3],
    ] as const) {
      const { p, step, state } = await player();
      const { animator } = p.figure!;
      const hips = () => animator.model.t[animator.rig.role.pelvis * 3 + 1];
      const stood = hips();
      let done = false;
      p.act(act, { then: (d) => (done = d) });
      step(3.5);
      expect(state().base).toBe('sit');
      expect(hips(), act).toBeLessThan(height);
      p.stopAct();
      step(2.5);
      expect(done).toBe(true);
      expect(state().base).toBe('locomotion');
      expect(Math.abs(hips() - stood)).toBeLessThan(0.05);
      p.dispose();
    }
  });

  it('takes the camera down with the hips, and up again', async () => {
    for (const act of ['sit', 'lie', 'fall'] as const) {
      const { p, step } = await player();
      const stood = p.eye;
      expect(stood).toBe(p.body.eye);
      let before = stood;
      let most = 0;
      const watch = () => {
        most = Math.max(most, Math.abs(p.eye - before));
        before = p.eye;
      };
      if (act === 'fall') p.actor.events.push({ type: 'death' });
      else p.act(act);
      step(3.5, watch);
      expect(stood - p.eye, act).toBeGreaterThan(0.5);
      expect(p.eye, act).toBeGreaterThan(0.5);
      if (act === 'fall') p.actor.events.push({ type: 'revive' });
      else p.stopAct();
      step(3.5, watch);
      expect(p.eye, act).toBeCloseTo(stood, 2);
      // It goes there; it does not jump.
      expect(most, act).toBeLessThan(0.05);
      p.dispose();
    }
  });

  it('on a seat of any height with the feet on the ground', async () => {
    for (const seat of [0.35, 0.45, 0.55]) {
      const { p, step } = await player();
      const { animator } = p.figure!;
      const { rig, model } = animator;
      p.act('sit', { seat });
      step(3);
      expect(Math.abs(model.t[rig.role.pelvis * 3 + 1] - 0.1 - seat), `${seat}`).toBeLessThan(0.03);
      for (const foot of [rig.role.footL, rig.role.footR])
        expect(model.t[foot * 3 + 1]).toBeLessThan(0.13);
      p.dispose();
    }
  });
});

describe('what is behind it', () => {
  it('is a seat where it is as high as one, and else it sits on the ground', async () => {
    for (const [bench, seat] of [
      [0, null],
      [0.12, null],
      [0.45, 0.45],
      [1.1, null],
    ] as const) {
      const { p, step } = await player(-30, -40, bench);
      p.act('sit');
      step(1);
      expect(p.actor.posture, `${bench}`).toBe(seat === null ? 'ground' : 'sit');
      if (seat === null) expect(p.actor.seat).toBeNull();
      else expect(Math.abs(p.actor.seat! - seat)).toBeLessThan(0.05);
      p.dispose();
    }
  });
});

describe('other gear in a fight', () => {
  it('leaves the weapon in the hand, and outside of one it is as the gear has it', async () => {
    const { p, step } = await player();
    const c = defaultPlayer();
    p.actor.stance = 'combat';
    p.actor.drawn = true;
    step(0.5);
    p.become({ ...c, equipment: setDrawn(c.equipment, false) });
    step(0.5);
    expect([p.actor.drawn, p.figure!.animator.weaponInHand]).toEqual([true, true]);
    p.actor.stance = 'relaxed';
    p.become({ ...c, equipment: { ...setDrawn(c.equipment, false) } });
    step(0.5);
    expect([p.actor.drawn, p.figure!.animator.weaponInHand]).toEqual([false, false]);
    p.dispose();
  });
});

describe('another character', () => {
  it('has a size and a gait of its own at once', async () => {
    const { p, step } = await player();
    const troll = randomAppearance(rng(SEED, 'acts/become'), peopleById('troll')!, {
      ...assets.available,
      bodies: [{ frame: 'masculine' }],
    });
    const told: number[] = [];
    p.onBody = (b) => told.push(b.height);
    p.become({ ...defaultPlayer(), appearance: troll });
    expect(told).toEqual([troll.height]);
    expect(p.body).toEqual(playerBody(troll));
    expect(p.feet.size).toBe(p.body.size);
    step(0.5);
    p.dispose();
  });
});

describe('the fallen', () => {
  it('lies a while, dissolves, and is whole when it stands again', async () => {
    const { p, step } = await player();
    const figure = p.figure!;
    p.actor.events.push({ type: 'death' });
    step(PLAYER_TUNING.lies - 0.2);
    expect(figure.dissolve).toBe(0);
    step(PLAYER_TUNING.fades + 0.4);
    expect(figure.dissolve).toBe(1);
    p.actor.events.push({ type: 'revive' });
    step(0.1);
    expect(figure.dissolve).toBe(0);
    p.dispose();
  });
});

describe('the keys', () => {
  it('of the menu and the weapon are no other action’s where the player walks', () => {
    for (const action of ['actionMenu', 'drawWeapon'] as const) {
      expect(CONTEXT_ACTIONS.ground).toContain(action);
      for (const b of DEFAULT_BINDINGS[action])
        expect(actionsFor(DEFAULT_BINDINGS, b)).toEqual([action]);
    }
  });
});

describe('the brandish over a fight that goes on by itself', () => {
  /** Auto-attacks as the rules tell them, in 1/60 s: a blow every 78 frames, told 21 ahead. */
  const EVERY = 78;
  const AHEAD = 21;
  const LASTS = 260;

  /** What the eye sees of `LASTS` frames of it, the shape taken in frame `at`; never for −1. */
  const fight = async (people: string, at: number) => {
    const f = await armed(people, 'oneHanded', 'a', 'oneHanded');
    await Promise.all(f.clipKeys(['frenzy.roar']).map((k) => assets.files.want(k)));
    run(f, 1);
    const hand = f.animator.rig.role.handR * 3;
    const blows: string[] = [];
    const hands: number[][] = [];
    const roars: number[] = [];
    let highest = 0;
    for (let k = 0; k < LASTS; k++) {
      if (k % EVERY === 10) f.drive.events.push({ type: 'attack', windup: AHEAD * DT });
      if (k === at) f.drive.events.push({ type: 'frenzy', phase: 'roar' });
      f.update(DT);
      const { state, model } = f.animator;
      for (const e of f.events)
        if (e.type === 'impact') {
          blows.push(`${k} ${e.hand} ${state.actionClip}`);
          hands.push([0, 1, 2].map((c) => model.t[hand + c]));
        }
      if (state.action === 'frenzy') {
        roars.push(k);
        highest = Math.max(highest, model.t[hand + 1] / f.bounds.height);
      }
    }
    return { blows, hands, roars, highest };
  };

  it.each(['human', 'troll'])(
    'leaves every blow its moment, its clip and its aim, whenever the shape is taken: %s',
    async (people) => {
      const plain = await fight(people, -1);
      expect(plain.blows.length).toBeGreaterThanOrEqual(4);
      expect(plain.roars).toEqual([]);
      for (let at = 78; at < 78 + EVERY; at += 5) {
        const with_ = await fight(people, at);
        expect(with_.blows, `taken in frame ${at}`).toEqual(plain.blows);
        // Where the weapon lands nothing is left of the raised arms.
        with_.hands.forEach((h, i) => {
          const off = Math.hypot(...h.map((v, c) => v - plain.hands[i][c]));
          expect(off, `taken in frame ${at}, blow ${plain.blows[i]}`).toBeLessThan(0.1);
        });
        // A blow on its way lands first. Then the arms go up.
        const since = (at - 10) % EVERY;
        expect(with_.roars[0], `taken in frame ${at}`).toBeGreaterThanOrEqual(at);
        if (since <= AHEAD) expect(with_.roars[0] - at).toBeGreaterThan(AHEAD - since);
        else if (since > AHEAD + 14) expect(with_.roars[0]).toBe(at);
        // The wrist, as high as the crown: 0.75 where the roar flings the arms wide.
        expect(with_.highest, `taken in frame ${at}`).toBeGreaterThan(0.9);
        // The thrust once more after a late blow, and no longer.
        expect(with_.roars.at(-1)! - at).toBeLessThan(2.8 / DT);
      }
    },
    60_000,
  );

  it('does not come back again and again between blows that follow each other closely', async () => {
    const f = await armed('human', 'oneHanded', 'a', 'oneHanded');
    run(f, 1);
    f.drive.events.push({ type: 'frenzy', phase: 'roar' });
    let last = 0;
    run(f, 6, (t) => {
      if (Math.round(t / DT) % 36 === 0) f.drive.events.push({ type: 'attack', windup: 0.2 });
      if (f.animator.state.action === 'frenzy') last = t;
    });
    expect(last).toBeGreaterThan(1);
    expect(last).toBeLessThan(2.8);
  });

  it('is broken off by a block and a spell at once', async () => {
    for (const [e, action] of [
      [{ type: 'block', on: true }, 'block'],
      [{ type: 'castStart' }, 'castStart'],
    ] as const) {
      const f = await armed('human', 'oneHanded', 'a', 'oneHanded');
      run(f, 1);
      f.drive.events.push({ type: 'frenzy', phase: 'roar' });
      run(f, 1.2);
      expect(f.animator.state.action).toBe('frenzy');
      f.drive.events.push({ ...e });
      f.update(DT);
      expect(f.animator.state.action).toBe(action);
      run(f, 0.4);
      expect(f.animator.state.action).not.toBe('frenzy');
    }
  });

  it('gives way to a guard asked for while it waits for a blow', async () => {
    /** The frame the guard goes up in, and whether the arms were raised before. */
    const guarded = async (brandishes: boolean) => {
      const f = await armed('human', 'oneHanded', 'a', 'oneHanded');
      run(f, 1);
      if (brandishes) f.drive.events.push({ type: 'frenzy', phase: 'roar' });
      let raised = false;
      for (let k = 0; k < LASTS; k++) {
        if (k === 30) f.drive.events.push({ type: 'attack', windup: AHEAD * DT });
        if (k === 40) f.drive.events.push({ type: 'block', on: true });
        f.update(DT);
        const { action } = f.animator.state;
        if (k > 40) raised ||= action === 'frenzy';
        if (action === 'block') return { k, raised };
      }
      return null;
    };
    const plain = await guarded(false);
    expect(plain).not.toBeNull();
    expect(await guarded(true)).toEqual(plain);
  });
});
