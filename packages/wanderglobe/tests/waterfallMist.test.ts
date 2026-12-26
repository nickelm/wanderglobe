/** The waterfalls' mist: how much there is, where it stands, how it moves, and its rainbow. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Scene } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { PlanetLighting } from '../src/render/world/lighting/planetLighting';
import { mistOf, MIST_AMOUNTS } from '../src/render/world/water/mist/mistAmounts';
import {
  MIST_KINDS,
  mistCard,
  mistCardAt,
  mistCount,
} from '../src/render/world/water/mist/mistCards';
import type { MistCard, MistKind } from '../src/render/world/water/mist/mistCards';
import { mistFall } from '../src/render/world/water/mist/mistPlaces';
import { bowAngle, bowAt } from '../src/render/world/water/mist/rainbow';
import { attachWaterfallMist, running } from '../src/render/world/water/mist/waterfallMist';
import type { WorldScene } from '../src/render/world/worldScene';
import { SAMPLE_RADIUS } from './helpers/channels';
import { FLOOD, FOOT, point, sampleFall, sampleIndex } from './mistSample';

const DEG = Math.PI / 180;
const STILL = { out: 0, side: 0, up: 0 };
const fall = mistFall(sampleFall(), sampleIndex().source, SAMPLE_RADIUS, 3)!;

describe('how much mist a fall makes', () => {
  it('grows with the drop and the flood, from a breath to a cloud', () => {
    const brook = mistOf(3, 2, 4);
    expect(brook.power).toBeCloseTo(9.81 * 2 * 3, 6);
    expect(brook.height).toBeGreaterThan(1.2);
    expect(brook.height).toBeLessThan(4);
    const river = mistOf(40, 400, 100);
    expect(river.height).toBeGreaterThan(30);
    expect(river.cover).toBeGreaterThan(brook.cover);
    expect(river.range).toBeGreaterThan(5000);
    expect(brook.range).toBeLessThan(1200);
    for (const [drop, flood] of [
      [5, 10],
      [20, 100],
      [60, 700],
    ] as const) {
      const here = mistOf(drop, flood, 30);
      expect(mistOf(1.5 * drop, flood, 30).height).toBeGreaterThan(here.height);
      expect(mistOf(drop, 1.5 * flood, 30).height).toBeGreaterThanOrEqual(here.height);
    }
  });

  it('stays within its bounds for any fall', () => {
    const m = MIST_AMOUNTS;
    for (const drop of [0, 0.5, 3, 30, 144, 900])
      for (const flood of [0, 0.1, 20, 5000, 1e6])
        for (const width of [0.5, 40, 900]) {
          const s = mistOf(drop, flood, width);
          expect(s.height).toBeGreaterThanOrEqual(m.least);
          expect(s.height).toBeLessThanOrEqual(m.tallest);
          expect(s.height).toBeLessThanOrEqual(Math.max(m.least, m.overDrop.high * drop + 1));
          expect(s.range).toBeLessThanOrEqual(m.range[1]);
          expect(s.mist).toBeLessThanOrEqual(m.cards.mist[2]);
          expect(s.spray).toBeLessThanOrEqual(m.cards.spray[2]);
          expect(s.cover).toBeLessThan(1);
        }
    // Only high falls lose veils on the way down.
    expect(mistOf(10, 50, 20).veils).toBe(0);
    expect(mistOf(60, 50, 20).veils).toBeGreaterThan(4);
  });
});

describe('where the mist stands', () => {
  it('stands at the foot of the face, at the water’s level there', () => {
    expect(fall.foot.distanceTo(point(...FOOT.at, FOOT.level))).toBeLessThan(0.01);
    expect(fall.drop).toBeCloseTo(sampleFall().size, 3);
    expect(fall.width).toBe(sampleFall().width);
    expect(fall.size).toEqual(mistOf(fall.drop, FLOOD, fall.width));
    // Downstream, right and up: a right-handed frame with the flow, which runs north here.
    const north = point(0, 100, 0)
      .sub(point(0, 0, 0))
      .normalize();
    const east = point(100, 0, 0)
      .sub(point(0, 0, 0))
      .normalize();
    expect(fall.out.dot(north)).toBeGreaterThan(0.9999);
    expect(fall.side.dot(east)).toBeGreaterThan(0.999);
    expect(fall.up.dot(fall.foot)).toBeCloseTo(fall.foot.length(), 3);
  });

  it('is none where the plan holds no face', () => {
    const far = point(-1300, 400, 0).normalize();
    const lost = { ...sampleFall(), x: far.x, y: far.y, z: far.z };
    expect(mistFall(lost, sampleIndex().source, SAMPLE_RADIUS, 0)).toBeNull();
  });
});

describe('the cards', () => {
  const at = (kind: MistKind, i: number, t: number, wind = STILL): MistCard => ({
    ...mistCardAt(fall, kind, i, t, wind, mistCard()),
  });

  it('are the same at the same moment', () => {
    for (const kind of MIST_KINDS)
      for (let i = 0; i < mistCount(fall, kind); i++)
        expect(at(kind, i, 81.3)).toEqual(at(kind, i, 81.3));
  });

  it('stay near the foot, over the water, whatever the wind', () => {
    const { height, reach } = fall.size;
    for (const wind of [STILL, { out: 25, side: -20, up: 0 }, { out: -30, side: 0, up: 0 }])
      for (const kind of MIST_KINDS)
        for (let i = 0; i < mistCount(fall, kind); i++)
          for (let t = 0; t < 40; t += 0.37) {
            const c = at(kind, i, t, wind);
            expect(c.up).toBeGreaterThanOrEqual(0);
            expect(c.up).toBeLessThan(kind === 'veil' ? fall.drop : height);
            const far = 3 * reach + fall.width / 2 + height;
            expect(Math.hypot(c.out, c.side)).toBeLessThan(far);
            expect(c.radius).toBeGreaterThan(0);
            expect(c.radius).toBeLessThan(height);
            expect(c.cover).toBeGreaterThanOrEqual(0);
            expect(c.cover).toBeLessThan(1);
          }
  });

  it('move without a jump, and are born and die unseen', () => {
    const dt = 1 / 60;
    let reborn = 0;
    for (const kind of MIST_KINDS)
      for (let i = 0; i < mistCount(fall, kind); i++)
        for (let k = 1, a = at(kind, i, 0); k < 2000; k++) {
          const b = at(kind, i, k * dt);
          // No card gains or loses more than a tenth of the light in a frame.
          expect(Math.abs(b.cover - a.cover)).toBeLessThan(0.1);
          const step = Math.hypot(b.out - a.out, b.side - a.side, b.up - a.up);
          if (b.u !== a.u) {
            reborn++;
            expect(Math.max(a.cover, b.cover)).toBeLessThan(0.06);
          } else expect(step / dt).toBeLessThan(kind === 'spray' ? 3 * fall.size.height : 12);
          a = b;
        }
    expect(reborn).toBeGreaterThan(20);
  });

  it('go with the wind', () => {
    let blown = 0;
    let still = 0;
    for (let t = 0; t < 20; t += 0.5)
      for (let i = 0; i < mistCount(fall, 'mist'); i++) {
        blown += at('mist', i, t, { out: 0, side: 6, up: 0 }).side;
        still += at('mist', i, t).side;
      }
    expect(blown).toBeGreaterThan(still);
  });
});

describe('the rainbow', () => {
  const [R, G, B] = [0, 1, 2] as const;
  /** The angle at which a color is strongest between two angles. */
  const peak = (c: number, from: number, to: number) => {
    let best = from;
    for (let a = from; a <= to; a += 0.01) if (bowAt(a)[c]! > bowAt(best)[c]!) best = a;
    return best;
  };

  it('stands at 40.5 to 42.4 degrees with red outside', () => {
    const [r, g, b] = [R, G, B].map((c) => peak(c, 38, 45)) as [number, number, number];
    expect(b).toBeGreaterThan(40.5);
    expect(g).toBeGreaterThan(b + 0.3);
    expect(r).toBeGreaterThan(g + 0.3);
    expect(r).toBeLessThan(42.4);
    // Outside the red there is nothing up to the secondary bow.
    for (let a = 43; a < 49.5; a += 0.1) expect(Math.max(...bowAt(a))).toBeLessThan(0.01);
  });

  it('has a fainter second bow at 50 to 53 degrees with red inside', () => {
    const [r, g, b] = [R, G, B].map((c) => peak(c, 47, 56)) as [number, number, number];
    expect(r).toBeGreaterThan(50);
    expect(g).toBeGreaterThan(r + 0.3);
    expect(b).toBeGreaterThan(g + 0.3);
    expect(b).toBeLessThan(53);
    expect(bowAt(r)[R]).toBeLessThan(0.5 * bowAt(41.95)[R]);
    for (let a = 54; a <= 180; a += 1) expect(Math.max(...bowAt(a))).toBe(0);
  });

  it('is brighter inside than outside', () => {
    const light = (a: number) => bowAt(a).reduce((x, y) => x + y) / 3;
    expect(light(34)).toBeGreaterThan(light(46) + 0.05);
    expect(light(34)).toBeLessThan(0.3 * light(41.4));
  });

  it('is under the horizon with the sun higher than 42 degrees', () => {
    /** The strongest bow in any level or upward line of sight, the sun `e` degrees up in the south. */
    const best = (e: number) => {
      const sun = [0, Math.sin(e * DEG), -Math.cos(e * DEG)] as const;
      let most = 0;
      for (let turn = -180; turn <= 180; turn += 1)
        for (let up = 0; up <= 60; up += 0.25) {
          const view = [
            Math.sin(turn * DEG) * Math.cos(up * DEG),
            Math.sin(up * DEG),
            Math.cos(turn * DEG) * Math.cos(up * DEG),
          ] as const;
          const a = bowAngle(view, sun);
          // The secondary reaches 53 degrees; it is the primary that is asked for.
          if (a < 45 && a > 39.5) most = Math.max(most, bowAt(a)[R]);
        }
      return most;
    };
    expect(best(10)).toBeGreaterThan(0.95);
    expect(best(35)).toBeGreaterThan(0.95);
    expect(best(43.5)).toBe(0);
    expect(best(60)).toBe(0);
  });
});

