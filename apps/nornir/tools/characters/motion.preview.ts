/**
 * Film strips of the player's movements (P-051), on Dawn: Nornir's controller driven by a script
 * on the proving ground, its figure as the page draws it, seen from the side at even steps of
 * time. One PNG a movement into `tools/out/motion/`, and the figures of its feet on the console.
 *
 * Env: MOVES=walk,run,… for some (all by default); PEOPLE, FRAME, WEAPON the character; W and H a
 * frame's size. EYE=<degrees from the front>,<height>,<distance> looks from elsewhere.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import {
  AgXToneMapping,
  Color,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  Matrix4,
  Mesh,
  MeshLambertNodeMaterial,
  PerspectiveCamera,
  Scene,
  Vector3,
} from 'three/webgpu';
import { it } from 'vitest';
import { DEG, Vec3d } from '@nickelm/wanderglobe/core';
import { localFrame } from '@nickelm/wanderglobe/edits';
import { placeCameraRelative } from '@nickelm/wanderglobe/render';
import { sceneSurface } from '../../src/app/character/material';
import { PlayerFigure } from '../../src/app/character/player';
import { provingFloor } from '../../src/app/proving/hero';
import { provingGeometry, waterSurface } from '../../src/app/proving/meshes';
import { ProvingPlayer } from '../../src/app/proving/player';
import { CombatDrive } from '../../src/game/animation';
import type { BodyFrame } from '../../src/game/character/peoples';
import type { CombatEvent } from '../../src/game/combat';
import type { WeaponClass } from '../../src/game/items';
import { ProvingGround, provingObstacles } from '../../src/game/proving';
import type { PoolPiece } from '../../src/game/proving';
import { cast, openAssets, openStage } from './figureStage';

const OUT = join(import.meta.dirname, '../out/motion');
const env = process.env;
const W = Number(env.W ?? 250);
const H = Number(env.H ?? 330);
const DT = 1 / 60;

interface Keys {
  forward?: number;
  sidestep?: number;
  turn?: number;
  run?: boolean;
  jump?: boolean;
}
interface Move {
  /** Local x, y (m), heading (degrees) and the feet's height, where it starts. */
  at: readonly [number, number, number, number?];
  keys: (t: number) => Keys;
  /** The first frame's time and the time between frames (s), and how many. */
  from: number;
  every: number;
  frames?: number;
  /** Where the eye stands round the figure: degrees clockwise from its front, height and distance. */
  eye?: readonly [number, number, number];
  /** The combat's events, by their time. */
  events?: readonly [number, Partial<CombatEvent> & { type: string }][];
}

const go = (forward: number, sidestep = 0, run = true) => ({
  forward,
  sidestep,
  run,
});
const me = 'player';
const swing = (time: number, windup: number): [number, Partial<CombatEvent> & { type: string }] => [
  time,
  { type: 'windup', id: me, target: 'd', ability: 'auto', duration: windup } as never,
];

