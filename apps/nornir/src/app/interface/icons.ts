/**
 * The icon registry (P-084): every picture of the interface by its id, from one data file. An entry is
 * our own strokes in a square of 24 (`line`), or the path of an image under the site's base (`image`),
 * so painted icons take the strokes' place there and nowhere else. A sign of what lies on a fighter
 * (`sign.*`) also has a name and a color.
 */
import raw from './icons.json';

export type IconId = keyof typeof raw;
export interface Icon {
  readonly line?: string;
  readonly image?: string;
  readonly name?: string;
  readonly color?: string;
}
export const ICONS: Readonly<Record<IconId, Icon>> = raw;
export const iconOf = (id: IconId): Icon => ICONS[id];

const NS = 'http://www.w3.org/2000/svg';
/** How strokes are drawn where no skin says otherwise. */
const DRAWN = {
  viewBox: '0 0 24 24',
  class: 'ni-icon',
  fill: 'none',
  'stroke-width': '1.7',
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
};

/**
 * An icon's picture. Its strokes are drawn twice: beneath, wider and in `--halo`, which a window sets
 * where its background is thin (D-1515), and over that in the text's color. `weight` is the skin's
 * unless it is given.
 */
export function iconPicture(
  id: IconId,
  { size, weight }: { size?: number; weight?: number } = {},
): SVGSVGElement | HTMLImageElement {
  const { line, image, name } = iconOf(id);
  if (image) {
    const img = document.createElement('img');
    img.src = `${import.meta.env.BASE_URL}${image}`;
    img.alt = name ?? '';
    img.className = 'ni-icon';
    img.draggable = false;
    if (size) img.width = img.height = size;
    return img;
  }
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries(DRAWN)) svg.setAttribute(k, v);
  if (size) for (const k of ['width', 'height']) svg.setAttribute(k, `${size}`);
  if (name) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', name);
  } else svg.setAttribute('aria-hidden', 'true');
  for (const own of [
    { class: 'ni-icon-halo', stroke: 'none' },
    { class: 'ni-icon-line', stroke: 'currentcolor' },
  ]) {
    const path = document.createElementNS(NS, 'path');
    for (const [k, v] of Object.entries({ d: line ?? '', ...own })) path.setAttribute(k, v);
    if (weight && own.class === 'ni-icon-line') path.style.strokeWidth = `${weight}`;
    svg.append(path);
  }
  return svg;
}
