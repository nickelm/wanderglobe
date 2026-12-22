/**
 * The painted stuffs of our own parts: the `nornir` texture set (P-051, section 7). One square
 * sheet of full-width strips, one for each stuff in each dye channel it is used in. u runs along
 * the grain and repeats by the sampler's wrap; v runs from a crevice (0, dark) to a worn edge (1,
 * light), so a mesh says with its v how lit a corner is. All of it is computed from hashes.
 */
import sharp from 'sharp';
import { smoothstep } from '../../src/game/animation/math';
import type { DyeChannel } from '../../src/game/items';
import type { Look } from './spec';

/** The size of every set (px). */
export const SHEET = 1024;
/** Rows of the edge repeated above and below each strip (px), against bleeding in the mips. */
const GUTTER = 6;

export interface Strip {
  look: Look;
  dye: DyeChannel;
  y: number;
  height: number;
  /** What one repeat of u covers on a piece (m). */
  length: number;
}

/** The mail strip's rows of rings, and the rings in each. */
export const MAIL = { rows: 6, around: 78 };

const ROWS: readonly (readonly [Look, DyeChannel, number, number])[] = [
  ['steel', 'primary', 128, 1],
  ['mail', 'primary', 88, 0.9],
  ['wood', 'primary', 104, 1.4],
  ['leather', 'primary', 76, 0.7],
  ['cloth', 'primary', 68, 0.6],
  ['gem', 'primary', 44, 0.45],
  ['wrap', 'secondary', 70, 0.4],
  ['leather', 'secondary', 58, 0.6],
  ['cloth', 'secondary', 52, 0.6],
  ['wood', 'secondary', 72, 1.2],
  ['pages', 'secondary', 32, 0.3],
  ['steel', 'metal', 76, 0.6],
  ['engraved', 'metal', 44, 0.24],
  ['wrap', 'accent', 30, 0.4],
  ['gem', 'accent', 28, 0.2],
  ['bone', 'accent', 26, 0.4],
  ['cloth', 'accent', 28, 0.5],
];

export const STRIPS: readonly Strip[] = (() => {
  let y = 0;
  return ROWS.map(([look, dye, height, length]) => {
    const s = { look, dye, y, height, length };
    y += height;
    return s;
  });
})();

export function stripOf(look: Look, dye: DyeChannel): Strip {
  const s = STRIPS.find((q) => q.look === look && q.dye === dye);
  if (!s)
    throw new Error(
      `The nornir sheet has no ${look} in ${dye}; it has ${STRIPS.map((q) => `${q.look}/${q.dye}`).join(', ')}`,
    );
  return s;
}

/** The sheet's UV of a place on a strip: meters along the grain and 0..1 from crevice to edge. */
export function stripUv(s: Strip, along: number, tone: number): [number, number] {
  const inner = s.height - 2 * GUTTER;
  const t = Math.max(0, Math.min(1, tone));
  return [along / s.length, (s.y + GUTTER + 0.5 + t * (inner - 1)) / SHEET];
}

/** Where each dye channel lies in the mask's G and B (`manifest.ts`). */
const CORNER: Record<DyeChannel, readonly [number, number]> = {
  primary: [0, 0],
  secondary: [1, 0],
  metal: [0, 1],
  accent: [1, 1],
};

function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Value noise, `nu` cells over u's repeat; v is given in cells. */
function noise(u: number, v: number, nu: number, seed: number): number {
  const x = u * nu;
  const x0 = Math.floor(x);
  const y0 = Math.floor(v);
  const fx = smoothstep(0, 1, x - x0);
  const fy = smoothstep(0, 1, v - y0);
  const at = (i: number, j: number) => hash((((x0 + i) % nu) + nu) % nu, y0 + j, seed);
  return mix(mix(at(0, 0), at(1, 0), fx), mix(at(0, 1), at(1, 1), fx), fy);
}
/** Brush marks: noise with its middle pulled apart, so patches have soft but visible borders. */
const brush = (u: number, v: number, nu: number, seed: number) =>
  0.65 * smoothstep(0.3, 0.7, noise(u, v, nu, seed)) + 0.35 * noise(u, v * 2.3, nu * 3, seed + 1);

