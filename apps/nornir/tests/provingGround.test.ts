/**
 * The proving ground (WP-2.143, D-813): its ground answers the engine's `BodyGround` at known
 * heights, and Nornir's character controller, with today's `CHARACTER_TUNING`, climbs the
 * ramps up to its limit, steps the low rises and not the high ones, falls from the ledges at the
 * speed of a free fall, and walks into the pool and onto its bed, the depth reported.
 */
import { describe, expect, it } from 'vitest';
import { PLANET_RADIUS, Vec3d } from '@nickelm/wanderglobe/core';
import { CHARACTER_TUNING, CharacterController } from '../src/game/character/controller';
import { parseLayout, PROVING_LAYOUT, ProvingGround, rampRun } from '../src/game/proving';
import type { BoxPiece, LedgePiece, PoolPiece, RampPiece } from '../src/game/proving';

const DT = 1 / 120;
const ground = new ProvingGround();
const E = ground.elevation;
const g = CHARACTER_TUNING.gravity;

const pieces = PROVING_LAYOUT.pieces;
const ramp = (label: string) =>
  pieces.find((p): p is RampPiece => p.kind === 'ramp' && p.label === label)!;
const box = (label: string) =>
  pieces.find((p): p is BoxPiece => p.kind === 'box' && p.label === label)!;
const ledges = pieces.filter((p): p is LedgePiece => p.kind === 'ledge');
const pool = pieces.find((p): p is PoolPiece => p.kind === 'pool')!;

function character(x: number, y: number, heading: number, run = true): CharacterController {
  const c = new CharacterController(ground.radius, ground);
  c.place(ground.direction(x, y), heading);
  c.input.run = run;
  return c;
}

/** Steps for `seconds`, calling `each` after every step. */
function go(c: CharacterController, seconds: number, each?: () => void): void {
  for (let k = 0; k < Math.round(seconds / DT); k++) {
    c.step(DT);
    each?.();
  }
}

describe('the proving ground', () => {
  it('reads its layout and refuses a faulty one', () => {
    expect(PROVING_LAYOUT.pieces.length).toBeGreaterThan(20);
    expect(() => parseLayout({ ...PROVING_LAYOUT, half: -1 })).toThrow(/half/);
    expect(() =>
      parseLayout({ ...PROVING_LAYOUT, pieces: [{ kind: 'spire', x: 0, y: 0 }] }),
    ).toThrow(/unknown kind/);
  });

  it('sits on the planet: local coordinates round-trip, the patch follows the sphere', () => {
    expect(ground.radius).toBe(PLANET_RADIUS);
    for (const [x, y] of [
      [0, 0],
      [37.5, -81.25],
      [-99, 99],
    ]) {
      const l = ground.local(ground.direction(x, y));
      expect(l.x).toBeCloseTo(x, 6);
      expect(l.y).toBeCloseTo(y, 6);
    }
    // The ground at the patch's edge lies about 1 cm under the center's tangent plane.
    const edge = ground.point(100, 0, 0).sub(ground.anchor).dot(ground.origin);
    expect(edge).toBeCloseTo(-(100 * 100) / (2 * (PLANET_RADIUS + E)), 4);
  });

  it('answers BodyGround: ramps, blocks, bumps, the pool, off the patch', () => {
    const r30 = ramp('30°');
    const mid = rampRun(r30) / 2;
    expect(ground.groundAt(r30.x, r30.y + mid)).toBeCloseTo(r30.rise / 2, 9);
    expect(ground.groundAt(r30.x, r30.y + rampRun(r30) + 1)).toBe(r30.rise);
    expect(ground.groundAt(r30.x + r30.width, r30.y + mid)).toBe(0);
    expect(ground.groundAt(box('0.5 m').x, box('0.5 m').y)).toBe(0.5);
    for (const l of ledges) expect(ground.groundAt(l.x, l.y)).toBe(l.height);
    // The pool: the beach shelves to the bed, the water stands at the ground's level.
    expect(ground.groundAt(pool.x - pool.length / 2 + pool.beach / 2, pool.y)).toBeCloseTo(
      -pool.depth / 2,
      9,
    );
    expect(ground.groundAt(pool.x + 5, pool.y)).toBe(-pool.depth);
    expect(ground.waterLevel(ground.direction(pool.x, pool.y))).toBe(E);
    expect(ground.waterLevel(ground.direction(0, 0))).toBeNull();
    // Off the patch the ground is unknown.
    expect(ground.height(ground.direction(101, 0))).toBeNull();
    expect(ground.height(new Vec3d().copy(ground.origin).scale(-1))).toBeNull();
    // A block's face is beyond reach from its foot: no floor, as the engine's layered ground has it.
    const d = ground.direction(box('0.5 m').x, box('0.5 m').y);
    expect(ground.layers(d, E, 0.35)!.floor).toBe(-Infinity);
    expect(ground.layers(d, E, 0.6)!.floor).toBe(E + 0.5);
    expect(ground.above(d, E)).toBe(E + 0.5);
  });
});