const FLAT = [-30, -40, 90] as const;
const MOVES: Record<string, Move> = {
  idle: { at: FLAT, keys: () => ({}), from: 1, every: 0.4 },
  walk: { at: FLAT, keys: () => go(1, 0, false), from: 1.5, every: 0.08 },
  run: { at: FLAT, keys: () => go(1), from: 1.5, every: 0.06 },
  start: { at: FLAT, keys: (t) => (t > 1 ? go(1) : {}), from: 0.95, every: 0.06 },
  stop: { at: FLAT, keys: (t) => (t < 1.5 ? go(1) : {}), from: 1.45, every: 0.07 },
  strafe: { at: FLAT, keys: () => go(0, 1), from: 1.5, every: 0.06, eye: [20, 1.3, 4.6] },
  strafeWalk: {
    at: FLAT,
    keys: () => go(0, 1, false),
    from: 1.5,
    every: 0.08,
    eye: [20, 1.3, 4.6],
  },
  diagonal: { at: FLAT, keys: () => go(1, 1), from: 1.5, every: 0.06, eye: [20, 1.3, 4.6] },
  backpedal: { at: FLAT, keys: () => go(-1), from: 1.5, every: 0.07 },
  backWalk: { at: FLAT, keys: () => go(-1, 0, false), from: 1.5, every: 0.09 },
  backRight: { at: FLAT, keys: () => go(-1, 1), from: 1.5, every: 0.07 },
  turn: { at: FLAT, keys: () => ({ turn: 1 }), from: 0.5, every: 0.1, eye: [0, 1.3, 4.6] },
  circle: { at: FLAT, keys: () => ({ ...go(1), turn: 0.7 }), from: 1.5, every: 0.07 },
  jump: { at: FLAT, keys: (t) => ({ jump: t > 0.5 && t < 0.52 }), from: 0.45, every: 0.12 },
  leap: { at: FLAT, keys: (t) => ({ ...go(1), jump: t > 1 && t < 1.02 }), from: 0.95, every: 0.11 },
  up20: { at: [-24, -8, 0], keys: () => go(1, 0, false), from: 1.7, every: 0.1 },
  up40: { at: [0, -5, 0], keys: () => go(1, 0, false), from: 1.4, every: 0.12 },
  down40: { at: [0, 6, 180], keys: () => go(1, 0, false), from: 1.4, every: 0.12 },
  stand40: { at: [0, 2.5, 30], keys: () => ({}), from: 1, every: 0.3, frames: 4 },
  across30: { at: [-14.5, 3, 90], keys: () => go(1, 0, false), from: 0.8, every: 0.1 },
  step: { at: [40, -14, 90], keys: () => go(1, 0, false), from: 0.45, every: 0.08 },
  slide: { at: [24, 5, 180], keys: (t) => (t < 0.55 ? go(1) : {}), from: 0.35, every: 0.09 },
  slideBack: { at: [24, 5, 0], keys: (t) => (t < 0.8 ? go(-1) : {}), from: 0.5, every: 0.09 },
  tread: { at: [40, -55, 90], keys: () => ({}), from: 1.5, every: 0.3, eye: [80, 2.3, 4.6] },
  swim: { at: [42, -55, 270], keys: () => go(1), from: 1.2, every: 0.1, eye: [80, 2.3, 4.6] },
  swimSide: { at: [36, -58, 0], keys: () => go(0, 1), from: 0.7, every: 0.08, eye: [20, 2.3, 4.6] },
  swimBack: { at: [36, -55, 270], keys: () => go(-1), from: 1.2, every: 0.12, eye: [80, 2.3, 4.6] },
  wade: { at: [40, -55, 270], keys: () => go(1), from: 1.6, every: 0.15, eye: [80, 2.3, 5.5] },
  stance: {
    at: FLAT,
    keys: () => ({}),
    events: [[0.1, { type: 'combat', id: me, on: true } as never]],
    from: 0.1,
    every: 0.12,
    eye: [40, 1.3, 4.2],
  },
  swings: {
    at: FLAT,
    keys: () => ({}),
    events: [
      [0.1, { type: 'combat', id: me, on: true } as never],
      swing(1, 0.35),
      swing(2.4, 0.35),
      swing(3.8, 0.35),
    ],
    from: 1,
    every: 0.1,
    frames: 12,
    eye: [40, 1.3, 4.2],
  },
  swings2: {
    at: FLAT,
    keys: () => ({}),
    events: [
      [0.1, { type: 'combat', id: me, on: true } as never],
      swing(1, 0.35),
      swing(2.4, 0.35),
      swing(3.8, 0.35),
    ],
    from: 2.4,
    every: 0.1,
    frames: 12,
    eye: [40, 1.3, 4.2],
  },
  runSwing: {
    at: FLAT,
    keys: () => go(1),
    events: [[0.1, { type: 'combat', id: me, on: true } as never], swing(1.5, 0.35)],
    from: 1.45,
    every: 0.08,
    eye: [60, 1.3, 4.6],
  },
};

