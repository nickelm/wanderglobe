/**
 * The bridge kit: structures assembled from kit specs along a
 * deck line, and the records the alignment gives them.
 */
import { describe, expect, it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { DEG, PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { assembleBridge, placeBridge } from '../src/render/world/infra/bridgeKit';
import type { BridgeLine } from '../src/render/world/infra/bridgeKit';
import { bridgeRecords } from '../src/render/world/infra/bridgeRecords';
import { STRUCTURE } from '../src/world/networks/alignment';
import { packAlignments } from '../src/world/networks/alignments';
import { CLASS_KEYS, CROSSING_FIELDS, NETWORK } from '../src/world/networks/link';
import type { AlignedLink } from '../src/world/networks/link';
import { gnomonic } from '../src/world/networks/pieces';
import { BridgeKind } from '../src/world/graph/graph';
import type { BridgeList } from '../src/world/graph/graph';

const R = PLANET_RADIUS;
const c = latLonToDirection(30 * DEG, -10 * DEG);
const frame = gnomonic(c, R);
const line = (len: number, style: BridgeLine['style']): BridgeLine => ({
  points: [frame.toSphere(-len / 2, 0), frame.toSphere(len / 2, 0)],
  deck: [110, 112],
  ground: [104, 105],
  width: 9,
  style,
});
const count = (l: BridgeLine, model: string) =>
  placeBridge(l, R).filter((p) => p.model === model).length;

describe('the bridge kit', () => {
  it('rests a bridge on wall piers at most 35 m apart, between two abutments', () => {
    const l = line(100, 'stone');
    expect(count(l, 'bridge-pier')).toBe(2);
    expect(count(l, 'bridge-abutment')).toBe(2);
    expect(count(l, 'bridge-deck')).toBe(5);
    expect(count(l, 'bridge-parapet')).toBe(10);
    expect(count(line(30, 'timber'), 'bridge-pier')).toBe(0);
  });

  it('draws stone and timber bridges alike until the kit has arches and trestles', () => {
    for (const len of [30, 100, 190])
      expect(placeBridge(line(len, 'stone'), R)).toEqual(placeBridge(line(len, 'timber'), R));
    const models = new Set(placeBridge(line(190, 'stone'), R).map((p) => p.model));
    expect([...models].sort()).toEqual([
      'bridge-abutment',
      'bridge-deck',
      'bridge-parapet',
      'bridge-pier',
    ]);
  });

  it('merges into a geometry whose deck is at the deck elevation, within the budget', () => {
    const g = assembleBridge(line(100, 'stone'), R);
    expect(g.triangles).toBeGreaterThan(100);
    expect(g.triangles).toBeLessThanOrEqual(1500);
    // The highest point is a parapet's top, 0.9 m over the deck at its high end.
    let top = -Infinity;
    let bottom = Infinity;
    const p = new Vec3d();
    for (let i = 0; i < g.position.length; i += 3) {
      p.set(
        g.origin.x + g.position[i]!,
        g.origin.y + g.position[i + 1]!,
        g.origin.z + g.position[i + 2]!,
      );
      const h = p.length() - R;
      top = Math.max(top, h);
      bottom = Math.min(bottom, h);
    }
    expect(top).toBeGreaterThan(112.5);
    expect(top).toBeLessThan(113.2);
    // Piers reach 4 m below the lowest ground (104 m) into the bed.
    expect(bottom).toBeCloseTo(100, 1);
    for (let i = 0; i < g.normal.length; i += 3)
      expect(Math.hypot(g.normal[i]!, g.normal[i + 1]!, g.normal[i + 2]!)).toBeCloseTo(1, 4);
  });
});

describe('records', () => {
  // One link of 12 points 50 m apart: corridor, bridge (3 points), corridor, tunnel (3), corridor.
  const st = [0, 0, 3, 3, 3, 0, 0, 2, 2, 2, 0, 0].map((x) => x as number);
  const pts = st.map((_, i) => frame.toSphere(i * 50, 0));
  const link = (cls: 'main' | 'local', span: number): AlignedLink => ({
    id: 0,
    network: NETWORK.Road,
    line: 3,
    points: Float64Array.from(pts.flatMap((q) => [q.x, q.y, q.z])),
    design: Float32Array.from(st.map((_, i) => 100 + i)),
    ground: Float32Array.from(
      st.map((s) => (s === STRUCTURE.Bridge ? 80 : s === STRUCTURE.Tunnel ? 150 : 100)),
    ),
    structure: Uint8Array.from(st),
    cls: new Uint8Array(st.length).fill(CLASS_KEYS.indexOf(cls)),
    fellBack: 0,
    forced: 0,
    unrouted: 0,
    violations: 0,
    expansions: 0,
    length: 550,
    crossings: Float64Array.from([150, pts[3]!.x, pts[3]!.y, pts[3]!.z, 7, 40, span, 106, 1]),
  });

  it('finds a crossing’s bridge in the alignment record, and nothing else', () => {
    const l = link('local', 70);
    expect(l.crossings.length).toBe(CROSSING_FIELDS);
    const recs = bridgeRecords(packAlignments([l], R, { ms: 0, tiles: 0 }));
    expect(recs.length).toBe(1);
    const [bridge] = recs;
    expect(bridge!.crossing).toBe(0);
    expect(bridge!.line.points.length).toBe(5); // the run and a neighbor each side
    expect(bridge!.length).toBeCloseTo(200, 0);
    expect(bridge!.line.width).toBe(9);
  });

  it('gives an unmatched crossing the kind rule’s answer, a matched one its network kind', () => {
    const style = (cls: 'main' | 'local', span: number) =>
      bridgeRecords(packAlignments([link(cls, span)], R, { ms: 0, tiles: 0 }))[0]!.line.style;
    expect(style('local', 70)).toBe('timber');
    expect(style('main', 20)).toBe('timber');
    expect(style('main', 70)).toBe('stone');
    const al = packAlignments([link('main', 70)], R, { ms: 0, tiles: 0 });
    al.crossingBridge[0] = 0;
    const road: BridgeList = {
      cells: Int32Array.of(0),
      points: Float64Array.of(pts[3]!.x, pts[3]!.y, pts[3]!.z),
      riverWidth: Float32Array.of(40),
      road: Int32Array.of(3),
      roadClass: Uint8Array.of(0),
      kind: Uint8Array.of(BridgeKind.Timber),
      span: Float32Array.of(70),
      traffic: Float32Array.of(0),
      detour: Float32Array.of(0),
      names: ['Brann Bridge'],
    };
    expect(bridgeRecords(al, { road })[0]!.line.style).toBe('timber');
  });
});
