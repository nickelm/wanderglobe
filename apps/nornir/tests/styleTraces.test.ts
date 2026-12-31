/**
 * The traces of the styles (WP-2.166) without a GPU: the table, the path of an edge against the
 * weapon as it is drawn, when a trace begins and ends, and what a page does with it.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Quaternion } from 'three/webgpu';
import { beforeAll, describe, expect, it } from 'vitest';
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { CharacterAssets } from '../src/app/character/assets';
import { CharacterFigure } from '../src/app/character/figure';
import { PlayerFigure } from '../src/app/character/player';
import { changed } from '../src/app/character/wardrobe';
import { EdgePath, KEPT } from '../src/app/fx/edgePath';
import { edgesOf } from '../src/app/fx/edges';
import type { Ribbons } from '../src/app/fx/ribbons';
import { TuskMarks } from '../src/app/fx/shapeTraces';
import { StyleTraces, TRACE_TUNING } from '../src/app/fx/styleTraces';
import type { TraceBody } from '../src/app/fx/styleTraces';
import { armedWith } from '../src/app/proving/armory';
import { FightTraces } from '../src/app/proving/fightTraces';
import { CombatDrive } from '../src/game/animation';
import { defaultPlayer } from '../src/game/character/player';
import { shapeNamed } from '../src/game/character/shapes';
import {
  ABILITY_IDS,
  CHARGE_TRACE,
  CRITICAL_COLORS,
  Combat,
  CRITICAL_TRACE,
  shapeMark,
  STYLE_TRACES,
  traceOf,
} from '../src/game/combat';
import type { AttackId, CombatEvent, TraceColors } from '../src/game/combat';
import { setDrawn } from '../src/game/items';
import { bareSurface, loadForChecks } from '../tools/characters/checksLoad';

let assets: CharacterAssets;
beforeAll(async () => {
  assets = (await loadForChecks()).assets;
}, 60_000);

const FEET = new Vec3d(0, 6_000_000, 0);
const UPRIGHT = new Quaternion();
const EYE = new Vec3d(0, 6_000_002, -6);

/** A fighter at the pole and one it strikes, on a page of its own. */
async function page(
  people = 'manniska',
  arms = 'sword',
  opts: { shape?: string; style?: 'auto' | 'strike' | 'hamstring'; windup?: number } = {},
) {
  const { style = 'strike', windup = 0.3, shape } = opts;
  const who = armedWith(changed(defaultPlayer(), { people }), arms, assets.catalog)!;
  const figure = new CharacterFigure(assets, bareSurface(assets), {
    appearance: who.appearance,
    equipment: setDrawn(who.equipment, true),
    ...(shape ? { shape: shapeNamed(shape)! } : {}),
  });
  await figure.ready;
  figure.drive.stance = 'combat';
  figure.drive.drawn = true;
  const bodies = new Map<string, TraceBody & { feet: Vec3d }>();
  const body = (z: number) => ({
    feet: FEET.clone().add(new Vec3d(0, 0, z)),
    up: new Vec3d(0, 1, 0),
    radius: 0.35,
    height: 1.8,
  });
  bodies.set('me', body(0)).set('other', body(1.6));
  const traces = new StyleTraces((id) => bodies.get(id) ?? null);
  const acts = new CombatDrive({ id: 'me' });
  const actor = traces.actor('me');
  let now = 0;
  const p = {
    figure,
    traces,
    actor,
    bodies,
    feet: FEET.clone(),
    get now() {
      return now;
    },
    frame(dt: number, events: readonly CombatEvent[] = []) {
      now += dt;
      traces.frame(dt, events, now);
      for (const e of events) acts.take(e, figure.drive, now);
      actor.attach(figure);
      actor.stand(p.feet, UPRIGHT);
      figure.update(dt, { distance: 0, visible: true });
      traces.place(EYE);
    },
    windup: (): CombatEvent =>
      ({
        type: 'windup',
        time: now,
        id: 'me',
        target: 'other',
        ability: style,
        duration: windup,
      }) as CombatEvent,
    hit: (critical = false): CombatEvent =>
      ({
        type: 'hit',
        time: now,
        id: 'me',
        target: 'other',
        ability: style,
        amount: 5,
        health: 50,
        ...(critical ? { critical } : {}),
      }) as CombatEvent,
    /** A blow at `fps`, until `after` s from its announcement; each frame is told of. */
    blow(fps: number, after: number, each?: (since: number) => void) {
      let since = 0;
      // The rules tell of it at the frame's end.
      const e = p.windup();
      for (let i = 0; since < after; i++) {
        p.frame(1 / fps, i === 0 ? [{ ...e, time: now + 1 / fps } as CombatEvent] : []);
        since = i / fps;
        each?.(since);
      }
    },
    /** The bands and motes that are drawn. */
    get triangles() {
      return traces.triangles;
    },
  };
  for (let i = 0; i < 30; i++) p.frame(1 / 60);
  return p;
}

