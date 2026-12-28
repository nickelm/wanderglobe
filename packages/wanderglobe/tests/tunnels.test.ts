/**
 * Carved tunnels (WP-2.2e): the records the alignment gives them, where their portals
 * stand, the bore along the design line in chunks, the torches, and the mouths' lists in
 * the terrain's road buffers. The terrain's discard itself runs on the GPU
 * (tests/gpu/tunnelHole.test.ts).
 */
import { describe, expect, it } from 'vitest';
import { tileForDirection } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { RiverTables } from '../src/render/common/water/riverTables';
import {
  boreRings,
  buildTunnelChunk,
  chunksNear,
  dressingParts,
  PAVING,
  PORTAL_DEPTH,
  portalPlacement,
  roughRing,
  THROAT,
  tunnelChunks,
  tunnelKey,
} from '../src/render/world/infra/tunnelKit';
import {
  crownHeight,
  CUTTING,
  torchLayout,
  TUNNEL,
  tunnelFloor,
  tunnelFrame,
  tunnelMouthSegments,
  tunnelPoint,
  tunnelRecords,
} from '../src/world/networks/tunnels';
import { OPENING } from '../src/world/edits/openings';
import type { TunnelRecord } from '../src/world/networks/tunnels';
import { mouthBuffer, TunnelTables } from '../src/render/world/infra/tunnelTables';
import { MATERIAL } from '../src/workers/materialKit';
import { InfraScene } from '../src/render/world/infra/infraScene';
import {
  corridorAt,
  CORRIDOR_BANKS,
  corridorSegments,
  CORRIDOR_SEGMENT_FIELDS,
} from '../src/world/edits/corridor';
import { terrainEditsFor } from '../src/world/edits/assemble';
import { STRUCTURE } from '../src/world/networks/alignment';
import {
  alignmentCorridors,
  CLASS_PRIORITY,
  MOUTH,
  mouthTerraform,
  tunnelMouths,
} from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { mouthCut, prepareMouth } from '../src/world/edits/mouth';
import { FORMATION_HALF_WIDTH } from '../src/world/networks/pieces';
import { frame, R, sampleAlignments, STRAIGHT, WINDING } from './helpers/tunnelSample';
import type { SampleRoad } from './helpers/tunnelSample';

/** A long winding main road under a mountain: a tunnel of several kilometers. */
const LONG: SampleRoad = {
  from: -3000,
  to: 3000,
  y: (x) => 60 * Math.sin(x / 140),
  ground: (x) => 100 + 300 * Math.exp(-((x / 2600) ** 4)),
  design: () => 100,
};

/** The edited terrain's height (m) at a unit direction: the ground under the corridor edits. */
function editedHeight(al: Alignments, road: SampleRoad, d: Vec3d, x: number, y: number): number {
  const corridors = alignmentCorridors(al, null);
  const seg = corridorSegments(corridors);
  const ids: number[][] = corridors.map(() => []);
  for (let s = 0; s < seg.length / CORRIDOR_SEGMENT_FIELDS; s++)
    ids[seg[s * CORRIDOR_SEGMENT_FIELDS + 14]!]!.push(s);
  // The mouths' terraform (D-475) over the corridors, as applyTo composes them.
  const mouths = mouthTerraform(al).map((m) => prepareMouth(m, R));
  let h = road.ground(x, y);
  for (const list of ids) {
    const e = corridorAt(seg, list, d, h, R);
    if (e) h += (e.target - h) * e.weight;
  }
  for (const m of mouths) h = mouthCut(m, d, h, R);
  return h;
}

