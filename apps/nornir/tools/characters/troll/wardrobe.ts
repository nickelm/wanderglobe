/**
 * What the troll may wear beside its kilt and its vest (P-051): made for its own shape, in
 * its own taste. Sackcloth, hide and rope, and iron that had other owners. The meshes are laid
 * on the forms of its body (`wear.ts`).
 */
import type { Part } from '../../../src/game/items';
import type { MeshData } from '../skinMesh';
import type { V3 } from '../vec';
import { trollMarks } from './body';
import { noise } from './noise';
import { limb, mix, smooth } from './sdf';
import type { Stand } from './stand';
import { limbOf, loop, on, raised, stitched } from './wear';
import type { Course, Limb, Line, Row, Shell, Step, Stuff, Tailor } from './wear';

export interface TrollWear {
  part: Omit<Part, 'channels'>;
  make: (s: Stand) => Promise<MeshData[]>;
}

const RAD = Math.PI / 180;
const SIDES = [
  ['l', 1],
  ['r', -1],
] as const;

const HIDE: Stuff = { look: 'leather', dye: 'primary', scale: 1.6 };
const THONG: Stuff = { look: 'leather', dye: 'secondary', scale: 1.4 };
const SACK: Stuff = { look: 'cloth', dye: 'primary', scale: 1.6 };
const PADDING: Stuff = { look: 'cloth', dye: 'secondary', scale: 1.6 };
const ROPE: Stuff = { look: 'wrap', dye: 'secondary', scale: 2.2 };
const IRON: Stuff = { look: 'steel', dye: 'primary', scale: 1.4 };
const NAIL: Stuff = { look: 'steel', dye: 'metal' };

// ---- Where the limbs lie ----

/** The shin from the knee's middle down; its front is before. */
function shin(s: Stand, side: string): { limb: Limb; line: Line; long: number } {
  const [knee, ankle] = [s.joint(`calf_${side}`), s.joint(`foot_${side}`)];
  return {
    limb: limbOf(s, ['leg', 'foot']),
    line: { from: knee, to: ankle, front: [0, 0, 1], reach: Math.abs(knee[0]) - 0.005 },
    long: knee[1] - ankle[1],
  };
}

/** The lower arm from the elbow to the wrist; its front is up, which is outside when it hangs. */
function lowerArm(s: Stand, side: string): { limb: Limb; line: Line; long: number } {
  const [from, to] = [s.joint(`lowerarm_${side}`), s.joint(`hand_${side}`)];
  return {
    limb: limbOf(s, ['arm', 'hand']),
    line: { from, to, front: [0, 1, 0], reach: 0.3 },
    long: Math.abs(to[0] - from[0]),
  };
}

/** The upper arm from the shoulder to the elbow. */
function upperArm(s: Stand, side: string): { limb: Limb; line: Line } {
  const [from, to] = [s.joint(`upperarm_${side}`), s.joint(`lowerarm_${side}`)];
  return { limb: limbOf(s, ['arm']), line: { from, to, front: [0, 1, 0], reach: 0.3 } };
}

/** The belly and chest, from the hips up. */
function trunk(s: Stand): { limb: Limb; line: Line; hip: V3 } {
  const { hip } = trollMarks(s);
  const [, py, pz] = hip;
  return {
    limb: limbOf(s, ['trunk']),
    line: { from: [0, py, pz + 0.08], to: [0, py + 1.2, pz + 0.08], front: [0, 0, 1], reach: 0.8 },
    hip,
  };
}

// ---- What pieces are put together from ----

/** A sheet whose two ends go in to the skin: each row is its place, its lift and its light. */
const sheet = (
  stuff: Stuff,
  rows: readonly Row[],
  grain: Course['grain'] = 'round',
  lip = 0.95,
): Course[] => {
  const [a, b] = [rows[0], rows[rows.length - 1]];
  const inward = (r: Row): Row => ({ at: r.at, off: -0.012, tone: 0.3, last: 1 });
  return [
    { stuff, rows: [inward(a), { ...a, tone: lip }] },
    { stuff, rows, grain },
    { stuff, rows: [{ ...b, tone: lip }, inward(b)] },
  ];
};