/**
 * Runs (or walks) north at a ramp from 5 m before its foot until it is past the ramp's top or
 * 12 s have gone: the highest it stood, the first refusal and where the feet stopped (m past
 * the foot).
 */
function climb(label: string, run: boolean) {
  const r = ramp(label);
  const c = character(r.x, r.y - 5, 0, run);
  c.input.forward = 1;
  let top = 0;
  let blocked: string | null = null;
  let stop = -5;
  for (let k = 0; k < 12 / DT && stop < rampRun(r) + 1; k++) {
    c.step(DT);
    if (c.onGround) top = Math.max(top, c.height - E);
    blocked ??= c.last.blocked;
    stop = ground.local(c.spot).y - r.y;
  }
  return { top: +top.toFixed(4), blocked, stop: +stop.toFixed(3) };
}

/**
 * Runs (or walks) east at a block from 6 m before its face for 6 m and a meter onto it: whether
 * it stood on the block, and the first refusal.
 */
function stepUp(label: string, run: boolean) {
  const b = box(label);
  const face = b.x - b.length / 2;
  const c = character(face - 6, b.y, Math.PI / 2, run);
  c.input.forward = 1;
  let on = false;
  let blocked: string | null = null;
  for (let k = 0; k < 6 / DT; k++) {
    c.step(DT);
    if (c.onGround && Math.abs(c.height - E - b.height) < 1e-6) on = true;
    blocked ??= c.last.blocked;
    if (ground.local(c.spot).x > face + 1) break;
  }
  return { on, blocked, stop: +(ground.local(c.spot).x - face).toFixed(3) };
}