describe('tunnel records', () => {
  it('finds each run of tunnel points, with its line and its class', () => {
    const al = sampleAlignments(STRAIGHT);
    const recs = tunnelRecords(al);
    expect(recs).toHaveLength(1);
    const t = recs[0]!;
    expect(al.structure[t.i0]).toBe(STRUCTURE.Corridor);
    expect(al.structure[t.i1]).toBe(STRUCTURE.Corridor);
    for (let i = t.i0 + 1; i < t.i1; i++) expect(al.structure[i]).toBe(STRUCTURE.Tunnel);
    expect(t.main).toBe(true);
    expect(t.halfWidth).toBe((8 + TUNNEL.margin) / 2);
    // The line's arc lengths are its 10 m steps.
    expect(Math.abs(t.s.at(-1)! - (t.i1 - t.i0) * 10)).toBeLessThan(0.5);
    const local = tunnelRecords(sampleAlignments({ ...STRAIGHT, cls: 'local' }))[0]!;
    expect(local.halfWidth).toBe((5 + TUNNEL.margin) / 2);
    expect(crownHeight(local.halfWidth)).toBeCloseTo(6, 6);
  });

  it('stands each portal where the cutting’s round end still holds the opening’s width', () => {
    for (const road of [STRAIGHT, WINDING]) {
      const al = sampleAlignments(road);
      const t = tunnelRecords(al)[0]!;
      const w = FORMATION_HALF_WIDTH.main;
      const foot = Math.sqrt(w * w - (t.halfWidth + TUNNEL.holeMargin) ** 2);
      expect(t.portals[0]).toBeCloseTo(t.s[1]! + foot, 6);
      expect(t.portals[1]).toBeCloseTo(t.s.at(-1)! - foot, 6);
      for (const [face, dir] of [
        [t.portals[0], 1],
        [t.portals[1], -1],
      ] as const) {
        const ground = (s: number, u: number) => {
          const { r } = tunnelFrame(t, s);
          const d = tunnelPoint(t, s, R).addScaled(r, u).normalize();
          const [x, y] = frame.toPlane(d);
          return editedHeight(al, road, d, x, y) - tunnelFloor(t, s);
        };
        // The formation at the face, across the opening; the cone rising behind it, over
        // the crown within the mouth's opening.
        for (const u of [-t.halfWidth, 0, t.halfWidth]) expect(ground(face, u)).toBeLessThan(0.05);
        expect(ground(face - dir * 2, 0)).toBeLessThan(0.05);
        expect(ground(face + dir * (w - foot + 3), 0)).toBeGreaterThan(2.5);
        expect(ground(face + dir * TUNNEL.open, 0)).toBeGreaterThan(crownHeight(t.halfWidth));
      }
    }
  });
});

