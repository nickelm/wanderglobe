/**
 * How high the waves of the drawn sheet stand over its flat level at one place: the vertex stage of
 * `sheetMaterial.ts` in TypeScript, from the same mesh. A swimmer's figure rides on it and the
 * cameras keep over it. The world's water, and the bodies in it, stay flat at the tide's level.
 */
import { directionToCubeFace } from '../../../../core/coords';
import type { Vec3d } from '../../../../core/vec3d';
import { LOW_SEA } from '../seaLevel';
import {
  BREAKERS,
  rowFront,
  rowHeight,
  rowIn,
  rowPhase,
  rowShape,
  rowStrength,
  runUpMost,
  runUpShape,
  tongueStrength,
} from './breakers';
import { SHEET, SHEET_ATTRIBUTES } from './sheetMesh';
import type { SheetAttribute, SheetMesh } from './sheetMesh';
import { SURFACE_LOOK } from './sheetMaterial';
import { swellAt, swellShare, swellStrength } from './swell';

/** What moves the sheet, as its material's uniforms. */
export interface WaveMoment {
  clock: number;
  /** The tide as a share of half its range. */
  tide: number;
  /** The wind the waves' height follows (m/s). */
  wind: number;
  /** How strong the waves are drawn, 1 as painted. */
  waves: number;
}

const READ = ['water', 'flow', 'tide', 'waves'] as const satisfies readonly SheetAttribute[];
type Read = Record<(typeof READ)[number], number[]>;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** What the tide moves the sheet's flat level by at a vertex (m), `away` m from the eye. */
function tideLift(v: Readonly<Read>, tide: number, away: number): number {
  const [half, , , shore] = v.tide as [number, number, number, number];
  if (tide >= 0) return tide * half;
  const low = tide * half * (1 - smooth(LOW_SEA.range[0], LOW_SEA.range[1], away));
  const running = Math.max(low, Math.max(v.water[0]!, 0) * (SURFACE_LOOK.kept - 1));
  return running + (low - running) * Math.min(1, Math.max(0, shore));
}

/** The drawn water at a place. */
export interface WaterPlace {
  /** The surface's distance from the planet's center (m), the tide and the waves in it. */
  radius: number;
  /** The waves' part of it (m). */
  lift: number;
  /** The sea's share, white water and turbidity, 0 to 1. */
  sea: number;
  white: number;
  turbidity: number;
}

/** What the sheet's vertex stage lifts a vertex by for the waves (m), `away` m from the eye. */
export function waveLift(
  v: Readonly<Read>,
  cell: number,
  s: number,
  t: number,
  at: WaveMoment,
  away: number,
): number {
  const { clock, tide, wind } = at;
  const [half, shift] = v.tide as [number, number, number, number];
  const depth0 = v.water[0]!;
  const lifted = tideLift(v, tide, away);
  const ebb = Math.min(lifted, 0);
  const [offLow, offMean, offHigh, coast] = v.waves as [number, number, number, number];
  const off = offMean + ((tide < 0 ? offLow : offHigh) - offMean) * Math.abs(tide);
  const strong = v.flow[2]! * swellStrength(coast, wind) * swellShare(depth0 + ebb, off) * at.waves;
  const swell = strong > 1e-3 ? strong * swellAt(s, t, clock, away) : 0;
  const high = rowHeight(coast, wind) * at.waves;
  if (!(high > 0.005 && off < BREAKERS.far[0])) return swell;
  const run = Math.max(offHigh - offLow, 0) / Math.max(2 * half, 0.1);
  const climb = runUpMost(high, Math.max(run, 8));
  const ground = depth0 + lifted;
  const phase = rowPhase(off, s, t, clock);
  const row = Math.floor(phase);
  const first = rowPhase(0, s, t, clock);
  const last = Math.floor(first);
  const here = rowIn(high * rowStrength(row, s, t), ground, off).height;
  const front = rowFront(here, off, away);
  const lift =
    here *
      rowShape(phase - row, front) *
      (1 - smooth(BREAKERS.raised[0], BREAKERS.raised[1], away)) +
    climb *
      tongueStrength(last, s, t) *
      runUpShape(first - last) *
      (1 - smooth(BREAKERS.shallows[0], BREAKERS.shallows[1], off));
  const beach = climb + 0.05 + (1.5 * cell) / Math.max(shift, 1);
  return Math.max(swell + lift, Math.min(-ground, beach));
}