/** Bands wound one over the other, each a little aslant. */
function windings(
  t: Tailor,
  limb_: Limb,
  line: Line,
  [from, to]: readonly [number, number],
  count: number,
  off: number,
  stuff: Stuff,
  sides: number,
): void {
  if (t.level === 2) {
    const ends = [from, to].map((at, i) => ({ at, off: off + 0.008, tone: 0.35 + 0.25 * i }));
    t.round({ limb: limb_, line, courses: [{ stuff, rows: ends }], sides });
    return;
  }
  const wide = (to - from) / count;
  const slant = (i: number) => (a: number) =>
    // The first and the last end level.
    i === 0 || i === count
      ? from + i * wide
      : from + i * wide + 0.24 * wide * Math.sin(a + 2.1 * i) + 0.1 * wide * Math.sin(2 * a + i);
  const between = (i: number, k: number) => (a: number) =>
    (1 - k) * slant(i)(a) + k * slant(i + 1)(a);
  const courses: Course[] = [
    {
      stuff,
      rows: [
        { at: from, off: -0.012, tone: 0.2 },
        { at: from, off: off + 0.004, tone: 0.8 },
      ],
    },
  ];
  for (let i = 0; i < count; i++) {
    const last = i === count - 1;
    courses.push({
      stuff,
      rows: [
        { at: slant(i), off: off + (i === 0 ? 0.004 : 0), tone: 0.08 },
        { at: between(i, 0.55), off: off + 0.011, tone: 0.55, last: 0 },
        { at: slant(i + 1), off: off + 0.012, tone: 0.97 },
      ],
    });
    courses.push({
      stuff,
      rows: [
        { at: slant(i + 1), off: off + 0.012, tone: 0.6 },
        { at: slant(i + 1), off: last ? -0.012 : off, tone: 0.02 },
      ],
    });
  }
  t.round({ limb: limb_, line, courses, sides });
}

/** A knot where a rope is tied, with its two ends hanging. */
function knot(t: Tailor, limb_: Limb, at: Step, down: V3, off: number, long: number): void {
  if (t.level === 2) return;
  const lift = (k: number, side: number, out: number): Step => ({
    p: [0, 1, 2].map(
      (c) => at.p[c] + (off + out) * at.n[c] + k * down[c] + (c === 0 ? side : 0),
    ) as unknown as V3,
    n: at.n,
  });
  for (const x of [-1, 1])
    t.rope(
      limb_,
      [
        lift(-0.012, 0.012 * x, 0.012),
        lift(0.45 * long, 0.022 * x, 0.012),
        lift(long * (1 + 0.15 * x), 0.034 * x, 0.004),
      ],
      0.011,
      ROPE,
    );
}

/** A torn edge: how far it wanders at an angle (m). */
const torn = (a: number, deep: number, seed: number) =>
  deep * noise(3.2 * Math.cos(a), 3.2 * Math.sin(a), 0, seed);

// ---- The garments ----

const only = (
  id: string,
  types: readonly string[],
  covers: Part['covers'] = [],
): Omit<Part, 'channels'> => ({
  id: `troll.${id}`,
  slot: 'base',
  types,
  covers,
  peoples: ['troll'],
});

const legwraps: TrollWear = {
  part: only('legwraps', ['trousers', 'breeches']),
  make: (s) =>
    stitched(s, (t) => {
      for (const [side, x] of SIDES) {
        const { limb: leg, line, long } = shin(s, side);
        windings(t, leg, line, [0.05, long - 0.045], 6, 0.012, SACK, 16);
        // Tied crosswise from under the knee down.
        const [top, low] = [0.09, long - 0.08];
        for (const way of [1, -1]) {
          const turns = 1.5;
          const n = 20;
          const path = Array.from({ length: n + 1 }, (_, i): Step => {
            const k = i / n;
            return raised(
              on(leg, line, top + (low - top) * k, way * turns * 2 * Math.PI * k + 0.4 * x),
              0.026,
            );
          });
          t.strap(leg, path, 0.024, 0.008, THONG);
        }
        t.rope(leg, loop(leg, line, 0.08, 0.034, 16), 0.014, ROPE);
        knot(t, leg, on(leg, line, 0.08, 0.35 * -x), [0, -1, 0], 0.036, 0.11);
      }
    }),
};

