/**
 * The signs on the parchment map that say what a place is (D-1688): a small round of paper with a
 * drawing in it, a mug for an inn, an anvil for a smithy, its tail on the place itself, so that the
 * roof stays in sight. The game's own marks (`ParchmentOptions.marks`) are drawn the same way, and a
 * stretch of ground to search as a ring round it.
 */
import type { Pen } from './ink';
import { INK } from './layout';
import type { PlaceSign } from './sheet';

/** The round's radius, and how far its middle stands off the place (pens' units). */
export const SIGN = { radius: 14.5, off: 25 } as const;

type Draw = (pen: Pen) => void;
const TAU = 2 * Math.PI;
const WOOD = '#a06a3c';
const IRON = '#77706c';
const BONE = '#efe3c4';
const RED = '#a8432d';

/** Fills and outlines one shape. */
function shape({ ctx }: Pen, fill: string | null, make: () => void): void {
  ctx.beginPath();
  make();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  ctx.stroke();
}
const poly = (pen: Pen, fill: string | null, at: readonly number[], closed = true): void =>
  shape(pen, fill, () => {
    pen.ctx.moveTo(at[0]!, at[1]!);
    for (let i = 2; i < at.length; i += 2) pen.ctx.lineTo(at[i]!, at[i + 1]!);
    if (closed) pen.ctx.closePath();
  });

/** A long blade from its hilt at the lower left; drawn again in a mirror, two that cross. */
function blade(pen: Pen): void {
  poly(pen, BONE, [-4.2, 5.4, -5.4, 4.2, 5.6, -7.6, 7.4, -8.2, 6.8, -6.4]);
  poly(pen, WOOD, [-7.8, 2.6, -2.6, 7.8, -3.5, 8.6, -8.6, 3.5]);
  poly(pen, null, [-5.4, 5.4, -8, 8], false);
}