/** How far a point is from a line through points (x, y, z each). */
function off(line: readonly number[][], x: number, y: number, z: number): number {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [x - a[0], y - a[1], z - a[2]];
    const l = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
    const t = l > 0 ? Math.max(0, Math.min(1, (v[0] * d[0] + v[1] * d[1] + v[2] * d[2]) / l)) : 0;
    best = Math.min(best, Math.hypot(v[0] - t * d[0], v[1] - t * d[1], v[2] - t * d[2]));
  }
  return best;
}

/** Red alone would be blood. */
function noBlood(c: TraceColors): void {
  for (const hex of [c.core, c.body, c.rim]) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    expect(r > 90 && g < 0.35 * r && b < 0.35 * r, hex).toBe(false);
  }
}

describe('the table', () => {
  it('has a trace for every ability of melee, and none for the plain blow', () => {
    for (const id of ABILITY_IDS) {
      const t = traceOf(id as AttackId)!;
      expect(t, id).toBe(STYLE_TRACES[id]);
      // Behind a weapon, or round the one who needs none.
      expect(!!t.edge !== !!t.sign, id).toBe(true);
    }
    expect(traceOf('auto')).toBeNull();
  });

  it('gives each a look of its own: color, breadth and life in bounds, and none red', () => {
    const colors = new Set<string>();
    for (const t of Object.values(STYLE_TRACES)) {
      const c = (t.edge ?? t.sign)!.colors;
      colors.add(c.body);
      noBlood(c);
    }
    // The mark of a hit is drawn on whoever was struck.
    noBlood(CRITICAL_COLORS);
    for (const shape of ['bear', 'wolf', 'boar', 'stag']) noBlood(shapeMark(shape)!.colors);
    noBlood(CHARGE_TRACE.colors);
    expect(colors.size).toBe(ABILITY_IDS.length);
    const { strike, hamstring } = STYLE_TRACES;
    expect(strike.edge!.width).toBeGreaterThan(1.5 * hamstring.edge!.width);
    expect(hamstring.burst!.height).toBeLessThan(0.3);
    expect(hamstring.wisp).toBeDefined();
    expect(CRITICAL_TRACE.claws).toBe(3);
  });

  it('has a mark for the wolf’s blows, fainter and shorter than any style’s, and without a hue', () => {
    // The bear's own is the claws, in a color of its own.
    expect(shapeMark('bear')!.strokes).toBe(CRITICAL_TRACE);
    expect(shapeMark('bear')!.colors).not.toEqual(CRITICAL_COLORS);
    expect(shapeMark(null)).toBeNull();
    const { colors } = shapeMark('wolf')!;
    const strokes = shapeMark('wolf')!.strokes!;
    expect(strokes.claws).toBeLessThanOrEqual(2);
    expect(strokes.line).toBeLessThan(0.4 * CRITICAL_TRACE.line);
    for (const { edge } of Object.values(STYLE_TRACES))
      if (edge) expect(strokes.life).toBeLessThan(0.75 * edge.life);
    // Pale silver: never the Hamstring cut's blue, and no bone or gold either.
    for (const hex of Object.values(colors) as string[]) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      expect(Math.max(r, g, b) - Math.min(r, g, b), hex).toBeLessThanOrEqual(8);
      expect(b, hex).toBeLessThanOrEqual(r);
    }
  });
});