describe('the bore', () => {
  const al = sampleAlignments(WINDING);
  const t = tunnelRecords(al)[0]!;

  it('follows the design line: floors at its elevation, walls about its axis', () => {
    const key = 12345;
    let floors = 0;
    for (const c of tunnelChunks(t, 0, R)) {
      const g = buildTunnelChunk(t, c, R, key);
      const p = new Vec3d();
      for (let v = 0; v < g.triangles * 3; v++) {
        const [s, u, h] = [g.bore[v * 3]!, g.bore[v * 3 + 1]!, g.bore[v * 3 + 2]!];
        p.set(
          g.origin.x + g.position[v * 3]!,
          g.origin.y + g.position[v * 3 + 1]!,
          g.origin.z + g.position[v * 3 + 2]!,
        );
        // Every vertex is where its bore coordinates say, in the frame at its arc length.
        const { r } = tunnelFrame(t, s);
        const want = tunnelPoint(t, s, R, h).addScaled(r, u);
        if (s >= t.portals[0] && s <= t.portals[1] && Math.abs(u) <= t.halfWidth + 1.5) {
          // Parts (the portals' linings) take the frame at their middle: within a winding bore's turn.
          expect(p.distanceTo(want)).toBeLessThan(0.8);
        }
        if (Math.abs(h) < 1e-4 && s > t.portals[0] && s < t.portals[1]) {
          floors++;
          expect(p.length() - R - tunnelFloor(t, s)).toBeCloseTo(0, 1);
        }
        // Inside the profile's rough envelope.
        // The jambs stand a meter into the ground (on its grade), the paving's skirts
        // `PAVING.skirt` m under the floor (WP-2.97a).
        expect(h).toBeGreaterThan(-PAVING.skirt - 0.6);
        // Under the portal's cornice, 8.8 m up.
        expect(h).toBeLessThan(8.9);
      }
    }
    expect(floors).toBeGreaterThan(0);
  });

  it('runs its rough rings between the linings and meets them unjittered', () => {
    const { lining, s } = boreRings(t);
    expect(lining).toBe(PORTAL_DEPTH);
    expect(s[0]).toBeCloseTo(t.portals[0] + lining - 0.5, 6);
    expect(s.at(-1)).toBeCloseTo(t.portals[1] - lining + 0.5, 6);
    for (let k = 1; k < s.length; k++) expect(s[k]! - s[k - 1]!).toBeLessThanOrEqual(TUNNEL.ring);
    // A tunnel shorter than two linings has none: its linings meet in the middle.
    const short = { ...t, portals: [100, 116] as [number, number], length: 16 };
    expect(boreRings(short).s).toEqual([]);
    expect(boreRings(short).lining).toBe(8);
  });

  it("holds its first rings in each lining's chord frame, just outside the opening (D-463)", () => {
    // The throat: the lining is a straight tube on its middle station's frame while the
    // bore curves, so the rock's first ring runs in that frame, THROAT.margin outside
    // the spec's opening — no window at the lining's rim, no face coinciding with the
    // soffit — and past the throat the rings are the bore's own curve again.
    const key = tunnelKey(1983, t);
    const rings = boreRings(t);
    const chunks = tunnelChunks(t, 0, R);
    for (const mouth of [0, 1] as const) {
      const face = t.portals[mouth]!;
      const dir = mouth === 0 ? 1 : -1;
      const c = chunks[mouth === 0 ? 0 : chunks.length - 1]!;
      const g = buildTunnelChunk(t, c, R, key);
      const place = portalPlacement(t, face, dir, rings.lining, R);
      const sMid = face + (dir * rings.lining) / 2;
      // The lining's frame: the placement's axes, the across one unscaled and the along
      // one turned to the bore's arc (the placement runs into the hill at an exit).
      const right = place.x.clone().normalize();
      const up = place.y.clone();
      const along = place.z.clone().scale(dir).normalize();
      const inLining = (v: number, s: number, u: number, h: number) => {
        const p = new Vec3d(
          g.origin.x + g.position[v * 3]!,
          g.origin.y + g.position[v * 3 + 1]!,
          g.origin.z + g.position[v * 3 + 2]!,
        );
        return p
          .clone()
          .sub(place.at)
          .addScaled(along, -(s - sMid))
          .addScaled(right, -u)
          .addScaled(up, -h)
          .length();
      };
      const first = mouth === 0 ? rings.s[0]! : rings.s.at(-1)!;
      let ring = 0;
      let crown = 0;
      let walls = 0;
      for (let v = 0; v < g.triangles * 3; v++) {
        if (g.material[v] !== MATERIAL.bore) continue;
        const [s, u, h] = [g.bore[v * 3]!, g.bore[v * 3 + 1]!, g.bore[v * 3 + 2]!];
        if (Math.abs(s - first) >= 1e-4) continue;
        // In the lining's own frame, at the profile the vertex records.
        expect(inLining(v, s, u, h)).toBeLessThan(5e-3);
        if (Math.abs(u) < 0.5) {
          // The crown: the margin straight up.
          expect(h - crownHeight(t.halfWidth)).toBeCloseTo(THROAT.margin, 2);
          crown++;
        } else if (Math.abs(u) > t.halfWidth - 0.5) {
          // The walls: the margin straight out.
          expect(Math.abs(u) - t.halfWidth).toBeCloseTo(THROAT.margin, 2);
          walls++;
        }
        ring++;
      }
      expect(ring).toBeGreaterThan(10);
      expect(crown).toBeGreaterThan(2);
      expect(walls).toBeGreaterThan(4);
    }
    // Between the throats the blend is the identity: a ring well inside is the plain
    // placement of its rough profile, to the vertex.
    const kMid = Math.floor(rings.s.length / 2);
    const sMid = rings.s[kMid]!;
    const fr = tunnelFrame(t, sMid);
    const rough = roughRing(key, t.halfWidth, kMid, rings.s.length - 1, sMid);
    const plain = rough.map(([u, v, ds]) =>
      tunnelPoint(t, sMid, R, v).addScaled(fr.r, u).addScaled(fr.f, ds),
    );
    const cMid = chunks.find((c) => c.r0 <= kMid && kMid <= c.r1)!;
    const gMid = buildTunnelChunk(t, cMid, R, key);
    let hits = 0;
    for (let v = 0; v < gMid.triangles * 3; v++) {
      if (gMid.material[v] !== MATERIAL.bore) continue;
      const s = gMid.bore[v * 3]!;
      if (Math.abs(s - sMid) >= 0.45) continue;
      const p = new Vec3d(
        gMid.origin.x + gMid.position[v * 3]!,
        gMid.origin.y + gMid.position[v * 3 + 1]!,
        gMid.origin.z + gMid.position[v * 3 + 2]!,
      );
      expect(plain.some((w) => w.distanceTo(p) < 1e-3)).toBe(true);
      hits++;
    }
    expect(hits).toBeGreaterThanOrEqual(30);
  });

  it('is seeded: the same key builds the same rock, another key other rock', () => {
    const [c] = tunnelChunks(t, 0, R);
    const a = buildTunnelChunk(t, c!, R, tunnelKey(1983, t));
    const b = buildTunnelChunk(t, c!, R, tunnelKey(1983, t));
    const other = buildTunnelChunk(t, c!, R, tunnelKey(4, t));
    expect(a.position).toEqual(b.position);
    expect(a.position).not.toEqual(other.position);
  });

  it('shades smooth inside: one normal and one color per shared vertex of the rock', () => {
    // D-424: the bore's rock reads smooth from inside. A vertex's ring normal and its
    // patch color are the same for every triangle sharing it, so no mesh line steps
    // inside; the kit parts among the rock (the linings' blocks) keep their faces' own.
    const [c] = tunnelChunks(t, 0, R);
    const g = buildTunnelChunk(t, c!, R, tunnelKey(1983, t));
    const normals = new Map<string, Set<string>>();
    const colors = new Map<string, Set<string>>();
    const seen = (m: Map<string, Set<string>>, k: string, v: string) => {
      let s = m.get(k);
      if (!s) m.set(k, (s = new Set()));
      s.add(v);
    };
    let rock = 0;
    for (let v = 0; v < g.triangles * 3; v++) {
      if (g.material[v] !== MATERIAL.bore) continue;
      rock++;
      const at = (a: ArrayLike<number>) =>
        [a[v * 3], a[v * 3 + 1]!, a[v * 3 + 2]!].map((x) => x.toFixed(4)).join();
      seen(
        normals,
        [g.position[v * 3], g.position[v * 3 + 1], g.position[v * 3 + 2]].join(),
        at(g.normal),
      );
      seen(
        colors,
        [g.position[v * 3], g.position[v * 3 + 1], g.position[v * 3 + 2]].join(),
        at(g.color),
      );
    }
    expect(rock).toBeGreaterThan(100);
    for (const [p, ns] of normals) expect(ns.size, `at ${p}`).toBe(1);
    for (const cs of colors.values()) expect(cs.size).toBe(1);
  });
});

