/** What a beast's skin looks like between the tufts (P-056): fur laid the way it grows, bare where it is. */
import type { Painter, Spot } from '../troll/bake';
import { noise } from '../troll/noise';
import { clamp01, mix, smooth } from '../troll/sdf';
import type { V3 } from '../vec';
import type { BeastBody } from './body';
import { unit } from '../troll/strand';
import { comb } from './coat';

/** What a shape's own head adds: how the fur lies there and what is bare or pale. */
export type HeadPaint = (p: V3, n: V3, share: (name: string) => number, fur: Spot) => Spot;

export function hide(
  b: BeastBody,
  head: { at: V3; lie: (p: V3) => V3; paint: HeadPaint },
): Painter {
  const reach = b.shoulder[0];
  return (p, n, share) => {
    const [x, y, z] = p;
    const lx = Math.abs(x);
    // ---- The way the fur lies: down the trunk and the legs, out along the arms, back on the head ----
    const limb = share('arm') + share('paw') + share('finger');
    const out = clamp01(smooth(reach * 0.9, reach * 1.25, lx) * (limb + share('shoulder')));
    // A muzzle reaches farther out than the back of the head.
    const fore = z - head.at[2];
    const crown =
      1 - smooth(0.24, 0.38, Math.hypot(x, y - head.at[1], fore > 0 ? fore * 0.55 : fore));
    const way: V3 = [mix(0.15 * x, Math.sign(x), out), mix(-1, 0, out), mix(-0.1, -0.25, out)];
    const back = head.lie(p);
    const lie = way.map((v, k) => mix(v, back[k], crown));
    const up = lie[0] * n[0] + lie[1] * n[1] + lie[2] * n[2];
    const flow = unit(lie.map((v, k) => v - up * n[k]) as unknown as V3);
    const paw = clamp01(share('paw') + share('finger') + share('toe') + share('foot'));
    const { hair, lock } = comb(p, flow, 21, mix(1, 1.5, Math.max(paw, crown)));
    const deep = mix(1, 0.55, Math.max(paw, crown));
    let tone = 0.43 + 0.24 * (hair - 0.5) + deep * 0.2 * (lock - 0.5);
    // ---- Its shades: dark in the limbs, light on the belly and where the sun bleaches the back ----
    const legs = share('leg') * smooth(b.hip[1] - 0.05, b.hip[1] - 0.5, y);
    const arms = out * smooth(b.shoulder[0], b.wrist[0], lx);
    tone -= 0.12 * Math.max(legs, arms, paw);
    const belly = smooth(0.2, 0.85, n[2]) * smooth(0.36, 0.12, lx) * share('trunk');
    const sun = smooth(0, 0.8, n[1]) * smooth(b.hip[1], b.neck[1], y);
    tone += 0.06 * belly + 0.05 * sun;
    // Of the pale fur only a breath: on a black coat more would be spots.
    let g = 0.1 * belly + 0.07 * sun + 0.03 * lock * (1 - paw);
    let bare = 0;
    let height = deep * 0.004 * lock + 0.0016 * hair;

    // ---- Pads: a palm's looks down in the stand, and a sole ----
    const down = smooth(0.62, 0.9, -n[1]);
    const palm = down * clamp01(share('paw') + share('finger'));
    const sole = down * clamp01(share('foot') + share('toe')) * smooth(0.05, 0.02, y);
    const pad = Math.max(palm, sole);
    const grain = noise(x * 90, y * 90, z * 90, 51);
    bare = Math.max(bare, pad);
    tone = mix(tone, 0.5 + 0.12 * (grain - 0.5), pad);
    g = mix(g, 1, pad);
    height = mix(height, 0.0008 * grain, pad);

    const fur: Spot = { tone, g, b: bare, height };
    return crown > 0 ? head.paint(p, n, share, fur) : fur;
  };
}
