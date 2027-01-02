import { describe, expect, it } from 'vitest';
import {
  buildNearMarks,
  buildPlaceMarks,
  HAMLET_DOT,
  TOWN_DOT,
} from '../src/render/map/overlays/placeMarks';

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

  it('gives the small map the hamlets round its middle and the dots that gave way to shields', () => {
    const shield = {
      at: [0, 1, 0] as [number, number, number],
      name: 'Kessar',
      shield: 'shield-oval' as const,
      color: 0x2f8a4c,
      settlement: 1,
    };
    const near = buildNearMarks(settlements, [shield], [1, 0, 0], 0.2).marks;
    expect(near.map((m) => m.length)).toEqual([HAMLET_DOT, TOWN_DOT.village!.size]);
    expect(near.every((m) => m.layer === 'near')).toBe(true);
    // Elsewhere, and from higher up, the hamlet is not there.
    expect(buildNearMarks(settlements, [], [0, 0, 1], 0.2).marks).toEqual([]);
    expect(buildNearMarks(settlements, [shield], [1, 0, 0], 0).marks).toHaveLength(1);
  });
});
