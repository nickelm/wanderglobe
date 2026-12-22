/** The lines of the two bodies, read off their fitted meshes and the outfits' ends (P-051). */
import type { Rig } from '../../src/game/animation';
import type { BodyFrame } from '../../src/game/character/peoples';
import type { HeadShape, RegionLines } from './regions';
import { WRIST_LINE } from './skinParts';

/** The lines that hang on the garments: heights in the bind pose (m). */
const MEASURED: Record<
  BodyFrame,
  Pick<RegionLines, 'neck' | 'chin' | 'waist' | 'hip' | 'knee' | 'ankle'>
> = {
  masculine: {
    neck: { point: [0, 1.47, 0], up: [0, 0.84, 0.54] },
    chin: { point: [0, 1.6, 0], up: [0, 0.95, 0.31] },
    waist: 1.058,
    hip: 0.83,
    knee: 0.44,
    ankle: 0.12,
  },
  feminine: {
    neck: { point: [0, 1.443, -0.02], up: [0, 0.9, 0.44] },
    chin: { point: [0, 1.54, -0.03], up: [0, 0.95, 0.31] },
    waist: 1.08,
    hip: 0.85,
    knee: 0.45,
    ankle: 0.12,
  },
};

export function regionLines(rig: Rig, frame: BodyFrame): RegionLines {
  const at = (bone: string, k: number) => rig.restModelT[rig.index(bone) * 3 + k];
  const arm = at('upperarm_l', 0);
  const elbow = at('lowerarm_l', 0);
  return {
    ...MEASURED[frame],
    shoulder: arm - 0.03,
    armpit: at('upperarm_l', 1) - 0.07,
    upperArm: arm + 0.04,
    elbow,
    wrist: elbow + WRIST_LINE * (at('hand_l', 0) - elbow),
  };
}

export const HEAD_SHAPE: Record<BodyFrame, HeadShape> = {
  masculine: {
    ear: { out: 0.0735, low: 0.035, high: 0.135, back: -0.032, front: 0.022 },
    hairline: [
      [0.2, 0.085],
      [0.15, 0.055],
      [0.09, 0.03],
      [0.06, 0.0],
      [-0.02, -0.03],
    ],
    nape: 0.045,
  },
  feminine: {
    ear: { out: 0.075, low: 0.04, high: 0.14, back: -0.055, front: 0.006 },
    hairline: [
      [0.18, 0.08],
      [0.15, 0.06],
      [0.09, 0.035],
      [0.06, -0.02],
      [-0.02, -0.05],
    ],
    nape: 0.045,
  },
};
