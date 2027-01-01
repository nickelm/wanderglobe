import { describe, expect, it } from 'vitest';
import { uniform } from 'three/tsl';
import { Vec3d } from '../src/core/vec3d';
import { MapOverlayLayer } from '../src/render/map/overlays/mapOverlayLayer';
import type { MapOverlays, OverlayLine } from '../src/render/map/overlays/mapOverlayModel';
import type { ZoomBand } from '../src/render/map/zoomBands';

const line = (bands: readonly ZoomBand[]): OverlayLine<'paths'> => ({
  layer: 'paths',
  points: Float64Array.from([1, 0, 0, 0.999, 0.0447, 0]),
  style: { color: 0, width: 1, casing: 0, casingOpacity: 0, dash: 0, duty: 1, roundEnds: true, teeth: null }, // prettier-ignore
  bands,
});
const of = (...lines: OverlayLine<'paths'>[]): MapOverlays<'paths'> => ({ lines, marks: [] });

describe("the map's lines by zoom band", () => {
  const make = () =>
    new MapOverlayLayer<'paths'>(
      500_000,
      { exaggeration: uniform(1), daylight: undefined } as never,
      { layers: ['paths'] },
    );
  const drawn = (l: MapOverlayLayer<'paths'>, band: ZoomBand) => {
    l.update(new Vec3d(2e6, 0, 0), 1e-3, 1e3, { globe: 0, continent: 0, region: 0, [band]: 1 });
    return l.group.children.filter((m) => m.visible).length;
  };

  it('draws a layer only where one of its bands shows', () => {
    const l = make();
    l.setOverlays(of(line(['region'])), () => 0);
    expect([drawn(l, 'globe'), drawn(l, 'continent'), drawn(l, 'region')]).toEqual([0, 0, 2]);
  });

  it('follows the lines that are added, and the switch', () => {
    const l = make();
    l.addLines(of(line(['region'])), () => 0);
    expect(drawn(l, 'globe')).toBe(0);
    l.addLines(of(line(['globe'])), () => 0);
    expect([drawn(l, 'globe'), drawn(l, 'region'), drawn(l, 'continent')]).toEqual([2, 2, 0]);
    l.visible.paths = false;
    expect(drawn(l, 'globe')).toBe(0);
    l.visible.paths = true;
    l.setOverlays(of(line(['continent'])), () => 0);
    expect([drawn(l, 'globe'), drawn(l, 'continent')]).toEqual([0, 2]);
  });
});
