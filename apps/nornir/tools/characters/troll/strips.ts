/** The strips of the troll's image that hair, ferns, mushrooms and tusks share (P-051). */
import { put } from './bake';
import type { Images, Spot } from './bake';
import { CAP_PATCH, FERN_PATCH, STEM_PATCH } from './garden';
import { HAIR_PATCH } from './hair';
import { cloud, noise } from './noise';
import { mix, smooth } from './sdf';
import type { Patch } from './strand';
import { TUSK_PATCH } from './tusks';

/** Texels painted round a patch. */
const RIM = 4;

type Stuff = (u: number, v: number) => Spot;

/** Locks: fine lines from root to tip, dark at the root and bleached at the end. */
const hair: Stuff = (u, v) => {
  const line = cloud(u * 70, v * 2.2, 0, 301, 2);
  const lock = cloud(u * 9, v * 1.2, 0, 311, 2);
  return {
    tone: 0.46 + 0.42 * (line - 0.5) + 0.34 * (lock - 0.5) + 0.2 * v - 0.14 * smooth(0.25, 0, v),
    g: 0,
    b: 0,
    height: 0.004 * line + 0.006 * lock,
  };
};
/** A frond: leaflets off a rib. */
const fern: Stuff = (u, v) => {
  const side = Math.abs(u - 0.5) * 2;
  const leaf = Math.abs(((((v * 11 - side * 1.1) % 1) + 1) % 1) - 0.5) * 2;
  const rib = smooth(0.12, 0.04, side);
  return {
    tone: 0.32 + 0.22 * smooth(0.1, 0.55, leaf) + 0.1 * v + 0.1 * rib - 0.08 * side,
    g: 0,
    b: 0,
    height: 0.004 * leaf,
  };
};
/** A cap from its gills below (top of the patch) over the rim to its middle, with pale flecks. */
const cap: Stuff = (u, v) => {
  const gills = smooth(0.27, 0.22, v);
  const line = Math.abs(((u * 26) % 1) - 0.5) * 2;
  const fleck = smooth(0.7, 0.76, noise(u * 17, v * 8, 0, 321)) * smooth(0.4, 0.5, v);
  const top = 0.42 + 0.14 * v + 0.12 * (cloud(u * 9, v * 5, 0, 331, 2) - 0.5);
  const g = 1 - Math.max(gills, 0.9 * fleck);
  return {
    tone: mix(mix(top, 0.6, fleck), 0.42 + 0.12 * line, gills),
    g,
    b: g,
    height: 0.004 * fleck,
  };
};
const stem: Stuff = (u, v) => ({
  tone: 0.5 + 0.16 * (cloud(u * 12, v * 3, 0, 341, 2) - 0.5) - 0.1 * (1 - v),
  g: 0,
  b: 0,
  height: 0,
});
const tusk: Stuff = (u, v) => ({
  tone: 0.4 + 0.18 * smooth(0, 0.6, v) + 0.1 * (cloud(u * 10, v * 4, 0, 351, 2) - 0.5),
  g: 0,
  b: 0,
  height: 0.002 * cloud(u * 20, v * 3, 0, 361, 2),
});

/** Stems and flecks are bone-pale: `partColors` of garden names it as the secondary. */
const pale = (s: Spot): Spot => ({ ...s, g: s.b > 0 ? s.g : 1 });

export function paintStrips(out: Images): void {
  const strips: [Patch, Stuff][] = [
    [HAIR_PATCH, hair],
    [FERN_PATCH, fern],
    [
      CAP_PATCH,
      (u, v) => {
        const s = cap(u, v);
        // From the cap's color straight to the pale one: secondary under accent.
        return { ...s, g: 1, b: s.b };
      },
    ],
    [STEM_PATCH, (u, v) => pale(stem(u, v))],
    [TUSK_PATCH, tusk],
  ];
  const n = out.size;
  for (const [p, paint] of strips) {
    const [x0, y0, x1, y1] = p.map((v) => Math.round(v * n));
    const at = (x: number, y: number) =>
      paint(
        Math.max(0, Math.min(1, (x - x0) / (x1 - x0))),
        Math.max(0, Math.min(1, (y - y0) / (y1 - y0))),
      );
    for (let y = y0 - RIM; y < y1 + RIM && y < n; y++)
      for (let x = Math.max(0, x0 - RIM); x < x1 + RIM && x < n; x++) {
        const s = at(x, y);
        // About two texels to a millimeter.
        const [hx, hy] = [
          at(x + 1, y).height - at(x - 1, y).height,
          at(x, y + 1).height - at(x, y - 1).height,
        ];
        const [nx, ny] = [-hx * 260, hy * 260];
        const l = Math.hypot(nx, ny, 1);
        put(out, x, y, s, nx / l, ny / l, 0.75 + 0.25 * smooth(0, 0.4, (y - y0) / (y1 - y0)));
      }
  }
}
