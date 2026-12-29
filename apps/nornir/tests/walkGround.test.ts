/**
 * What the shell's walk asks of the world (WP-2.122): the body is held until the drawn ground and
 * what stands on it are in, is put on the floor a save stood on, follows the obstacles, and hears
 * the night fall — once, and not one a load jumps over.
 */
import { describe, expect, it, vi } from 'vitest';
import { defaultEpoch, EARTH_ORBIT, latLonToDirection, Vec3d } from '@nickelm/wanderglobe/core';
import { offsetPoint } from '@nickelm/wanderglobe/edits';
import { groundOf, WorldEvents, WorldQuery } from '@nickelm/wanderglobe/query';
import { GROUND_WAIT, PUT_WAIT, WalkGround } from '../src/app/walkGround';
import type { WalkView } from '../src/app/walkGround';
import { CharacterController } from '../src/game/character/controller';
import { followNight } from '../src/game/wolves';

const R = 500_000;
const spot = latLonToDirection(0.1, 0.2);

/** A walk over made ground at `level`, its obstacles in when `around.in`. */
function scene(water: number | null = null) {
  const around = { in: false, followed: new Set<unknown>(), level: 9, height: 40 };
  const obstacles = {
    ready: () => around.in,
    follow: (b: unknown) => around.followed.add(b),
    unfollow: (b: unknown) => around.followed.delete(b),
  };
  const walk = new WalkGround({ terrain: {}, obstacles } as unknown as WalkView, 0.3);
  const show = () => {
    walk.query = new WorldQuery({
      radius: R,
      ground: {
        read: (d, out) =>
          groundOf(
            () => around.height,
            () => water,
            around.level,
          ).read(d, out),
      },
    });
    // As `open` sets it.
    (walk as unknown as { bodyGround: unknown }).bodyGround = walk.query.bodyGround(0.3);
  };
  const c = new CharacterController(R, walk.ground);
  const body = {
    get spot() {
      return c.spot;
    },
    setPlace: vi.fn((d: Readonly<Vec3d>, h: number, feet?: number) => c.place(d, h, feet)),
  };
  return { walk, around, show, c, body };
}

