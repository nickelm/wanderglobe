/**
 * Ground for the grown settlements' tests (P-065): plain made-up landscapes, and recorded
 * places of seed 1983 (`fixtures/grown/`, 1385, 131, 10220 and 11615 villages on
 * piles: heights in 2 cm steps, each row told by its differences, low bytes, high bytes and water,
 * gzipped).
 */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { patchHeight, patchWater } from '../src/world/settlements/grown/groundPatch';
import type { GroundPatch } from '../src/world/settlements/grown/types';
import { Style, Tier } from '../src/world/settlements/types';
import type { SettlementInput } from '../src/world/settlements/types';

export interface Site {
  input: SettlementInput;
  patch: GroundPatch;
}

/** A patch from a height function; what lies under `sea` m is water. */
export function made(half: number, height: (x: number, y: number) => number, sea = 0): GroundPatch {
  const cell = 4;
  const n = 2 * Math.ceil(half / cell) + 1;
  const x0 = (-(n - 1) / 2) * cell;
  const p: GroundPatch = {
    x0,
    y0: x0,
    cell,
    nx: n,
    ny: n,
    height: new Float32Array(n * n),
    water: new Uint8Array(n * n),
  };
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const h = height(x0 + i * cell, x0 + j * cell);
      p.height[j * n + i] = h;
      p.water[j * n + i] = h < sea ? 1 : 0;
    }
  return p;
}

const tierOf = (people: number): Tier =>
  people >= 10_000
    ? Tier.City
    : people >= 1000
      ? Tier.Town
      : people >= 100
        ? Tier.Village
        : Tier.Hamlet;

/** A settlement of so many people on a patch, on a road from west to east. */
export function place(
  key: string,
  people: number,
  patch: GroundPatch,
  more: Partial<SettlementInput> = {},
): Site {
  const radius = 26 + 9.2 * Math.sqrt(people);
  const input: SettlementInput = {
    key,
    name: 'Testby',
    center: [0, 0.6, 0.8],
    population: people,
    tier: tierOf(people),
    style: Style.Nordic,
    flavor: 0,
    outline: new Array<number>(48).fill(radius),
    arterials: [{ points: [-900, -40, -300, 10, 0, 0, 300, -25, 900, 30], roadClass: 0 }],
    rivers: [],
    coasts: [],
    port: false,
    ground: {
      height: (x, y) => patchHeight(patch, x, y),
      water: (x, y) => patchWater(patch, x, y),
    },
    ...more,
  };
  return { input, patch };
}

export const plain = (): GroundPatch =>
  made(700, (x, y) => 20 + 0.6 * Math.sin(x / 90) + 0.5 * Math.cos(y / 70));
export const hillside = (slope = 0.15): GroundPatch =>
  made(500, (x, y) => 500 * slope + 15 + slope * y + 1.2 * Math.sin(x / 60));
export const valley = (): GroundPatch => made(500, (x, y) => 30 + 0.0011 * y * y + 0.01 * x);
/** A shore to the south with a bay in it. */
export const bay = (): GroundPatch =>
  made(500, (x, y) => 0.06 * (y + 60 + 50 * Math.cos(x / 130)) + 0.4);
/** A river from north to south, 26 m wide. */
export const river = (): GroundPatch =>
  made(500, (x, y) => {
    const d = Math.abs(x - 70 - 25 * Math.sin(y / 120));
    return d < 13 ? -1.5 : Math.min(7, 0.8 + 0.09 * (d - 13));
  });

/** A recorded place of world 1983. */
export function recorded(id: number): Site & { seed: number } {
  const at = (end: string): URL => new URL(`./fixtures/grown/${id}.${end}`, import.meta.url);
  const s = JSON.parse(readFileSync(at('json'), 'utf8'));
  const raw = gunzipSync(readFileSync(at('bin')));
  const { x0, y0, cell, nx, ny, base, highWater, lakeLevel } = s.patch;
  const n = nx * ny;
  const height = new Float32Array(n);
  for (let j = 0; j < ny; j++) {
    let h = 0;
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      h += ((raw[k]! | (raw[n + k]! << 8)) << 16) >> 16;
      height[k] = base + h / 50;
    }
  }
  const water = new Uint8Array(raw.subarray(2 * n, 3 * n));
  const patch: GroundPatch = {
    ...{ x0, y0, cell, nx, ny, height, water },
    ...(highWater === undefined ? {} : { highWater }),
    ...(lakeLevel === undefined ? {} : { lakeLevel }),
  };
  const ground = {
    height: (x: number, y: number) => patchHeight(patch, x, y),
    water: (x: number, y: number) => patchWater(patch, x, y),
  };
  return { input: { ...s.input, ground }, patch, seed: s.seed };
}