/** Reads a sheet between its vertices. */
export class SheetReader {
  /** The vertex of each cell, those half a cell round the tile's own square included; −1 for none. */
  private readonly vertices: Int32Array;

  constructor(
    private readonly sheet: Pick<SheetMesh, 'key' | 'attributes' | 'cell' | 'origin'>,
    private readonly n: number,
  ) {
    const W = n + 2;
    this.vertices = new Int32Array(W * W).fill(-1);
    const { place } = sheet.attributes;
    for (let v = 0; v < place.length / 4; v++) {
      const [x, y] = [place[4 * v + 2]! * n + 0.5, place[4 * v + 3]! * n + 0.5];
      const [i, j] = [Math.round(x), Math.round(y)];
      // The vertices halfway between cells are left out.
      if (Math.abs(x - i) > 0.1 || Math.abs(y - j) > 0.1) continue;
      if (i >= 0 && j >= 0 && i < W && j < W) this.vertices[j * W + i] = v;
    }
  }

  /**
   * The waves' lift (m) at direction `d`, `away` m from the eye; null where the sheet holds no
   * water, or `d` lies outside its tile.
   */
  liftAt(d: Readonly<Vec3d>, radius: number, at: WaveMoment, away: number): number | null {
    const { cell } = this.sheet;
    const found = this.read(d);
    return found && waveLift(found.values, cell, found.s * radius, found.t * radius, at, away);
  }

  /** The drawn water at direction `d`; null where `liftAt` is. */
  placeAt(d: Readonly<Vec3d>, radius: number, at: WaveMoment, away: number): WaterPlace | null {
    const found = this.read(d);
    if (!found) return null;
    const { values, near } = found;
    const { origin, attributes } = this.sheet;
    const { position } = attributes;
    let flat = 0;
    for (const [q, w] of near)
      flat +=
        w *
        Math.hypot(
          origin.x + position[3 * q]!,
          origin.y + position[3 * q + 1]!,
          origin.z + position[3 * q + 2]!,
        );
    const { cell } = this.sheet;
    const lift = waveLift(values, cell, found.s * radius, found.t * radius, at, away);
    return {
      radius: flat + tideLift(values, at.tide, away) + lift,
      lift,
      sea: values.flow[2]!,
      white: values.water[2]!,
      turbidity: values.water[3]!,
    };
  }

  /** The attributes at `d`, the vertices they come from, and the place along the face's axes (rad). */
  private read(
    d: Readonly<Vec3d>,
  ): { values: Read; near: [number, number][]; s: number; t: number } | null {
    const { sheet, n } = this;
    const { key, attributes } = sheet;
    const { face, u, v } = directionToCubeFace(d);
    if (face !== key.face) return null;
    const x = (u * 2 ** key.level - key.x) * n;
    const y = (v * 2 ** key.level - key.y) * n;
    if (x < 0 || y < 0 || x > n || y > n) return null;
    const read = this.around(x + 0.5, y + 0.5, 1) ?? this.around(x + 0.5, y + 0.5, SHEET.open);
    if (!read) return null;
    const values = Object.fromEntries(
      READ.map((name) => {
        const size = SHEET_ATTRIBUTES[name];
        const from = attributes[name];
        return [
          name,
          Array.from({ length: size }, (_, c) =>
            read.reduce((sum, [q, w]) => sum + w * from[size * q + c]!, 0),
          ),
        ];
      }),
    ) as Read;
    return { values, near: read, s: (u * Math.PI) / 2, t: (v * Math.PI) / 2 };
  }

  /** The four vertices round a place in cells, `step` cells apart, with their shares. */
  private around(x: number, y: number, step: number): [number, number][] | null {
    const W = this.n + 2;
    // The cells' own begin at 1, and the wide squares with them.
    const low = (a: number) =>
      step === 1 ? Math.min(W - 2, Math.floor(a)) : Math.floor((a - 1) / step) * step + 1;
    const [i, j] = [low(x), low(y)];
    if (i < 0 || j < 0 || i + step >= W || j + step >= W) return null;
    const [f, g] = [(x - i) / step, (y - j) / step];
    const out: [number, number][] = [];
    for (const [a, b, w] of [
      [i, j, (1 - f) * (1 - g)],
      [i + step, j, f * (1 - g)],
      [i, j + step, (1 - f) * g],
      [i + step, j + step, f * g],
    ] as const) {
      const v = this.vertices[b * W + a]!;
      if (v < 0) return null;
      out.push([v, w]);
    }
    return out;
  }
}