const greaves: TrollWear = {
  part: only('greaves', ['chausses', 'legPlates']),
  make: (s) =>
    stitched(s, (t) => {
      for (const [side] of SIDES) {
        const { limb: leg, line, long } = shin(s, side);
        const end = long - 0.05;
        t.round({
          limb: leg,
          line,
          sides: 14,
          courses: sheet(
            PADDING,
            [
              { at: 0.05, off: 0.014, tone: 0.55 },
              { at: 0.2, off: 0.018, tone: 0.5, last: 1 },
              { at: end, off: 0.014, tone: 0.45 },
            ],
            'along',
          ),
        });
        // Splints of whatever came to hand, no two alike.
        for (const [i, turn] of [-108, -66, -22, 22, 66, 108].entries()) {
          // They end above the cuff of a sabaton.
          const [a, b] = [0.095 + 0.012 * (i % 3), end - 0.06 - 0.012 * ((i * 2) % 3)];
          const w = 16 + 2 * ((i * 5) % 3);
          t.round({
            limb: leg,
            line,
            sides: 2,
            span: [turn - w, turn + w],
            courses: sheet(IRON, [
              { at: a, off: 0.03, tone: 0.8 },
              { at: (a + b) / 2, off: 0.035, tone: 0.55, last: 1 },
              { at: b, off: 0.03, tone: 0.25 },
            ]),
          });
        }
        for (const at of [0.15, end - 0.12]) {
          t.strap(leg, loop(leg, line, at, 0.034, 14), 0.036, 0.011, THONG);
          for (const turn of [-108, -66, -22, 22, 66, 108]) {
            t.rivet(leg, raised(on(leg, line, at, turn * RAD), 0.047), 0.014, NAIL);
          }
        }
        // The cop: a bowl over the knee.
        t.round({
          limb: leg,
          line,
          sides: 6,
          span: [-62, 62],
          courses: sheet(IRON, [
            { at: (a) => -0.09 * Math.cos(a * 1.2), off: 0.018, tone: 0.95 },
            { at: (a) => -0.03 * Math.cos(a), off: 0.045, tone: 0.7, last: 1 },
            { at: 0.03, off: 0.047, tone: 0.5 },
            { at: (a) => 0.055 + 0.05 * Math.cos(a * 1.2), off: 0.036, tone: 0.2 },
          ]),
        });
        for (const turn of [-48, 48]) {
          t.rivet(leg, raised(on(leg, line, 0.03, turn * RAD), 0.052), 0.017, NAIL);
        }
      }
    }),
};

/** Hide round heel and instep, the toes out in the open. */
function footHide(s: Stand, stuff: Stuff, triangles: Shell['triangles']): Shell {
  const [, ay, az] = s.joint('foot_l');
  /** How far behind its front edge a place is. */
  const before = (x: number, z: number) => az + 0.215 + 0.02 * Math.sin(x * 47) - z;
  return {
    limb: limbOf(s, ['leg', 'foot', 'sole']),
    // Thin where it ends on the toes, so that its edge is no step.
    thick: (x, _y, z) => mix(0.012, 0.031, smooth(0, 0.09, before(x, z))),
    inside: (x, y, z) => {
      const a = Math.atan2(Math.abs(x) - 0.2, z - az);
      const top = ay + 0.115 + torn(a, 0.02, 511) - y;
      // The two nearly touch.
      return Math.min(before(x, z), top, y - 0.012, Math.abs(x) - 0.012);
    },
    box: [
      [-0.5, -0.02, -0.4],
      [0.5, 0.4, 0.4],
    ],
    cell: 0.01,
    triangles,
    stuff,
    along: ([x, y, z]) => z + 0.5 * y + 0.2 * x,
    tone: ([, y], n) => 0.35 + 0.25 * n[1] + 0.5 * Math.min(0.5, y),
  };
}

