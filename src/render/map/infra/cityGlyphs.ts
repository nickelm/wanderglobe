/**
 * Settlement glyphs (visual-style, Settlements and Infrastructure): an oversized
 * low-poly building cluster at each settlement's center, its model and size set by
 * kind (hamlet, village, town, city; D-067). Pure TypeScript; the glyph layer draws the
 * sets.
 *
 * Cities and towns show from the Continent band, every settlement in the Region band,
 * hamlets as a house and a barn.
 * Sizes are per band, like the geographic glyphs, so a glyph keeps roughly its size
 * in pixels within its band. Each glyph turns by a heading hashed from its index.
 */
import { settlementKind } from '../../../world/graph/graph';
import type { SettlementList } from '../../../world/graph/graph';
import type { GlyphBand, GlyphSet, SettlementGlyph } from '../glyphLayout';
import { SETTLEMENT_GLYPHS } from '../glyphLayout';

/** Base width (m) of each class's glyph per band; missing classes do not show. */
export const CITY_GLYPH_WIDTH: Record<GlyphBand, Partial<Record<SettlementGlyph, number>>> = {
  continent: { town: 11e3, city: 20e3 },
  region: { hamlet: 1.1e3, village: 2e3, town: 3.6e3, city: 6.5e3 },
};

/** A heading in [0, 2π) from an index (a 32-bit integer hash). */
function hashHeading(i: number): number {
  let h = (i + 1) * 0x9e3779b1;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (((h ^ (h >>> 16)) >>> 0) / 2 ** 32) * Math.PI * 2;
}

export function settlementGlyph(population: number): SettlementGlyph {
  return settlementKind(population);
}

export function layoutCityGlyphs(
  s: SettlementList,
  heightAt: (x: number, y: number, z: number) => number,
): GlyphSet[] {
  const out: GlyphSet[] = [];
  for (const band of ['continent', 'region'] as const) {
    for (const kind of SETTLEMENT_GLYPHS) {
      const width = CITY_GLYPH_WIDTH[band][kind];
      if (!width) continue;
      const members: number[] = [];
      for (let i = 0; i < s.cells.length; i++) {
        if (settlementGlyph(s.population[i]!) === kind) members.push(i);
      }
      const position = new Float32Array(members.length * 4);
      const shape = new Float32Array(members.length * 4);
      members.forEach((i, k) => {
        const x = s.points[i * 3]!;
        const y = s.points[i * 3 + 1]!;
        const z = s.points[i * 3 + 2]!;
        position.set([x, y, z, Math.max(0, heightAt(x, y, z))], k * 4);
        shape.set([width, hashHeading(i), 0, 0], k * 4);
      });
      out.push({ kind, band, count: members.length, position, shape });
    }
  }
  return out;
}
