import { describe, expect, it } from 'vitest';
import { SLOT_INDEX } from '../src/render/common/kit/kitGlb';
import { layArea, layStrip, PAVING, PlanMesh } from '../src/render/common/kit/paving';
import type { Strip } from '../src/render/common/kit/paving';
import { SettlementFrame } from '../src/world/settlements/frame';

/** WP-2.270: where paving meets earth it lacks stones, and nowhere else. */
const frame = new SettlementFrame([0, 1, 0], 500_000);
const mesh = (): PlanMesh => new PlanMesh({ x: 0, y: 0, half: 64, z: 10, frame });
const ground = (): number => 10;
const stone = SLOT_INDEX.stone;

/** The share of the vertices near a point, from its x (east) and y (north). */
function wholeAt(m: PlanMesh, x: number, y: number): number {
  const { position, whole } = m.finish();
  let [best, d] = [-1, Infinity];
  for (let i = 0; i < whole.length; i++) {
    const e = Math.hypot(position[i * 3]! - x, -position[i * 3 + 2]! - y);
    if (e < d) [best, d] = [i, e];
  }
  return whole[best]! / 255;
}

const strip = (o: Partial<Strip>): Strip => ({
  points: [-30, 0, 0, 0, 30, 0],
  halfWidth: 3,
  key: 0,
  ...o,
});

describe('the edges of paving', () => {
  it('a street frays along its sides and toward an end in the earth', () => {
    const m = mesh();
    layStrip(m, strip({ ends: [true, false] }), ground, stone);
    expect(wholeAt(m, 0, 0)).toBe(1);
    expect(wholeAt(m, 0, 3)).toBe(0);
    expect(wholeAt(m, 0, -3)).toBe(0);
    expect(wholeAt(m, 0, 1.5)).toBeCloseTo(1.5 / PAVING.fray, 1);
    expect(wholeAt(m, -30, 0)).toBe(0);
    expect(wholeAt(m, 30, 0)).toBe(1);
  });

  it('a side with other paving beside it keeps its stones', () => {
    const m = mesh();
    layStrip(m, strip({ ends: [false, false], paved: (_, y) => y > 0 }), ground, stone);
    expect(wholeAt(m, 0, 3)).toBe(1);
    expect(wholeAt(m, 0, -3)).toBe(0);
  });

  it('a square frays where it meets earth alone', () => {
    const m = mesh();
    const square = [-20, -20, 20, -20, 20, 20, -20, 20];
    layArea(m, square, 10, ground, stone, (x) => x > 20);
    expect(wholeAt(m, 20, 0)).toBe(1);
    expect(wholeAt(m, -20, 0)).toBe(0);
    expect(wholeAt(m, 0, 0)).toBe(1);
  });

  it('a quay and a strip that names no ends are whole', () => {
    const m = mesh();
    layStrip(m, strip({}), ground, stone);
    layArea(m, [-20, -20, 20, -20, 20, 20, -20, 20], 10, ground, stone);
    expect(Math.min(...m.finish().whole)).toBe(255);
  });
});
