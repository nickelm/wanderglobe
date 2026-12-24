/** (c) The clipping check over many outfits, summed up by the pieces that meet (P-051). */
import type { CharacterAssets } from '../../src/app/character/assets';
import { sizeOf } from '../../src/app/character/carriage';
import type { MeshLibrary } from '../../src/app/character/library';
import { checkClipping, posesOn } from './checksClip';
import type { CheckPose, Through } from './checksClip';
import { usedClips } from './checksLoad';
import type { Outfit } from './checksOutfits';
import { peopleOf } from './checksOutfits';

export interface HotSpot extends Through {
  /** The outfit it was worst on, and on how many it showed. */
  outfit: string;
  on: number;
}

export interface OutfitClip {
  key: string;
  /** The visible area over all pieces: a pose's mean, and the worst pose (m²). */
  mean: number;
  worst: number;
  clip: string;
}

export interface ClothesCheck {
  outfits: OutfitClip[];
  spots: HotSpot[];
  poses: number;
  seconds: number;
}

/** The pose an outfit is judged against, and those it is looked at in. */
export function posesOf(
  assets: CharacterAssets,
  o: Outfit,
  most: number,
  every = 0.6,
): { stand: CheckPose; poses: CheckPose[] } {
  const f = assets.frames[o.appearance.body.frame];
  const people = peopleOf(o);
  // Legs and arms apart: what hangs beside them is not told to lie over them.
  const idle = { clip: f.clips.get('locomotion.alert')!, times: [0] };
  const robed = o.equipment.items.chest?.type === 'robe';
  const [stand] = posesOn(f, [idle], o.appearance, people, robed);
  return { stand, poses: posesOn(f, usedClips(f.clips, most, every), o.appearance, people, robed) };
}

/** Less than this in the worst pose nobody sees (m²). */
const SHOWS = 3e-4;

export function checkClothes(
  assets: CharacterAssets,
  library: MeshLibrary,
  outfits: readonly Outfit[],
  {
    most = 2,
    every = 0.6,
    share = 1,
    level = 0,
    /** Which of them are looked at: each keeps the poses it has among all of them. */
    only = (_o: Outfit): boolean => true,
  } = {},
): ClothesCheck {
  const t0 = performance.now();
  const spots = new Map<string, HotSpot>();
  let poses = 0;
  const rows = outfits.flatMap((o, i): OutfitClip[] => {
    if (!only(o)) return [];
    const all = posesOf(assets, o, most, every);
    // A share of the poses, others for each outfit.
    const some =
      share < 1 ? all.poses.filter((_, k) => (k + i) % Math.round(1 / share) === 0) : all.poses;
    poses += some.length;
    const plan = assets.wardrobe.plan(o.appearance, peopleOf(o), o.equipment);
    const { rig, measures } = assets.frames[o.appearance.body.frame];
    const size = sizeOf(o.appearance, measures);
    const r = checkClipping(plan, library, rig, all.stand, some, size, level);
    for (const f of r.found) {
      if (f.seen < SHOWS) continue;
      const key = `${f.inner}/${f.outer}/${f.region}`;
      const was = spots.get(key);
      if (!was || f.seen > was.seen)
        spots.set(key, { ...f, outfit: o.key, on: (was?.on ?? 0) + 1 });
      else was.on++;
    }
    let worst = 0;
    r.byPose.forEach((v, k) => (worst = v > r.byPose[worst] ? k : worst));
    return [
      {
        key: o.key,
        mean: r.byPose.reduce((s, v) => s + v, 0) / Math.max(1, some.length),
        worst: r.byPose[worst] ?? 0,
        clip: some[worst] ? `${some[worst].clip} at ${some[worst].time.toFixed(2)} s` : '',
      },
    ];
  });
  return {
    outfits: rows,
    spots: [...spots.values()].sort((a, b) => b.seen - a.seen),
    poses,
    seconds: (performance.now() - t0) / 1000,
  };
}
