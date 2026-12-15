/** Openings in the terrain (WP-2.35a): the record, its CPU test, the sites and the tables' state. */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { tileForDirection } from '../src/core/tiles';
import { RiverTables } from '../src/render/common/water/riverTables';
import {
  mouthPlug,
  TUNNEL,
  tunnelMouthSegments,
  tunnelRecords,
} from '../src/world/networks/tunnels';
import { takeOpenings, TunnelTables } from '../src/render/world/infra/tunnelTables';
import { PathTables } from '../src/render/world/infra/pathTables';
import { localFrame } from '../src/world/edits/frame';
import {
  headingAxis,
  insideOpening,
  OPENING,
  OPENING_FIELDS,
  OPENING_KIND,
  OpeningList,
  openingAt,
  shaftAt,
  siteOpenings,
  slopeMouthAt,
} from '../src/world/edits/openings';
import type { Shaft, SlopeMouth } from '../src/world/edits/openings';
import { CENTER, R, sampleAlignments, STRAIGHT } from './helpers/tunnelSample';

/** The ground of a hill rising to the north of CENTER at `grade`, flat to the south. */
function hill(grade: number) {
  const { north } = localFrame(CENTER);
  return (d: Readonly<Vec3d>) => 300 + Math.max(0, d.clone().sub(CENTER).dot(north) * R) * grade;
}

