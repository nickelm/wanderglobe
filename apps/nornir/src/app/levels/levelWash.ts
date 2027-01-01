/** The levels as a wash over the world map: each area in the color of its band, its border darker. */
import type { GameLine, MapWash } from '@nickelm/wanderglobe/render';
import { NO_AREA } from '../../game/director';
import type { Area, Way } from '../../game/director';
import { levelColor } from './palette';

/** How much of the land's own color the wash covers, 0 to 255, and at an area's border. */
const COVER = 105;
const BORDER = 180;
const DARK = 0.72;

/** `cells` as the levels' worker answers them: the area of each, `NO_AREA` at sea. */
export function levelWash(
  areas: readonly Pick<Area, 'low' | 'high'>[],
  cells: Uint16Array,
): MapWash {
  const n = Math.round(Math.sqrt(cells.length / 6));
  const rgba = new Uint8Array(4 * cells.length);
  const colors = areas.map((a) => levelColor((a.low + a.high) / 2));
  for (let c = 0; c < cells.length; c++) {
    const own = cells[c]!;
    if (own === NO_AREA) continue;
    const i = c % n;
    const j = Math.floor(c / n) % n;
    // One side of a border is enough: two would make it twice as wide.
    const edge = [i + 1 < n ? cells[c + 1]! : own, j + 1 < n ? cells[c + n]! : own].some(
      (o) => o !== own && o !== NO_AREA,
    );
    const color = colors[own]!;
    for (let k = 0; k < 3; k++) rgba[4 * c + k] = color[k]! * (edge ? DARK : 1);
    rgba[4 * c + 3] = edge ? BORDER : COVER;
  }
  return { n, rgba };
}

/** A realm's way, from its start to the end of the levels. */
export const lineOf = ({ points }: Way): GameLine => ({
  points,
  color: 0x3a2c4a,
  width: 2,
  dash: [7, 0.62],
});