/** Ropes round ankle and instep. */
function footRopes(t: Tailor, s: Stand): void {
  for (const [side, x] of SIDES) {
    const foot = limbOf(s, ['leg', 'foot'], x);
    const [ax, ay, az] = s.joint(`foot_${side}`);
    const line: Line = {
      from: [ax, ay + 0.2, az],
      to: [ax, 0, az],
      front: [0, 0, 1],
      reach: 0.195,
    };
    for (const at of [0.13, 0.158])
      t.rope(
        foot,
        loop(foot, line, (a) => at + 0.012 * Math.sin(a + 40 * at), 0.034, 14),
        0.014,
        ROPE,
      );
    knot(t, foot, on(foot, line, 0.14, 0.5 * -x), [0, -0.8, 0.5], 0.036, 0.09);
  }
}

const footwraps: TrollWear = {
  part: only('footwraps', ['shoes', 'boots']),
  make: (s) =>
    stitched(
      s,
      (t) => {
        footRopes(t, s);
        instep(s, (foot, line) => {
          t.rope(foot, arc(foot, line, 0.135, 0.03, 100, 9), 0.014, ROPE);
        });
      },
      [footHide(s, HIDE, [900, 320, 110])],
    ),
};

/** Lays something over each foot, on a line from the ankle to the toes. */
function instep(s: Stand, lay: (foot: Limb, line: Line) => void): void {
  for (const [side, x] of SIDES) {
    const foot = limbOf(s, ['leg', 'foot'], x);
    const [ax, , az] = s.joint(`foot_${side}`);
    lay(foot, { from: [ax, 0.05, az], to: [ax, 0.05, az + 0.3], front: [0, 1, 0], reach: 0.195 });
  }
}

/** A way over the front of a line, `turn` degrees to each side. */
function arc(
  limb_: Limb,
  line: Line,
  at: number,
  off: number,
  turn: number,
  steps: number,
): Step[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    return raised(on(limb_, line, at, ((i / steps) * 2 - 1) * turn * RAD), off);
  });
}

const sabatons: TrollWear = {
  part: only('sabatons', ['mailBoots', 'sabatons']),
  make: (s) =>
    stitched(
      s,
      (t) => {
        footRopes(t, s);
        instep(s, (foot, line) => {
          for (const [i, at] of [0.075, 0.135].entries())
            t.round({
              limb: foot,
              line,
              sides: 6,
              span: [-76, 76],
              courses: sheet(IRON, [
                { at, off: 0.036 - 0.004 * i, tone: 0.2 },
                { at: at + 0.068, off: 0.044 - 0.012 * i, tone: 0.78 },
              ]),
            });
          for (const at of [0.115, 0.175])
            for (const turn of [-62, 62]) {
              t.rivet(foot, raised(on(foot, line, at, turn * RAD), 0.044), 0.013, NAIL);
            }
        });
      },
      [footHide(s, THONG, [700, 250, 90])],
    ),
};

const bracers: TrollWear = {
  part: only('bracers', ['wraps', 'gloves']),
  make: (s) =>
    stitched(s, (t) => {
      for (const [side] of SIDES) {
        const { limb: arm, line, long } = lowerArm(s, side);
        const [a, b] = [0.1, long - 0.05];
        t.round({
          limb: arm,
          line,
          sides: 16,
          courses: sheet(
            HIDE,
            [
              { at: (q) => a + torn(q, 0.02, 521), off: 0.032, tone: 0.72 },
              { at: a + 0.05, off: 0.02, tone: 0.4 },
              { at: (a + b) / 2, off: 0.02, tone: 0.55, last: 0 },
              { at: b - 0.04, off: 0.018, tone: 0.4 },
              { at: (q) => b + torn(q, 0.014, 523), off: 0.026, tone: 0.72 },
            ],
            'along',
          ),
        });
        for (const at of [a + 0.055, b - 0.045])
          t.rope(arm, loop(arm, line, at, 0.026, 16), 0.013, ROPE);
        // Laced along the inner side.
        const n = 7;
        for (const way of [1, -1])
          t.strap(
            arm,
            Array.from({ length: n + 1 }, (_, i): Step => {
              const at = a + 0.08 + ((b - a - 0.15) * i) / n;
              return raised(
                on(arm, line, at, Math.PI * 0.62 + (i % 2 ? 0.22 : -0.22) * way),
                0.022,
              );
            }),
            0.016,
            0.007,
            THONG,
          );
      }
    }),
};