/** Each in a field some 18 units wide round its own middle, x right and y down. */
const DRAWN: Record<PlaceSign, Draw> = {
  inn: (pen) => {
    const { ctx } = pen;
    // The handle, the mug with its hoops, and the foam over its rim.
    ctx.save();
    ctx.lineWidth *= 2;
    shape(pen, null, () => ctx.arc(4.6, 1.9, 3.5, -1.35, 1.35));
    ctx.restore();
    shape(pen, '#d99a3a', () => {
      ctx.moveTo(-6.2, -3.6);
      ctx.lineTo(-5.4, 7.6);
      ctx.quadraticCurveTo(-0.8, 9, 3.8, 7.6);
      ctx.lineTo(4.6, -3.6);
    });
    shape(pen, null, () => {
      ctx.moveTo(-5.9, 0.4);
      ctx.quadraticCurveTo(-0.8, 1.9, 4.4, 0.4);
      ctx.moveTo(-5.6, 4.5);
      ctx.quadraticCurveTo(-0.8, 6, 4, 4.5);
    });
    shape(pen, '#fbf4df', () => {
      ctx.moveTo(-6.6, -2.6);
      ctx.bezierCurveTo(-9.4, -5, -7, -8.4, -4.4, -7);
      ctx.bezierCurveTo(-3.2, -10, 0.8, -9.8, 1.4, -7.3);
      ctx.bezierCurveTo(4.8, -8.9, 7.2, -5, 5, -2.9);
      ctx.bezierCurveTo(4, -0.5, 1.4, -0.9, 0.6, -2.6);
      ctx.bezierCurveTo(-1, -0.6, -3.8, -0.4, -4.4, -2.5);
      ctx.bezierCurveTo(-5, -1.6, -6, -1.7, -6.6, -2.6);
    });
  },
  smithy: (pen) => {
    const { ctx } = pen;
    shape(pen, IRON, () => {
      ctx.moveTo(-3.6, -4.8);
      ctx.lineTo(8, -4.8);
      ctx.lineTo(8, -1.6);
      ctx.quadraticCurveTo(3.2, -1.2, 2.8, 3);
      ctx.lineTo(6, 5.2);
      ctx.lineTo(6, 7.4);
      ctx.lineTo(-4.4, 7.4);
      ctx.lineTo(-4.4, 5.2);
      ctx.lineTo(-1.2, 3);
      ctx.quadraticCurveTo(-1.6, -0.4, -4, -0.9);
      ctx.quadraticCurveTo(-7.6, -1.4, -9, -4.2);
      ctx.lineTo(-3.6, -4);
      ctx.closePath();
    });
  },
  mill: (pen) => {
    const { ctx } = pen;
    for (let k = 0; k < 8; k++) {
      const [c, s] = [Math.cos((k * TAU) / 8), Math.sin((k * TAU) / 8)];
      const [a, b] = [1.9, 8.7];
      poly(pen, WOOD, [
        5 * c - a * s,
        5 * s + a * c,
        b * c - a * s,
        b * s + a * c,
        b * c + a * s,
        b * s - a * c,
        5 * c + a * s,
        5 * s - a * c,
      ]);
    }
    shape(pen, WOOD, () => ctx.arc(0, 0, 6.2, 0, TAU));
    shape(pen, BONE, () => ctx.arc(0, 0, 4, 0, TAU));
    for (let k = 0; k < 4; k++) {
      const [c, s] = [Math.cos((k * TAU) / 8), Math.sin((k * TAU) / 8)];
      poly(pen, null, [-4 * c, -4 * s, 4 * c, 4 * s], false);
    }
  },
  hall: (pen) => {
    // A long house with crossed gables, its door wide.
    poly(pen, WOOD, [-6.6, -0.6, 6.6, -0.6, 6.6, 7.4, -6.6, 7.4]);
    poly(pen, RED, [0, -6.8, 8.8, 0.4, -8.8, 0.4]);
    poly(pen, null, [-1.8, -8.6, 0, -6.8, 1.8, -8.6], false);
    poly(pen, '#3a2818', [-2, 7.4, -2, 3.2, 2, 3.2, 2, 7.4]);
  },
  temple: (pen) => {
    const { ctx } = pen;
    for (const x of [-5.4, 0, 5.4])
      poly(pen, BONE, [x - 1.2, -1.6, x + 1.2, -1.6, x + 1.2, 5.6, x - 1.2, 5.6]);
    poly(pen, BONE, [0, -8, 8.4, -1.8, -8.4, -1.8]);
    poly(pen, BONE, [-8.4, 5.6, 8.4, 5.6, 8.4, 7.8, -8.4, 7.8]);
    shape(pen, '#6f95a8', () => ctx.arc(0, -4, 1.3, 0, TAU));
  },
  shrine: (pen) => {
    const { ctx } = pen;
    // A standing stone with a ring cut into it, and two small ones.
    shape(pen, '#a9b2ae', () => {
      ctx.moveTo(-4, 7.6);
      ctx.lineTo(-3.5, -4.4);
      ctx.quadraticCurveTo(-0.4, -10.4, 3.3, -4.8);
      ctx.lineTo(4, 7.6);
      ctx.closePath();
    });
    shape(pen, '#8d9894', () => {
      ctx.moveTo(-8.6, 7.6);
      ctx.quadraticCurveTo(-7.8, 2.2, -4.6, 7.6);
      ctx.closePath();
    });
    shape(pen, '#8d9894', () => {
      ctx.moveTo(4.6, 7.6);
      ctx.quadraticCurveTo(7.4, 3, 8.8, 7.6);
      ctx.closePath();
    });
    shape(pen, '#cfe0e2', () => ctx.arc(0, -2.4, 1.9, 0, TAU));
  },
  camp: (pen) => {
    blade(pen);
    pen.ctx.save();
    pen.ctx.scale(-1, 1);
    blade(pen);
    pen.ctx.restore();
  },
  animals: (pen) => {
    const { ctx } = pen;
    shape(pen, '#7a5230', () => {
      ctx.moveTo(0, -0.8);
      ctx.bezierCurveTo(3.4, -0.8, 6.4, 3.6, 5, 6.4);
      ctx.bezierCurveTo(3.8, 8.4, 1.8, 6.4, 0, 6.4);
      ctx.bezierCurveTo(-1.8, 6.4, -3.8, 8.4, -5, 6.4);
      ctx.bezierCurveTo(-6.4, 3.6, -3.4, -0.8, 0, -0.8);
    });
    for (const [x, y, a] of [
      [-6.9, -1.2, -0.5],
      [-2.7, -5.4, -0.15],
      [2.7, -5.4, 0.15],
      [6.9, -1.2, 0.5],
    ] as const)
      shape(pen, '#7a5230', () => ctx.ellipse(x, y, 1.8, 2.7, a, 0, TAU));
  },
  monsters: (pen) => {
    const { ctx } = pen;
    // A horned mask: two horns, a broad brow, eyes that glow, tusks.
    for (const k of [-1, 1])
      shape(pen, BONE, () => {
        ctx.moveTo(k * 3, -3.6);
        ctx.quadraticCurveTo(k * 8.4, -3.4, k * 7.8, -9);
        ctx.quadraticCurveTo(k * 10.8, -1.6, k * 5.2, 0.4);
        ctx.closePath();
      });
    shape(pen, '#6c7f5c', () => {
      ctx.moveTo(-5.6, -2.2);
      ctx.quadraticCurveTo(0, -6.4, 5.6, -2.2);
      ctx.quadraticCurveTo(6.2, 4.4, 2.6, 7.4);
      ctx.quadraticCurveTo(0, 8.8, -2.6, 7.4);
      ctx.quadraticCurveTo(-6.2, 4.4, -5.6, -2.2);
    });
    for (const k of [-1, 1]) {
      poly(pen, '#e8b13c', [k * 1.1, 0.8, k * 4.2, -1, k * 3.6, 1.6]);
      poly(pen, '#fbf4df', [k * 1.4, 5.6, k * 3.3, 5.1, k * 2.8, 2.9]);
    }
    poly(pen, null, [-2.6, 5.6, 2.6, 5.6], false);
  },
  sought: (pen) => {
    const at: number[] = [];
    for (let k = 0; k < 10; k++) {
      const r = k % 2 ? 3.7 : 8.6;
      const a = (k * TAU) / 10 - TAU / 4;
      at.push(r * Math.cos(a), 0.6 + r * Math.sin(a));
    }
    poly(pen, '#dba63a', at);
  },
  place: (pen) => {
    shape(pen, RED, () => pen.ctx.arc(0, 0, 4.6, 0, TAU));
  },
};

