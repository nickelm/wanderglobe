/**
 * The trouble log (WP-2.122, D-715): each of its five finds on made ground, what it leaves out,
 * one entry per place, the link that puts the body there, and the file `appendReviewPlace` takes.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { latLonToDirection, PLANET_RADIUS, Vec3d } from '@nickelm/wanderglobe/core';
import { appendReviewPlace, reviewEntryProblem } from '@nickelm/wanderglobe/dev';
import type { ReviewFile } from '@nickelm/wanderglobe/dev';
import { groundOf, WorldQuery } from '@nickelm/wanderglobe/query';
import { downloadJson, troubleReview } from '../src/app/troubleReport';
import { CharacterController } from '../src/game/character/controller';
import { bodyGoto, parseBodyGoto, TroubleLog, troubleGround } from '../src/game/character/trouble';
import type { TroubleGround } from '../src/game/character/trouble';

const R = PLANET_RADIUS;
const DT = 1 / 120;
const DEG = Math.PI / 180;
const xOf = (d: Readonly<Vec3d>) => Math.atan2(d.x, d.z) * R;
const yOf = (d: Readonly<Vec3d>) => Math.asin(Math.max(-1, Math.min(1, d.y))) * R;
const at = (x: number, y: number) => latLonToDirection(y / R, x / R);

function scene(h: (x: number, y: number) => number, over: Partial<TroubleGround> = {}) {
  const query = new WorldQuery({ radius: R, ground: groundOf((d) => 100 + h(xOf(d), yOf(d))) });
  const c = new CharacterController(R, query.bodyGround(0.3));
  const log = new TroubleLog({ ...troubleGround(query, c), ...over });
  c.place(at(0, 0), 0);
  let time = 0;
  const run = (seconds: number, inFight = false) => {
    for (let k = 0; k < Math.round(seconds / DT); k++) {
      c.step(DT);
      log.watch(c, DT, (time += DT), inFight);
    }
  };
  return { c, log, run, kinds: () => log.entries.map((e) => e.kind) };
}

describe('the trouble log', () => {
  it('finds a character stuck for 3 s, not in a fight, and counts a place once', () => {
    const s = scene((_x, y) => (y > 1 ? 8 : 0));
    s.c.input.forward = 1;
    s.run(6, true);
    expect(s.kinds()).toEqual([]);
    s.run(2.9);
    expect(s.kinds()).toEqual([]);
    s.run(4);
    expect(s.kinds()).toEqual(['stuck']);
    expect(s.log.entries[0]!.count).toBe(2);
    expect(s.log.entries[0]!.note).toContain('grounded');
  });

  it('says nothing of a run in the open, a stand, a wall brushed past or a cliff refused', () => {
    const open = scene(() => 0);
    open.c.input.forward = 1;
    open.run(5);
    open.c.input.forward = 0;
    open.run(5);
    expect(open.kinds()).toEqual([]);
    const cliff = scene((_x, y) => (y > 1 ? 8 : 0));
    cliff.c.input.forward = 1;
    cliff.run(2);
    expect(cliff.kinds()).toEqual([]);
  });

  it('finds a slide that starts on a path, and not one off it', () => {
    const steep = (_x: number, y: number) => Math.max(0, y) * Math.tan(50 * DEG);
    for (const road of ['path', null]) {
      const s = scene(steep, { road: () => road });
      s.c.place(at(0, 10), 0);
      s.run(1);
      expect(s.kinds()).toEqual(road ? ['slide'] : []);
      if (road) expect(s.log.entries[0]!.note).toBe('on a path, 50°');
    }
  });

  it('finds a block where the ground ahead could be walked on', () => {
    // A curb of 0.4 m: over the step, 34° over the probe's 0.6 m.
    const s = scene((_x, y) => (y > 1 ? 0.4 : 0));
    s.c.input.forward = 1;
    s.run(2);
    expect(s.kinds()).toEqual(['block']);
    expect(s.log.entries[0]!.note).toMatch(/^(wall|gate \(step\)), 0.40 m up in 0.6 m$/);
  });

  it('finds a fall through the ground and the lift back out of it', () => {
    // The ground comes up 3 m past the feet at once, as a finer tile's would.
    let up = 0;
    const s = scene(() => up);
    s.run(0.2);
    up = 3;
    s.run(0.2);
    expect(s.kinds()).toEqual(['lift']);
    expect(s.log.entries[0]!.note).toBe('3.00 m');
    // In the air, the ground closes over the feet.
    const f = scene(() => up);
    f.c.input.jump = true;
    f.run(0.2);
    up = 9;
    f.log.watch(f.c, DT, 1);
    expect(f.kinds()).toEqual(['fall']);
  });

  it('writes a link that puts the body there, and reads it back', () => {
    const t = { spot: latLonToDirection(-12.5 * DEG, 140.25 * DEG), heading: -DEG, feet: 312.4 };
    expect(bodyGoto(t)).toBe('body:-12.500000,140.250000,359.0,312.40');
    const back = parseBodyGoto(bodyGoto(t))!;
    expect(back.spot.distanceTo(t.spot) * R).toBeLessThan(0.02);
    expect(back.feet).toBe(312.4);
    expect(Math.cos(back.heading - t.heading)).toBeCloseTo(1, 9);
    expect(parseBodyGoto('body:10,20')).toMatchObject({ heading: 0, feet: Infinity });
    for (const no of [null, '', 'tunnel:4', 'body:', 'body:1', 'body:x,y', 'body:95,0'])
      expect(parseBodyGoto(no)).toBeNull();
  });

  it('exports entries that appendReviewPlace merges', () => {
    const s = scene((_x, y) => (y > 1 ? 8 : 0));
    s.c.input.forward = 1;
    s.run(7);
    s.c.place(at(300, 0), 0);
    s.log.reset();
    s.run(4);
    expect(s.log.entries).toHaveLength(2);
    const file = troubleReview('1983', s.log.entries, '2026-12-22');
    expect(file.places.map((p) => p.name)).toEqual(['trouble: stuck 1', 'trouble: stuck 2']);
    let merged = { places: [] } as Parameters<typeof appendReviewPlace>[0];
    for (const p of file.places) {
      expect(reviewEntryProblem(p)).toBe('');
      expect(p.look).toContain('goto=body:');
      merged = appendReviewPlace(merged, p);
      merged = appendReviewPlace(merged, p);
    }
    expect(merged.places).toHaveLength(2);
    expect(typeof downloadJson).toBe('function');
  });

  it('has handed over the log of seed 1983 as review places', () => {
    const url = new URL('../docs/trouble/wp-2.122-1983.json', import.meta.url);
    const file = JSON.parse(readFileSync(url, 'utf8')) as ReviewFile;
    expect(file.places).toHaveLength(12);
    let merged: ReviewFile = { places: [] };
    for (const p of file.places) {
      expect(reviewEntryProblem(p)).toBe('');
      expect(parseBodyGoto(/goto=(body:\S+)/.exec(p.look)?.[1] ?? null)).not.toBeNull();
      merged = appendReviewPlace(merged, p);
    }
    expect(merged.places).toHaveLength(12);
  });
});
