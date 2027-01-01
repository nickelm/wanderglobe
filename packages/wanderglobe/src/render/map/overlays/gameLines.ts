/** Lines a game lays over the map (P-089): a way to follow, a front, a border. */
import { ZOOM_BANDS } from '../zoomBands';
import { densify } from './mapOverlayModel';
import type { MapOverlays } from './mapOverlayModel';

export interface GameLine {
  /** Unit directions, xyz interleaved. */
  points: Float64Array;
  /** sRGB, and the line's width (CSS px). */
  color: number;
  width: number;
  /** The period of its dashes (px) and the share of it drawn; a solid line without. */
  dash?: readonly [period: number, duty: number];
}

export function buildGameLines(lines: readonly GameLine[]): MapOverlays<'game'> {
  return {
    lines: lines.map(({ points, color, width, dash: [dash, duty] = [0, 1] }) => ({
      layer: 'game',
      points: densify(points),
      style: {
        color,
        width,
        casing: 1.2,
        casingOpacity: 0.8,
        dash,
        duty,
        roundEnds: true,
        teeth: null,
      },
      bands: ZOOM_BANDS,
    })),
    marks: [],
  };
}
