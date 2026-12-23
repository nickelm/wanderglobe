/**
 * How a cloak swings (P-051). No cloth is simulated: below the waist a cloak hangs on six entries
 * of the figure's palette, three across and two down, each a pendulum on a spring. The way the
 * body moves drags them behind it, and the calves and heels push them out, so that a stride goes
 * into the cloak and not through it. The files know nothing of it: the merge gives the cloak's
 * lower half to the entries (`swingShare`). Lying down it goes with the hips as any cloth does.
 */
import type { CharacterAnimator } from '../../game/animation';

/** The entries of a cloak: from the wearer's left to its right, the upper row first. */
export const SWING_ENTRIES = 6;

/** Heights of the bind pose (m): the cloak goes over to the upper row, and from it to the lower. */
const WAIST = [1.2, 1.02] as const;
const KNEE = [0.8, 0.6] as const;
/** The outer columns are this far from the middle (m). */
const SIDE = 0.2;

/** The hinges in the bind pose, and the cloak's own slope there (m, rad). */
const HINGE = [
  { y: 1.1, z: -0.23 },
  { y: 0.7, z: -0.31 },
] as const;
const SLOPE = 0.19;

export const CLOAK_TUNING = {
  /** The pendulums: how fast they swing (rad/s) and how soon they rest (1 without a swing). */
  rate: [8, 6.5],
  rest: [0.45, 0.35],
  /** How far moving air lifts them (rad per m/s), and the most it does. */
  drag: 0.085,
  dragged: 0.5,
  /** The same to the side. */
  aside: 0.05,
  /** What is pushed out by: knees and calves, and heels (m on a body of the clips' size). */
  calf: 0.085,
  heel: 0.1,
  /** And this much more with a robe under it, whose hem the legs carry (m). */
  robe: 0.1,
  /** The furthest a row goes back and forth (rad). */
  most: 1.2,
  least: -0.12,
  /** The hips' lean between which a cloak hangs by itself or goes with them (cosine). */
  upright: [0.45, 0.8],
} as const;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The share of each entry in a vertex of the bind pose, into `out`; returns their sum. */
export function swingShare(x: number, y: number, out: number[]): number {
  const all = smooth(WAIST[0], WAIST[1], y);
  const low = smooth(KNEE[0], KNEE[1], y);
  const c = Math.min(1, Math.max(-1, x / SIDE));
  for (let row = 0; row < 2; row++) {
    const s = all * (row === 0 ? 1 - low : low);
    out[row * 3] = s * Math.max(0, c);
    out[row * 3 + 1] = s * (1 - Math.abs(c));
    out[row * 3 + 2] = s * Math.max(0, -c);
  }
  return all;
}

/** One figure's cloak. `update` allocates nothing. */
export class CloakSwing {
  private readonly angle = new Float64Array(SWING_ENTRIES);
  private readonly speed = new Float64Array(SWING_ENTRIES);
  private side = 0;
  private sideSpeed = 0;
  /** For each row, how far the left and the right leg push it (rad). */
  private readonly push = new Float64Array(4);
  private fresh = true;
  /** What lies between the legs and the cloak (m). */
  private room = 0;

  /** Forgets its swing: the figure put on something else, with or without a robe. */
  settle(robed: boolean): void {
    this.room = robed ? CLOAK_TUNING.robe : 0;
    this.fresh = true;
  }