const vambraces: TrollWear = {
  part: only('vambraces', ['mailGloves', 'gauntlets']),
  make: (s) =>
    stitched(s, (t) => {
      for (const [side] of SIDES) {
        const { limb: arm, line, long } = lowerArm(s, side);
        t.round({
          limb: arm,
          line,
          sides: 14,
          courses: sheet(
            PADDING,
            [
              { at: 0.1, off: 0.018, tone: 0.55 },
              { at: long - 0.04, off: 0.015, tone: 0.5 },
            ],
            'along',
          ),
        });
        const bands = [0.125, 0.235, 0.345];
        for (const [i, at] of bands.entries()) {
          t.round({
            limb: arm,
            line,
            sides: 12,
            span: [-138, 138],
            courses: sheet(IRON, [
              { at, off: 0.036, tone: 0.15 },
              { at: at + 0.06, off: 0.032, tone: 0.55, last: 0 },
              { at: at + 0.122, off: 0.03 + 0.012, tone: 0.9 },
            ]),
          });
          for (const turn of [-118, -60, 0, 60, 118]) {
            t.rivet(arm, raised(on(arm, line, at + 0.095, turn * RAD), 0.044), 0.013, NAIL);
          }
          if (i !== 1)
            t.strap(
              arm,
              arc(arm, { ...line, front: [0, -1, 0] }, at + 0.06, 0.03, 60, 6),
              0.03,
              0.01,
              THONG,
            );
        }
        // A plate on the back of the hand, strapped round the palm.
        const palm = limbOf(s, ['hand']);
        t.strap(palm, loop(palm, line, long + 0.135, 0.01, 14), 0.042, 0.01, THONG);
        t.round({
          limb: palm,
          line,
          sides: 6,
          span: [-68, 68],
          courses: sheet(IRON, [
            { at: long + 0.055, off: 0.02, tone: 0.2 },
            { at: long + 0.12, off: 0.03, tone: 0.55, last: 1 },
            { at: (a) => long + 0.15 + 0.03 * Math.cos(2 * a), off: 0.022, tone: 0.92 },
          ]),
        });
      }
    }),
};

