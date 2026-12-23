/**
 * The player's character on the move (P-051), without a GPU: Nornir's controller driven by
 * scripts on the proving ground, its figure as the pages draw it, on the committed files. The
 * states it passes through, its feet over the ground, and what stands in while it loads.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Group, MeshBasicNodeMaterial } from 'three/webgpu';
import { beforeAll, describe, expect, it } from 'vitest';
import { DEG, Vec3d } from '@nickelm/wanderglobe/core';
import { assembleAssets } from '../src/app/character/assets';
import type { CharacterAssets } from '../src/app/character/assets';
import { DyeTable } from '../src/app/character/dyes';
import { loadFiles } from '../src/app/character/load';
import { buildCharacter } from '../src/app/character/merge';
import { PlayerFigure } from '../src/app/character/player';
import { playerBody, rigFor } from '../src/app/character/playerBody';
import { FOOT_TUNING, FootProbe } from '../src/app/character/playerGround';
import { changed, next } from '../src/app/character/wardrobe';
import { PROVING_RIG } from '../src/app/proving/cameras';
import { provingFloor } from '../src/app/proving/hero';
import { ProvingPlayer } from '../src/app/proving/player';
import { defaultAppearance } from '../src/game/character/appearance';
import { CHARACTER_TUNING } from '../src/game/character/controller';
import { PEOPLES, peopleById } from '../src/game/character/peoples';
import { defaultPlayer } from '../src/game/character/player';
import { ProvingGround, provingObstacles } from '../src/game/proving';

const FILES = join(import.meta.dirname, '../assets/characters');
const DT = 1 / 60;
const ground = new ProvingGround();
const obstacles = provingObstacles(ground, () => true);
const floorAt = provingFloor(ground, obstacles);

let assets: CharacterAssets;
beforeAll(async () => {
  const files = await loadFiles(
    {
      async read(path) {
        return Uint8Array.from(await readFile(join(FILES, path))).buffer;
      },
      decode: (_file, size) => Promise.resolve(new Uint8Array(size * size * 4)),
    },
    { mask: 4, surface: 4 },
  );
  assets = assembleAssets(files.loaded, 0, (plan) =>
    Promise.resolve(buildCharacter(plan, files.library)),
  );
}, 60_000);

interface Keys {
  forward?: number;
  sidestep?: number;
  turn?: number;
  run?: boolean;
  jump?: boolean;
}

function host(add: () => void = () => {}) {
  return {
    radius: ground.radius,
    floorAt,
    surface: () => ({
      material: new MeshBasicNodeMaterial(),
      dyes: new DyeTable(),
      dispose() {},
    }),
    add,
    place() {},
  };
}

interface Run {
  states: string[];
  /** Per step from a foot's touching down to its leaving (m), feet within 12 mm of the ground. */
  slides: number[];
  /** The standing feet's soles off the ground, worst (m), once they are down. */
  off: number;
  /** The most the pelvis moved in a frame against the body (m). */
  jolt: number;
  reads: number;
  speed: number;
}