  /**
   * `dt` s after the last pose, at a velocity in the body's own axes (m/s): writes the entries
   * from `first` on into the palette that has the bones already.
   */
  update(
    body: Pick<CharacterAnimator, 'rig' | 'matrices'>,
    dt: number,
    forward: number,
    right: number,
    palette: Float32Array,
    first: number,
  ): void {
    const T = CLOAK_TUNING;
    const { rig, matrices: m } = body;
    const p = rig.role.pelvis * 16;
    // The hips' own turn from the bind pose, without the body's shape.
    for (let c = 0; c < 3; c++) {
      const x = palette[p + c * 4];
      const y = palette[p + c * 4 + 1];
      const z = palette[p + c * 4 + 2];
      const l = Math.sqrt(x * x + y * y + z * z) || 1;
      size[c] = l;
      hips[c * 3] = x / l;
      hips[c * 3 + 1] = y / l;
      hips[c * 3 + 2] = z / l;
    }
    const alone = smooth(T.upright[0], T.upright[1], hips[4]);
    // The way the hips face, on the level.
    const flat = Math.sqrt(hips[6] * hips[6] + hips[8] * hips[8]) || 1;
    const sin = hips[6] / flat;
    const cos = hips[8] / flat;

    // ---- What pushes, seen from each row's hinge ----
    const { push } = this;
    push.fill(-9);
    const { calfL, calfR, footL, footR, ballL, ballR } = rig.role;
    for (let leg = 0; leg < 2; leg++) {
      const knee = (leg === 0 ? calfL : calfR) * 16 + 12;
      const heel = (leg === 0 ? footL : footR) * 16 + 12;
      const toe = (leg === 0 ? ballL : ballR) * 16 + 12;
      for (let row = 0; row < 2; row++) {
        const h = HINGE[row];
        // From the hips' matrix: near enough, whatever way the upper row swings.
        hinge(palette, p, h.y, h.z);
        const angle = this.angle[row === 0 ? 0 : leg * 2];
        if (row === 1) {
          const drop = (HINGE[0].y - h.y) * size[1];
          at[1] = above[1] - Math.cos(angle + SLOPE) * drop;
          const back = Math.sin(angle + SLOPE) * drop;
          at[0] = above[0] - sin * back;
          at[2] = above[2] - cos * back;
        } else above.set(at);
        const reach = (HINGE[row].y - (row === 0 ? HINGE[1].y : 0.3)) * size[1];
        for (let q = 0; q < 4; q++) {
          const a = q < 2 ? knee : heel;
          const b = q === 3 ? toe : heel;
          const y = 0.5 * (m[a + 1] + m[b + 1]);
          const drop = at[1] - y;
          if (drop < 0.06 * size[1]) continue;
          const back =
            (at[0] - 0.5 * (m[a] + m[b])) * sin +
            (at[2] - 0.5 * (m[a + 2] + m[b + 2])) * cos +
            ((q < 2 ? T.calf : T.heel) + this.room) * size[1];
          const need = (Math.atan2(back, drop) - SLOPE) * Math.min(1, (1.15 * reach) / drop);
          if (need > push[row * 2 + leg]) push[row * 2 + leg] = need;
        }
      }
    }

    // ---- The pendulums ----
    const drag = Math.min(T.dragged, Math.max(-T.dragged, forward * T.drag));
    const aside = Math.min(T.dragged, Math.max(-T.dragged, right * T.aside));
    const steps = this.fresh ? 1 : Math.min(4, Math.max(1, Math.ceil(dt * 40)));
    const h = Math.min(0.1, dt) / steps;
    for (let row = 0; row < 2; row++) {
      const l = push[row * 2];
      const r = push[row * 2 + 1];
      const w = T.rate[row];
      const z = T.rest[row];
      for (let c = 0; c < 3; c++) {
        const i = row * 3 + c;
        const between = 0.7 * Math.max(l, r) + 0.3 * Math.min(l, r);
        const floor = Math.max(T.least, Math.min(T.most, c === 0 ? l : c === 2 ? r : between));
        if (this.fresh) {
          this.angle[i] = Math.max(drag, floor);
          this.speed[i] = 0;
          continue;
        }
        for (let s = 0; s < steps; s++) {
          this.speed[i] += h * (w * w * (drag - this.angle[i]) - 2 * z * w * this.speed[i]);
          this.angle[i] += h * this.speed[i];
        }
        if (this.angle[i] < floor) {
          // A leg takes it along, and lets it go with some of its speed.
          const pace = dt > 0 ? (floor - this.angle[i]) / dt : 0;
          this.speed[i] = Math.max(this.speed[i], Math.min(4, 0.35 * pace));
          this.angle[i] = floor;
        }
        if (this.angle[i] > T.most) this.angle[i] = T.most;
      }
    }
    if (this.fresh) this.side = aside;
    else
      for (let s = 0; s < steps; s++) {
        this.sideSpeed += h * (49 * (aside - this.side) - 6 * this.sideSpeed);
        this.side += h * this.sideSpeed;
      }
    this.fresh = false;

    // ---- The entries ----
    for (let c = 0; c < 3; c++) {
      const x = (1 - c) * SIDE;
      point(palette, p, x, HINGE[0].y, HINGE[0].z);
      this.write(palette, first + c, this.angle[c], alone, sin, cos, x, 0);
      point(palette, (first + c) * 16, x, HINGE[1].y, HINGE[1].z);
      this.write(palette, first + 3 + c, this.angle[3 + c], alone, sin, cos, x, 1);
    }
  }

  /** The matrix that hangs a row from `at`, its hinge as it stands now. */
  private write(
    palette: Float32Array,
    entry: number,
    angle: number,
    alone: number,
    sin: number,
    cos: number,
    x: number,
    row: 0 | 1,
  ): void {
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const cb = Math.cos(this.side);
    const sb = Math.sin(this.side);
    // Turned with the hips, then back by the angle, then aside: columns of yaw · pitch · roll.
    own[0] = cos * cb + sin * sa * sb;
    own[1] = ca * sb;
    own[2] = -sin * cb + cos * sa * sb;
    own[3] = -cos * sb + sin * sa * cb;
    own[4] = ca * cb;
    own[5] = sin * sb + cos * sa * cb;
    own[6] = sin * ca;
    own[7] = -sa;
    own[8] = cos * ca;
    const o = entry * 16;
    for (let c = 0; c < 3; c++) {
      let l = 0;
      for (let r = 0; r < 3; r++) {
        const v = hips[c * 3 + r] + alone * (own[c * 3 + r] - hips[c * 3 + r]);
        palette[o + c * 4 + r] = v;
        l += v * v;
      }
      l = size[c] / (Math.sqrt(l) || 1);
      for (let r = 0; r < 3; r++) palette[o + c * 4 + r] *= l;
      palette[o + c * 4 + 3] = 0;
    }
    const h = HINGE[row];
    for (let r = 0; r < 3; r++)
      palette[o + 12 + r] =
        at[r] - palette[o + r] * x - palette[o + 4 + r] * h.y - palette[o + 8 + r] * h.z;
    palette[o + 15] = 1;
  }
}

/** Where an entry has a point of the bind pose, into `at`. */
function point(m: Float32Array, o: number, x: number, y: number, z: number): void {
  for (let r = 0; r < 3; r++)
    at[r] = m[o + r] * x + m[o + 4 + r] * y + m[o + 8 + r] * z + m[o + 12 + r];
}
const hinge = (m: Float32Array, o: number, y: number, z: number): void => point(m, o, 0, y, z);

const hips = new Float64Array(9);
const own = new Float64Array(9);
const size = new Float64Array(3);
const at = new Float64Array(3);
const above = new Float64Array(3);