describe('chunks', () => {
  const al = sampleAlignments(LONG);
  const t = tunnelRecords(al)[0]!;
  const chunks = tunnelChunks(t, 0, R);

  it('cut a long tunnel into contiguous pieces of about TUNNEL.chunk m, portals at its ends', () => {
    expect(t.length).toBeGreaterThan(3000);
    expect(chunks.length).toBeGreaterThan(t.length / (TUNNEL.chunk + TUNNEL.ring));
    expect(chunks[0]!.s0).toBe(t.portals[0]);
    expect(chunks.at(-1)!.s1).toBe(t.portals[1]);
    chunks.forEach((c, i) => {
      expect(c.entry).toBe(i === 0);
      expect(c.exit).toBe(i === chunks.length - 1);
      expect(c.s1 - c.s0).toBeLessThan(TUNNEL.chunk + PORTAL_DEPTH + 2 * TUNNEL.ring);
      if (i > 0) expect(c.s0).toBe(chunks[i - 1]!.s1);
      expect(c.r1).toBeGreaterThan(c.r0);
    });
  });

  it('are built only within range of the camera', () => {
    const range = 2500;
    const near = (s: number, up = 0) =>
      chunksNear(chunks, tunnelPoint(t, s, R, up).normalize(), range, R);
    const atEntry = near(t.portals[0] - 50);
    expect(atEntry).toContain(0);
    expect(atEntry.length).toBeLessThan(chunks.length);
    for (const i of atEntry) expect(chunks[i]!.s0 - t.portals[0]).toBeLessThan(range + 500);
    // From the middle, the chunks about it; far from the tunnel, none.
    const mid = near((t.portals[0] + t.portals[1]) / 2);
    expect(mid).not.toContain(0);
    expect(mid).not.toContain(chunks.length - 1);
    const away = tunnelPoint(t, t.portals[0], R).normalize();
    const { f } = tunnelFrame(t, t.portals[0]);
    away.addScaled(f, -(range + 3000) / R).normalize();
    expect(chunksNear(chunks, away, range, R)).toEqual([]);
  });

  it('carry their torches and portals once each, at a budget in line with the bridge kit', () => {
    const layout = torchLayout(t);
    let flames = 0;
    let tris = 0;
    for (const c of chunks) {
      const g = buildTunnelChunk(t, c, R, 7);
      flames += g.flames.triangles / 10;
      tris += g.triangles;
    }
    // Every wall torch and the two at each portal, one flame each.
    expect(flames).toBe(layout.count + 4);
    // About 10–12 triangles per meter (a 1.2 km bridge piece in three tiers: 17).
    expect(tris / t.length).toBeLessThan(14);
  });
});

