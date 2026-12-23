import { it } from 'vitest';
import type { RigData } from '../../src/game/animation';
import { createRig } from '../../src/game/animation';
import { BODY_FRAMES } from '../../src/game/character/peoples';
import { packsFolder, RIGS_FILE, solveCanonicalRig } from './rig';
import { writeJson } from './writeJson';

/**
 * Prints how far each canonical rig is from its outfits, joint by joint, and keeps the rigs in
 * `rigCanonical.json`, for tests that have no packs.
 */
it('solves the canonical rigs', async () => {
  const kept: Record<string, RigData> = {};
  for (const frame of BODY_FRAMES) {
    const { data, residuals, lift } = await solveCanonicalRig(packsFolder(), frame);
    kept[frame] = data;
    const rig = createRig(data);
    const y = (n: string) => rig.restModelT[rig.index(n) * 3 + 1].toFixed(3);
    console.log(
      `${frame}: lift ${(lift * 1000).toFixed(1)} mm; pelvis ${y('pelvis')}, head ${y('Head')}, foot ${y('foot_l')}, ball ${y('ball_l')} m`,
    );
    for (const r of residuals)
      if (!/_r$/.test(r.bone))
        console.log(
          `  ${r.bone.padEnd(16)} ${(r.distance * 1000).toFixed(1).padStart(6)} mm ${((r.angle * 180) / Math.PI).toFixed(1).padStart(5)} deg`,
        );
  }
  await writeJson(RIGS_FILE, kept);
});
