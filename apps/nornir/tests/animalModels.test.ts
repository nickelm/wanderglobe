/** The animals' files (WP-3.22c): each is there under its content's digest, with every motion the game plays. */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { ANIMAL_FILES } from '../src/app/proving/animalFiles';
import { FILES } from '../src/app/proving/animals';
import { BEAST_IDS, BEASTS } from '../src/game/wolves';
import { ANIMAL_ASSETS, ANIMALS } from '../tools/models/animals';
import { readGlb } from '../tools/models/wolf';

const provenance = readFileSync(join(ANIMAL_ASSETS, '../PROVENANCE.md'), 'utf8');

describe('the files of the animals', () => {
  it('are those in the folder, each listed with where it came from', () => {
    const files = Object.values(ANIMAL_FILES).map((f) => basename(f));
    expect(readdirSync(ANIMAL_ASSETS).sort()).toEqual([...files].sort());
    for (const f of files) expect(provenance).toContain(f);
    for (const a of Object.values(ANIMALS)) expect(provenance).toContain(a.sha256);
  });

  it('are named by their content and hold the motions kept of each', () => {
    for (const [id, a] of Object.entries(ANIMALS)) {
      const file = basename(ANIMAL_FILES[id as keyof typeof ANIMAL_FILES]);
      const glb = gunzipSync(readFileSync(join(ANIMAL_ASSETS, file)));
      const digest = createHash('sha256').update(glb).digest('hex');
      expect(file, id).toBe(`${id}.${digest.slice(0, 10)}.glbz`);
      const { json } = readGlb(glb);
      const names = (json.animations as { name: string }[]).map((c) => c.name);
      expect(names.sort(), id).toEqual([...a.kept].sort());
    }
  });

  it('strike before a blow’s next: the attack’s impact lies within the windup at a fair pace', () => {
    for (const id of BEAST_IDS) {
      const pace = FILES[id].snap / BEASTS[id].numbers.bite.windup;
      expect(pace, id).toBeGreaterThan(0.6);
      expect(pace, id).toBeLessThan(1.5);
    }
  });
});