describe("the character controller on the proving ground, today's tuning", () => {
  it('climbs the 20°, 30°, 40° and 46° ramps and is refused at the 55° one', () => {
    const limit = (Math.atan(CHARACTER_TUNING.maxSlope) * 180) / Math.PI;
    expect(limit).toBeCloseTo(50, 6);
    const out: Record<string, unknown> = {};
    for (const label of ['20°', '30°', '40°', '46°', '55°']) {
      for (const run of [true, false]) {
        const m = climb(label, run);
        out[`${label} ${run ? 'run' : 'walk'}`] = m;
        if (label === '55°') {
          // Stopped at the foot: no higher than a step up the slope.
          expect(m.top).toBeLessThan(CHARACTER_TUNING.stepHeight + 0.01);
          expect(m.blocked).toBe('slope');
        } else {
          expect(m.top).toBeCloseTo(ramp(label).rise, 6);
        }
      }
    }
    console.info('ramps', JSON.stringify(out));
  });

  it('steps the 0.2 and 0.3 m rises, the 0.4 m one at a run only, and none of 0.5 m and over', () => {
    const out: Record<string, unknown> = {};
    for (const label of ['0.2 m', '0.3 m', '0.4 m', '0.5 m', '0.6 m', '0.7 m', '0.8 m']) {
      for (const run of [true, false]) {
        const m = stepUp(label, run);
        out[`${label} ${run ? 'run' : 'walk'}`] = m;
        const h = box(label).height;
        if (h <= CHARACTER_TUNING.stepHeight) expect(m.on).toBe(true);
        // Over the step but within the sweep's reach, step + move × climb: a run's longer move
        // per step reaches 0.40 m (0.35 + 5.5 m/s / 120 × tan 50° = 0.405 m), a walk's does not.
        if (h === 0.4) expect(m.on).toBe(run);
        if (h >= 0.5) {
          expect(m.on).toBe(false);
          expect(['wall', 'slope']).toContain(m.blocked);
        }
      }
    }
    console.info('rises', JSON.stringify(out));
  });

  it('falls from the 3, 6 and 12 m ledges at the speed of a free fall', () => {
    const out: Record<string, unknown> = {};
    for (const l of ledges) {
      // From the platform's middle, running off its front (heading).
      const c = character(l.x, l.y, l.heading);
      expect(c.height - E).toBe(l.height);
      c.input.forward = 1;
      go(c, 4);
      const f = c.lastFall!;
      out[l.label!] = { speed: f.speed, height: f.height, depth: f.depth };
      expect(c.onGround).toBe(true);
      expect(c.height).toBeCloseTo(E, 9);
      // v = √(2gh), to within a step's worth of the integration.
      expect(f.speed).toBeGreaterThan(Math.sqrt(2 * g * l.height) * 0.98);
      expect(f.speed).toBeLessThan(Math.sqrt(2 * g * l.height) * 1.03);
      expect(f.height).toBeCloseTo(l.height, 0);
    }
    console.info('ledges', JSON.stringify(out));
  });

  it('walks into the pool down its beach, onto the 2 m bed, and out again', () => {
    const west = pool.x - pool.length / 2;
    const c = character(west - 3, pool.y, Math.PI / 2);
    c.input.forward = 1;
    let deepest = 0;
    let wet = 0;
    go(c, 3, () => {
      deepest = Math.max(deepest, c.last.depth);
      if (c.last.water !== null) wet++;
    });
    expect(wet).toBeGreaterThan(0);
    expect(c.last.water).toBe(E);
    expect(deepest).toBeCloseTo(pool.depth, 6);
    expect(c.height).toBeCloseTo(E - pool.depth, 6);
    // Turn round and walk back up the beach onto dry ground.
    c.turn(Math.PI);
    go(c, 5);
    expect(c.last.water).toBeNull();
    expect(c.height).toBeCloseTo(E, 6);
    expect(ground.local(c.spot).x).toBeLessThan(west);
    console.info('pool walk', JSON.stringify({ deepest, wetSteps: wet }));
  });

  it('falls into the deep end from its rim, the landing in 2 m of water', () => {
    const c = character(pool.x + 5, pool.y + pool.width / 2 + 2, Math.PI);
    c.input.forward = 1;
    go(c, 2);
    const f = c.lastFall!;
    expect(f.depth).toBeCloseTo(pool.depth, 6);
    expect(f.speed).toBeGreaterThan(Math.sqrt(2 * g * pool.depth) * 0.97);
    expect(c.last.depth).toBeCloseTo(pool.depth, 6);
    console.info('pool fall', JSON.stringify(f));
  });

  it('jumps against the 3 m wall without getting over it, and onto the 1.2 m block', () => {
    const wall = box('wall 3 m');
    const face = wall.x + wall.length / 2;
    const c = character(face + 4, wall.y, -Math.PI / 2);
    c.input.forward = 1;
    const blocks = new Set<string>();
    let peak = 0;
    go(c, 0.6);
    c.input.jump = true;
    go(c, 2, () => {
      if (c.last.blocked) blocks.add(c.last.blocked);
      peak = Math.max(peak, c.height - E);
    });
    expect(ground.local(c.spot).x).toBeGreaterThan(face);
    expect(c.height).toBeCloseTo(E, 6);
    expect(peak).toBeLessThan(wall.height);
    const wallBlocks = [...blocks];
    // A running jump onto the 1.2 m block lands on it.
    const b = box('1.2 m');
    const d = character(b.x + b.length / 2 + 2.5, b.y, -Math.PI / 2);
    d.input.forward = 1;
    go(d, 0.2);
    d.input.jump = true;
    let landed = false;
    go(d, 0.9, () => {
      if (d.onGround && Math.abs(d.height - E - b.height) < 1e-6) landed = true;
    });
    expect(landed).toBe(true);
    console.info('jumps', JSON.stringify({ wallPeak: peak, wallBlocks, ontoBlock: landed }));
  });

  it('walks up the 15° slope over the 0.3 m bump', () => {
    const r = ramp('15° and a bump');
    const c = character(r.x, r.y - 3, 0);
    c.input.forward = 1;
    let steepest = 0;
    let top = 0;
    let blocked: string | null = null;
    const run = rampRun(r);
    go(c, 3.5, () => {
      // The gradient over the footprint on the slope, clear of its foot and its top's edge.
      const y = ground.local(c.spot).y - r.y;
      const s = y > 1 && y < run - 1 ? c.body.slopeAt(c.spot, c.height) : null;
      if (s) steepest = Math.max(steepest, s.slope);
      if (c.onGround) top = Math.max(top, c.height - E);
      blocked ??= c.last.blocked;
    });
    expect(blocked).toBeNull();
    expect(top).toBeCloseTo(r.rise, 6);
    console.info(
      'bump',
      JSON.stringify({ steepestDeg: (Math.atan(steepest) * 180) / Math.PI, slopeDeg: 15 }),
    );
  });
});