/** Runs a script from local (x, y) at a heading (degrees) and watches from `from` s on. */
async function run(
  at: readonly [number, number, number],
  keys: (t: number) => Keys,
  seconds: number,
  from = 0.6,
  character = defaultPlayer(),
): Promise<Run> {
  const player = new ProvingPlayer(ground);
  player.controller.obstacles = obstacles;
  const f = new PlayerFigure(host(), { character, load: () => Promise.resolve(assets) });
  player.controller.tuning = f.body.tuning;
  f.visible = true;
  f.load();
  for (let i = 0; i < 400 && !f.figure; i++) await new Promise((r) => setTimeout(r, 5));
  expect(f.problem).toBeNull();
  const { animator } = f.figure!;
  player.place(at[0], at[1], at[2] * DEG);
  f.snap();
  const out: Run = { states: [], slides: [], off: 0, jolt: 0, reads: 0, speed: 0 };
  const view = { eye: new Vec3d(0, 0, 1e9), forward: new Vec3d(0, 0, 1), follows: true };
  const target = {
    pos: new Vec3d(),
    forward: new Vec3d(),
    up: new Vec3d(),
    velocity: new Vec3d(),
    onGround: true,
  };
  const c = player.controller;
  const last = { L: [0, 0], R: [0, 0] };
  const low = { L: false, R: false };
  const slid = { L: NaN, R: NaN };
  const stood = { L: 0, R: 0 };
  let pelvis = NaN;
  for (let t = 0; t < seconds; t += DT) {
    const k = keys(t);
    c.input.forward = k.forward ?? 0;
    c.input.sidestep = k.sidestep ?? 0;
    c.input.turn = k.turn ?? 0;
    c.input.run = k.run ?? true;
    if (k.jump) c.input.jump = true;
    player.advance(DT);
    player.pose(target);
    f.update(
      c,
      {
        spot: player.renderSpot,
        heading: player.renderHeading,
        height: player.renderHeight,
        radius: ground.radius,
      },
      view,
      DT,
    );
    const { model, rig, proportions } = animator;
    let sum = 0;
    for (const v of animator.palette) sum += v;
    if (!Number.isFinite(sum)) throw new Error(`not finite at ${t.toFixed(2)} s`);
    if (out.states.at(-1) !== animator.state.base) out.states.push(animator.state.base);
    out.reads = Math.max(out.reads, f.feet.reads);
    if (t < from) continue;
    out.speed = c.speed;
    const y = model.t[rig.role.pelvis * 3 + 1];
    if (!Number.isNaN(pelvis)) out.jolt = Math.max(out.jolt, Math.abs(y - pelvis));
    pelvis = y;
    const here = ground.local(player.renderSpot);
    const s = Math.sin(player.renderHeading);
    const co = Math.cos(player.renderHeading);
    for (const side of ['L', 'R'] as const) {
      const b = rig.legs[side].ball * 3;
      const [mx, my, mz] = [model.t[b], model.t[b + 1], model.t[b + 2]];
      const x = here.x + s * mz - co * mx;
      const z = here.y + co * mz + s * mx;
      const g = floorAt(ground.direction(x, z), player.renderHeight, 0.5) ?? NaN;
      const over = my + player.renderHeight - g - proportions.ball[side];
      const { planted } = animator.feet.feet[side];
      // A step counts from a touch that was seen.
      if (planted || over < 0.012) {
        if (low[side]) slid[side] += Math.hypot(x - last[side][0], z - last[side][1]);
        else slid[side] = t === from ? NaN : 0;
        low[side] = true;
      } else {
        if (low[side] && !Number.isNaN(slid[side])) out.slides.push(slid[side]);
        low[side] = false;
      }
      // The sole comes down onto the ground over its first frames.
      stood[side] = planted ? stood[side] + 1 : 0;
      if (stood[side] > 4) out.off = Math.max(out.off, Math.abs(over));
      last[side] = [x, z];
    }
  }
  f.dispose();
  return out;
}

const mean = (v: readonly number[]) => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);

