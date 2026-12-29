import { describe, expect, it } from 'vitest';
import { encodeSeams } from '../src/world/edits/seams';
import { STRUCTURE } from '../src/world/networks/alignment';
import { ALIGNMENT_VERSION } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { CLASS_KEYS, NETWORK } from '../src/world/networks/link';
import {
  checkLines,
  editsChecks,
  editsChecksBeside,
  recordChecks,
  tunnelSteep,
} from '../src/world/networks/worldChecks';
import { RIVER_SEGMENT_FIELDS } from '../src/world/riverIndex';
import type { TerrainEdits } from '../src/world/edits/terrainEdits';

const R = 6_371_000;

/** One road link along the equator, a point every `step` m, with the given designs and structures. */
function record(design: number[], structure: number[], step = 20): Alignments {
  const n = design.length;
  const offset = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = (i * step) / R;
    offset[i * 3] = Math.sin(a) * R;
    offset[i * 3 + 2] = Math.cos(a) * R - R;
  }
  const local = CLASS_KEYS.indexOf('local');
  return {
    version: ALIGNMENT_VERSION,
    radius: R,
    count: 1,
    network: Uint8Array.of(NETWORK.Road),
    line: Int32Array.of(0),
    offsets: Uint32Array.of(0, n),
    origin: Float64Array.of(0, 0, R),
    offset,
    design: Float32Array.from(design),
    ground: Float32Array.from(design),
    structure: Uint8Array.from(structure),
    cls: new Uint8Array(n).fill(local),
    fellBack: new Uint16Array(1),
    forced: new Uint16Array(1),
    unrouted: new Uint16Array(1),
    ms: 0,
    tiles: 0,
    crossings: new Float64Array(0),
    crossingLink: new Int32Array(0),
    crossingBridge: new Int32Array(0),
  };
}

describe('the build’s cheap checks (WP-2.99)', () => {
  it('passes a road within its grade and a tunnel at 25%', () => {
    const C = STRUCTURE.Corridor;
    const T = STRUCTURE.Tunnel;
    // 2% on the ground, 25% in the bore (5 m per 20 m), then on the ground again.
    const al = record([0, 0.4, 0.8, 5.8, 10.8, 15.8, 16.2], [C, C, C, T, T, C, C]);
    const rows = recordChecks({ alignments: al, seams: null });
    const byName = new Map(rows.map((r) => [r.check, r]));
    expect(byName.get('grades, open')!.pass).toBe(true);
    expect(byName.get('grades, tunnels')!.pass).toBe(true);
    // The bore has no seam: the seams' check names both portals missing.
    expect(byName.get('seams')!.pass).toBe(false);
    expect(byName.get('seams')!.value).toContain('0 of 2; 2, 0, 0');
  });

  it('names a road over its class’s grade and a tunnel over 25%', () => {
    const C = STRUCTURE.Corridor;
    const T = STRUCTURE.Tunnel;
    // 20% on the ground (local's maximum is 12%), 30% in the bore.
    const al = record([0, 4, 8, 14, 20, 24], [C, C, T, T, C, C]);
    const rows = recordChecks({ alignments: al, seams: encodeSeams([]) });
    const byName = new Map(rows.map((r) => [r.check, r]));
    expect(byName.get('grades, open')!.pass).toBe(false);
    expect(byName.get('grades, open')!.value).toContain('links 0');
    expect(byName.get('grades, tunnels')!.pass).toBe(false);
    const t = tunnelSteep(al, 0.25);
    expect(t.over).toBeGreaterThan(19);
    expect(t.links[0]![0]).toBe(0);
    expect(t.steepest).toBeCloseTo(0.3, 3);
    const lines = checkLines(rows);
    expect(lines[0]).toMatch(/^Checks: 0 of 3 pass/);
    expect(lines.filter((l) => l.includes('FAIL'))).toHaveLength(3);
  });

  it('finds the same beside a page in use as in one go, and stops when told', async () => {
    // A river of 3,000 pieces along the equator, whose bed something raises now and then.
    const n = 3000;
    const data = new Float64Array(n * RIVER_SEGMENT_FIELDS);
    for (let i = 0; i < n; i++) {
      const [a, b] = [(i * 40) / R, ((i + 1) * 40) / R];
      data.set(
        [Math.sin(a), 0, Math.cos(a), Math.sin(b), 0, Math.cos(b), 30, 30, 5, 5, 4, 4],
        i * RIVER_SEGMENT_FIELDS,
      );
    }
    const input = {
      alignments: record([0, 0.4], [STRUCTURE.Corridor, STRUCTURE.Corridor]),
      edits: {
        radius: R,
        tileLists: () => [],
        carved: (_: unknown, h: number) => h,
        apply: (d: { x: number }, h: number) => h + (Math.floor(d.x * 1e5) % 7 === 0 ? 0.5 : 0),
      } as unknown as TerrainEdits,
      channels: { count: n, data, fields: RIVER_SEGMENT_FIELDS },
      base: () => 20,
      deform: null,
    };
    const rows = editsChecks(input).map((r) => ({ ...r, ms: 0 }));
    expect(rows.map((r) => r.check)).toEqual(['channels', 'cover', 'folding']);
    expect(rows[0]!.pass).toBe(false);
    let turns = 0;
    const count = setInterval(() => turns++, 5);
    const beside = await editsChecksBeside(input, () => false);
    clearInterval(count);
    expect(beside!.map((r) => ({ ...r, ms: 0 }))).toEqual(rows);
    // The page had its turns in between.
    expect(turns).toBeGreaterThan(1);
    expect(await editsChecksBeside(input, () => true)).toBeNull();
  });
});
