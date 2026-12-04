import { describe, expect, it } from 'vitest';
import {
  SNOW_DEPTH,
  SNOW_DRIFTS,
  SNOW_FINE,
  SNOW_LIP,
} from '../src/render/world/terrain/landShading';
import { WAVE_PERIOD } from '../src/render/world/water/waterShading';

describe("snow's finer patches and depth (WP-2.45)", () => {
  it('lays every noise on cells that divide the wave period, so it tiles with the wrapped coordinate', () => {
    const cells = [
      ...SNOW_FINE.noise.map((o) => o.cell),
      ...SNOW_FINE.knobCells,
      SNOW_FINE.knobCluster,
      SNOW_FINE.ledgeWarp,
      SNOW_FINE.ledgeBreak,
      ...SNOW_DRIFTS.map((o) => o.cell),
    ];
    for (const c of cells) expect(WAVE_PERIOD % c).toBe(0);
  });

  it('fades the finer patches before the depth range ends and keeps the far cover', () => {
    expect(SNOW_FINE.range[0]).toBeLessThan(SNOW_FINE.range[1]);
    expect(SNOW_FINE.drawn[1]).toBeLessThanOrEqual(SNOW_FINE.range[0]);
    expect(SNOW_DEPTH.range[1]).toBeLessThanOrEqual(SNOW_FINE.range[0]);
  });

  it('keeps the snow shallow where props and buildings stand', () => {
    expect(SNOW_DEPTH.seasonal).toBeLessThanOrEqual(0.15);
    expect(SNOW_DEPTH.ledge).toBeLessThan(SNOW_DEPTH.deep);
    expect(SNOW_DEPTH.deep + SNOW_DEPTH.drift).toBeLessThanOrEqual(2);
    expect(SNOW_LIP.height[1]).toBeLessThan(SNOW_DEPTH.deep);
  });
});
