/**
 * The character checks (P-051), one command: skeletons, feet, clipping, states and budgets.
 * Writes `tools/out/characters/checks.md`, a JSON of each part beside it, and pictures of the
 * worst places. `tests/characterChecks.test.ts` runs short versions with bounds.
 *
 * Env: CHECKS=skeletons,feet,held,outfits,pairs,states,costs for some; the report keeps what earlier
 * runs left. OUTFITS (48), POSES a clip (2), SHARE of the poses each outfit takes (0.5),
 * PICTURES (6; 0 for none, which needs no GPU), PEOPLE for some of what is held, ONLY for the
 * outfits and pairs whose name holds it (`troll`, `robe`), TAG for another folder.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, it } from 'vitest';
import type { CharacterAssets } from '../../src/app/character/assets';
import type { MeshLibrary } from '../../src/app/character/library';
import { CLIP_ROLES } from '../../src/game/animation';
import { BODY_FRAMES, PEOPLES } from '../../src/game/character/peoples';
import { checkClothes, posesOf } from './checksClothes';
import type { ClothesCheck } from './checksClothes';
import { textureCosts, timeCosts, triangleCosts } from './checksCost';
import { drawShots } from './checksDraw';
import { blowSlides, clipSlides, moveSlides, slopeSlides } from './checksFeet';
import { allHeld } from './checksHeld';
import { assetSizes, checkSkeletons } from './checksFiles';
import { loadForChecks } from './checksLoad';
import { touchingPairs, wholeOutfits } from './checksOutfits';
import type { Outfit } from './checksOutfits';
import { report } from './checksReport';
import type { CheckResults } from './checksReport';
import { openAssets } from './figureStage';

const env = process.env;
const OUT = join(import.meta.dirname, '../out/characters', env.TAG ?? '');
const PARTS = ['skeletons', 'feet', 'held', 'outfits', 'pairs', 'states', 'costs'] as const;
const PICTURES = Number(env.PICTURES ?? 6);
const wanted = new Set(env.CHECKS?.split(',') ?? PARTS);
const file = (part: string) => join(OUT, `checks-${part}.json`);
const only = (outfits: Outfit[]) => outfits.filter((o) => o.key.includes(env.ONLY ?? ''));

let assets: CharacterAssets;
let library: MeshLibrary;
beforeAll(async () => {
  mkdirSync(OUT, { recursive: true });
  ({ assets, library } = await loadForChecks());
}, 60_000);

function save<K extends keyof CheckResults>(part: K, value: CheckResults[K]): void {
  writeFileSync(file(part), JSON.stringify(value));
  const all: CheckResults = {};
  for (const p of PARTS)
    if (existsSync(file(p))) all[p] = JSON.parse(readFileSync(file(p), 'utf8')) as never;
  writeFileSync(join(OUT, 'checks.md'), report(all));
}

/** Draws the worst places, each pair of pieces once. */
async function pictures(name: string, c: ClothesCheck, outfits: readonly Outfit[]): Promise<void> {
  const seen = new Set<string>();
  const worst = c.spots.filter((s) => {
    const key = `${s.inner}/${s.outer}`;
    return !seen.has(key) && seen.add(key);
  });
  const drawn = await openAssets('touch');
  await drawShots(
    drawn,
    worst.slice(0, PICTURES).map((s) => {
      const o = outfits.find((x) => x.key === s.outfit)!;
      const { poses } = posesOf(assets, o, Number(env.POSES ?? 2));
      return {
        ...o,
        pose: poses.find((p) => p.clip === s.clip && p.time === s.time)!,
        label: `${s.inner} through ${s.outer}, ${s.region}, ${s.clip}, ${(s.seen * 1e4).toFixed(0)} cm2`,
      };
    }),
    join(OUT, `checks-${name}.png`),
  );
}

describe('the characters', () => {
  it.runIf(wanted.has('skeletons'))('skeletons', async () => {
    save('skeletons', await checkSkeletons());
  });
  it.runIf(wanted.has('feet'))('feet', () => {
    save('feet', {
      clips: clipSlides(assets),
      moves: moveSlides(assets),
      slopes: slopeSlides(assets),
      blows: blowSlides(assets),
    });
  });
  it.runIf(wanted.has('held'))('held', async () => {
    const peoples = PEOPLES.filter((p) => env.PEOPLE?.split(',').includes(p.id) ?? true);
    save('held', await allHeld(assets, library, peoples));
  });
  it.runIf(wanted.has('states'))('states', () => {
    save(
      'states',
      BODY_FRAMES.map((frame) => ({
        frame,
        roles: CLIP_ROLES.length,
        report: assets.frames[frame].clips.report,
      })),
    );
  });
  it.runIf(wanted.has('costs'))('costs', async () => {
    const outfits = wholeOutfits(60, assets.catalog, assets.available);
    save('costs', {
      triangles: triangleCosts(assets, library, outfits),
      time: await timeCosts(assets, outfits.slice(0, 31)),
      sizes: await assetSizes(),
      textures: textureCosts(assets, outfits.slice(0, 31)),
    });
  });
  it.runIf(wanted.has('outfits'))('outfits', async () => {
    const outfits = only(wholeOutfits(Number(env.OUTFITS ?? 48), assets.catalog, assets.available));
    const found = checkClothes(assets, library, outfits, {
      most: Number(env.POSES ?? 2),
      share: Number(env.SHARE ?? 0.5),
    });
    save('outfits', found);
    if (PICTURES > 0) await pictures('outfits', found, outfits);
  });
  it.runIf(wanted.has('pairs'))('pairs', async () => {
    const outfits = only(
      BODY_FRAMES.flatMap((f, i) =>
        touchingPairs(assets.catalog.parts, assets.available, f, i ? -1 : 1),
      ),
    );
    const found = checkClothes(assets, library, outfits, { most: 2, share: 0.125 });
    save('pairs', found);
    if (PICTURES > 0) await pictures('pairs', found, outfits);
  });
});