describe('the path of an edge', () => {
  it('follows an arc between poses far apart, and keeps no more than its room', () => {
    const path = new EdgePath();
    // A tip at 1.3 m turning 20 rad/s, faster and faster, told of 45 times a second.
    const angle = (t: number) => 20 * t + 15 * t * t;
    const at = (t: number, r: number) => [0, r * Math.cos(angle(t)), r * Math.sin(angle(t))];
    for (let t = 0; t <= 0.2; t += 1 / 60) path.add(t, [...at(t, 0.6), ...at(t, 1.3)]);
    const out = new Float64Array(6);
    let worst = 0;
    for (let t = 0; t <= path.to; t += 0.001) {
      path.sample(t, out);
      worst = Math.max(worst, Math.abs(Math.hypot(out[4], out[5]) - 1.3));
    }
    expect(worst).toBeLessThan(0.01);
    for (let i = 0; i < 3 * KEPT; i++) path.add(1 + i, out);
    expect(path.count).toBe(KEPT);
    expect(path.to).toBe(3 * KEPT);
    expect(path.from).toBe(2 * KEPT + 1);
  });

  it('takes nothing in while time stands still', () => {
    const path = new EdgePath();
    path.add(1, [0, 0, 0, 1, 0, 0]);
    path.add(1, [0, 0, 0, 2, 0, 0]);
    path.add(0.5, [0, 0, 0, 3, 0, 0]);
    expect(path.count).toBe(1);
    const out = new Float64Array(6);
    path.sample(1, out);
    expect(out[3]).toBe(2);
  });

  it('knows the edges of what is held', () => {
    const ends = Float32Array.of(0, 0.8, 0, 0, -0.9, 0, 0, 0.6, 0.17);
    expect(edgesOf({ type: 'sword', weaponClass: 'oneHanded' }, ends)).toHaveLength(1);
    expect(edgesOf({ type: 'staff', weaponClass: 'staff' }, ends)).toHaveLength(2);
    const [axe] = edgesOf({ type: 'axe', weaponClass: 'oneHanded' }, ends);
    expect(axe.outer[2]).toBeGreaterThan(0.1);
    expect(edgesOf({ type: 'bow', weaponClass: 'bow' }, ends)).toHaveLength(0);
    expect(edgesOf({ type: 'shield' }, ends)).toHaveLength(0);
  });

  // At 15 frames a second a blow is over in two or three of them.
  for (const [people, arms] of [
    ['manniska', 'sword'],
    ['dvarg', 'mace.axe'],
    ['troll', 'greatsword'],
    ['manniska', 'staff'],
  ])
    for (const style of ['strike', 'hamstring'] as const)
      it(`lies on the drawn edge of ${people}, ${arms}, ${style}, at 15, 60 and 144 frames a second`, async () => {
        // The truth: the edge at 1200 poses a second, read as it goes.
        const lines: number[][][] = [];
        const again = await page(people, arms, { style });
        const out = new Float64Array(6);
        again.blow(1200, 0.75, () => {
          again.traces.strands.forEach((s, i) => {
            if (!s.live || s.path.count === 0) return;
            s.path.sample(s.path.to, out);
            const a = again.traces.anchor;
            (lines[i] ??= []).push([out[3] + a.x, out[4] + a.y - 6e6, out[5] + a.z]);
          });
        });
        expect(lines.length).toBeGreaterThan(0);
        for (const fps of [15, 60, 144]) {
          const p = await page(people, arms, { style });
          let read = 0;
          let worst = 0;
          p.blow(fps, 0.75, () => {
            p.traces.strands.forEach((s, i) => {
              if (!s.live || !(s.from < p.traces.time)) return;
              const to = Math.min(s.to, s.path.to);
              for (let t = s.from; t <= to; t += 0.004) {
                s.path.sample(t, out);
                const a = p.traces.anchor;
                read++;
                worst = Math.max(
                  worst,
                  off(lines[i], out[3] + a.x, out[4] + a.y - 6e6, out[5] + a.z),
                );
              }
            });
          });
          expect(read).toBeGreaterThan(20);
          // The tip of a blade of 1.3 m is 13 mm off where it is seen fifteen times a second.
          expect(worst, `${fps} frames a second`).toBeLessThan(fps === 15 ? 0.015 : 0.01);
          p.figure.dispose();
        }
        again.figure.dispose();
      }, 60_000);
});

