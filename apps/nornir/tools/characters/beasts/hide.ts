/** What a beast's skin looks like between the tufts (P-056): fur laid the way it grows, bare where it is. */
import type { Painter, Spot } from '../troll/bake';
import { noise } from '../troll/noise';
import { clamp01, mix, smooth } from '../troll/sdf';
import type { V3 } from '../vec';
import type { BeastBody } from './body';
import { unit } from '../troll/strand';
import { comb } from './coat';
import type { Ground } from './coat';

/** What a shape's own head adds: how the fur lies there and what is bare or pale. */
export type HeadPaint = (p: V3, n: V3, share: (name: string) => number, fur: Spot) => Spot;

export function hide(
  b: BeastBody,
  head: { at: V3; lie: (p: V3) => V3; paint: HeadPaint; markings?: HeadPaint },
  ground: Ground,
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
    let height = deep * 0.004 * lock + 0.0016 * hair;
    // Where the coat is long its tufts are painted as they lie over it; paws and face are short.
    const face = crown * smooth(head.at[2] - 0.02, head.at[2] + 0.08, z);
    const long = 1 - clamp01(Math.max(paw, face));
    const tuft = long > 0 ? ground.at(p, n, flow, mix(1, 0.6, crown)) : null;
    if (tuft) {
      tone = mix(tone, tuft.tone - 0.03 + 0.16 * (hair - 0.5), long);
      height = mix(height, 0.09 * tuft.height + 0.0012 * hair, long);
    } else tone -= 0.05 * long;
    // ---- Its shades: dark in the limbs, light on the belly and where the sun bleaches the back ----
    const legs = share('leg') * smooth(b.hip[1] - 0.05, b.hip[1] - 0.5, y);
    const arms = out * smooth(b.shoulder[0], b.wrist[0], lx);
    tone -= Math.max(0.07 * Math.max(legs, arms), 0.1 * paw);
    const belly = smooth(0.2, 0.85, n[2]) * smooth(0.36, 0.12, lx) * share('trunk');
    const sun = smooth(0, 0.8, n[1]) * smooth(b.hip[1], b.neck[1], y);
    tone += 0.06 * belly + 0.05 * sun;
    // Of the pale fur nothing: the tufts have none, and on a black coat it would be spots.
    let g = 0;
    let bare = 0;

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

    const plain: Spot = { tone, g, b: bare, height };
    const fur = head.markings ? head.markings(p, n, share, plain) : plain;
    return crown > 0 ? head.paint(p, n, share, fur) : fur;
  };
}