describe('openings', () => {
  const slope: SlopeMouth = {
    kind: 'slope',
    at: CENTER.clone(),
    axis: headingAxis(CENTER, 0),
    floor: 300,
    halfWidth: 3,
    spring: 2.4,
    depth: 14,
    apron: 2.5,
  };
  const shaft: Shaft = { kind: 'shaft', at: CENTER.clone(), floor: 280, top: 302, radius: 3.5 };

  it("lays a slope's mouth out as an apron box and level chords, a shaft as one upright chord", () => {
    const list = new OpeningList();
    siteOpenings(slope, R, 4, list);
    siteOpenings(shaft, R, 5, list);
    const o = list.build();
    expect(o.fields).toBe(OPENING_FIELDS);
    const slopes = [...o.kind].filter((k) => k === OPENING_KIND.slope).length;
    expect(slopes).toBe(1 + Math.ceil(slope.depth / 8));
    expect(o.data[7]).toBe(-slope.spring);
    expect(o.data[OPENING_FIELDS + 7]).toBe(slope.spring);
    const last = o.count - 1;
    expect(o.kind[last]).toBe(OPENING_KIND.shaft);
    expect([...o.plug]).toEqual([...Array(slopes).fill(4), 5]);
    // The shaft's chord stands upright: b is a scaled.
    const f = last * OPENING_FIELDS;
    const a = new Vec3d(o.data[f]!, o.data[f + 1]!, o.data[f + 2]!);
    const b = new Vec3d(o.data[f + 3]!, o.data[f + 4]!, o.data[f + 5]!);
    expect(a.clone().normalize().distanceTo(b.clone().normalize())).toBeLessThan(1e-12);
    expect((b.length() - a.length()) * R).toBeCloseTo(shaft.top - shaft.floor, 6);
    // Appending keeps the openings and shifts their plugs.
    const again = new OpeningList().append(o, 10).build();
    expect([...again.data]).toEqual([...o.data]);
    expect([...again.plug]).toEqual([...o.plug].map((p) => p + 10));
  });

  it('tests a slope mouth as an arched passage and a shaft as a cylinder', () => {
    const one = (site: SlopeMouth | Shaft) => {
      const list = new OpeningList();
      siteOpenings(site, R, 0, list);
      return list.build();
    };
    const s = one(slope);
    const right = slope.axis.clone().cross(slope.at).normalize();
    const at = (along: number, across: number, up: number) =>
      slope.at
        .clone()
        .addScaled(slope.axis, along / R)
        .normalize()
        .scale(R + slope.floor + up)
        .addScaled(right, across);
    const crown = slope.spring + Math.min(OPENING.rise, slope.halfWidth);
    expect(openingAt(s, at(5, 0, 2), R)).toBeGreaterThanOrEqual(0);
    expect(openingAt(s, at(5, 0, crown + OPENING.margin - 0.05), R)).toBeGreaterThanOrEqual(0);
    expect(openingAt(s, at(5, 0, crown + OPENING.margin + 0.05), R)).toBe(-1);
    expect(openingAt(s, at(5, slope.halfWidth + OPENING.margin - 0.05, 0.5), R)).toBeGreaterThan(0);
    expect(openingAt(s, at(5, slope.halfWidth + OPENING.margin + 0.05, 0.5), R)).toBe(-1);
    expect(openingAt(s, at(5, 0, -OPENING.below + 0.05), R)).toBeGreaterThan(0);
    expect(openingAt(s, at(5, 0, -OPENING.below - 0.05), R)).toBe(-1);
    expect(openingAt(s, at(slope.depth * (1 + OPENING.overlap) + 0.1, 0, 1), R)).toBe(-1);
    // The apron: a box from just over the floor to the springing, no margin.
    expect(openingAt(s, at(-1, 0, 1), R)).toBe(0);
    expect(openingAt(s, at(-1, 0, 0.01), R)).toBe(-1);
    expect(openingAt(s, at(-1, 0, slope.spring + 0.05), R)).toBe(-1);
    expect(openingAt(s, at(-1, slope.halfWidth + 0.05, 1), R)).toBe(-1);
    // Only those `open` allows.
    expect(openingAt(s, at(5, 0, 2), R, () => false)).toBe(-1);

    const h = one(shaft);
    const { east, north } = localFrame(shaft.at);
    const sh = (x: number, y: number, z: number) =>
      shaft.at
        .clone()
        .scale(R + z)
        .addScaled(east, x)
        .addScaled(north, y);
    const rim = shaft.radius + OPENING.margin;
    for (const z of [shaft.floor + 0.1, 290, shaft.top - 0.1]) {
      expect(insideOpening(h, 0, sh(0, 0, z), R)).toBe(true);
      expect(insideOpening(h, 0, sh(rim - 0.05, 0, z), R)).toBe(true);
      expect(insideOpening(h, 0, sh(0, -(rim - 0.05), z), R)).toBe(true);
      expect(insideOpening(h, 0, sh(rim + 0.05, 0, z), R)).toBe(false);
      expect(insideOpening(h, 0, sh(rim * 0.7, rim * 0.72, z), R)).toBe(false);
    }
    const span = shaft.top - shaft.floor;
    expect(insideOpening(h, 0, sh(0, 0, shaft.floor - span * OPENING.overlap - 0.05), R)).toBe(
      false,
    );
    expect(insideOpening(h, 0, sh(0, 0, shaft.top + span * OPENING.overlap + 0.05), R)).toBe(false);
  });

  it('sites a mouth facing up a slope, and a shaft under its rim', () => {
    const steep = hill(0.8);
    const m = slopeMouthAt(steep, CENTER, R, {
      halfWidth: 3,
      spring: 2.4,
      depth: 14,
      apron: 2.5,
      cover: 2,
    })!;
    expect(m).not.toBeNull();
    // Facing north, up the hill; its floor under the ground at the face.
    expect(m.axis.dot(localFrame(CENTER).north)).toBeGreaterThan(0.98);
    expect(m.floor).toBeLessThan(steep(CENTER));
    // A gentle slope does not cover the passage.
    expect(
      slopeMouthAt(hill(0.05), CENTER, R, {
        halfWidth: 3,
        spring: 2.4,
        depth: 14,
        apron: 2.5,
        cover: 2,
      }),
    ).toBeNull();
    const s = shaftAt(steep, CENTER, R, 3, 10, 0.5);
    expect(s.floor).toBeCloseTo(300 - 10, 6);
    expect(s.top).toBeGreaterThan(steep(CENTER) + 0.5);
  });
});