describe('a trace', () => {
  it('begins with the forward part of the blow, whatever the wind-up is', async () => {
    const starts: number[][] = [];
    for (const windup of [0.18, 0.3, 0.6]) {
      const p = await page('manniska', 'sword', { windup });
      let began = Infinity;
      const at = new Float64Array(6);
      p.blow(60, windup + 0.3, (since) => {
        const s = p.traces.strands.find((x) => x.live);
        if (!s || s.from >= p.traces.time || began < Infinity) return;
        began = since;
        s.path.sample(s.from, at);
      });
      // In the last quarter of a second before it lands, and not in the drawing back.
      expect(windup - began).toBeGreaterThan(0.02);
      expect(windup - began).toBeLessThan(0.25);
      starts.push([at[3], at[4], at[5]]);
      p.figure.dispose();
    }
    // From the same place: high, behind the shoulder.
    for (const s of starts)
      expect(
        Math.hypot(s[0] - starts[1][0], s[1] - starts[1][1], s[2] - starts[1][2]),
      ).toBeLessThan(0.25);
  });

  it('is drawn for a style and not for the plain blow', async () => {
    const p = await page();
    expect(p.traces.group.visible).toBe(false);
    p.blow(60, 0.4);
    expect(p.triangles).toBeGreaterThan(50);
    expect(p.traces.group.visible).toBe(true);
    // One mesh for all bands, one for the motes.
    expect(p.traces.group.children).toHaveLength(2);
    for (let i = 0; i < 90; i++) p.frame(1 / 60);
    expect(p.traces.group.visible).toBe(false);
    p.figure.dispose();
    const plain = await page('manniska', 'sword', { style: 'auto' });
    plain.blow(60, 0.36);
    plain.frame(1 / 60, [plain.hit()]);
    expect(plain.triangles).toBe(0);
    plain.figure.dispose();
  });

  it.each(['sword', 'mace.axe', 'greatsword'])(
    'is the style’s own where it lands close after a plain blow: %s',
    async (arms) => {
      for (const fps of [60, 144])
        for (const apart of [0.06, 0.105, 0.112, 0.118, 0.14]) {
          const p = await page('manniska', arms);
          const { animator } = p.figure;
          const told = (ability: AttackId, duration: number) =>
            ({
              type: 'windup',
              time: p.now,
              id: 'me',
              target: 'other',
              ability,
              duration,
            }) as never;
          p.frame(1 / fps, [told('auto', 0.35)]);
          const plain = animator.blow;
          expect(plain).not.toBeNull();
          let until = 0.05 + apart;
          for (; until > 1 / fps; until -= 1 / fps) p.frame(1 / fps);
          p.frame(until);
          p.frame(1 / fps, [told('strike', 0.3)]);
          const what = `${fps} frames a second, ${apart} s apart`;
          let traced = 0;
          for (let i = 0; i < 0.6 * fps; i++) {
            p.frame(1 / fps);
            if (!p.traces.strands.some((s) => s.live && s.edge)) continue;
            traced++;
            expect(animator.blow, what).not.toBe(plain);
          }
          expect(traced, what).toBeGreaterThan(0.2 * fps);
          p.figure.dispose();
        }
    },
    60_000,
  );

  it('is behind both hands where both strike, and both ends of a staff', async () => {
    for (const [arms, n] of [
      ['mace.axe', 2],
      ['staff', 2],
      ['sword', 1],
      ['none', 1],
    ] as const) {
      const p = await page('manniska', arms);
      let most = 0;
      p.blow(60, 0.45, () => {
        const seen = p.traces.strands.filter((s) => s.live && s.from < p.traces.time);
        most = Math.max(most, seen.length);
      });
      expect(most, arms).toBe(n);
      p.figure.dispose();
    }
  });

  it('is an arrow on its way for a bow, once it is loosed', async () => {
    const p = await page('manniska', 'bow');
    p.bodies.get('other')!.feet.z += 12;
    p.blow(60, 0.3);
    expect(p.traces.strands.some((s) => s.live)).toBe(false);
    p.frame(1 / 60, [p.hit()]);
    const [s] = p.traces.strands.filter((x) => x.live);
    expect(s.to - s.from).toBeGreaterThan(0.1);
    const out = new Float64Array(6);
    s.path.sample(s.to, out);
    expect(out[2] + p.traces.anchor.z).toBeCloseTo(13.6, 0);
    p.figure.dispose();
  });

  it('has claws beside it for a hit in the bear’s shape, with a style or without', async () => {
    for (const style of ['auto', 'strike'] as const) {
      const p = await page('troll', 'mace.axe', { shape: 'bear', style });
      p.actor.hamn = 'bear';
      p.blow(60, 0.3);
      expect(p.triangles > 0).toBe(style === 'strike');
      const before = p.triangles;
      p.frame(1 / 60, [p.hit(true)]);
      p.frame(1 / 60);
      p.frame(1 / 60);
      const clawed = p.traces.strands.filter((s) => s.claws);
      expect(clawed).toHaveLength(1);
      expect(clawed[0].claws).toBe(shapeMark('bear')!.colors);
      expect(p.triangles).toBeGreaterThan(before + 60);
      for (let i = 0; i < 90; i++) p.frame(1 / 60);
      expect(p.triangles).toBe(0);
      p.figure.dispose();
    }
  });

  it('has two tusks on whoever a boar hit, up from below, told from every other mark', async () => {
    const { tusks, strokes, colors } = shapeMark('boar')!;
    expect(strokes).toBeUndefined();
    for (const other of [CRITICAL_COLORS, shapeMark('bear')!.colors, shapeMark('wolf')!.colors])
      expect(colors.body).not.toBe(other.body);
    for (const style of ['auto', 'strike'] as const) {
      const p = await page('manniska', 'mace.axe', { style });
      p.actor.hamn = 'boar';
      p.blow(60, 0.3);
      const before = p.triangles;
      p.frame(1 / 60, [p.hit()]);
      for (let i = 0; i < 6; i++) p.frame(1 / 60);
      expect(p.traces.tusks.count).toBe(1);
      expect(p.traces.strands.filter((s) => s.claws)).toEqual([]);
      expect(p.triangles).toBeGreaterThan(before + 40);
      expect(p.traces.group.children).toHaveLength(2);
      for (let i = 0; i < 60 * tusks!.life; i++) p.frame(1 / 60);
      expect(p.traces.tusks.count).toBe(0);
      for (let i = 0; i < 90; i++) p.frame(1 / 60);
      expect(p.triangles).toBe(0);
      p.figure.dispose();
    }
  });

  it('has tusks no smaller than whoever is struck, and they go along with one who runs', () => {
    const { tusks, colors } = shapeMark('boar')!;
    const up = new Vec3d(0, 1, 0);
    const body = (x: number, height: number) => ({
      feet: new Vec3d(x, 0, 0),
      up,
      radius: 0.35,
      height,
    });
    /** Where the bands lie by `now`: along x, toward the striker, and to the side. */
    const laid = (marks: TuskMarks, now: number, on: ReturnType<typeof body> | null) => {
      const [xs, zs]: number[][] = [[], []];
      const ribbons = {
        band: () => {},
        line: (x: number, _: number, z: number) => (xs.push(x), zs.push(z)),
      } as unknown as Ribbons;
      marks.lay(ribbons, new Vec3d(), now, () => on);
      return { x: Math.min(...xs), wide: Math.max(...zs) - Math.min(...zs) };
    };
    const wide = (from: number, on: number) => {
      const marks = new TuskMarks();
      const struck = body(0, on);
      marks.strike(tusks!, colors, 'me', struck, body(2, from), 0);
      return laid(marks, 0.2, struck).wide;
    };
    // A kobold's reach out past a människa on both sides, as a människa's do; a troll's are larger.
    expect(wide(0.95, 1.8)).toBeCloseTo(wide(1.8, 1.8), 6);
    expect(wide(0.95, 1.8)).toBeGreaterThan(2 * 0.35 + 0.1);
    expect(wide(3, 1.8)).toBeGreaterThan(1.5 * wide(1.8, 1.8));

    const marks = new TuskMarks();
    const runner = body(0, 1.8);
    marks.strike(tusks!, colors, 'me', runner, body(2, 1.8), 0);
    const { x } = laid(marks, 0.1, runner);
    runner.feet.x = -2;
    expect(laid(marks, 0.3, runner).x).toBeCloseTo(x - 2, 6);
    // One who is gone leaves it where it was last.
    expect(laid(marks, 0.35, null).x).toBeCloseTo(x - 2, 6);
  });

  it('is behind one that charges, for as long as a point of it lasts', async () => {
    const p = await page('manniska', 'mace.axe', { style: 'auto' });
    const at = (type: string, more: object) =>
      ({ type, time: p.now, id: 'other', target: 'me', ...more }) as CombatEvent;
    const { feet } = p.bodies.get('other')!;
    const go = (steps: number, events: readonly CombatEvent[] = []) => {
      for (let i = 0; i < steps; i++) {
        feet.x += 25 / 60;
        p.frame(1 / 60, i === 0 ? events : []);
      }
    };
    go(5);
    expect(p.triangles).toBe(0);
    go(20, [at('charge', { distance: 15, speed: 25 })]);
    expect(p.traces.charges.busy).toBe(true);
    const full = p.triangles;
    expect(full).toBeGreaterThan(60);
    // Short: no longer than what its longest line lasts, however far it charges.
    go(60);
    expect(p.triangles).toBeLessThan(1.3 * full);
    p.frame(1 / 60, [at('chargeEnd', { how: 'arrived' })]);
    for (let i = 0; i < 60 * CHARGE_TRACE.life + 2; i++) p.frame(1 / 60);
    expect(p.traces.charges.busy).toBe(false);
    expect(p.triangles).toBe(0);
    p.figure.dispose();
  });

  it('has claws in gold for a critical hit that no shape has a part in', async () => {
    const p = await page('manniska', 'sword', { shape: 'bear', style: 'auto' });
    p.blow(60, 0.3);
    p.frame(1 / 60, [p.hit(true)]);
    p.frame(1 / 60);
    const [clawed] = p.traces.strands.filter((s) => s.claws);
    expect([clawed.strokes, clawed.claws]).toEqual([CRITICAL_TRACE, CRITICAL_COLORS]);
    p.figure.dispose();
  });

  it('marks every blow that lands as a wolf, and none of anybody else’s', async () => {
    // By the rules' shape: a person whose wolf cannot be drawn strikes as one all the same.
    for (const [people, arms] of [
      ['manniska', 'sword'],
      ['alv', 'mace.axe'],
      ['troll', 'mace.axe'],
    ] as const)
      for (const style of ['auto', 'strike'] as const) {
        const p = await page(people, arms, { style });
        p.actor.hamn = 'wolf';
        p.blow(60, 0.3);
        // Until it has landed, a plain one is as unseen as anybody's.
        expect(p.triangles > 0).toBe(style === 'strike');
        const before = p.triangles;
        p.frame(1 / 60, [p.hit()]);
        p.frame(1 / 60);
        p.frame(1 / 60);
        const marked = p.traces.strands.filter((s) => s.claws);
        expect(marked.length).toBeGreaterThan(0);
        expect(marked.every((s) => s.strokes === shapeMark('wolf')!.strokes)).toBe(true);
        expect(p.triangles).toBeGreaterThan(before + 40);
        // In the same two draws, for less than the claws take.
        expect(p.traces.group.children).toHaveLength(2);
        if (style === 'auto') expect(p.triangles).toBeLessThan(320);
        // Gone before the next blow lands, the fastest people's too.
        if (style === 'auto') {
          for (let i = 0; i < 0.4 * 60; i++) p.frame(1 / 60);
          expect(p.triangles).toBe(0);
        }
        p.figure.dispose();
      }
    const p = await page('manniska', 'sword', { shape: 'bear', style: 'auto' });
    p.blow(60, 0.3);
    p.frame(1 / 60, [p.hit()]);
    p.frame(1 / 60);
    expect(p.triangles).toBe(0);
    p.figure.dispose();
  });

  it('has no mark for one that is only drawn as a wolf, or for a blow that lands after the shape', async () => {
    // The mark says how fast the blows come, and that is the rules' shape's (`?shape=wolf`).
    const p = await page('manniska', 'sword', { shape: 'wolf', style: 'auto' });
    expect(p.actor.shape).toBe('wolf');
    const lands = () => {
      p.frame(1 / 60, [p.hit()]);
      p.frame(1 / 60);
      const { triangles } = p;
      for (let i = 0; i < 60; i++) p.frame(1 / 60);
      return triangles;
    };
    p.blow(60, 0.3);
    expect(lands()).toBe(0);
    p.actor.hamn = 'wolf';
    p.blow(60, 0.3);
    expect(lands()).toBeGreaterThan(0);
    // Still drawn as the wolf, for the change back is not over.
    p.blow(60, 0.3);
    p.actor.hamn = null;
    expect(lands()).toBe(0);
    p.figure.dispose();
  });

  it('marks every blow of a rage as a wolf, each hand’s as it lands, and costs next to nothing', async () => {
    const p = await page('alv', 'mace.axe', { style: 'auto', windup: 0.4 });
    p.actor.hamn = 'wolf';
    const every = 1.6 / 2.25;
    const seen = new Set<unknown>();
    const ms: number[] = [];
    let [next, lands, blows] = [p.now, Infinity, 0];
    for (let i = 0; i < 9.5 * 60; i++) {
      const events: CombatEvent[] = [];
      const now = p.now + 1 / 60;
      if (now >= next && next < 8.5 + 0.5) {
        events.push({ ...p.windup(), time: now } as CombatEvent);
        lands = now + 0.4;
        next += every;
        blows++;
      }
      if (now >= lands) {
        events.push({ ...p.hit(), time: now } as CombatEvent);
        lands = Infinity;
      }
      p.frame(1 / 60, events);
      for (const s of p.traces.strands) if (s.live && s.claws) seen.add(s.seed);
      if (p.triangles > 0) ms.push(p.traces.ms);
    }
    expect(blows).toBeGreaterThan(10);
    // One of the dual blows in three is struck with both hands.
    expect(seen.size).toBeGreaterThanOrEqual(blows);
    expect(seen.size).toBeLessThanOrEqual(2 * blows);
    ms.sort((a, b) => a - b);
    expect(ms[ms.length >> 1]).toBeLessThan(1);
    p.figure.dispose();
  });
});