/** Draws `sign` in a round of paper (`rim`, as `r, g, b`) at (cx, cy), its tail on (x, y). */
export function drawSign(
  pen: Pen,
  sign: PlaceSign,
  x: number,
  y: number,
  cx: number,
  cy: number,
  rim: string,
): void {
  const { ctx, u } = pen;
  const r = SIGN.radius * u;
  const way = Math.atan2(y - cy, x - cx);
  const wide = 0.34;
  const round = () => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, way + wide, way - wide + TAU);
    ctx.lineTo(x, y);
    ctx.closePath();
  };
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // A breath of shade lifts it off the ground.
  ctx.save();
  ctx.translate(1.4 * u, 2 * u);
  round();
  ctx.fillStyle = 'rgba(58, 36, 16, 0.28)';
  ctx.fill();
  ctx.restore();
  round();
  ctx.fillStyle = `rgb(${rim})`;
  ctx.fill();
  ctx.strokeStyle = INK.line;
  ctx.lineWidth = 1.7 * u;
  ctx.stroke();
  ctx.translate(cx, cy);
  ctx.scale(u, u);
  ctx.lineWidth = 1.15;
  DRAWN[sign](pen);
  ctx.restore();
}

/** A stretch of ground of `reach` pixels round (x, y): a wash, and a broken line round it. */
export function drawReach(pen: Pen, x: number, y: number, reach: number): void {
  const { ctx, u } = pen;
  const line: [number, number][] = [];
  const n = Math.max(24, Math.ceil((TAU * reach) / (6 * u)));
  for (let k = 0; k < n; k++) {
    const a = (k * TAU) / n;
    line.push(pen.quiver(x + reach * Math.cos(a), y + reach * Math.sin(a)));
  }
  ctx.save();
  ctx.beginPath();
  line.forEach(([a, b], k) => (k ? ctx.lineTo(a, b) : ctx.moveTo(a, b)));
  ctx.closePath();
  ctx.fillStyle = 'rgba(176, 74, 44, 0.17)';
  ctx.fill();
  ctx.setLineDash([9 * u, 5 * u]);
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(140, 48, 28, 0.85)';
  ctx.lineWidth = 2 * u;
  ctx.stroke();
  ctx.restore();
}