describe('rubble in the verge (WP-2.83, D-442)', () => {
  const al = sampleAlignments(LONG);
  const t = tunnelRecords(al)[0]!;
  const key = tunnelKey(1983, t);
  const rings = boreRings(t);
  const mid = tunnelChunks(t, 0, R)[3]!;
  const layout = dressingParts(t, key, rings, mid, R);

  it('dresses a long rough bore in the verge, never the carriageway nor the linings', () => {
    expect(layout.length).toBeGreaterThan(8);
    const roadHalf = t.halfWidth - TUNNEL.margin;
    for (const { place, s } of layout) {
      expect(s).toBeGreaterThanOrEqual(t.portals[0] + rings.lining);
      expect(s).toBeLessThanOrEqual(t.portals[1] - rings.lining);
      const { r } = tunnelFrame(t, s);
      const a = tunnelPoint(t, s, R);
      const d = new Vec3d(place.at.x - a.x, place.at.y - a.y, place.at.z - a.z);
      const uu = Math.abs(d.dot(r));
      expect(uu).toBeGreaterThanOrEqual(roadHalf + 0.05);
      expect(uu).toBeLessThanOrEqual(t.halfWidth + 1);
    }
  });

  it('is seeded: the same key lays the same rubble, another key another', () => {
    expect(JSON.stringify(dressingParts(t, key, rings, mid, R))).toBe(JSON.stringify(layout));
    const other = dressingParts(t, tunnelKey(4, t), rings, mid, R);
    expect(JSON.stringify(other)).not.toBe(JSON.stringify(layout));
  });

  it('dresses nothing where the linings meet (a short bore)', () => {
    const short = { ...t, portals: [100, 116] as [number, number], length: 16 };
    const [c] = tunnelChunks(short, 0, R);
    expect(dressingParts(short, key, boreRings(short), c!, R)).toEqual([]);
  });
});