describe('the feet on the move', () => {
  // A foot goes with the body for part of a frame as it comes off: at 9 m/s a frame is 150 mm.
  const cases: [string, Keys, number, number][] = [
    ['walk', { forward: 1, run: false }, 2.5, 0.04],
    ['run', { forward: 1 }, 9, 0.05],
    ['sidestep at a walk', { sidestep: 1, run: false }, 2.5, 0.08],
    ['sidestep at a run', { sidestep: 1 }, 9, 0.05],
    ['backpedal at a walk', { forward: -1, run: false }, 1.37, 0.04],
    ['backpedal at a run', { forward: -1 }, 4.95, 0.04],
  ];
  it.each(cases)('%s: they hardly slide', async (_name, keys, speed, most) => {
    const r = await run([-60, -60, 45], () => keys, 4, 1.2);
    expect(r.speed).toBeCloseTo(speed, 0);
    expect(r.slides.length).toBeGreaterThan(4);
    expect(mean(r.slides)).toBeLessThan(most);
    expect(r.states).toEqual(['locomotion']);
    expect(r.reads).toBeLessThanOrEqual(FOOT_TUNING.budget);
  });

  it.each(PEOPLES.map((p) => p.id))(
    '%s: neither do their feet, whatever their legs',
    async (id) => {
      const body = changed(defaultPlayer(), { people: id });
      for (const keys of [{ forward: 1, run: false }, { forward: 1 }]) {
        const r = await run([-60, -60, 45], () => keys, 4, 1.2, body);
        expect(r.slides.length).toBeGreaterThan(4);
        expect(mean(r.slides), `at ${r.speed} m/s`).toBeLessThan(0.09);
      }
    },
  );

  it('stand on a slope of 30 degrees and stay there', async () => {
    const r = await run([-12, 2, 0], () => ({}), 2.5, 1.2);
    expect(r.off).toBeLessThan(0.03);
    expect(mean(r.slides)).toBe(0);
    // Breath only.
    expect(r.jolt).toBeLessThan(0.002);
    expect(r.reads).toBeLessThanOrEqual(FOOT_TUNING.budget);
  });

  it('walk up that slope', async () => {
    const r = await run([-12, -3, 0], () => ({ forward: 1, run: false }), 3, 1.6);
    expect(r.off).toBeLessThan(0.03);
    expect(mean(r.slides)).toBeLessThan(0.07);
  });
});

describe('the states', () => {
  it('a jump goes up, over and back to the ground', async () => {
    const r = await run([-60, -60, 45], (t) => ({ forward: 1, jump: t > 1 && t < 1.01 }), 3);
    expect(r.states).toEqual(['locomotion', 'jump', 'air', 'locomotion']);
  });

  it('a steep slope is slid down', async () => {
    const r = await run([24, 5, 180], (t) => (t < 0.55 ? { forward: 1 } : {}), 3);
    expect(r.states).toContain('slide');
    expect(r.states.at(-1)).toBe('locomotion');
  });

  it('the pool is swum in', async () => {
    const r = await run([35, -45, 180], () => ({ forward: 1 }), 2.2);
    expect(r.states.at(-1)).toBe('swim');
  });
});