describe('the life of a trace', () => {
  it('stands still with the page', async () => {
    const p = await page();
    p.blow(60, 0.3);
    const { position: _p, tracePlace } = p.traces.ribbons.mesh.geometry.attributes;
    const [t, n] = [p.traces.time, p.triangles];
    const was = Float32Array.from(tracePlace.array as Float32Array);
    for (let i = 0; i < 20; i++) p.frame(0);
    expect(p.traces.time).toBe(t);
    expect(p.triangles).toBe(n);
    expect(tracePlace.array).toEqual(was);
    p.figure.dispose();
  });

  it('ends where the weapon is put aside in the middle of the blow, and fades in its time', async () => {
    const p = await page();
    p.blow(60, 0.3);
    const [s] = p.traces.strands.filter((x) => x.live);
    expect(s.to).toBe(Infinity);
    const other = armedWith(defaultPlayer(), 'axe', assets.catalog)!;
    p.figure.setEquipment(setDrawn(other.equipment, true));
    await p.figure.ready;
    for (let i = 0; i < 6; i++) p.frame(1 / 60);
    expect(s.to).toBeLessThan(Infinity);
    for (let i = 0; i < 90; i++) p.frame(1 / 60);
    expect(p.traces.busy).toBe(false);
    p.figure.dispose();
  });

  it('ends with its fighter and with a leap to another place', async () => {
    const p = await page();
    p.blow(60, 0.3);
    p.feet.x += 40;
    p.frame(1 / 60);
    const live = p.traces.strands.filter((s) => s.live);
    expect(live.every((s) => s.to < Infinity)).toBe(true);
    p.figure.dispose();
    p.actor.release();
    p.figure.watcher = null;
    for (let i = 0; i < 90; i++) {
      p.traces.frame(1 / 60, [], 0);
      p.traces.place(EYE);
    }
    expect(p.traces.busy).toBe(false);
    p.traces.dispose();
    expect(p.traces.group.parent).toBeNull();
  });

  it('is gone at once when the page begins anew, and can begin again', async () => {
    const p = await page();
    p.blow(60, 0.35);
    p.frame(1 / 60, [p.hit()]);
    p.traces.clear();
    p.traces.place(EYE);
    expect(p.triangles).toBe(0);
    for (let i = 0; i < 90; i++) p.frame(1 / 60);
    p.blow(60, 0.35);
    expect(p.triangles).toBeGreaterThan(50);
    p.figure.dispose();
  });

  it('stays at the legs of the slowed until it is over', async () => {
    const slow = (p: { now: number }): CombatEvent =>
      ({ type: 'slow', time: p.now, id: 'me', target: 'other', factor: 0.6, duration: 8 }) as never;
    const p = await page('manniska', 'sword', { style: 'hamstring' });
    const run = (s: number) => {
      for (let i = 0; i < s * 60; i++) p.frame(1 / 60);
    };
    p.frame(1 / 60, [slow(p)]);
    run(6);
    expect(p.triangles).toBeGreaterThan(50);
    // Once more: one wisp, not two.
    const one = p.traces.ribbons.triangles;
    p.frame(1 / 60, [slow(p)]);
    run(1.5);
    expect(p.traces.ribbons.triangles).toBe(one);
    p.frame(1 / 60, [{ type: 'slowEnd', time: p.now, id: 'other' } as CombatEvent]);
    run(TRACE_TUNING.goes + 1);
    expect(p.traces.busy).toBe(false);
    // One who falls, or is gone from the fight without a word.
    p.frame(1 / 60, [slow(p)]);
    p.frame(1 / 60, [{ type: 'death', time: p.now, id: 'other', by: 'me' } as CombatEvent]);
    run(TRACE_TUNING.goes + 1);
    expect(p.traces.busy).toBe(false);
    p.frame(1 / 60, [slow(p)]);
    p.bodies.delete('other');
    run(TRACE_TUNING.goes + 1);
    expect(p.traces.busy).toBe(false);
    p.figure.dispose();
  });

  it('rises round the user of a second wind and is gone', async () => {
    const p = await page();
    p.frame(1 / 60, [
      { type: 'use', time: p.now, id: 'me', ability: 'secondWind', vigor: 100 } as CombatEvent,
    ]);
    for (let i = 0; i < 30; i++) p.frame(1 / 60);
    expect(p.triangles).toBeGreaterThan(200);
    for (let i = 0; i < 180; i++) p.frame(1 / 60);
    expect(p.triangles).toBe(0);
    p.figure.dispose();
  });

  it.each([
    ['troll', 2.4, 3.3],
    ['vatte', 0.7, 1.3],
  ])('rises as high as the player is, whose capsule is everybody’s: %s', (people, least, most) => {
    const combat = new Combat({ seed: 1983, attempt: 1 });
    combat.add(combat.playerSpec());
    combat.pose('player', FEET, 0);
    const fight = new FightTraces(combat);
    const { capsule } = new PlayerFigure(
      { radius: 6e6, floorAt: () => 0, surface: () => bareSurface(assets), add() {}, place() {} },
      { character: changed(defaultPlayer(), { people }) },
    );
    fight.sized.push((id) => (id === 'player' ? capsule : undefined));
    fight.frame(1 / 60, [
      { type: 'use', time: 0, id: 'player', ability: 'secondWind', vigor: 100 } as CombatEvent,
    ]);
    const { ribbons, anchor } = fight.traces;
    let high = 0;
    let near = Infinity;
    for (let t = 0; t < 1.2; t += 1 / 60) {
      fight.frame(1 / 60, []);
      fight.place(EYE);
      const at = ribbons.mesh.geometry.attributes.tracePlace.array;
      for (let i = 0; t > 0.3 && i < ribbons.vertices * 4; i += 4) {
        high = Math.max(high, at[i + 1] + anchor.y - FEET.y);
        near = Math.min(near, Math.hypot(at[i] + anchor.x, at[i + 2] + anchor.z));
      }
    }
    expect(high).toBeGreaterThan(least);
    expect(high).toBeLessThan(most);
    // Round the body, not in it.
    expect(near).toBeGreaterThan(capsule.radius);
    fight.traces.dispose();
  });

  it('comes to rest where a style was announced for one without a figure', () => {
    const t = new StyleTraces(() => null);
    t.actor('me');
    const step = (events: readonly CombatEvent[] = []) => {
      t.frame(1 / 60, events, 0);
      t.place(EYE);
    };
    for (let i = 0; i < 5; i++) step();
    step([
      { type: 'windup', time: 0, id: 'me', target: 'other', ability: 'strike', duration: 0.3 },
    ] as CombatEvent[]);
    expect(t.busy).toBe(true);
    for (let i = 0; i < 60; i++) step();
    for (let i = 0; i < 60; i++) {
      step();
      expect(t.busy).toBe(false);
      expect(t.group.visible).toBe(false);
    }
  });

  it('is drawn unseen in the first frames, and lands blows no sooner for its extra poses', async () => {
    const t = new StyleTraces(() => null);
    t.frame(1 / 60, [], 0);
    t.place(EYE);
    expect(t.group.visible).toBe(true);
    for (let i = 0; i < 5; i++) t.place(EYE);
    expect(t.group.visible).toBe(false);
    // At 15 frames a second the figure is posed four times a frame; the blow lands when it did.
    const landed: number[] = [];
    for (const watched of [true, false]) {
      const p = await page('manniska', 'sword', { style: watched ? 'strike' : 'auto' });
      let at = 0;
      p.blow(15, 0.8, (since) => {
        if (!at && p.figure.events.some((e) => e.type === 'impact')) at = since;
      });
      landed.push(at);
      p.figure.dispose();
    }
    expect(Math.abs(landed[0] - landed[1])).toBeLessThan(1 / 15 + 1e-6);
    expect(landed[0]).toBeGreaterThan(0.2);
  });
});

it('knows no page', () => {
  const dir = join(import.meta.dirname, '../src/app/fx');
  for (const f of readdirSync(dir))
    expect(readFileSync(join(dir, f), 'utf8'), f).not.toMatch(/from '\.\.\/(proving|main|hud)/);
});