describe('torches', () => {
  it('stand 12–20 m apart, half a spacing in from each face, alternating sides', () => {
    for (const road of [STRAIGHT, WINDING, LONG]) {
      const t = tunnelRecords(sampleAlignments(road))[0]!;
      const l = torchLayout(t);
      expect(l.spacing).toBeGreaterThanOrEqual(TUNNEL.torchMin);
      expect(l.spacing).toBeLessThanOrEqual(TUNNEL.torchMax);
      expect(l.count * l.spacing).toBeCloseTo(t.length, 6);
      expect(l.first - t.portals[0]).toBeCloseTo(l.spacing / 2, 6);
      expect(Math.abs(l.side)).toBe(1);
    }
    // Lengths near the limits.
    const fake = (length: number) =>
      ({ portals: [0, length], length, link: 0, i0: 0 }) as TunnelRecord;
    for (const len of [13, 33, 100, 1000, 16_000]) {
      const l = torchLayout(fake(len));
      expect(l.spacing).toBeGreaterThanOrEqual(TUNNEL.torchMin);
      expect(l.spacing).toBeLessThanOrEqual(TUNNEL.torchMax);
    }
    // Between 20 and 24 m no count fits both limits: never further apart than the most.
    expect(torchLayout(fake(21)).spacing).toBeLessThanOrEqual(TUNNEL.torchMax);
    // A bore shorter than the least spacing has one torch, in its middle.
    expect(torchLayout(fake(8))).toMatchObject({ count: 1, first: 4 });
  });

  it('alternate sides in the built bore, each on its wall', () => {
    const t = tunnelRecords(sampleAlignments(WINDING))[0]!;
    const l = torchLayout(t);
    const sides: number[] = [];
    for (const c of tunnelChunks(t, 0, R)) {
      const g = buildTunnelChunk(t, c, R, 99);
      const f = g.flames;
      for (let k = 0; k < f.triangles / 10; k++) {
        const n = f.foot[k * 120 + 3]!;
        if (n < 0) continue; // a portal's
        const foot = new Vec3d(
          g.origin.x + f.foot[k * 120]!,
          g.origin.y + f.foot[k * 120 + 1]!,
          g.origin.z + f.foot[k * 120 + 2]!,
        );
        const s = l.first + n * l.spacing;
        const { r } = tunnelFrame(t, s);
        const u = foot
          .clone()
          .sub(tunnelPoint(t, s, R))
          .dot(r);
        sides.push(Math.sign(u));
        // On the wall, inset by the bracket. Under a lining the bracket follows the
        // lining's chord frame (D-463), so its flame's foot takes that frame's tilt
        // against the floor; between the throats it stands at its designed height.
        expect(Math.abs(u)).toBeGreaterThan(t.halfWidth - 1.3);
        expect(Math.abs(u)).toBeLessThan(t.halfWidth + 0.5);
        const over = foot.length() - R - tunnelFloor(t, s);
        const throat = s < t.portals[0] + 14 || s > t.portals[1] - 14;
        expect(Math.abs(over - TUNNEL.torchHeight)).toBeLessThan(throat ? 0.15 : 0.05);
      }
    }
    expect(sides).toHaveLength(l.count);
    for (let k = 1; k < sides.length; k++) expect(sides[k]).toBe(-sides[k - 1]!);
  });
});

