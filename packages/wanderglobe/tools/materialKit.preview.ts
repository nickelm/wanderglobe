/**
 * The objects' painted kit (WP-2.55a, `src/workers/materialKit.ts`): each layer twice over
 * (so the seams show if a lattice does not wrap), as it multiplies a mid color, side by side.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/materialKit.preview.ts
 *
 * Output: tools/out/wp255/material-kit.png (plaster, stone, timber, thatch, tile, rock value,
 * rock lichen and moss, end grain), and the bake's time and the layers' means printed.
 */
import { it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MATERIAL, MATERIAL_KIT, MATERIAL_TONE_MAX, materialKit } from '../src/workers/materialKit';
import { encodePng } from './png';

const BASE: Record<number, [number, number, number]> = {
  [MATERIAL.plaster]: [0.85, 0.8, 0.72],
  [MATERIAL.stone]: [0.62, 0.58, 0.53],
  [MATERIAL.timber]: [0.52, 0.4, 0.28],
  [MATERIAL.thatch]: [0.66, 0.56, 0.35],
  [MATERIAL.tile]: [0.6, 0.35, 0.28],
  [MATERIAL.rock]: [0.55, 0.53, 0.5],
  [MATERIAL.endgrain]: [0.66, 0.53, 0.36],
};

it('draws the material kit', () => {
  const kit = materialKit();
  console.log(`material kit baked in ${kit.ms.toFixed(0)} ms`);
  const n = kit.size;
  const tile = 2 * n;
  const cols = kit.layers + 1;
  const W = cols * tile;
  const img = new Uint8Array(W * tile * 3);
  const srgb = (x: number) =>
    Math.round(255 * Math.min(1, x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055));
  for (let col = 0; col < cols; col++) {
    const layer = col === cols - 1 ? MATERIAL.rock : col;
    const masks = col === cols - 1;
    for (let j = 0; j < tile; j++) {
      for (let i = 0; i < tile; i++) {
        const o = (layer * n * n + (j % n) * n + (i % n)) * 4;
        const d = kit.data;
        let rgb: [number, number, number];
        if (masks) {
          // Lichen pale yellow-green, moss green, over gray.
          const l = d[o + 2]! / 255;
          const m = d[o + 3]! / 255;
          rgb = [0.3 + 0.3 * l - 0.15 * m, 0.3 + 0.25 * l + 0.05 * m, 0.3 - 0.1 * l - 0.2 * m];
        } else if (layer === MATERIAL.rock) {
          const t = (d[o]! / 255) * MATERIAL_TONE_MAX;
          const mo = d[o + 1]! / 255 - 0.5;
          rgb = BASE[layer]!.map((c, k) => c * t * (1 + [1, 0.85, 0.7][k]! * mo)) as typeof rgb;
        } else if (layer === MATERIAL.endgrain) {
          const t =
            (d[o]! / 255) *
            MATERIAL_TONE_MAX *
            (1 - 0.28 * (d[o + 1]! / 255)) *
            (1 - 0.45 * (d[o + 2]! / 255));
          rgb = BASE[layer]!.map((c) => c * t) as typeof rgb;
        } else {
          rgb = [0, 1, 2].map(
            (k) => BASE[layer]![k]! * (d[o + k]! / 255) * MATERIAL_TONE_MAX,
          ) as typeof rgb;
        }
        const p = (j * W + col * tile + i) * 3;
        for (let k = 0; k < 3; k++) img[p + k] = srgb(rgb[k]!);
      }
    }
  }
  const out = join(import.meta.dirname, 'out', 'wp255');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'material-kit.png'), encodePng(W, tile, img));
  console.log(
    MATERIAL_KIT.layers
      .map(
        (l, k) =>
          `${l.kind} ${l.meters} m: mean ${kit.means[k]!.map((x) => x.toFixed(3)).join(' ')}`,
      )
      .join('\n'),
  );
});
