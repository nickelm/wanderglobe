import { beforeAll, describe, expect, it } from 'vitest';
import { cubeFaceUvToDirection } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { bridgeFields, bridgeSpan } from '../src/world/graph/bridges';
import type { WorldGraph } from '../src/world/graph/graph';
import { riverWidth } from '../src/world/rivers';
import { RIVER_SEGMENT_FIELDS } from '../src/world/riverIndex';
import { bankfullDischarge, channelWidth } from '../src/world/water/hydraulics';
import { waterOnGraph } from '../src/world/water/onGraph';
import { segmentDistance } from '../src/world/water/segmentBins';
import { EX, EX_FLAGS, EXTRA_FIELDS } from '../src/world/water/types';
import { WaterIndex } from '../src/world/water/waterIndex';
import { Vec3d } from '../src/core/vec3d';
import { waterInput } from './helpers/waterInput';

const input = waterInput();
const { n, radius, rivers } = input;
const { discharge } = input.drainage;

function center(c: number): [number, number, number] {
  const f = Math.floor(c / (n * n)) as CubeFace;
  const d = cubeFaceUvToDirection(f, ((c % n) + 0.5) / n, (Math.floor(c / n) % n) / n + 0.5 / n);
  return [d.x, d.y, d.z];
}

/** A graph with a bridge and a crossing site at each of `cells`, at the coarse pass's widths. */
function graphAt(cells: number[]) {
  const sites = () => ({
    cells: Int32Array.from(cells),
    points: Float64Array.from(cells.flatMap(center)),
    riverWidth: Float32Array.from(cells, (c) => riverWidth(discharge[c]!)),
  });
  const count = cells.length;
  const bridges = {
    ...sites(),
    road: new Int32Array(count),
    roadClass: new Uint8Array(count),
    ...bridgeFields(count),
  };
  bridges.span = Float32Array.from(bridges.riverWidth, (w) => bridgeSpan(w));
  return {
    resolution: n,
    radius,
    water: [] as WorldGraph['water'],
    bridges,
    crossings: { ...sites(), score: new Float32Array(count).fill(0.5) },
  };
}

/** Every eighth cell of the rivers, off their lakes and mouths. */
const onRivers: number[] = [];
for (let k = 0; k < rivers.count; k++)
  for (let i = rivers.offsets[k]! + 4; i < rivers.offsets[k + 1]! - 4; i += 8)
    if (!(input.drainage.lakeDepth[rivers.cells[i]!]! > 0)) onRivers.push(rivers.cells[i]!);
/** A cell in the open sea. */
const atSea = input.height.indexOf(Math.min(...input.height));

let water: WaterIndex;
beforeAll(() => {
  water = new WaterIndex(input, {});
}, 60_000);

describe('the water plan on the world graph (D-1003)', () => {
  it('gives the graph every place of the plan, as plain values', () => {
    const g = graphAt(onRivers);
    waterOnGraph(g, water, discharge);
    expect(g.water.length).toBeGreaterThan(10);
    expect(g.water).toEqual(water.places);
    expect(structuredClone(g)).toEqual(g);
    expect(JSON.parse(JSON.stringify(g.water))).toEqual(g.water);
  });

  it('gives bridges and crossing sites the width of a planned reach near them', () => {
    const g = graphAt(onRivers);
    waterOnGraph(g, water, discharge);
    const { data } = water.segments;
    const cell = ((Math.PI / 2) * radius) / n;
    const at = new Vec3d();
    let near = 0;
    onRivers.forEach((c, i) => {
      const w = g.bridges.riverWidth[i]!;
      at.set(...center(c));
      for (let s = 0; s < water.segments.count; s++) {
        const o = s * RIVER_SEGMENT_FIELDS;
        if (Math.fround((data[o + 6]! + data[o + 7]!) / 2) !== w) continue;
        if ((water.source.extra[s * EXTRA_FIELDS + EX.type]! & EX_FLAGS.drowned) !== 0) continue;
        if (segmentDistance(data, s, at, radius) > cell) continue;
        near++;
        break;
      }
      expect(g.bridges.span[i], `site ${i}`).toBeCloseTo(bridgeSpan(w), 3);
    });
    expect(onRivers.length).toBeGreaterThan(20);
    expect(near).toBe(onRivers.length);
    expect(g.crossings.riverWidth).toEqual(g.bridges.riverWidth);
  });

  it('finds the river the site is on, not a brook that joins it', () => {
    const g = graphAt(onRivers);
    waterOnGraph(g, water, discharge);
    // Twice the discharge is seldom a narrower river: the widths keep the discharges' order.
    let kept = 0;
    let pairs = 0;
    for (let a = 0; a < onRivers.length; a++)
      for (let b = 0; b < onRivers.length; b++) {
        if (!(discharge[onRivers[a]!]! > 4 * discharge[onRivers[b]!]!)) continue;
        pairs++;
        if (g.bridges.riverWidth[a]! > g.bridges.riverWidth[b]!) kept++;
      }
    expect(pairs).toBeGreaterThan(20);
    expect(kept / pairs).toBeGreaterThan(0.85);
  });

  it('gives a site with no river of its size near the width of its discharge', () => {
    // One in the open sea, and one whose cell carries far more than any river there.
    const g = graphAt([atSea, onRivers[0]!]);
    const q = new Float32Array(discharge.length).fill(40);
    q[onRivers[0]!] = 1e5;
    waterOnGraph(g, water, q);
    expect(g.crossings.riverWidth[0]).toBeCloseTo(channelWidth(bankfullDischarge(40)), 3);
    expect(g.crossings.riverWidth[1]).toBeCloseTo(channelWidth(bankfullDischarge(1e5)), 2);
  });

  it('changes nothing a second time, and goes without a trace', () => {
    const before = graphAt(onRivers);
    const g = graphAt(onRivers);
    waterOnGraph(g, water, discharge);
    const once = structuredClone(g);
    waterOnGraph(g, water, discharge);
    expect(g).toEqual(once);
    waterOnGraph(g, null, discharge);
    expect(g).toEqual(before);
  });
});
