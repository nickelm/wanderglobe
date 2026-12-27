/** A made-up plain that carries one mesa country (WP-2.155), for the tests of the big forms. */
import { cubeFaceUvToDirection } from '../src/core/coords';
import { TILE_STRIDE } from '../src/core/tiles';
import { Biome } from '../src/world/biomes';
import type { BigFormsInput } from '../src/world/forms/bigForms';
import type { GeologyRecord } from '../src/world/geology/record';
import { RockKind } from '../src/world/geology/rocks';

export const R = 500_000;
const N = 256;
export const CELLS = 6 * N * N;

/** Level beds everywhere: `cap` 300 m thick over 400 m of `soft`, their contact at `contact` m. */
export function record(cap: RockKind, soft: RockKind, contact: number): GeologyRecord {
  const n = 8;
  const cells = 6 * n * n;
  return {
    seed: 'forms',
    radius: R,
    n,
    domain: new Uint16Array(cells),
    domainCount: 1,
    domainColumn: Uint16Array.of(0),
    domainSetting: Uint8Array.of(7),
    domainAnchor: Float64Array.of(0, 0, 1),
    domainDatum: Float32Array.of(contact + 300),
    domainDip: Float32Array.of(0.0006, 0, 0),
    domainFoldAxis: Float32Array.of(1, 0, 0),
    domainFoldAmp: Float32Array.of(0),
    domainFoldWave: Float32Array.of(1000),
    domainFoldPhase: Float32Array.of(0),
    columnCount: 1,
    columnStart: Uint16Array.of(0),
    columnLength: Uint8Array.of(3),
    unitCount: 3,
    unitRock: Uint8Array.of(cap, soft, RockKind.Granite),
    unitThickness: Float32Array.of(300, 400, 1e9),
    unitBed: Float32Array.of(4, 1, 100),
    unitHardness: Float32Array.of(1, 1, 1),
    unitTint: Uint8Array.of(3, 1, 0),
    intrusionCount: 0,
    cellIntrusion: new Uint16Array(cells * 4),
    structure: new Float32Array(cells),
    cover: new Uint8Array(cells),
    coverDepth: new Float32Array(cells),
  } as unknown as GeologyRecord;
}

/** A plain at 60 m, dry in one round of ground of 30 km, with a road through its middle. */
export const MIDDLE = cubeFaceUvToDirection(4, 0.47, 0.52);
export function mesaPlain(o: Partial<BigFormsInput> = {}): BigFormsInput {
  const biome = new Uint8Array(CELLS).fill(Biome.TemperateGrassland);
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++)
      if (cubeFaceUvToDirection(4, (i + 0.5) / N, (j + 0.5) / N).distanceTo(MIDDLE) * R < 30_000)
        biome[(4 * N + j) * N + i] = Biome.HotDesert;
  const road: number[] = [];
  for (let k = 0; k <= 40; k++) {
    const d = cubeFaceUvToDirection(4, 0.44 + k * 0.0015, 0.52);
    road.push(d.x, d.y, d.z);
  }
  return {
    seed: 'forms',
    radius: R,
    n: N,
    height: new Float32Array(CELLS).fill(60),
    biome,
    forest: new Uint8Array(CELLS),
    lakeDepth: new Float32Array(CELLS),
    geology: record(RockKind.Sandstone, RockKind.Shale, 170),
    settlements: { points: new Float64Array(0) },
    settlementRadius: () => 0,
    roads: { count: 1, offsets: [0, 41], points: road },
    bare: (keys) =>
      Promise.resolve(
        keys.map((key) => ({
          key,
          height: new Float32Array(TILE_STRIDE * TILE_STRIDE).fill(60),
        })),
      ),
    channels: () => [],
    ...o,
  };
}
