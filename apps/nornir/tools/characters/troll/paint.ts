/** What the troll's hide looks like (P-051): bark, moss where light falls, warm where blood is. */
import type { Stand } from './stand';
import type { Painter } from './bake';
import { trollMarks } from './body';
import { cloud, noise } from './noise';
import { clamp01, mix, smooth } from './sdf';

/** A line of cracks: 0 between, 1 in the crack. */
const crack = (v: number, width: number) => 1 - smooth(0, width, Math.abs(v - 0.5));

export function hide(s: Stand): Painter {
  const m = trollMarks(s);
  const [, hy, hz] = m.head;
  const H = m.size;
  const reach = s.joint('upperarm_l')[0];
  return (p, n, share) => {
    const [x, y, z] = p;
    const face = clamp01(
      share('head') + share('cheek') + share('brow') + share('lid') + share('lip'),
    );
    const nose = share('nose');
    const ear = share('ear');
    const hand = share('hand');
    const digit = share('finger') + share('toe');
    const nail = smooth(0.4, 0.8, share('nail'));
    const lip = share('lip');

    // ---- The grain: down the trunk and the legs, along the arms ----
    const out =
      smooth(reach * 0.75, reach * 1.15, Math.abs(x)) * (1 - share('trunk') - share('neck'));
    const wobble = 0.05 * (noise(x * 5, y * 5, z * 5, 11) - 0.5);
    const grain = (step: number, seed: number) => {
      const [f, g] = [step, 0.2 * step];
      const w = wobble;
      const down = out < 1 ? cloud(x * f + w * f, y * g, z * f + w * f, seed, 2) : 0;
      const side = out > 0 ? cloud(x * g, y * f + w * f, z * f + w * f, seed, 2) : 0;
      return mix(down, side, out);
    };
    const broad = grain(7, 21);
    const fine = grain(17, 31);
    // Bark on the back and the limbs; the belly and the face have worn smooth.
    const belly = smooth(0.1, 0.75, n[2]) * smooth(0.55, 0.2, Math.abs(x)) * share('trunk');
    const bark = clamp01(
      1 - 0.75 * belly - 0.8 * face - 0.85 * nose - 0.75 * ear - 0.35 * hand - 0.55 * digit,
    );
    const deep = Math.max(crack(broad, 0.075), 0.5 * crack(fine, 0.1));
    // Skin's own small creases, across.
    const crease = crack(cloud(x * 8, y * 34, z * 8, 41, 1), 0.09);
    const spots = smooth(0.62, 0.75, noise(x * 26, y * 26, z * 26, 51));

    let tone = 0.5 + 0.16 * (cloud(x * 3, y * 3, z * 3, 61, 3) - 0.5) + 0.05 * n[1];
    tone +=
      bark * (0.16 * (fine - 0.5) - 0.2 * deep) - (1 - bark) * (0.045 * crease + 0.05 * spots);
    tone += 0.07 * belly + 0.05 * nose + 0.03 * face;
    let height = bark * (0.004 * (fine - 0.5) - 0.008 * deep) - (1 - bark) * 0.0012 * crease;

    // ---- The face ----
    const lx = Math.abs(x);
    const eye = Math.hypot((lx - m.eye[0]) / 1.25, y - m.eye[1], (z - m.eye[2]) * 0.6);
    tone -= 0.13 * smooth(0.085, 0.045, eye) * (1 - nose);
    // Laughter lines out from the eyes, and long ones over the brow.
    const angle = Math.atan2(y - m.eye[1] + 0.02, lx - m.eye[0]);
    const lines =
      smooth(0.07, 0.09, eye) * smooth(0.16, 0.1, eye) * smooth(0.9, 0.5, Math.abs(angle));
    const ray = crack((((angle * 2.4 + 40) % 1) + 1) % 1, 0.13) * lines * face;
    const brow =
      smooth(hy + 0.12 * H, hy + 0.15 * H, y) *
      smooth(hy + 0.24 * H, hy + 0.2 * H, y) *
      smooth(hz, hz + 0.1, z) *
      face;
    const wave = crack((((y * 19 + 1.2 * noise(x * 6, 0, 0, 71)) % 1) + 1) % 1, 0.13) * brow;
    tone -= 0.12 * ray + 0.09 * wave;
    height -= 0.004 * (ray + wave);

    // ---- Warmth: nose, ears, cheeks, lip and knuckles ----
    const tip = smooth(0.26, 0.05, Math.hypot(x, y - m.noseTip[1], z - m.noseTip[2]));
    const cheek = smooth(
      0.12,
      0.03,
      Math.hypot(lx - 0.145 * H, y - hy + 0.075 * H, z - hz - 0.2 * H),
    );
    let warm = clamp01(
      nose * (0.25 + 0.6 * tip) +
        0.45 * cheek * face +
        0.4 * ear * smooth(0.1, 0.7, n[2]) +
        0.75 * lip +
        0.3 * digit,
    );
    warm *= 1 - 0.35 * noise(x * 20, y * 20, z * 20, 81);

    // ---- Moss, where the sky looks down on it ----
    const back = smooth(0.25, -0.25, z) + 0.35 * smooth(reach * 0.6, reach, lx);
    const damp = cloud(x * 4.2, y * 4.2, z * 4.2, 91, 3) - 0.5;
    const sky =
      0.7 * n[1] +
      0.32 * clamp01(back) +
      2.1 * damp -
      0.3 * smooth(reach, reach * 3, Math.abs(x)) -
      0.5 * smooth(1.6, 0.7, y);
    let moss = smooth(0.42, 0.56, sky) * (1 - face) * (1 - nose) * (1 - ear) * (1 - digit);
    moss = clamp01(moss + 0.75 * smooth(0.47, 0.6, sky + 0.1) * crack(broad, 0.09) * bark);
    const tuft = cloud(x * 45, y * 45, z * 45, 101, 2);
    tone = mix(tone, 0.4 + 0.42 * (tuft - 0.28) + 0.07 * n[1], moss);
    height = mix(height, 0.006 + 0.008 * tuft, moss);
    warm *= 1 - moss;

    tone = mix(tone, 0.64 + 0.1 * (fine - 0.5), nail);
    warm *= 1 - nail;
    height *= 1 - nail;
    const g = Math.max(moss * (1 - nail), warm);
    return { tone, g, b: warm, height };
  };
}
