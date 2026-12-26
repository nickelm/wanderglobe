/** What generated gear may be called, and what finery its rarity allows (P-051). */
import { describe, expect, it } from 'vitest';
import {
  deriveStyle,
  gearStream,
  generateItem,
  ITEM_TYPES,
  nameWillDo,
  phonemeNameSource,
  stubPartCatalog,
} from '../src/game/items';
import type { Rarity, TrimId } from '../src/game/items';

const SEED = 1983;
const catalog = stubPartCatalog();
/** Every type of item in one rarity, in the styles of `n` cultures. */
const lot = (rarity: Rarity, n = 6) =>
  Array.from({ length: n }, (_, c) => {
    const style = deriveStyle(SEED, `looks-${c}`);
    const names = phonemeNameSource(SEED, style.id);
    return ITEM_TYPES.flatMap(
      (type) =>
        generateItem(
          { stream: gearStream(SEED, `${c}/${type.id}`), level: 20, style, type: type.id, rarity },
          catalog,
          names,
        ) ?? [],
    );
  }).flat();

describe('names', () => {
  it('are refused where they are a real place or an ugly word, alone or inside', () => {
    // Read back from their code, as the lists are.
    for (const code of ['bG9uZG9u', 'UGFyaXM=', 'aGl0bG9u', 'QXNzYXJh'])
      expect(nameWillDo(atob(code)), code).toBe(false);
    for (const name of ['Vethral', 'Ormadun', 'Skerrin']) expect(nameWillDo(name), name).toBe(true);
    // A doubled letter hides nothing.
    expect(nameWillDo(atob('c2hoaWl0dG8='))).toBe(false);
  });

  it('of every culture will do, and are not the same few', () => {
    const all = Array.from({ length: 60 }, (_, c) => {
      const names = phonemeNameSource(SEED, `names-${c}`);
      const r = gearStream(SEED, `names/${c}`);
      return Array.from({ length: 40 }, (_, i) => names.proper(r.fork(`${i}`)));
    }).flat();
    expect(all.filter((n) => !nameWillDo(n))).toEqual([]);
    expect(all.filter((n) => n.length < 3 || n.length > 16)).toEqual([]);
    expect(new Set(all).size).toBeGreaterThan(all.length * 0.8);
  });
});

describe('trims', () => {
  const trims = (rarity: Rarity) => new Set<TrimId>(lot(rarity).map((i) => i.trim));

  it('of the finest kinds are kept for the high tiers', () => {
    for (const rarity of ['common', 'uncommon'] as const)
      expect([...trims(rarity)].filter((t) => t === 'runed' || t === 'filigree')).toEqual([]);
    expect(trims('legendary')).toContain('runed');
  });

  it('are of what can be worked so: no steel on cloth, no thread in plate', () => {
    const odd: Record<string, readonly TrimId[]> = {
      cloth: ['studded', 'filigree'],
      leather: ['filigree'],
      mail: ['stitched', 'filigree', 'runed'],
      plate: ['stitched'],
    };
    for (const rarity of ['uncommon', 'rare', 'epic', 'legendary'] as const)
      for (const i of lot(rarity)) {
        const { armorWeight } = ITEM_TYPES.find((t) => t.id === i.type)!;
        if (armorWeight) expect(odd[armorWeight], `${i.type} ${armorWeight}`).not.toContain(i.trim);
        else expect(i.trim, i.type).toBe('none');
      }
  });

  it('grow with the tier', () => {
    const share = (['common', 'uncommon', 'rare', 'epic', 'legendary'] as const).map((r) => {
      const all = lot(r).filter((i) => ITEM_TYPES.find((t) => t.id === i.type)!.trims.length > 0);
      return all.filter((i) => i.trim !== 'none').length / all.length;
    });
    share.forEach((s, i) => i > 0 && expect(s).toBeGreaterThanOrEqual(share[i - 1]));
    expect(share[0]).toBeLessThan(0.3);
    expect(share[4]).toBeGreaterThan(0.9);
  });
});