/** Lens-shaped strokes along the grain, 0..1: at most one in each cell of a grid. */
function strokes(u: number, v: number, nu: number, nv: number, share: number, seed: number) {
  let best = 0;
  const x = u * nu;
  const y = v * nv;
  for (let j = Math.floor(y) - 1; j <= Math.floor(y) + 1; j++)
    for (let i = Math.floor(x) - 1; i <= Math.floor(x) + 1; i++) {
      const k = ((i % nu) + nu) % nu;
      if (hash(k, j, seed) > share) continue;
      const cx = i + 0.5 + 0.7 * (hash(k, j, seed + 1) - 0.5);
      const cy = j + 0.5 + 0.8 * (hash(k, j, seed + 2) - 0.5);
      const half = 0.35 + 0.6 * hash(k, j, seed + 3);
      const t = Math.abs(x - cx) / half;
      if (t >= 1) continue;
      const width = (0.1 + 0.16 * hash(k, j, seed + 4)) * (1 - t * t);
      best = Math.max(best, 1 - smoothstep(width * 0.5, width, Math.abs(y - cy)));
    }
  return best;
}

/** The value (0.5 leaves the dye) and the height (m) at a place of a stuff. */
type Paint = (u: number, v: number, seed: number) => { value: number; height: number };

const MM = 1e-3;

/** The dark crevice and the light, ragged edge every hard stuff shares. */
function wear(u: number, v: number, seed: number, crevice: number, edge: number, nu = 40) {
  const rag =
    0.09 * (noise(u, v * 3, nu, seed + 71) - 0.5) + 0.05 * (noise(u, 0, nu * 4, seed + 72) - 0.5);
  const lit = smoothstep(0.84, 0.92, v + rag);
  return {
    shade: -crevice * (1 - smoothstep(0.02, 0.3, v + rag)) + edge * lit,
    lit,
  };
}