const smock: TrollWear = {
  part: only('smock', ['tunic', 'robe']),
  make: (s) => {
    const { limb: belly, line, hip } = trunk(s);
    const [, py, pz] = hip;
    const upper = limbOf(s, ['trunk', 'shoulder', 'arm']);
    const reach = s.joint('upperarm_l')[0];
    const neck = limb([0, py + 1.18, pz + 0.12], 0.33, [0, py + 1.5, pz + 0.6], 0.36);
    /** Over the shoulders, open where the neck comes out. */
    const yoke = (x: number, y: number, z: number) => {
      const a = Math.atan2(x, z - pz);
      const low = y - (py + 0.8 + 0.05 * Math.cos(a) ** 2 + torn(a, 0.012, 531));
      const sleeve = reach + 0.14 + torn(Math.atan2(y - py - 0.95, z), 0.03, 533) - Math.abs(x);
      return Math.min(low, sleeve, neck(x, y, z));
    };
    const box: [V3, V3] = [
      [-0.9, py + 0.05, -0.8],
      [0.9, py + 1.7, 0.8],
    ];
    return stitched(
      s,
      (t) => {
        const hem = (a: number) => 0.1 - 0.06 * Math.cos(a) + torn(a, 0.05, 535);
        const top = (a: number) => 0.9 - 0.08 * smooth(0.2, 1, Math.cos(a));
        const between = (k: number) => (a: number) => hem(a) + k * (top(a) - hem(a));
        t.round({
          limb: belly,
          line: { ...line, from: line.to, to: line.from },
          sides: 32,
          folds: { count: 11, deep: 0.036 },
          courses: sheet(
            SACK,
            // Well off the belly toward the top, where it bends most.
            [1, 0.83, 0.67, 0.5, 0.33, 0.17, 0].map((k) => ({
              at: (a: number) => 1.2 - between(k)(-a),
              // From afar the belly is all corners.
              off: 0.032 + 0.018 * k + (t.level === 2 ? 0.03 : 0),
              tone: 0.5 + 0.12 * k,
              ...(k === 0.33 || k === 0.67 ? { last: 1 } : k % 0.5 ? { last: 0 } : {}),
            })),
            'along',
          ),
        });
        // Mended, with what there was.
        if (t.level === 2) return;
        for (const [turn, at, wide, tall] of [
          [26, 0.3, 12, 0.2],
          [-150, 0.45, 15, 0.24],
        ])
          t.round({
            limb: belly,
            line,
            sides: 4,
            span: [turn - wide, turn + wide],
            courses: sheet(
              { look: 'cloth', dye: 'accent' },
              [
                { at: (a) => at + 0.1 * (a - turn * RAD), off: 0.074, tone: 0.35 },
                { at: (a) => at + tall - 0.08 * (a - turn * RAD), off: 0.074, tone: 0.7 },
              ],
              'round',
              0.8,
            ),
          });
      },
      [
        {
          limb: upper,
          thick: 0.058,
          inside: yoke,
          box,
          cell: 0.013,
          triangles: [1000, 340, 110],
          stuff: PADDING,
          tone: ([x, y, z], n) => 0.42 + 0.2 * n[1] + 0.12 * noise(x * 4, y * 4, z * 4, 537),
        },
      ],
    );
  },
};

const harness: TrollWear = {
  part: only('harness', ['hauberk', 'cuirass']),
  make: (s) =>
    stitched(s, (t) => {
      const { limb: belly, line, hip } = trunk(s);
      const [, py, pz] = hip;
      // Hoops up to under the arms, each over the one beneath.
      const HOOPS = 5;
      const [low, high] = [0.17, 0.86];
      const tall = (high - low) / HOOPS;
      // The lowest hang down before the belly.
      const drop = (at: number) => (a: number) => at - 0.06 * (1 - at) * (1 + Math.cos(a));
      for (let i = 0; i < HOOPS; i++) {
        const at = low + i * tall;
        t.round({
          limb: belly,
          line,
          sides: 24,
          courses: sheet(
            IRON,
            [
              { at: drop(at), off: 0.05, tone: 0.95 },
              { at: drop(at + 0.5 * tall), off: 0.047, tone: 0.6, last: 0 },
              { at: drop(at + tall + 0.012), off: 0.03, tone: 0.12 },
            ],
            'round',
            0.98,
          ),
        });
        for (let k = 0; k < 8; k++) {
          const a = (k + 0.5) * 45 * RAD;
          t.rivet(belly, raised(on(belly, line, drop(at + 0.03)(a), a), 0.053), 0.018, NAIL);
        }
      }
      // Straps over the shoulders, nailed to the topmost hoop.
      const over = limbOf(s, ['trunk', 'shoulder', 'arm', 'neck']);
      for (const x of [1, -1]) {
        const from: V3 = [0.29 * x, py + 0.72, pz - 0.02];
        const round: Line = {
          from,
          to: [from[0] + x, from[1], from[2]],
          front: [0, 1, 0],
          reach: 1,
        };
        const n = 18;
        const way = Array.from({ length: n + 1 }, (_, i): Step => {
          const at = on(over, round, 0, (-90 + (180 * i) / n) * RAD);
          return raised(at, 0.02 + 0.04 * smooth(py + 0.95, py + 0.87, at.p[1]));
        });
        t.strap(over, way, 0.1, 0.014, THONG);
        for (const end of [way[1], way[n - 1]]) t.rivet(over, raised(end, 0.016), 0.026, NAIL);
      }
    }),
};