describe('the stand-in', () => {
  const seen = async (load: () => Promise<CharacterAssets>) => {
    const standIn = new Group();
    let added = 0;
    const f = new PlayerFigure(
      host(() => added++),
      { standIn, character: defaultPlayer(), load },
    );
    expect(standIn.visible).toBe(false);
    f.visible = true;
    expect(standIn.visible).toBe(true);
    f.load();
    f.load();
    expect(standIn.visible).toBe(true);
    for (let i = 0; i < 400 && !f.figure && !f.problem; i++)
      await new Promise((r) => setTimeout(r, 5));
    return { f, standIn, added };
  };

  it('walks until the figure is there, and hides with it', async () => {
    const { f, standIn, added } = await seen(() => Promise.resolve(assets));
    expect(added).toBe(1);
    expect(standIn.visible).toBe(false);
    expect(f.figure!.object.visible).toBe(true);
    f.visible = false;
    expect(f.figure!.object.visible).toBe(false);
  });

  it('the figure thins out where the camera is inside it', async () => {
    const { f } = await seen(() => Promise.resolve(assets));
    const player = new ProvingPlayer(ground);
    player.place(0, -40, 0);
    const eye = new Vec3d();
    const drawn = {
      spot: player.renderSpot,
      heading: 0,
      height: player.renderHeight,
      radius: ground.radius,
    };
    const from = (off: number) => {
      const { spot } = drawn;
      eye.copy(spot).scale(ground.radius + drawn.height + 1.6);
      eye.y += off;
      f.update(player.controller, drawn, { eye, forward: new Vec3d(0, 0, 1), follows: true }, DT);
      return f.figure!.dissolve;
    };
    expect(from(0)).toBe(1);
    expect(from(3)).toBe(0);
    expect(from(0.8)).toBeGreaterThan(0);
    // Only the camera is in the way: the shadow stays.
    expect(from(0.6)).toBeGreaterThan(0.5);
    expect(f.figure!.castShadows).toBe(true);
  });

  it('takes a step over a few frames, and no lift or teleport for one', async () => {
    let height = NaN;
    const plain = host();
    const place = (_: unknown, feet: Readonly<Vec3d>) => (height = feet.length() - ground.radius);
    const f = new PlayerFigure(
      { ...plain, place },
      { character: defaultPlayer(), load: () => Promise.resolve(assets) },
    );
    f.visible = true;
    f.load();
    for (let i = 0; i < 400 && !f.figure; i++) await new Promise((r) => setTimeout(r, 5));
    const stand = {
      velocity: { forward: 0, right: 0 },
      heading: 0,
      height: 0,
      onGround: true,
      lastFall: null,
    };
    const drawn = { spot: new Vec3d(0, 0, 1), heading: 0, height: 0, radius: ground.radius };
    const view = { eye: new Vec3d(0, 0, 1e9), forward: new Vec3d(0, 0, 1), follows: true };
    const step = (n = 1) => {
      for (let i = 0; i < n; i++) f.update(stand, drawn, view, DT);
      return height;
    };
    step(5);
    drawn.height = 0.3;
    expect(step()).toBeLessThan(0.28);
    expect(height).toBeGreaterThan(0.01);
    expect(step(40)).toBeCloseTo(0.3, 2);
    drawn.height = 5;
    expect(step()).toBeCloseTo(5, 2);
    // A jump of place that the host told nobody of is no run of a hundred meters.
    let snaps = 0;
    const { animator } = f.figure!;
    const snap = animator.snap.bind(animator);
    animator.snap = () => (snaps++, snap());
    drawn.spot = new Vec3d(100 / ground.radius, 0, 1).normalize();
    step();
    expect(f.drive.jumped).toBe(true);
    expect(f.figure!.drive.velocity.right).toBe(0);
    expect(snaps).toBe(1);
    step();
    expect(snaps).toBe(1);
    f.dispose();
  });

  it('gives everything back when it goes while its files or its mesh are still coming', async () => {
    const { warn } = console;
    console.warn = () => {};
    const wait = () => new Promise((r) => setTimeout(r, 20));
    for (const when of ['files', 'mesh', 'no mesh'] as const) {
      let come = (_: CharacterAssets) => {};
      let built = () => {};
      const slow = {
        ...assets,
        build: (plan: Parameters<CharacterAssets['build']>[0]) =>
          new Promise<void>((done) => (built = done)).then(() => {
            if (when === 'no mesh') throw new Error('none');
            return assets.build(plan);
          }),
      };
      let [added, taken, left] = [0, 0, 0];
      const plain = host(() => added++);
      const surface = () => {
        taken++;
        return { ...plain.surface(), dispose: () => left++ };
      };
      const f = new PlayerFigure(
        { ...plain, surface },
        { character: defaultPlayer(), load: () => new Promise((done) => (come = done)) },
      );
      f.load();
      if (when === 'files') f.dispose();
      come(slow);
      await wait();
      if (when === 'mesh') f.dispose();
      built();
      await wait();
      if (when === 'no mesh') f.dispose();
      const surfaces = when === 'files' ? 0 : 1;
      expect([added, taken, left], when).toEqual([0, surfaces, surfaces]);
      expect(f.figure).toBeNull();
    }
    console.warn = warn;
  });

  it('stays if the files never come', async () => {
    const { warn } = console;
    console.warn = () => {};
    const { f, standIn } = await seen(() => Promise.reject(new Error('gone')));
    console.warn = warn;
    expect(f.problem).toBe('gone');
    expect(standIn.visible).toBe(true);
  });
});