const PAINT: Record<Look, Paint> = {
  steel(u, v, seed) {
    const w = wear(u, v, seed, 0.17, 0.2, 60);
    // Long, slanting brush marks, a few light nicks and faint hammer marks.
    const slant = u + v * 0.045;
    const broad = brush(slant, v * 1.6, 11, seed) - 0.5;
    const fine = noise(slant, v * 9, 30, seed + 5) - 0.5;
    const mark = smoothstep(0.7, 0.86, noise(u, v * 4, 34, seed + 9));
    const nick = strokes(slant, v, 26, 11, 0.12, seed + 20);
    return {
      value: 0.46 + 0.07 * v + 0.1 * broad + 0.05 * fine - 0.035 * mark + 0.1 * nick + w.shade,
      height: MM * (0.2 * broad + 0.1 * fine - 0.25 * mark + 0.2 * nick + 0.3 * w.lit),
    };
  },
  mail(u, v, seed) {
    // Rows of rings, each over the two below it, leaning left and right by turns; v = 1 meets v = 0.
    const row = Math.floor(v * MAIL.rows);
    const y = (v * MAIL.rows - row - 0.5) * 2;
    const lean = row % 2 === 0 ? 1 : -1;
    const x = u * MAIL.around + (row % 2) * 0.5 + lean * 0.12 * y;
    const cell = Math.floor(x);
    const across = (x - cell - 0.5) * 2;
    const own =
      hash(((cell % MAIL.around) + MAIL.around) % MAIL.around, row % MAIL.rows, seed) - 0.5;
    const r = Math.hypot(across * 0.92, y * 0.86);
    const wire = 1 - smoothstep(0.12, 0.34, Math.abs(r - 0.74));
    // The light falls on the upper half of each wire's far side.
    const lit = wire * clamp01(0.55 + 0.5 * y - 0.25 * across);
    const cloud = noise(u, 0.5 + 0.5 * Math.sin(v * Math.PI * 2), 14, seed + 3) - 0.5;
    return {
      value: 0.26 + 0.12 * wire + 0.2 * lit + 0.07 * own * wire + 0.08 * cloud,
      height: MM * 0.6 * wire,
    };
  },
  engraved(u, v, seed) {
    const w = wear(u, v, seed, 0.14, 0.18);
    // Two waves plaited over each other between two raised borders.
    const y = (v - 0.5) / 0.3;
    const wave = (s: number) => Math.abs(y - s * 0.72 * Math.sin(u * Math.PI * 12));
    const over = Math.sin(u * Math.PI * 12 + Math.PI / 2) > 0 ? 1 : -1;
    const top = 1 - smoothstep(0.16, 0.34, wave(over));
    const under =
      (1 - smoothstep(0.16, 0.34, wave(-over))) *
      (1 - smoothstep(0.0, 0.2, 1 - Math.min(1, wave(over) / 0.6)));
    const border = 1 - smoothstep(0.05, 0.12, Math.abs(Math.abs(v - 0.5) - 0.4));
    const relief = Math.max(top, 0.8 * under, border);
    return {
      value: 0.34 + 0.27 * relief + 0.08 * (brush(u, v * 2, 9, seed) - 0.5) + 0.6 * w.shade,
      height: MM * 0.9 * relief,
    };
  },
  wood(u, v, seed) {
    const w = wear(u, v, seed, 0.16, 0.16);
    const broad = brush(u, v * 4, 5, seed) - 0.5;
    const bend = 0.05 * (noise(u, v * 2, 5, seed + 3) - 0.5);
    const grain = noise(u, (v + bend) * 17, 6, seed + 5) - 0.5;
    const line = strokes(u, v + bend, 7, 9, 0.6, seed + 30);
    const dark = strokes(u, v + bend + 0.03, 6, 8, 0.5, seed + 40);
    return {
      value: 0.46 + 0.14 * broad + 0.12 * grain + 0.17 * line - 0.13 * dark * (1 - line) + w.shade,
      height: MM * (0.4 * grain + 0.35 * line - 0.7 * dark * (1 - line) + 0.2 * w.lit),
    };
  },
  leather(u, v, seed) {
    const w = wear(u, v, seed, 0.13, 0.17);
    const broad = brush(u + v * 0.03, v * 2, 9, seed) - 0.5;
    const pore = noise(u, v * 20, 130, seed + 5) - 0.5;
    const crease = strokes(u + v * 0.06, v, 13, 6, 0.3, seed + 8);
    const rub = smoothstep(0.6, 0.85, noise(u, v * 3, 16, seed + 12));
    return {
      value: 0.47 + 0.13 * broad + 0.04 * pore - 0.09 * crease + 0.09 * rub + w.shade,
      height: MM * (0.2 * pore - 0.35 * crease + 0.25 * broad + 0.2 * w.lit),
    };
  },
  wrap(u, v, seed) {
    // A band winds once round while u moves by one pitch, so v = 1 meets v = 0.
    const n = 30;
    const phase = u * n + v;
    const band = ((Math.floor(phase) % n) + n) % n;
    const t = phase - Math.floor(phase);
    const across = 4 * t * (1 - t);
    const own = hash(band, 1, seed) - 0.5;
    const soft = noise(u, 0.5 + 0.5 * Math.sin(v * Math.PI * 2), 60, seed + 4) - 0.5;
    const lit = smoothstep(0.55, 0.8, t) * (1 - smoothstep(0.86, 0.97, t));
    return {
      value: 0.26 + 0.24 * Math.sqrt(across) + 0.17 * lit + 0.1 * own + 0.12 * soft,
      height: MM * (1.5 * Math.sqrt(across) + 0.3 * soft),
    };
  },
  cloth(u, v, seed) {
    const w = wear(u, v, seed, 0.14, 0.12);
    // Quiet along the grain: a skirt is longer than the strip, and what stands out would repeat.
    const fold = brush(u, v * 1.5, 19, seed) - 0.5;
    const thread = noise(u, v * 14, 80, seed + 2) - 0.5;
    return {
      value: 0.48 + 0.025 * fold + 0.05 * thread + w.shade,
      height: MM * (0.2 * thread + 0.1 * fold),
    };
  },
  pages(u, v, seed) {
    const leaf = noise(u, v * 16, 3, seed) - 0.5;
    const line = strokes(u, v, 5, 8, 0.6, seed + 3);
    return {
      value: 0.5 + 0.2 * leaf - 0.14 * line + 0.08 * (brush(u, v * 2, 6, seed + 6) - 0.5),
      height: MM * 0.5 * leaf,
    };
  },
  gem(u, v, seed) {
    const cloud = brush(u, v * 2, 6, seed) - 0.5;
    const vein = 1 - smoothstep(0.0, 0.05, Math.abs(noise(u, v * 3, 9, seed + 3) - 0.5));
    return {
      value:
        0.3 +
        0.36 * smoothstep(0, 1, v) +
        0.16 * cloud +
        0.1 * vein +
        0.18 * smoothstep(0.86, 0.93, v),
      height: MM * 0.15 * cloud,
    };
  },
  bone(u, v, seed) {
    const w = wear(u, v, seed, 0.2, 0.1);
    const broad = brush(u, v * 2, 7, seed) - 0.5;
    const crack = strokes(u, v, 9, 6, 0.4, seed + 6);
    return {
      value: 0.5 + 0.12 * broad - 0.17 * crack + w.shade,
      height: MM * (0.3 * broad - 0.5 * crack),
    };
  },
};