describe('the mouths in the terrain', () => {
  const al = sampleAlignments(STRAIGHT);
  const t = tunnelRecords(al)[0]!;
  const mouths = tunnelMouthSegments([t], R);

  it('run from each face TUNNEL.open m into the hill along the floor', () => {
    // Before each face the cutting's chords (a box: negative spring), then the chords into the hill.
    const front = (i: number) => mouths.data[i * 8 + 7]! < 0;
    const fronts = [...Array(mouths.count).keys()].filter(front).length;
    expect(mouths.count - fronts).toBe(2 * TUNNEL.chords);
    // The cutting's samples: at most CUTTING.step apart over CUTTING.length.
    expect(fronts).toBeGreaterThanOrEqual(2 * Math.ceil(CUTTING.length / CUTTING.step));
    expect(fronts).toBe(2 * (t.approaches[0]!.points.length - 1));
    const at = (i: number) =>
      new Vec3d(mouths.data[i]!, mouths.data[i + 1]!, mouths.data[i + 2]!).scale(R);
    // The entry's cutting ends at its face; its box opens to the cut's depth plus CUTTING.above.
    const ap = t.approaches[0]!;
    expect(at(3).distanceTo(tunnelPoint(t, t.portals[0], R))).toBeLessThan(0.05);
    expect(-mouths.data[7]!).toBeCloseTo(Math.min(ap.depth[0]!, ap.depth[1]!) + CUTTING.above, 6);
    expect(mouths.data[6]).toBe(t.halfWidth + TUNNEL.holeMargin);
    const k = fronts / 2;
    expect(at(k * 8).distanceTo(tunnelPoint(t, t.portals[0], R))).toBeLessThan(0.05);
    expect(
      at((k + 2) * 8 + 3).distanceTo(tunnelPoint(t, t.portals[0] + TUNNEL.open, R)),
    ).toBeLessThan(0.05);
    expect(mouths.data[k * 8 + 6]).toBe(t.halfWidth - OPENING.margin);
    expect(mouths.data[k * 8 + 7]).toBe(TUNNEL.spring - TUNNEL.archInset);
  });

  it('ride in the road buffers after the roads, listed for the tiles near them', () => {
    const a = tunnelPoint(t, 0, R).normalize();
    const b = tunnelPoint(t, 10, R).normalize();
    const roads = new RiverTables(
      { segments: { count: 1, data: Float64Array.from([a.x, a.y, a.z, b.x, b.y, b.z, 8, 8]) } },
      R,
    );
    const tables = new TunnelTables(roads, mouths, R);
    // Every opening starts closed (D-110): its half-width zero until its plug is drawn.
    for (let i = 0; i < mouths.count; i++)
      expect(tables.segments[roads.segments.length + i * 8 + 3]).toBe(0);
    tables.setAllOpen(true);
    expect(tables.segments.subarray(0, roads.segments.length)).toEqual(roads.segments);
    expect(tables.segments.subarray(roads.segments.length)).toEqual(mouthBuffer(mouths));
    expect(tables.lists.subarray(0, roads.lists.length)).toEqual(roads.lists);
    expect(tables.first).toBe(roads.segments.length / 8);
    const face = tunnelPoint(t, t.portals[0] + 2, R).normalize();
    for (const level of [6, 7, 8, 9]) {
      const r = tables.rangeFor(tileForDirection(face, level));
      expect(r.count).toBeGreaterThan(0);
      expect(r.start).toBeGreaterThanOrEqual(roads.lists.length);
      const ids = [...tables.lists.subarray(r.start, r.start + r.count)];
      expect(ids.every((i) => i >= tables.first)).toBe(true);
    }
    expect(tables.rangeFor(tileForDirection(face, 5)).count).toBe(0);
  });

  it('keep trees, cover and buildings off the portals', () => {
    const graph = {
      habitability: new Uint8Array(1),
      resolution: 1,
      roads: {
        count: 0,
        offsets: new Uint32Array(1),
        points: new Float64Array(0),
        roadClass: new Uint8Array(0),
        surface: new Uint8Array(0),
        cells: new Int32Array(0),
      },
      tracks: { count: 0, offsets: new Uint32Array(1), points: new Float64Array(0) },
      settlements: {
        cells: [] as number[],
        points: new Float64Array(0),
        population: new Float64Array(0),
      },
    };
    const scene = new InfraScene(graph as never, R, al);
    expect(scene.openings.count).toBe(mouths.count);
    for (const face of t.portals) {
      expect(scene.isClear(tunnelPoint(t, face, R).normalize(), true)).toBe(true);
    }
    expect(scene.isClear(tunnelPoint(t, (t.portals[0] + t.portals[1]) / 2, R).normalize())).toBe(
      false,
    );
  });

  it('pave the open cutting before each portal', () => {
    const [c] = tunnelChunks(t, 0, R);
    const g = buildTunnelChunk(t, c!, R, 1);
    const ap = t.approaches[0]!;
    expect(ap.d.at(-1)).toBeCloseTo(CUTTING.length, 6);
    expect(ap.halfWidth).toBe(FORMATION_HALF_WIDTH.main);
    // The cutting is deep before the portal: its depth runs unclamped to the hill
    // (the WP-2.35b walls stood at most 8.3 m).
    expect(ap.depth[0]!).toBeGreaterThanOrEqual(8.3);
    let paved = 0;
    for (let v = 0; v < g.triangles * 3; v++) {
      const s = g.bore[v * 3]!;
      if (Math.abs(s - (t.portals[0] - CUTTING.length)) < 1e-3 && g.bore[v * 3 + 2]! > 0) paved++;
    }
    expect(paved).toBeGreaterThan(0);
    // The approach's floor at the face is the bore's floor.
    expect(ap.floor[0]).toBeCloseTo(tunnelFloor(t, t.portals[0]), 6);
  });
});

describe('mouth corridors', () => {
  it('grade the approach to the floor over a neighbor’s bank', () => {
    const al = sampleAlignments(STRAIGHT);
    const t = tunnelRecords(al)[0]!;
    const face = t.portals[0];
    const { r } = tunnelFrame(t, face);
    // Another road of the main class 12 m to the side and 10 m higher, along the approach.
    const pts = [-60, -40, -20, 0].map((k) =>
      tunnelPoint(t, Math.max(0, face + k), R)
        .addScaled(r, 12)
        .normalize(),
    );
    const z = tunnelFloor(t, face) + 10;
    const neighbor = {
      points: Float64Array.from(pts.flatMap((p) => [p.x, p.y, p.z])),
      elevation: Float64Array.from(pts.map(() => z)),
      halfWidth: 4,
      ...CORRIDOR_BANKS,
      reach: 40,
      priority: CLASS_PRIORITY.main,
    };
    const all = alignmentCorridors(al, null);
    const ground = (corridors: typeof all) => {
      const edits = terrainEditsFor({ radius: R, corridors: [...corridors, neighbor] });
      const at = (k: number) => {
        const p = tunnelPoint(t, face + k, R).normalize();
        return edits.apply(p, tunnelFloor(t, face + k) + 200) - tunnelFloor(t, face + k);
      };
      return Math.max(at(0), at(-2), at(-5));
    };
    expect(tunnelMouths(al)).toHaveLength(2);
    expect(all.filter((c) => c.priority === MOUTH.priority)).toHaveLength(2);
    // Without the mouths' corridors the neighbor's bank stands before the portal.
    expect(ground(all.filter((c) => c.priority !== MOUTH.priority))).toBeGreaterThan(1);
    expect(ground(all)).toBeLessThan(0.3);
  });
});