describe('the ground under the feet', () => {
  it('is looked at once for a foot that stands, and no more than its budget', () => {
    let asked = 0;
    const probe = new FootProbe((d) => {
      asked++;
      return 0.3 * ground.local(d).x;
    }, ground.radius);
    const spot = ground.direction(0, 0);
    const hit = { height: 0, nx: 0, ny: 1, nz: 0 };
    probe.place(spot, 0, 0, DT);
    // The model's +x is to its left, so west: the ground falls that way.
    expect(probe.probe(0.2, 0, hit)).toBe(true);
    expect(hit.height).toBeCloseTo(-0.06, 3);
    expect(hit.nx / hit.ny).toBeCloseTo(0.3, 3);
    expect(asked).toBe(5);
    probe.place(spot, 0, 0, DT);
    expect(probe.probe(0.2, 0, hit)).toBe(true);
    expect(asked).toBe(5);
    for (let i = 0; i < 20; i++) probe.probe(i, 0, hit);
    expect(probe.reads).toBeLessThanOrEqual(FOOT_TUNING.budget);
  });

  it('is level at the edge of a drop', () => {
    const probe = new FootProbe((d) => (ground.local(d).x > 0.05 ? -5 : 0), ground.radius);
    const hit = { height: 1, nx: 1, ny: 0, nz: 0 };
    probe.place(ground.direction(0, 0), 0, 0, DT);
    expect(probe.probe(0, 0, hit)).toBe(true);
    expect(hit).toMatchObject({ height: 0, ny: 1 });
  });

  it('is level on a stair, which breaks to both sides', () => {
    const stair = (d: Readonly<Vec3d>) => 0.5 * Math.round(ground.local(d).x / 0.1);
    const probe = new FootProbe(stair, ground.radius);
    const hit = { height: 1, nx: 1, ny: 0, nz: 0 };
    probe.place(ground.direction(0, 0), 0, 0, DT);
    expect(probe.probe(0, 0, hit)).toBe(true);
    expect(hit).toMatchObject({ height: 0, ny: 1 });
  });
});

describe("the body's size", () => {
  const body = (id: string) => playerBody(defaultAppearance(peopleById(id)!));

  it('leaves the walk of men alone', () => {
    const b = body('lowland');
    expect(b.tuning).toBe(CHARACTER_TUNING);
    expect(b.eye).toBeCloseTo(1.62, 6);
    const rig = rigFor(PROVING_RIG, b);
    expect({ ...rig, aimUp: PROVING_RIG.aimUp }).toEqual(PROVING_RIG);
    // Aimed a little lower: its feet are in the picture.
    expect(rig.aimUp).toBeLessThan(PROVING_RIG.aimUp);
    const down = Math.atan2(b.eye + rig.height, rig.distance);
    const axis = Math.atan2(rig.height - rig.aimUp, rig.distance + rig.aimAhead);
    expect(down - axis).toBeLessThan(0.98 * (rig.fov / 2));
  });

  it('makes a troll slower and heavier, and its camera stand back', () => {
    const b = body('troll');
    expect(b.tuning.run).toBeLessThan(CHARACTER_TUNING.run);
    expect(b.tuning.accel).toBeLessThan(CHARACTER_TUNING.accel);
    expect(b.tuning.jumpHeight).toBeLessThan(CHARACTER_TUNING.jumpHeight);
    expect(b.tuning.bodyHeight).toBeGreaterThan(2.3);
    expect(rigFor(PROVING_RIG, b).distance).toBeGreaterThan(PROVING_RIG.distance * 1.3);
  });

  it('gives every people a body that can walk', () => {
    for (const p of PEOPLES) {
      const { tuning } = body(p.id);
      for (const [k, v] of Object.entries(tuning))
        if (typeof v === 'number') expect(Number.isFinite(v), `${p.id} ${k}`).toBe(true);
      expect(tuning.swimDepth, p.id).toBeLessThan(tuning.bodyHeight);
    }
  });
});

describe('quick changes', () => {
  it('take what is known and leave the rest', () => {
    const c = defaultPlayer();
    expect(changed(c, {})).toBe(c);
    expect(changed(c, { weapon: 'nonsense', people: null })).toBe(c);
    expect(changed(c, { weapon: 'axe' }).equipment.items.mainHand!.type).toBe('axe');
    expect(changed(c, { people: 'troll' }).appearance.people).toBe('troll');
  });

  it('come round again', () => {
    let c = defaultPlayer();
    const seen = new Set<string | undefined>();
    for (let i = 0; i < 6; i++) {
      seen.add(c.equipment.items.mainHand?.type);
      c = changed(c, next(c, 'weapon'));
    }
    expect(seen.size).toBeGreaterThan(3);
    expect(c.equipment.items.mainHand?.type).toBe('sword');
  });
});
