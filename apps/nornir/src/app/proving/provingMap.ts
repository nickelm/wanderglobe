/** The proving ground from above for the round map (P-084): its heights shaded, its water, its trunks. */
import type { ProvingGround } from '../../game/proving';
import type { MapView } from '../interface/view';

const SIDE = 384;
const GRASS = [134, 158, 84];
const STONE = [196, 184, 158];
const WATER = [96, 150, 178];

export function provingMap(ground: ProvingGround): MapView {
  const { half, pieces } = ground.layout;
  const across = 2 * half;
  const step = across / SIDE;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIDE;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(SIDE, SIDE);
  const at = (i: number, j: number): [number, number] => [
    -half + (i + 0.5) * step,
    half - (j + 0.5) * step,
  ];
  for (let j = 0; j < SIDE; j++)
    for (let i = 0; i < SIDE; i++) {
      const [x, y] = at(i, j);
      const h = ground.groundAt(x, y) ?? 0;
      const wet = ground.waterAt(x, y) !== null;
      // Lit from the northwest, as maps are.
      const over = ground.groundAt(x - step, y + step) ?? h;
      const light = 1 + Math.max(-0.35, Math.min(0.3, (0.35 * (h - over)) / step));
      const base = wet ? WATER : GRASS;
      const high = wet ? 0 : Math.min(1, Math.max(0, h) / 6);
      const k = 4 * (j * SIDE + i);
      for (let c = 0; c < 3; c++)
        image.data[k + c] = light * (base[c] + high * (STONE[c] - base[c]));
      image.data[k + 3] = 255;
    }
  ctx.putImageData(image, 0, 0);
  ctx.fillStyle = '#3f5a33';
  for (const p of pieces)
    if (p.kind === 'trunk') {
      ctx.beginPath();
      ctx.arc((p.x + half) / step, (half - p.y) / step, 2.2 / step, 0, 2 * Math.PI);
      ctx.fill();
    }
  return { picture: canvas, across, x: 0.5, y: 0.5 };
}
