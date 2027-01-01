import { describe, expect, it } from 'vitest';
import { buildPlaceMarks, TOWN_DOT } from '../src/render/map/overlays/placeMarks';

const settlements = {
  points: new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, -1]),
  population: new Float32Array([40, 300, 20_000, 3_000]),
};

describe('the marks of places', () => {
  it('gives each settlement but a hamlet a dot by its kind, the greater over the smaller', () => {
    const { marks } = buildPlaceMarks(settlements);
    expect(marks.map((m) => m.point)).toEqual([
      [0, 1, 0],
      [0, 0, -1],
      [0, 0, 1],
    ]);
    expect(marks.map((m) => m.length)).toEqual(
      (['village', 'town', 'city'] as const).map((k) => TOWN_DOT[k]!.size),
    );
  });

  it('sets a game’s shield in place of the settlement’s dot, in every band', () => {
    const { marks } = buildPlaceMarks(settlements, [
      { at: [0, 1, 0], name: 'Kessar', shield: 'shield-oval', color: 0x2f8a4c, settlement: 1 },
    ]);
    expect(marks.map((m) => m.shape)).toEqual(['dot', 'dot', 'shield-oval']);
    expect(marks[2]).toMatchObject({ layer: 'places', color: 0x2f8a4c });
    expect(marks[2]!.bands).toEqual(['globe', 'continent', 'region']);
  });
});