const armguards: TrollWear = {
  part: only('armguards', ['mantle', 'shoulderPads']),
  make: (s) =>
    stitched(s, (t) => {
      for (const [side] of SIDES) {
        const { limb: arm, line } = upperArm(s, side);
        const [a, b] = [0.3, 0.5];
        t.round({
          limb: arm,
          line,
          sides: 18,
          courses: sheet(
            HIDE,
            [
              { at: (q) => a + torn(q, 0.03, 541), off: 0.045, tone: 0.75 },
              { at: a + 0.06, off: 0.022, tone: 0.4 },
              { at: b - 0.06, off: 0.02, tone: 0.45 },
              { at: (q) => b + 0.03 * Math.cos(q) + torn(q, 0.03, 543), off: 0.03, tone: 0.72 },
            ],
            'along',
          ),
        });
        for (const at of [a + 0.062, a + 0.092, b - 0.062])
          t.rope(arm, loop(arm, line, at, 0.028, 16), 0.014, ROPE);
      }
    }),
};

const armplates: TrollWear = {
  part: only('armplates', ['mailShoulders', 'pauldrons']),
  make: (s) =>
    stitched(s, (t) => {
      for (const [side] of SIDES) {
        const { limb: arm, line } = upperArm(s, side);
        t.round({
          limb: arm,
          line,
          sides: 14,
          courses: sheet(
            PADDING,
            [
              { at: 0.29, off: 0.018, tone: 0.55 },
              { at: 0.52, off: 0.016, tone: 0.5 },
            ],
            'along',
          ),
        });
        for (const [i, at] of [0.3, 0.375, 0.45].entries()) {
          const wide = 104 - 8 * i;
          t.round({
            limb: arm,
            line,
            sides: 10,
            span: [-wide, wide],
            courses: sheet(IRON, [
              { at, off: 0.032, tone: 0.15 },
              { at: (q) => at + 0.085 + 0.012 * Math.cos(q), off: 0.05, tone: 0.93 },
            ]),
          });
          for (const turn of [-80, -28, 28, 80]) {
            t.rivet(arm, raised(on(arm, line, at + 0.05, turn * RAD), 0.046), 0.014, NAIL);
          }
        }
        t.strap(arm, loop(arm, line, 0.4, 0.028, 14), 0.036, 0.008, THONG);
      }
    }),
};

/** A hat of a round shape over the skull, all on the bone of the head, and its axis. */
function hatOn(s: Stand, [w, h, d]: V3, square: number): { limb: Limb; line: Line } {
  const { head: at, size } = trollMarks(s);
  // Pushed back a little, off the brows.
  const tilt = 0.2;
  const up: V3 = [0, Math.cos(tilt), -Math.sin(tilt)];
  const ahead: V3 = [0, Math.sin(tilt), Math.cos(tilt)];
  const middle: V3 = [0, at[1] + 0.09 * size, at[2] - 0.03 * size];
  const skin = (x: number, y: number, z: number) => {
    const [q, r] = [y - middle[1], z - middle[2]];
    const round = Math.hypot(x / w, (q * ahead[1] + r * ahead[2]) / d);
    const tall = Math.abs(q * up[1] + r * up[2]) / h;
    return ((round ** square + tall ** square) ** (1 / square) - 1) * Math.min(w, h, d);
  };
  return {
    limb: { skin, forms: [{ name: 'hat', at: skin, join: 0.01, carry: () => [['Head', 1]] }] },
    line: {
      from: middle,
      to: middle.map((v, k) => v + up[k]) as unknown as V3,
      front: ahead,
      reach: 0.7,
    },
  };
}