it('films the player', async () => {
  mkdirSync(OUT, { recursive: true });
  const stage = await openStage(W, H);
  if (!stage) throw new Error('no GPU adapter');
  const assets = await openAssets('touch');
  const ground = new ProvingGround();
  const obstacles = provingObstacles(ground, () => true);
  const scene = new Scene();
  scene.background = new Color('#c9d8e3');
  scene.fog = new Fog(new Color('#c9d8e3'), 80, 600);
  const { east, north } = localFrame(ground.origin);
  const sun = new DirectionalLight(0xfff1dc, 2.6);
  const hemi = new HemisphereLight(0xc9d8e3, 0x7fa34a, 1.1);
  hemi.position.set(ground.origin.x, ground.origin.y, ground.origin.z);
  scene.add(sun, sun.target, hemi);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 80 });
  sun.shadow.normalBias = 0.02;
  stage.renderer.shadowMap.enabled = true;
  stage.renderer.toneMapping = AgXToneMapping;
  const world = new Group();
  const solid = new Mesh(
    provingGeometry(ground),
    new MeshLambertNodeMaterial({ vertexColors: true }),
  );
  solid.castShadow = solid.receiveShadow = true;
  world.add(solid);
  for (const p of ground.layout.pieces.filter((q): q is PoolPiece => q.kind === 'pool')) {
    const water = new Mesh(
      waterSurface(ground, p),
      new MeshLambertNodeMaterial({ vertexColors: true, transparent: true, opacity: 0.6 }),
    );
    water.renderOrder = 1;
    world.add(water);
  }
  scene.add(world);
  const sunDir = new Vec3d()
    .addScaled(ground.origin, 0.77)
    .addScaled(north, -0.5)
    .addScaled(east, -0.4);
  const camera = new PerspectiveCamera(38, W / H, 0.1, 1000);
  const surface = sceneSurface(assets, sun);
  const basis = new Matrix4();
  const eye = new Vec3d();
  const at = new Vec3d();
  const person = cast(
    assets,
    {
      people: env.PEOPLE ?? 'lowland',
      frame: (env.FRAME ?? 'masculine') as BodyFrame,
      weight: 'leather',
      weapon: (env.WEAPON ?? 'oneHanded') as WeaponClass,
      key: 'motion',
    },
    3,
  );
  const floorAt = provingFloor(ground, obstacles);

  const only = env.MOVES?.split(',') ?? Object.keys(MOVES);
  for (const name of only) {
    const m = MOVES[name];
    if (!m) throw new Error(`no movement "${name}": ${Object.keys(MOVES).join(', ')}`);
    const player = new ProvingPlayer(ground);
    player.controller.obstacles = obstacles;
    const figure = new PlayerFigure(
      {
        radius: ground.radius,
        floorAt,
        surface: () => surface,
        add: (f) => void scene.add(f.object),
        place(f, feet, up, forward) {
          placeCameraRelative(f.object, feet, eye);
          const x = new Vector3().crossVectors(vec(up), vec(forward));
          basis.makeBasis(x, vec(up), vec(forward));
          f.object.quaternion.setFromRotationMatrix(basis);
        },
      },
      { character: person, load: () => Promise.resolve(assets) },
    );
    player.controller.tuning = figure.body.tuning;
    figure.visible = true;
    figure.load();
    while (!figure.figure) {
      if (figure.problem) throw new Error(figure.problem);
      await new Promise((r) => setTimeout(r, 5));
    }
    const fight = new CombatDrive({ id: me });
    const h0 = m.at[2] * DEG;
    player.place(m.at[0], m.at[1], h0, m.at[3] ?? Infinity);
    figure.snap();
    const frames = m.frames ?? 10;
    const tiles: Buffer[] = [];
    const c = player.controller;
    const told = [...(m.events ?? [])];
    const feet = new FeetWatch();
    const states = new Set<string>();
    for (let t = 0, shot = 0; shot < frames; t += DT) {
      const k = m.keys(t);
      c.input.forward = k.forward ?? 0;
      c.input.sidestep = k.sidestep ?? 0;
      c.input.turn = k.turn ?? 0;
      c.input.run = k.run ?? true;
      if (k.jump) c.input.jump = true;
      while (told.length > 0 && told[0][0] <= t)
        fight.take(told.shift()![1] as CombatEvent, figure.actor);
      player.advance(DT);
      player.pose(target);
      player.feet(at);
      const [round, high, far] = env.EYE?.split(',').map(Number) ?? m.eye ?? [90, 1.3, 4.6];
      const size = figure.body.size;
      const f = localFrame(player.renderSpot);
      const a = player.renderHeading + round * DEG;
      eye
        .copy(at)
        .addScaled(player.renderSpot, high * size)
        .addScaled(f.north, Math.cos(a) * far * size)
        .addScaled(f.east, Math.sin(a) * far * size);
      const ahead = target.forward;
      const drawn = {
        spot: player.renderSpot,
        heading: player.renderHeading,
        height: player.renderHeight,
        radius: ground.radius,
      };
      figure.update(c, drawn, { eye, forward: ahead, follows: true }, DT);
      states.add(figure.figure.animator.state.base);
      if (t > 0.5) feet.see(figure, player, ground);
      if (t + 1e-6 < m.from + shot * m.every) continue;
      shot++;
      placeCameraRelative(world, ground.anchor, eye);
      const lookAt = at
        .clone()
        .addScaled(player.renderSpot, 0.85 * size)
        .sub(eye);
      camera.up.copy(vec(player.renderSpot));
      camera.lookAt(vec(lookAt));
      const s = figure.figure.object.position;
      sun.target.position.copy(s);
      sun.position.copy(vec(sunDir)).multiplyScalar(40).add(s);
      sun.target.updateMatrixWorld();
      stage.renderer.render(scene, camera);
      await stage.finish();
      const file = join(OUT, `.frame-${name}.png`);
      await stage.save(file);
      tiles.push(await sharp(file).toBuffer());
    }
    const wide = Math.min(frames, 6);
    const rows = Math.ceil(frames / wide);
    await sharp({
      create: { width: wide * W, height: rows * H, channels: 3, background: '#000' },
    })
      .composite(
        tiles.map((input, i) => ({ input, left: (i % wide) * W, top: Math.floor(i / wide) * H })),
      )
      .png()
      .toFile(join(OUT, `${name}.png`));
    console.log(
      `${name.padEnd(11)} ${c.speed.toFixed(2)} m/s, ${[...states].join(' ')}; ${feet.report()}`,
    );
    figure.figure.object.removeFromParent();
  }
  if (stage.errors.length) throw new Error(stage.errors.join('\n'));
}, 600_000);