describe('the layer', () => {
  it('is one the scene knows nothing of', () => {
    const src = join(import.meta.dirname, '..', 'src');
    for (const file of readdirSync(src, { recursive: true, encoding: 'utf8' })) {
      const name = file.replaceAll('\\', '/');
      if (!name.endsWith('.ts') || name.includes('water/mist/') || name === 'render/index.ts')
        continue;
      expect(readFileSync(join(src, file), 'utf8'), name).not.toContain('water/mist/');
    }
  });

  it('draws nothing without a fall near, and leaves nothing behind', () => {
    const scene = new Scene();
    const view = {
      scene,
      lighting: new PlanetLighting(PLANET_RADIUS),
      terrain: { currentWorld: null },
      paused: false,
    } as unknown as WorldScene;
    const layer = attachWaterfallMist(view);
    layer.update(new Vec3d(0, PLANET_RADIUS, 0), 0);
    expect(layer.group.visible).toBe(false);
    expect(scene.children).toHaveLength(0);
    expect(layer.stats).toMatchObject({ falls: 0, drawn: 0, cards: 0 });
    layer.dispose();
  });

  it('has no mist at a fall in ice', () => {
    expect(running(4)).toBe(1);
    expect(running(-4)).toBe(1);
    expect(running(-7.5)).toBeCloseTo(0.5, 6);
    expect(running(-12)).toBe(0);
  });
});
