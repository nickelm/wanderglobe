/**
 * The color of the trodden ground in an earthen settlement (WP-2.210): one tone for its lanes and
 * squares, its courts, the dust on its walls' feet and the drifts against them, taken from the
 * ground it stands on. It lies between what the open ground draws there (the biome's color with
 * the moisture's tint, `landShading.ts`) and the bare soil of that climate (as the terrain colors
 * a dirt road's): on bare desert mostly the first, on green or golden ground the second.
 */
import { MAX_TILE_LEVEL, tileForDirection, TILE_TEXELS } from '../../../core/tiles';
import { cubeFaceUvToDirection, directionToCubeFace } from '../../../core/coords';
import { Vec3d } from '../../../core/vec3d';
import { COVER_TILE_LEVEL } from '../../../world/placement/cover';
import { treeDataTile } from '../../../world/placement/trees';
import { srgbToLinear } from '../../common/palette';
import { coverGround } from '../../common/terrain/placementGround';
import { colorFor } from '../../common/terrain/tileMesh';
import type { TerrainRenderer } from '../terrain/terrainRenderer';

/** Linear light. */
export type Tone = readonly [number, number, number];

/** The tone where no ground is known: pale ocher dust. */
export const PLAIN_DUST: Tone = [0.44, 0.335, 0.205];

/** Trodden earth that is seldom dry. */
export const DAMP_EARTH: Tone = [0.2, 0.135, 0.078];

/** Open ground in a wet land, until its own is known. */
const WET_GREEN: Tone = [0.13, 0.21, 0.08];

/** The green of the pack's trodden earth, from which a floor's own shade is read (linear). */
export const EARTH_GREEN = 0.19;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: Tone, b: Tone, t: number): Tone => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/**
 * Bare soil by the yearly mean temperature (°C), the moisture and the ground's aridity (0..1), as
 * the terrain colors its roads (terrainRenderer.ts).
 */
export function soilTone(temperature: number, moisture: number, aridity = 0): Tone {
  const cold = smooth(6, -2, temperature);
  const arid = smooth(0.35, 0.15, moisture) * (1 - cold);
  const red = Math.max(
    0.85 * smooth(0.3, 0.75, aridity),
    smooth(17, 24, temperature) * smooth(0.55, 0.75, moisture),
  );
  const brown = mix([0.254, 0.175, 0.098], [0.209, 0.178, 0.138], cold);
  return mix(mix(brown, [0.552, 0.356, 0.141], arid), [0.371, 0.098, 0.042], red);
}

/** A settlement's dust: as one sees it, and as the terrain takes it, before its tint for moisture. */
export interface Dust {
  seen: Tone;
  ground: Tone;
  /** What grows between the houses of a wet land, trodden now and then; as the terrain takes it. */
  green?: Tone;
}

/** The dust of ground whose open color is `open` (linear) in a climate. */
export function dustOf(
  open: Tone,
  temperature: number,
  moisture: number,
  aridity = 0,
  damp = false,
): Dust {
  const m = Math.min(1, Math.max(0, moisture * 1.6 - 0.2));
  const tint = [1.12 + (0.88 - 1.12) * m, 1.06 + (0.97 - 1.06) * m, 0.9] as const;
  const shown: Tone = [open[0] * tint[0], open[1] * tint[1], open[2] * tint[2]];
  // Green or golden growth covers the soil; sand and rock are the soil.
  const grown = smooth(-0.1, 0.04, shown[1] - shown[0] * 0.8);
  // Trodden and dried, the soil is paler than under a cart road; in a wet land it is dark with
  // rain and what rots in it, and never as red as the bare clay.
  const soil = damp
    ? mix(
        mix(soilTone(temperature, moisture, aridity), DAMP_EARTH, 0.76),
        shown,
        0.12 + 0.4 * (1 - grown),
      )
    : mix(soilTone(temperature, moisture, aridity), PLAIN_DUST, 0.28);
  const seen = damp ? soil : mix(shown, soil, 0.3 + 0.55 * grown);
  const bare = (t: Tone): Tone => [t[0] / tint[0], t[1] / tint[1], t[2] / tint[2]];
  if (!damp) return { seen, ground: bare(seen) };
  return { seen, ground: bare(seen), green: bare(mix(shown, soil, 0.22)) };
}

/** What the climate alone says of the dust at `d`, for as long as the ground is not known. */
export function climateDust(terrain: TerrainRenderer, d: Readonly<Vec3d>, damp = false): Dust {
  const c = terrain.climate.sampleAt(d);
  return dustOf(damp ? WET_GREEN : PLAIN_DUST, c[0]!, c[2]!, 0, damp);
}

/** The dust at unit direction `d`, a mean over `reach` m round it; null until its tile is in. */
export function dustAt(
  terrain: TerrainRenderer,
  d: Readonly<Vec3d>,
  reach: number,
  damp = false,
): Dust | null {
  const opts = terrain.meshOptions();
  if (!opts) return null;
  const t = tileForDirection(d, Math.min(COVER_TILE_LEVEL, MAX_TILE_LEVEL));
  const data = terrain.dataTile(treeDataTile(t));
  if (!data) {
    terrain.requestDataTile(treeDataTile(t), 1);
    return null;
  }
  const at = coverGround(t, data, opts);
  const size = TILE_TEXELS << t.level;
  const texel = ((Math.PI / 2) * opts.radius) / size;
  const uv = directionToCubeFace(d);
  const x = uv.u * size - t.x * TILE_TEXELS;
  const y = uv.v * size - t.y * TILE_TEXELS;
  const sum = [0, 0, 0];
  const p = new Vec3d();
  let n = 0;
  let aridity = 0;
  for (let j = -2; j <= 2; j++)
    for (let i = -2; i <= 2; i++) {
      const half = TILE_TEXELS - 1;
      const sx = Math.min(half, Math.max(0, Math.round(x + (i * reach) / 2 / texel)));
      const sy = Math.min(half, Math.max(0, Math.round(y + (j * reach) / 2 / texel)));
      cubeFaceUvToDirection(
        t.face,
        (t.x * TILE_TEXELS + sx) / size,
        (t.y * TILE_TEXELS + sy) / size,
        p,
      );
      const h = at.mesh(sx, sy, p);
      if (h <= 0) continue;
      const look = at.drawnMaterial(sx, sy, ...at.source(sx, sy));
      const rgb = colorFor('biome', h, look, t.level, false, opts.reliefScale);
      aridity += ((look >>> 17) & 15) / 15;
      for (let c = 0; c < 3; c++) sum[c]! += srgbToLinear(rgb[c]!);
      n++;
    }
  if (n === 0) return { seen: PLAIN_DUST, ground: PLAIN_DUST };
  const c = terrain.climate.sampleAt(d);
  return dustOf([sum[0]! / n, sum[1]! / n, sum[2]! / n], c[0]!, c[2]!, aridity / n, damp);
}
