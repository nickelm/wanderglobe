/**
 * What the characters cost the main thread (P-051): a player and thirty others, dressed and
 * armed, walking and fighting at the distances of a village square. No GPU and no renderer.
 * Prints the time of a frame and of its parts.
 *
 * Env: FRAMES (600 by default), CROWD (30).
 */
import { it } from 'vitest';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { DyeTable } from '../../src/app/character/dyes';
import { CharacterFigure } from '../../src/app/character/figure';
import type { GroundProbe } from '../../src/game/animation';
import { PEOPLES } from '../../src/game/character/peoples';
import { cast, openAssets } from './figureStage';
import type { Cast } from './figureStage';

const FRAMES = Number(process.env.FRAMES ?? 600);
const CROWD = Number(process.env.CROWD ?? 30);
const WEAPONS = ['oneHanded', 'twoHanded', 'bow', 'staff'] as const;
const WEIGHTS = ['plate', 'mail', 'leather', 'cloth'] as const;

const hill: GroundProbe = (x, z, out) => {
  out.height = 0.04 * x + 0.03 * z;
  out.nx = -0.04;
  out.ny = 1;
  out.nz = -0.03;
  return true;
};

const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / Math.max(1, v.length);
const at = (v: number[], share: number) =>
  [...v].sort((a, b) => a - b)[Math.floor(share * v.length)];
const ms = (v: number) => v.toFixed(3);

it('times the crowd', async () => {
  const assets = await openAssets('touch');
  const surface = { material: new MeshBasicNodeMaterial(), dyes: new DyeTable(), dispose() {} };
  const people = Array.from({ length: CROWD + 1 }, (_, i): Cast => ({
    people: PEOPLES[i % PEOPLES.length].id,
    frame: i % 2 ? 'feminine' : 'masculine',
    weapon: WEAPONS[i % 4],
    weight: WEIGHTS[i % 4],
    drawn: i % 3 === 0,
  }));
  const plans: number[] = [];
  const figures = people.map((c, i) => {
    const who = cast(assets, c, i);
    const t0 = performance.now();
    const f = new CharacterFigure(assets, surface, { ...who, stagger: i });
    plans.push(performance.now() - t0);
    return f;
  });
  await Promise.all(figures.map((f) => f.ready));
  console.log(
    `made ${figures.length}: constructor ${ms(mean(plans.slice(5)))} ms, worker ${ms(mean(figures.map((f) => f.stats.buildMs)))} ms, swap ${ms(mean(figures.map((f) => f.stats.swapMs)))} ms on average, ${ms(
      at(
        figures.map((f) => f.stats.swapMs),
        0.95,
      ),
    )} at the 95th`,
  );
  // The player by the camera, ten round it, ten across the square, the rest down the street.
  const distance = (i: number) => (i === 0 ? 5 : i <= 10 ? 6 + i : i <= 20 ? 12 + i : 25 + 1.5 * i);
  const own: number[] = [];
  const all: number[] = [];
  const near: number[] = [];
  figures.forEach((f, i) => {
    f.drive.probe = hill;
    f.drive.velocity.forward = i % 5 === 4 ? 0 : 1 + (i % 4) * 1.5;
    f.drive.stance = i % 3 === 0 ? 'combat' : 'relaxed';
  });
  for (let k = 0; k < FRAMES + 120; k++) {
    const t0 = performance.now();
    let player = 0;
    for (let i = 0; i < figures.length; i++) {
      const f = figures[i];
      if (i % 3 === 0 && (k + i * 7) % 90 === 0)
        f.drive.events.push({ type: 'attack', windup: 0.4 });
      if ((k + i * 11) % 130 === 0) f.drive.events.push({ type: 'hit', x: 0, z: 1, severity: 0.5 });
      f.drive.lookAt = LOOK;
      f.update(1 / 60, { distance: distance(i), visible: true });
      if (i === 0) player = performance.now() - t0;
      if (i === 10 && k >= 120) near.push(performance.now() - t0);
    }
    if (k < 120) continue;
    own.push(player);
    all.push(performance.now() - t0);
  }
  const level = (l: number) => figures.filter((f) => f.stats.level === l).length;
  console.log(
    [
      `the player ${ms(mean(own))} ms (95th ${ms(at(own, 0.95))})`,
      `with the ten nearest ${ms(mean(near))} ms`,
      `all ${figures.length} ${ms(mean(all))} ms (95th ${ms(at(all, 0.95))})`,
      `levels ${level(0)}/${level(1)}/${level(2)}`,
      `${figures.reduce((s, f) => s + f.stats.triangles, 0)} triangles`,
    ].join('; '),
  );
  // Everything as near as the player.
  const full: number[] = [];
  for (let k = 0; k < 200; k++) {
    const t0 = performance.now();
    for (const f of figures) f.update(1 / 60, { distance: 4, visible: true });
    if (k >= 40) full.push(performance.now() - t0);
  }
  console.log(`all in full detail ${ms(mean(full))} ms, ${ms(mean(full) / figures.length)} each`);
});
const LOOK = { x: 0.5, y: 1.6, z: 3 };