/** Somebody's cooking pot. */
const pot: TrollWear = {
  part: { ...only('pot', ['coif', 'helm']), covers: ['hair'] },
  make: (s) =>
    stitched(s, (t) => {
      const h = 0.36;
      const { limb: iron, line } = hatOn(s, [0.375, h, 0.4], 3.2);
      const RIM = 0.05;
      t.round({
        limb: iron,
        line,
        sides: 24,
        courses: [
          // Dark within, where it sits on the skull.
          {
            stuff: IRON,
            rows: [
              { at: RIM + 0.05, off: -0.11, tone: 0.02 },
              { at: RIM, off: 0, tone: 0.1 },
            ],
          },
          {
            stuff: IRON,
            rows: [
              { at: RIM, off: 0, tone: 0.5 },
              { at: RIM - 0.006, off: 0.028, tone: 0.98 },
              { at: RIM + 0.022, off: 0.028, tone: 0.95, last: 1 },
              { at: RIM + 0.034, off: 0, tone: 0.1 },
            ],
          },
          {
            stuff: IRON,
            rows: [
              { at: RIM + 0.034, off: 0, tone: 0.2 },
              { at: 0.15, off: 0, tone: 0.55, last: 1 },
              { at: 0.23, off: 0, tone: 0.7 },
              { at: 0.3, off: 0, tone: 0.92, last: 1 },
              { at: 0.335, off: 0, tone: 0.75 },
              { at: h - 0.0005, off: 0, tone: 0.45 },
            ],
          },
        ],
      });
      // Its bail, swung back, on an ear at each side.
      const bail = Array.from({ length: 15 }, (_, i): Step => {
        const a = (90 + (180 * i) / 14) * RAD;
        const { p, n } = raised(on(iron, line, 0.11, a), 0.024);
        const drop = 0.13 * Math.sin(a - Math.PI / 2);
        return { p: [p[0], p[1] - drop, p[2] - 0.1 * drop], n };
      });
      t.rope(iron, bail, 0.013, { look: 'steel', dye: 'metal' });
      for (const end of [bail[0], bail[bail.length - 1]]) t.rivet(iron, end, 0.045, IRON);
      for (const turn of [150, 180, 210])
        t.rivet(iron, on(iron, line, 0.17, turn * RAD), 0.018, NAIL);
    }),
};

/** A cap of whatever was left over, tied round. */
const cap: TrollWear = {
  part: { ...only('cap', ['hood', 'hat', 'leatherCap']), covers: ['hair'] },
  make: (s) =>
    stitched(s, (t) => {
      const h = 0.34;
      const { limb: sack, line } = hatOn(s, [0.35, h, 0.38], 2.2);
      const RIM = 0.03;
      const edge = (a: number) => RIM + torn(a, 0.02, 541);
      t.round({
        limb: sack,
        line,
        sides: 22,
        courses: [
          {
            stuff: SACK,
            rows: [
              { at: (a) => edge(a) + 0.05, off: -0.1, tone: 0.02 },
              { at: edge, off: 0, tone: 0.1 },
            ],
          },
          {
            stuff: SACK,
            rows: [
              { at: edge, off: 0, tone: 0.8 },
              { at: 0.09, off: 0.004, tone: 0.45 },
            ],
          },
          {
            stuff: SACK,
            grain: 'along',
            rows: [
              { at: 0.09, off: 0.004, tone: 0.35 },
              { at: 0.13, off: 0.022, tone: 0.55, last: 1 },
              { at: 0.2, off: 0.03, tone: 0.65 },
              { at: 0.28, off: 0.018, tone: 0.7, last: 1 },
              { at: 0.325, off: 0.01, tone: 0.6 },
              { at: h - 0.0005, off: 0, tone: 0.25 },
            ],
          },
        ],
      });
      t.rope(
        sack,
        loop(sack, line, (a) => 0.092 + 0.008 * Math.sin(2 * a), 0.012, 22),
        0.018,
        ROPE,
      );
      knot(t, sack, on(sack, line, 0.092, -100 * RAD), [0, -1, -0.2], 0.02, 0.16);
      if (t.level < 2)
        t.round({
          limb: sack,
          line,
          sides: 4,
          span: [28, 74],
          courses: sheet(PADDING, [
            { at: 0.14, off: 0.034, tone: 0.4 },
            { at: 0.2, off: 0.042, tone: 0.55, last: 0 },
            { at: 0.27, off: 0.034, tone: 0.7 },
          ]),
        });
    }),
};

export const TROLL_WEAR: readonly TrollWear[] = [
  legwraps,
  greaves,
  footwraps,
  sabatons,
  bracers,
  vambraces,
  smock,
  harness,
  armguards,
  armplates,
  pot,
  cap,
];
