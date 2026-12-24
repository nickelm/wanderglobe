/**
 * The valley a reach runs in: how deep the river has cut below the global ground, how wide its
 * floor is, how steep its walls stand and whether ice shaped it. From the slope, the relief round
 * it, the rock and the climate. The tile kernel carves the form (`valleyWgsl.ts`).
 */
import * as exact from '../../core/exact';
import { isLayered, Rock, rockOf } from '../lithology';
import { smoothstep } from './hydraulics';

export interface ValleyInput {
  qbf: number;
  width: number;
  slope: number;
  /** Height range within two cells (m). */
  relief: number;
  /** Lithology byte. */
  lith: number;
  ice: number;
  arid: number;
  meander: number;
  braid: number;
}

export interface Valley {
  /** The floodplain's depth below the global ground (m). */
  incision: number;
  /** Half-width of the floor past the bank (m). */
  floor: number;
  /** Slope of the walls (m/m). */
  wall: number;
  trough: number;
  canyon: number;
  levee: number;
  terrace: number;
}

/** The slope (m/m) a river's side walls stand at in each rock, on steep ground. */
const WALL: Record<number, number> = {
  [Rock.None]: 0.5,
  [Rock.Granite]: 0.95,
  [Rock.Schist]: 0.7,
  [Rock.Sandstone]: 1.1,
  [Rock.Shale]: 0.4,
  [Rock.Limestone]: 1.25,
  [Rock.Basalt]: 1.2,
  [Rock.Ash]: 0.6,
  [Rock.Loess]: 0.55,
  [Rock.Till]: 0.42,
};

/** How well each rock holds a cliff, 0 to 1: a canyon needs it. */
const CLIFF: Record<number, number> = {
  [Rock.Sandstone]: 1,
  [Rock.Limestone]: 1,
  [Rock.Basalt]: 0.9,
  [Rock.Ash]: 0.6,
  [Rock.Granite]: 0.35,
  [Rock.Schist]: 0.2,
};

export const VALLEY_TUNING = {
  /** Slope and relief over which a lowland turns into an upland. */
  uplandSlope: [0.003, 0.016] as [number, number],
  uplandRelief: [25, 160] as [number, number],
  /** A V-shaped valley's cut below the global ground: base + perFlood · Qbf^0.3 (m). */
  gorge: [3, 7] as [number, number],
  /** A canyon's cut in strong layered rock in dry country (m), by Qbf^0.25. */
  canyon: 26,
  canyonMax: 170,
  /** Lowland rivers lie this deep below the global ground (m). */
  lowland: 0.6,
};

export function valleyOf(i: ValleyInput, out: Valley): Valley {
  const t = VALLEY_TUNING;
  const rock = rockOf(i.lith);
  const upland =
    smoothstep(t.uplandSlope[0], t.uplandSlope[1], i.slope) *
    smoothstep(t.uplandRelief[0], t.uplandRelief[1], i.relief);
  const cliff = (CLIFF[rock] ?? 0) * (isLayered(i.lith) || rock === Rock.Basalt ? 1 : 0.35);
  const dry = 0.35 + 0.65 * smoothstep(0.2, 0.7, i.arid);
  const canyon =
    cliff *
    dry *
    smoothstep(0.0008, 0.006, i.slope) *
    smoothstep(30, 140, i.relief) *
    (1 - smoothstep(0.55, 0.8, i.ice));
  const trough = smoothstep(0.55, 0.85, i.ice) * smoothstep(0.25, 0.8, upland + 0.3 * canyon);
  const gorge = t.gorge[0] + t.gorge[1] * exact.pow(i.qbf, 0.3);
  const deep = Math.min(t.canyonMax, t.canyon * exact.pow(i.qbf, 0.25));
  const steepWall = WALL[rock] ?? 0.5;
  out.canyon = canyon > 0.35 ? smoothstep(0.35, 0.6, canyon) : 0;
  out.trough = trough;
  out.incision =
    t.lowland +
    upland * gorge * (1 - trough) +
    out.canyon * Math.min(deep, 0.6 * i.relief) +
    trough * 4;
  const lowFloor = (2 + 2.5 * i.meander + 1.2 * i.braid) * i.width + 12;
  const vFloor = 0.25 * i.width + 2;
  const uFloor = 60 + 9 * Math.sqrt(i.qbf) + i.width;
  const narrow = Math.max(upland, out.canyon);
  out.floor = (lowFloor + (vFloor - lowFloor) * narrow) * (1 - trough) + uFloor * trough;
  out.wall =
    (0.07 + (steepWall - 0.07) * narrow) * (1 - trough) + Math.min(1.3, steepWall * 1.15) * trough;
  out.levee =
    smoothstep(250, 900, i.qbf) *
    (1 - smoothstep(0.0006, 0.002, i.slope)) *
    (1 - i.braid) *
    0.22 *
    exact.pow(i.qbf, 0.2);
  out.terrace =
    smoothstep(40, 250, i.qbf) * (1 - narrow) * (1 - trough) * smoothstep(6, 40, i.relief);
  return out;
}