describe('the walk is put down', () => {
  it('not before the obstacles are known while the view is covered', () => {
    const s = scene();
    s.show();
    s.around.level = 12;
    s.walk.put(s.body, spot, 1);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(s.walk.waiting(s.body, 0, true)).toBe(true);
    // Long over what it waits in the open.
    expect(s.walk.waiting(s.body, 40, true)).toBe(true);
    expect(warn).not.toHaveBeenCalled();
    // The cover has reached its own limit and is gone.
    expect(s.walk.waiting(s.body, 46)).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
    s.walk.put(s.body, spot, 1);
    expect(s.walk.waiting(s.body, 50, true)).toBe(true);
    s.around.in = true;
    expect(s.walk.waiting(s.body, 51, true)).toBe(false);
  });

  it('when the finest ground and the obstacles are in, on the ground as it is then', () => {
    const s = scene();
    s.walk.put(s.body, spot, 1);
    expect(s.walk.waiting(s.body, 0)).toBe(true);
    s.show();
    // A coarse tile's height first: seen, not walked on.
    expect(s.walk.waiting(s.body, 1)).toBe(true);
    s.around.level = 12;
    s.around.height = 43;
    expect(s.walk.waiting(s.body, 2)).toBe(true);
    s.around.in = true;
    expect(s.walk.waiting(s.body, 3)).toBe(false);
    expect(s.c.height).toBeCloseTo(43, 9);
    expect(s.c.onGround).toBe(true);
    s.c.step(1 / 120);
    expect(s.c.last.lifted).toBe(false);
    // And no more after that.
    const { calls } = s.body.setPlace.mock;
    const n = calls.length;
    expect(s.walk.waiting(s.body, 4)).toBe(false);
    expect(calls.length).toBe(n);
  });

  it('beside what stands there, where it is asked to stand clear', () => {
    const s = scene();
    s.around.level = 12;
    s.around.in = true;
    s.show();
    // A well of 2 m about the place, and a house ahead of it.
    const house = offsetPoint(spot, 1, 11, 0, R);
    const inside = (d: Readonly<Vec3d>, c: Readonly<Vec3d>, r: number) =>
      Math.max(0, r - d.distanceTo(c) * R);
    s.walk.query!.obstacles = {
      push: (d: Readonly<Vec3d>, _feet: number, shape: { radius: number }) =>
        Math.max(inside(d, spot, 2 + shape.radius), inside(d, house, 5 + shape.radius)),
    } as unknown as WorldQuery['obstacles'];
    s.walk.put(s.body, spot, 1);
    expect(s.c.spot.distanceTo(spot)).toBeLessThan(1e-12);
    s.walk.put(s.body, spot, 1, Infinity, true);
    const out = s.c.spot.distanceTo(spot) * R;
    expect(out).toBeGreaterThan(3.2);
    expect(out).toBeLessThan(12);
    expect(s.c.spot.distanceTo(house) * R).toBeGreaterThan(6.2);
    // Down with nothing there until the village is planned, its trees still to come.
    const village = s.walk.query!.obstacles;
    s.walk.query!.obstacles = { push: () => 0 } as unknown as WorldQuery['obstacles'];
    s.walk.put(s.body, spot, 1, Infinity, true);
    expect(s.walk.waiting(s.body, 200)).toBe(false);
    expect(s.c.spot.distanceTo(spot) * R).toBeLessThan(0.1);
    s.around.in = false;
    s.walk.query!.obstacles = village;
    expect(s.walk.waiting(s.body, 201)).toBe(false);
    const at = s.c.spot.clone();
    expect(at.distanceTo(spot) * R).toBeGreaterThan(3.2);
    expect(s.walk.waiting(s.body, 202)).toBe(false);
    expect(s.c.spot.distanceTo(at) * R).toBeLessThan(0.1);
    // Gone from there, it stands where it likes.
    s.c.place(spot, 0);
    expect(s.walk.waiting(s.body, 203)).toBe(false);
    expect(s.walk.waiting(s.body, 204)).toBe(false);
    expect(s.c.spot.distanceTo(spot) * R).toBeLessThan(0.1);
  });

  it('after a while without them all the same', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const s = scene();
    s.show();
    s.around.level = 12;
    s.walk.put(s.body, spot, 0);
    expect(s.walk.waiting(s.body, 100)).toBe(true);
    expect(s.walk.waiting(s.body, 100 + PUT_WAIT + 0.1)).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('never on a coarser tile before a minute is over', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const s = scene();
    s.show();
    s.walk.put(s.body, spot, 0);
    expect(s.walk.waiting(s.body, 100)).toBe(true);
    expect(s.walk.waiting(s.body, 100 + PUT_WAIT + 0.1)).toBe(true);
    expect(warn).not.toHaveBeenCalled();
    expect(s.walk.waiting(s.body, 100 + GROUND_WAIT + 0.1)).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('afloat where a save swam, and on the top ground where a save has no floor', () => {
    const s = scene(45);
    s.show();
    s.around.level = 12;
    s.around.in = true;
    s.walk.put(s.body, spot, 0);
    expect(s.c.state).toBe('swimming');
    const feet = s.c.height;
    expect(feet).toBeCloseTo(45 - 1.1, 9);
    s.walk.put(s.body, spot, 0, feet);
    expect(s.c.state).toBe('swimming');
    expect(s.c.height).toBeCloseTo(feet, 9);
    const old = scene();
    old.show();
    old.around.level = 12;
    old.around.in = true;
    // An older save's coarse height, 5 m under the drawn ground.
    old.walk.put(old.body, spot, 0, 35);
    expect(old.c.height).toBeCloseTo(40, 9);
  });

  it("on the grid's height while no tile is in, which the queries still call unknown", () => {
    const s = scene();
    s.show();
    let known = false;
    const read = groundOf(() => (known ? 43 : null), null, 12);
    s.walk.query = new WorldQuery({ radius: R, ground: read });
    Object.assign(s.walk, { bodyGround: s.walk.query.bodyGround(0.3), grid: () => 38 });
    s.walk.put(s.body, spot, 0);
    expect(s.c.height).toBeCloseTo(38, 9);
    expect(s.walk.waiting(s.body, 0)).toBe(true);
    expect(s.walk.query.ground(spot)).toBeNull();
    // At sea the grid's bed lies under the sea's level: the body swims.
    Object.assign(s.walk, { grid: () => -20 });
    s.walk.put(s.body, spot, 0);
    expect(s.c.state).toBe('swimming');
    known = s.around.in = true;
    expect(s.walk.waiting(s.body, 1)).toBe(false);
    expect(s.c.height).toBeCloseTo(43, 9);
    expect(s.c.onGround).toBe(true);
  });

  it('follows one body', () => {
    const s = scene();
    const a = { spot };
    const b = { spot };
    s.walk.follow(a);
    s.walk.follow(b);
    expect([...s.around.followed]).toEqual([b]);
    s.walk.close();
    expect(s.walk.ground.height(spot)).toBeNull();
  });
});

describe('nightfall for the wolves', () => {
  it('begins with the night and ends with the dawn, also after a load', () => {
    const orbit = EARTH_ORBIT;
    const calendar = defaultEpoch(spot, orbit);
    const events = new WorldEvents({ radius: R, orbit, calendar });
    const place = { dir: spot, height: 40 };
    const wolves = { night: false };
    const noon = events.next('day', 0, place)! + orbit.solarDay / 4;
    const night = events.next('night', noon, place)!;
    const dawn = events.next('dawn', night, place)!;
    events.jump(noon, place);
    const off = followNight(events, wolves, noon, place);
    events.update(night - 1, place);
    expect(wolves.night).toBe(false);
    events.update(night + 1, place);
    expect(wolves.night).toBe(true);
    events.update(dawn + 1, place);
    expect(wolves.night).toBe(false);
    off();
    // A save made at midnight: no event fires, the phase that holds counts.
    const midnight = (night + dawn) / 2;
    events.jump(midnight, place);
    followNight(events, wolves, midnight, place);
    expect(wolves.night).toBe(true);
  });
});
