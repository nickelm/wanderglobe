/** The firbolg's skin and brows (WP-2.243): ruddy cheeks, nose and ears, freckles, no hard line. */
import { FACE_LANDMARKS } from '../../../src/game/character/face';
import type { BodyFrame } from '../../../src/game/character/peoples';
import type { Painter } from '../troll/bake';
import { cloud, noise } from '../troll/noise';
import { clamp01, mix, smooth } from '../troll/sdf';
import type { Field } from '../troll/sdf';
import { firbolgMarks, mouthLine } from './head';

const SKIN_TONE = 0.5;
/** The common neck where the throat goes into it, as its image has it: tone and warmth. */
const NECK = {
  masculine: { front: [0.486, 0.56], back: [0.519, 0.015] },
  feminine: { front: [0.481, 0.365], back: [0.492, 0.115] },
} as const;

/** `over` is the height over the line under the chin, where the common neck ends (m). */
export function skinPaint(frame: BodyFrame, over: Field): Painter {
  const m = firbolgMarks(frame);
  const [, sy, sz] = FACE_LANDMARKS[frame].skull;
  const off = (p: readonly number[], q: readonly number[]) =>
    Math.hypot(Math.abs(p[0]) - q[0], p[1] - q[1], p[2] - q[2]);
  const mouth = mouthLine(frame);
  const [lashes, red] = frame === 'feminine' ? [0.32, 0.75] : [0, 0.45];
  return (p, n, share) => {
    const [x, y, z] = p;
    const lip = smooth(0.35, 0.75, share('lip'));
    const eye = off(p, m.eye);
    let tone = SKIN_TONE + 0.05 * (cloud(x * 40, y * 40, z * 40, 7, 2) - 0.5) + 0.035 * n[1];
    // A shade in the fold round the eye, and one line of lashes.
    tone -= 0.09 * smooth(m.eyeRadius * 1.6, m.eyeRadius * 1.05, eye);
    const upper = smooth(m.eye[1], m.eye[1] + 0.006, y);
    tone -= 0.1 * smooth(0.6, 0.9, share('lid')) * upper;
    tone -= lashes * upper * smooth(1.2, 1.1, eye / m.eyeRadius) * smooth(0.5, 0.8, share('lid'));
    // The line between the lips.
    tone -= 0.22 * smooth(0.0032, 0.0012, mouth(x, y, z));
    // What the blood shows through.
    const cheek = smooth(
      0.036,
      0.008,
      off(p, [m.cheek[0] - 0.008, m.cheek[1], m.cheek[2] + 0.018]),
    );
    const tip = smooth(0.034, 0.012, off(p, m.noseTip)) * smooth(0.2, 0.7, share('nose'));
    const ear = smooth(0.4, 0.9, share('ear'));
    let warm = 0.42 * cheek + 0.42 * tip + 0.3 * ear + red * lip;
    warm *= 0.85 + 0.3 * noise(x * 90, y * 90, z * 90, 3);
    // Freckles over the nose and the cheeks.
    const band =
      smooth(0.034, 0.012, Math.abs(y - m.cheek[1] - 0.008)) *
      smooth(0.05, 0.075, z - sz) *
      (1 - lip) *
      smooth(1.15, 1.5, eye / m.eyeRadius);
    const spot = smooth(0.7, 0.78, noise(x * 330, y * 330, z * 330, 17)) * band;
    tone -= 0.1 * spot;
    warm += 0.18 * spot;
    warm *= smooth(sy - 0.2, sy - 0.15, y);
    // Down to the neck it takes on the neck's own colors, and none of the head's shade.
    const near = smooth(0.026, 0.006, over(x, y, z)) * smooth(0.06, 0.04, Math.abs(x));
    const { front, back } = NECK[frame];
    const ahead = smooth(-0.03, 0.03, z - sz - (frame === 'masculine' ? 0.01 : 0.045));
    tone = mix(tone, mix(back[0], front[0], ahead), near);
    warm = clamp01(mix(warm, mix(back[1], front[1], ahead), near));
    return { tone, g: warm, b: warm, height: 0, light: near };
  };
}

export const browPaint: Painter = (p) => {
  const hair = cloud(p[0] * 60, p[1] * 420, p[2] * 60, 5, 2) - 0.5;
  return { tone: 0.5 + 0.35 * hair, g: 0, b: 0, height: 0.0012 * hair };
};