describe('mouths facing each other', () => {
  it('grade the cutting between two tunnels halfway each, both faces on the floor', () => {
    const twin: SampleRoad = {
      from: -200,
      to: 200,
      y: () => 0,
      ground: (x) =>
        100 + 60 * Math.exp(-(((x - 50) / 25) ** 2)) + 60 * Math.exp(-(((x + 50) / 25) ** 2)),
      design: () => 100,
    };
    const al = sampleAlignments(twin);
    const recs = tunnelRecords(al);
    expect(recs).toHaveLength(2);
    const mouths = tunnelMouths(al);
    expect(mouths).toHaveLength(4);
    // The two facing each other across the cutting grade at most half of it.
    const gap = tunnelPoint(recs[0]!, recs[0]!.portals[1], R).distanceTo(
      tunnelPoint(recs[1]!, recs[1]!.portals[0], R),
    );
    expect(mouths[1]!.approach).toBeLessThan(gap / 2 + 10);
    expect(mouths[2]!.approach).toBeLessThan(gap / 2 + 10);
    expect(mouths[0]!.approach).toBe(MOUTH.approach);
    const edits = terrainEditsFor({ radius: R, corridors: alignmentCorridors(al, null) });
    for (const t of recs)
      for (const [face, dir] of [
        [t.portals[0], 1],
        [t.portals[1], -1],
      ] as const)
        for (const k of [0, -2, -5]) {
          const s = face + dir * k;
          const p = tunnelPoint(t, s, R).normalize();
          const [x, y] = frame.toPlane(p);
          expect(edits.apply(p, twin.ground(x, y)) - tunnelFloor(t, s)).toBeLessThan(0.3);
        }
  });
});

describe('the road before a portal', () => {
  it('stops its paint where the walled cutting begins', () => {
    const al = sampleAlignments(STRAIGHT);
    const t = tunnelRecords(al)[0]!;
    const a = tunnelPoint(t, 0, R).normalize();
    const graph = {
      habitability: new Uint8Array(1),
      resolution: 1,
      roads: {
        count: 1,
        offsets: Uint32Array.from([0, 2]),
        points: Float64Array.from([a.x, a.y, a.z, a.x, a.y, a.z]),
        roadClass: Uint8Array.from([0]),
        surface: Uint8Array.from([0]),
        cells: Int32Array.from([-1, -1]),
      },
      tracks: { count: 0, offsets: new Uint32Array(1), points: new Float64Array(0) },
      settlements: {
        cells: [] as number[],
        points: new Float64Array(0),
        population: new Float64Array(0),
      },
    };
    const scene = new InfraScene(graph as never, R, al);
    const segs = scene.segments;
    expect(segs.count).toBeGreaterThan(0);
    const F = segs.fields ?? 8;
    for (const end of [0, 1] as const) {
      const face = tunnelPoint(t, t.portals[end], R).normalize();
      const outer = t.approaches[end]!.points.at(-1)!;
      let ends = 0;
      for (let i = 0; i < segs.count; i++)
        for (const o of [0, 3]) {
          const p = new Vec3d(
            segs.data[i * F + o]!,
            segs.data[i * F + o + 1]!,
            segs.data[i * F + o + 2]!,
          );
          // No painted road within the cutting, and one segment ends where it begins.
          expect(p.distanceTo(face) * R).toBeGreaterThan(CUTTING.length - 0.5);
          if (p.distanceTo(outer) * R < 0.01) ends++;
        }
      expect(ends).toBeGreaterThan(0);
    }
  });
});
