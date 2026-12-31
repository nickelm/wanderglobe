/** _Stick_ and _Follow_ (P-084, D-1512): how one goes after another by oneself. */
import { Vec3d } from '@nickelm/wanderglobe/core';
import { localFrame } from '@nickelm/wanderglobe/edits';
import { describe, expect, it } from 'vitest';
import { bearingTo, Pursuit, PURSUIT, turnBetween } from '../src/game/character/pursuit';
import type { PursuitKind } from '../src/game/character/pursuit';

const R = 60_000;
const at = new Vec3d(0, 0, R);
const { east, north } = localFrame(at.clone().normalize());
const spot = (e: number, n: number) => at.clone().addScaled(east, e).addScaled(north, n);

describe('a bearing', () => {
  it('is from north by east', () => {
    expect(bearingTo(at, spot(0, 5))).toBeCloseTo(0);
    expect(bearingTo(at, spot(5, 0))).toBeCloseTo(Math.PI / 2);
    expect(bearingTo(at, at)).toBeNull();
    expect(turnBetween(3, -3)).toBeCloseTo(2 * Math.PI - 6);
  });
});

/** Runs after somebody who goes by `path` for `secs`, and tells how it went. */
function run(kind: PursuitKind, path: (t: number) => [number, number], secs: number, heading = 0) {
  const p = new Pursuit();
  p.begin(kind, 'x');
  const [top, dt] = [9, 1 / 60];
  let [e, n, h] = [0, 0, heading];
  const gaps: number[] = [];
  let off = 0;
  for (let t = 0; t < secs; t += dt) {
    const [x, y] = path(t);
    const [x1, y1] = path(t + dt);
    const gap = Math.hypot(x - e, y - n) - 0.8;
    const velocity = new Vec3d().addScaled(east, (x1 - x) / dt).addScaled(north, (y1 - y) / dt);
    const feet = spot(e, n);
    const s = p.steer(feet, h, { feet: spot(x, y), velocity }, gap, top, dt);
    h += s.turn;
    e += Math.sin(h) * s.forward * top * dt;
    n += Math.cos(h) * s.forward * top * dt;
    gaps.push(gap);
    off = Math.abs(turnBetween(h, bearingTo(spot(e, n), spot(x1, y1))!));
  }
  return { gaps, off };
}

describe('going after somebody', () => {
  it('stops within a blow’s reach, facing it, and does not run it over', () => {
    const { gaps, off } = run('stick', () => [20, -15], 6, 0);
    expect(gaps.at(-1)).toBeLessThan(PURSUIT.stand.stick + PURSUIT.slack);
    expect(Math.min(...gaps)).toBeGreaterThan(PURSUIT.stand.stick - 0.3);
    expect(off).toBeLessThan(0.02);
  });

  it('stays with one that runs, circles or turns back', () => {
    for (const path of [
      (t: number): [number, number] => [0, 3 + 7 * t],
      (t: number): [number, number] => [8 * Math.sin(0.8 * t), 8 * Math.cos(0.8 * t)],
      (t: number): [number, number] => [0, 3 + 12 * Math.sin(0.6 * t)],
    ]) {
      const { gaps } = run('stick', path, 20);
      // In reach of a blow (3.5 m) all the time, once it is there.
      expect(Math.max(...gaps.slice(180))).toBeLessThan(3.4);
    }
  });

  it('follows farther behind', () => {
    const { gaps } = run('follow', (t) => [5 * t, 8], 12);
    expect(gaps.at(-1)).toBeGreaterThan(PURSUIT.stand.follow - 0.5);
    expect(gaps.at(-1)).toBeLessThan(PURSUIT.stand.follow + 1);
  });

  it('does nothing without anybody', () => {
    const p = new Pursuit();
    const to = { feet: spot(5, 5), velocity: new Vec3d() };
    expect(p.steer(at, 0, to, 5, 9, 0.02)).toEqual({ turn: 0, forward: 0 });
  });
});