const target = {
  pos: new Vec3d(),
  forward: new Vec3d(),
  up: new Vec3d(),
  velocity: new Vec3d(),
  onGround: true,
};
const vec = (v: Readonly<{ x: number; y: number; z: number }>) => new Vector3(v.x, v.y, v.z);

/**
 * How the balls of the feet move over the ground from their touching it to their leaving it. A
 * locked foot stands still by its making, so the locks alone say little: what counts is a foot
 * within 12 mm of the ground, locked or not.
 */
class FeetWatch {
  private readonly last = { L: [0, 0, 0], R: [0, 0, 0] };
  private readonly low = { L: false, R: false };
  private slid = { L: 0, R: 0 };
  private worst = 0;
  private sum = 0;
  private steps = 0;
  private stood = 0;
  private frames = 0;
  private sunk = 0;
  see(p: PlayerFigure, player: ProvingPlayer, ground: ProvingGround): void {
    const { animator } = p.figure!;
    const { model, rig, proportions } = animator;
    const here = ground.local(player.renderSpot);
    const s = Math.sin(player.renderHeading);
    const c = Math.cos(player.renderHeading);
    this.frames += 2;
    for (const side of ['L', 'R'] as const) {
      const b = rig.legs[side].ball * 3;
      const [mx, my, mz] = [model.t[b], model.t[b + 1], model.t[b + 2]];
      const x = here.x + s * mz - c * mx;
      const y = here.y + c * mz + s * mx;
      const z = p.figure!.entity ? 0 : my + player.renderHeight - ground.elevation;
      const g = ground.groundAt(x, y) ?? 0;
      const over = z - g - proportions.ball[side];
      const { planted } = animator.feet.feet[side];
      const low = planted || over < 0.012;
      if (planted) this.stood++;
      this.sunk = Math.min(this.sunk, over);
      if (low && this.low[side])
        this.slid[side] += Math.hypot(x - this.last[side][0], y - this.last[side][1]);
      else if (this.low[side] && !low) {
        this.steps++;
        this.sum += this.slid[side];
        this.worst = Math.max(this.worst, this.slid[side]);
        this.slid[side] = 0;
      }
      this.low[side] = low;
      this.last[side] = [x, y, z];
    }
  }
  report(): string {
    const mm = (v: number) => (v * 1000).toFixed(0);
    return (
      `${this.steps} steps, slid ${mm(this.sum / Math.max(1, this.steps))} mm a step (worst ` +
      `${mm(this.worst)}), a foot locked ${((100 * this.stood) / this.frames).toFixed(0)} %, ` +
      `deepest ${mm(this.sunk)} mm`
    );
  }
}
