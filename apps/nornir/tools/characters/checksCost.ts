/** (e) What dressed characters cost (P-051): triangles, draws and the main thread's time. */
import type { CharacterAssets } from '../../src/app/character/assets';
import { CharacterFigure } from '../../src/app/character/figure';
import type { MeshLibrary } from '../../src/app/character/library';
import { buildLevel } from '../../src/app/character/merge';
import { LEVELS } from '../../src/app/character/plan';
import { setBytes, TEXTURE_SIZES } from '../../src/app/character/textures';
import { bareSurface } from './checksLoad';
import type { Outfit } from './checksOutfits';
import { peopleOf } from './checksOutfits';

export interface TriangleCost {
  key: string;
  pieces: number;
  /** Triangles at each level. */
  triangles: number[];
}

export function triangleCosts(
  assets: CharacterAssets,
  library: MeshLibrary,
  outfits: readonly Outfit[],
): TriangleCost[] {
  return outfits.map((o) => {
    const { mesh } = assets.wardrobe.plan(o.appearance, peopleOf(o), o.equipment);
    return {
      key: o.key,
      pieces: mesh.pieces.length,
      triangles: Array.from(
        { length: LEVELS },
        (_, l) => buildLevel(mesh, library, l).index.length / 3,
      ),
    };
  });
}

export interface TextureCost {
  /** Texture sets on the character that has the most, and on all of them. */
  most: number;
  all: number;
  /** What one takes on the GPU (bytes). */
  full: number;
  touch: number;
}

export function textureCosts(assets: CharacterAssets, outfits: readonly Outfit[]): TextureCost {
  const sets = outfits.map(
    (o) => assets.wardrobe.plan(o.appearance, peopleOf(o), o.equipment).sets,
  );
  return {
    most: Math.max(...sets.map((s) => s.length)),
    all: new Set(sets.flat()).size,
    full: setBytes(TEXTURE_SIZES.full),
    touch: setBytes(TEXTURE_SIZES.touch),
  };
}

export interface TimeCost {
  figures: number;
  /** One character in full detail (ms a frame), and all at the distances of a village square. */
  each: number;
  crowd: number;
  /** The 95th percentile of the crowd's frames (ms). */
  high: number;
  /** Objects drawn, and triangles at the levels the distances give. */
  draws: number;
  triangles: number;
}

const mean = (v: readonly number[]) => v.reduce((s, x) => s + x, 0) / Math.max(1, v.length);

/** The first is the player; ten stand round it, ten across the square, the rest down the street. */
const distance = (i: number) => (i === 0 ? 5 : i <= 10 ? 6 + i : i <= 20 ? 12 + i : 25 + 1.5 * i);

export async function timeCosts(
  assets: CharacterAssets,
  outfits: readonly Outfit[],
  frames = 240,
): Promise<TimeCost> {
  const surface = bareSurface(assets);
  const figures = outfits.map(
    ({ appearance, equipment }, i) =>
      new CharacterFigure(assets, surface, {
        appearance,
        equipment: { ...equipment, drawn: i % 3 === 0 },
        stagger: i,
      }),
  );
  await Promise.all(figures.map((f) => f.ready));
  figures.forEach((f, i) => {
    f.drive.velocity.forward = i % 5 === 4 ? 0 : 1 + (i % 4) * 1.5;
    f.drive.stance = i % 3 === 0 ? 'combat' : 'relaxed';
  });
  const all: number[] = [];
  for (let k = 0; k < frames + 60; k++) {
    const t0 = performance.now();
    for (let i = 0; i < figures.length; i++) {
      const f = figures[i];
      if (i % 3 === 0 && (k + i * 7) % 90 === 0)
        f.drive.events.push({ type: 'attack', windup: 0.4 });
      f.update(1 / 60, { distance: distance(i), visible: true });
    }
    if (k >= 60) all.push(performance.now() - t0);
  }
  let draws = 0;
  for (const f of figures) f.object.traverseVisible((o) => void ('geometry' in o && draws++));
  const triangles = figures.reduce((s, f) => s + f.stats.triangles, 0);
  const near: number[] = [];
  for (let k = 0; k < 90; k++) {
    const t0 = performance.now();
    for (const f of figures) f.update(1 / 60, { distance: 4, visible: true });
    if (k >= 30) near.push(performance.now() - t0);
  }
  for (const f of figures) f.dispose();
  return {
    figures: figures.length,
    each: mean(near) / figures.length,
    crowd: mean(all),
    high: [...all].sort((a, b) => a - b)[Math.floor(all.length * 0.95)],
    draws,
    triangles,
  };
}
