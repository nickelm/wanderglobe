/**
 * The broken masonry of the host's sites (WP-3.18) on its own: walls, gables, towers and floors on
 * level ground, drawn on the CPU without the paint, for their shapes and what they cost.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/masonry.preview.ts
 *
 * → tools/out/masonry.png
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { hexToLinear } from '../src/render/common/models/palettes';
import { buildMasonry, Corners } from '../src/render/world/sites/masonryMesh';
import type { SiteStone } from '../src/world/sites/site';
import { draw, flatSoft, view } from './modelRaster';
import type { BuiltModel } from '../src/render/common/models/builder';
import { encodePng } from './png';

const R = 500_000;
const W = 900;
const H = 620;
type Put = [
  x: number,
  z: number,
  shape: SiteStone['shape'],
  size: [number, number, number],
  o?: Partial<SiteStone>,
];
const SHEET: { name: string; size: number; yaw: number; pitch: number; stones: Put[] }[] = [
  {
    ...{ name: 'walls', size: 26, yaw: 1.2, pitch: 0.3 },
    stones: [0, 1, 2, 3, 4, 5].map((k): Put => [
      (k % 2) * 10 - 5,
      Math.floor(k / 2) * 6 - 6,
      'wall',
      [8, k < 2 ? 1.8 : 0.8, [3.4, 2.4, 1.6, 2.2, 3, 0.9][k]!],
      { even: k === 4 },
    ]),
  },
  {
    ...{ name: 'gable', size: 24, yaw: 1.25, pitch: 0.12 },
    stones: [
      [0, 0, 'gable', [13, 1.4, 19]],
      [0, -14, 'floor', [11, 26, 0.1], { kept: 0.7 }],
    ],
  },
  {
    ...{ name: 'tower', size: 26, yaw: 1.0, pitch: 0.15 },
    stones: [
      [0, 0, 'tower', [7, 7, 20]],
      [12, 0, 'gable', [8, 1, 7]],
    ],
  },
  {
    ...{ name: 'house', size: 20, yaw: 1.1, pitch: 0.5 },
    stones: [
      [0, 5, 'wall', [6.5, 0.8, 2.6]],
      [0, -5, 'wall', [6.5, 0.8, 1.2]],
      [-3.2, 0, 'wall', [10, 0.8, 1.6], { heading: 0 }],
      [0, 0, 'floor', [5.6, 9, 0.1], { kept: 0.35 }],
      [-9, 0, 'basin', [6.4, 6.4, 1.45], { kept: 0.7 }],
    ],
  },
];

it('draws the masonry', () => {
  const img = new Uint8Array(W * 2 * H * 2 * 3);
  const stone = hexToLinear('#8C857A');
  const colors = [stone, stone.map((c) => 0.85 * c), hexToLinear('#7d7550'), stone];
  SHEET.forEach((sheet, k) => {
    const c = new Corners();
    const up = new Vec3d(0, 0, 1);
    const origin = up.clone().scale(R);
    const costs = sheet.stones.map(([x, z, shape, size, o]) => {
      const before = c.count;
      const d = new Vec3d(x / R, z / R, 1).normalize();
      const s: SiteStone = {
        dir: [d.x, d.y, d.z],
        ...{ heading: Math.PI / 2, size, lean: 0, shape, what: 'wall', ...o },
      };
      buildMasonry(c, s, 0, R, origin, () => 0);
      return `${shape} ${(c.count - before) / 3}`;
    });
    console.log(sheet.name, costs.join(', '));
    const n = c.count;
    const m = {
      position: new Float32Array(n * 3),
      normal: new Float32Array(n * 3),
      color: new Float32Array(n * 3),
      ao: new Float32Array(n).fill(1),
      triangles: n / 3,
    };
    // The raster's up is y; the place's up is z.
    for (let v = 0; v < n; v++) {
      const turn = (a: number[], to: Float32Array) =>
        to.set([a[v * 3]!, a[v * 3 + 2]!, -a[v * 3 + 1]!], v * 3);
      turn(c.position, m.position);
      turn(c.normal, m.normal);
      const base = colors[c.kind[v]!]!;
      for (let i = 0; i < 3; i++) m.color[v * 3 + i] = base[i]! * c.tone[v]!;
    }
    const built = { ...m, ...flatSoft(m.normal, m.color, m.ao) } as unknown as BuiltModel;
    const high = sheet.name === 'gable' ? 8 : sheet.name === 'tower' ? 8 : 0;
    draw(
      img,
      W * 2,
      (k % 2) * W,
      Math.floor(k / 2) * H,
      built,
      view(sheet.yaw, sheet.pitch),
      false,
      {
        ...{ w: W, h: H, center: [0, high, 0], size: sheet.size, sun: [0.5, 0.7, 0.4] },
      },
    );
  });
  const out = join(import.meta.dirname, 'out');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'masonry.png'), encodePng(W * 2, H * 2, img));
}, 120_000);