describe("the openings' state in the terrain's tables", () => {
  const al = sampleAlignments(STRAIGHT);
  const t = tunnelRecords(al)[0]!;
  const mouths = tunnelMouthSegments([t], R);
  const roads = new RiverTables(
    {
      segments: {
        count: 1,
        data: Float64Array.from([CENTER.x, CENTER.y, CENTER.z, CENTER.x, CENTER.y, CENTER.z, 8, 8]),
      },
    },
    R,
  );

  it("groups a tunnel's openings by mouth, cuttings apart", () => {
    const entry = [...mouths.plug].filter((p) => p === mouthPlug(0, 0)).length;
    const exit = [...mouths.plug].filter((p) => p === mouthPlug(0, 1)).length;
    expect(entry + exit).toBe(mouths.count);
    const bores = [...mouths.kind].filter((k) => k === OPENING_KIND.bore).length;
    expect(bores).toBe(2 * TUNNEL.chords);
    expect(mouths.count - bores).toBe(
      [...mouths.kind].filter((k) => k === OPENING_KIND.cutting).length,
    );
  });

  it('starts closed, opens and closes by plug, and reports what to upload', () => {
    const tables = new TunnelTables(roads, mouths, R);
    expect([...tables.open].every((o) => o === 0)).toBe(true);
    expect(tables.takeChanges()).toBeNull();
    const ids = tables.plugs.get(mouthPlug(0, 1))!;
    for (const i of ids) tables.setOpen(i, true);
    const span = tables.takeChanges()!;
    expect(span.start).toBe((tables.first + Math.min(...ids)) * 8);
    expect(span.count).toBe((Math.max(...ids) - Math.min(...ids) + 1) * 8);
    expect(tables.takeChanges()).toBeNull();
    for (const i of ids)
      expect(tables.segments[(tables.first + i) * 8 + 3]).toBe(
        Math.fround(mouths.data[i * OPENING_FIELDS + 6]!),
      );
    // A tile at the exit lists an open opening, and none once they close.
    const exitTile = tables.rangeFor(tileForDirection(t.points.at(-1)!, 9));
    expect(tables.anyOpen(exitTile)).toBe(true);
    for (const i of ids) tables.setOpen(i, false);
    expect(tables.anyOpen(exitTile)).toBe(false);
    expect(tables.segments[(tables.first + ids[0]!) * 8 + 3]).toBe(0);
  });

  it('opens the mouths in the buffer the shading reads, in a world with paths too', () => {
    // WP-2.6 merged the paths' marks after the openings into a copy of the tables' buffers,
    // which the terrain's shading reads; the opened half-widths stayed in the tables' own
    // buffer, and in a world with paths no mouth opened on the GPU (WP-2.96b, seed 1983).
    const tables = new TunnelTables(roads, mouths, R);
    const paths = new RiverTables(
      {
        segments: {
          count: 1,
          data: Float64Array.from([
            CENTER.x,
            CENTER.y,
            CENTER.z,
            CENTER.x,
            CENTER.y,
            CENTER.z,
            2,
            2,
          ]),
        },
      },
      R,
    );
    const merged = new PathTables(paths, tables);
    const tail = merged.segments.slice(tables.segments.length);
    const ids = tables.plugs.get(mouthPlug(0, 0))!;
    for (const i of ids) tables.setOpen(i, true);
    const span = takeOpenings(tables, merged)!;
    expect(span.start).toBe((tables.first + Math.min(...ids)) * 8);
    for (const i of ids) {
      const w = (tables.first + i) * 8 + 3;
      expect(merged.segments[w]).toBeGreaterThan(0);
      expect(merged.segments[w]).toBe(tables.segments[w]);
    }
    expect(merged.segments.slice(tables.segments.length)).toEqual(tail);
    for (const i of ids) tables.setOpen(i, false);
    takeOpenings(tables, merged);
    for (const i of ids) expect(merged.segments[(tables.first + i) * 8 + 3]).toBe(0);
    // Without paths the tables are their own buffer.
    for (const i of ids) tables.setOpen(i, true);
    expect(takeOpenings(tables, tables)).toEqual(span);
  });

  it("samples a plug's openings into the hill, not its cutting", () => {
    const tables = new TunnelTables(roads, mouths, R);
    const s = tables.plugSamples(mouthPlug(0, 0));
    expect(s.length).toBe(4 * TUNNEL.chords);
    for (const d of s) expect(Math.abs(d.length() - 1)).toBeLessThan(1e-12);
  });
});