export interface Sheet {
  /** RGB, SHEET × SHEET, 8 bits. */
  mask: Uint8Array;
  surface: Uint8Array;
}

/** Paints both sheets. */
export function paintSheet(): Sheet {
  const mask = new Uint8Array(SHEET * SHEET * 3);
  const surface = new Uint8Array(SHEET * SHEET * 3);
  STRIPS.forEach((s, index) => {
    const seed = 100 * (index + 1);
    const inner = s.height - 2 * GUTTER;
    const value = new Float64Array(inner * SHEET);
    const height = new Float64Array(inner * SHEET);
    for (let y = 0; y < inner; y++)
      for (let x = 0; x < SHEET; x++) {
        const p = PAINT[s.look](x / SHEET, y / (inner - 1), seed);
        value[y * SHEET + x] = p.value;
        height[y * SHEET + x] = p.height;
      }
    const wrapped = s.look === 'wrap' || s.look === 'mail';
    const row = (y: number) =>
      wrapped ? (y + inner) % inner : Math.max(0, Math.min(inner - 1, y));
    const h = (x: number, y: number) => height[row(y) * SHEET + ((x + SHEET) % SHEET)];
    // The heights are exaggerated as a painter would; a texel is about a millimeter either way.
    const slope = 1.6 / (2 * (s.length / SHEET));
    for (let y = 0; y < s.height; y++)
      for (let x = 0; x < SHEET; x++) {
        const r = row(y - GUTTER);
        const o = ((s.y + y) * SHEET + x) * 3;
        const byte = (v: number) => Math.round(255 * Math.max(0, Math.min(1, v)));
        mask[o] = byte(value[r * SHEET + x]);
        mask[o + 1] = 255 * CORNER[s.dye][0];
        mask[o + 2] = 255 * CORNER[s.dye][1];
        // +y of a glTF normal map is up the image, against the rows.
        const nx = -(h(x + 1, r) - h(x - 1, r)) * slope;
        const ny = (h(x, r + 1) - h(x, r - 1)) * slope;
        const l = Math.hypot(nx, ny, 1);
        surface[o] = byte(0.5 + (0.5 * nx) / l);
        surface[o + 1] = byte(0.5 + (0.5 * ny) / l);
        let near = 0;
        for (const d of [3, 7]) near += h(x - d, r) + h(x + d, r) + h(x, r - d) + h(x, r + d);
        const pit = Math.max(0, near / 8 - h(x, r)) / MM;
        const crevice =
          wrapped || s.look === 'pages' ? 0 : 0.35 * (1 - smoothstep(0, 0.25, r / (inner - 1)));
        surface[o + 2] = byte(1 - 0.45 * Math.min(1, pit) - crevice);
      }
  });
  return { mask, surface };
}

export async function writeSheet(
  sheet: Sheet,
  maskPath: string,
  surfacePath: string,
): Promise<void> {
  const raw = { width: SHEET, height: SHEET, channels: 3 as const };
  const write = (data: Uint8Array, path: string) =>
    sharp(data, { raw }).webp({ quality: 90, effort: 6, smartSubsample: true }).toFile(path);
  await write(sheet.mask, maskPath);
  await write(sheet.surface, surfacePath);
}
