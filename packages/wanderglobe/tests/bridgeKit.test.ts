/**
 * The bridge kit: structures assembled from kit specs along a
 * deck line, and the records the alignment gives them.
 */
import { describe, expect, it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { DEG, PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import {
  archLayout,
  assembleBridge,
  BRIDGE_KIT,
  catenaryDrop,
  DeckPath,
  FOOTING,
  FORD,
  fordWater,
  placeBridge,
  ROPE,
  ropeHang,
  ropeSag,
  STONE,
  TIMBER,
} from '../src/render/world/infra/bridgeKit';
import type { BridgeLine, BridgeStyle } from '../src/render/world/infra/bridgeKit';
import { bridgeRecords } from '../src/render/world/infra/bridgeRecords';
import {
  causewayFill,
  decodeRoadCode,
  FILL_STEP,
  roadCode,
  segmentFill,
} from '../src/render/world/infra/causeways';
import { kitModel } from '../src/render/world/infra/bridgeKit';
import { CAUSEWAY_FILL, STRUCTURE } from '../src/world/networks/alignment';
import { packAlignments } from '../src/world/networks/alignments';
import { CLASS_KEYS, CROSSING_FIELDS, NETWORK } from '../src/world/networks/link';
import type { AlignedLink } from '../src/world/networks/link';
import { FORMATION_HALF_WIDTH, gnomonic } from '../src/world/networks/pieces';
import { BridgeKind, RoadClass, RoadSurface } from '../src/world/graph/graph';
import { archCount, BRIDGE_TUNING } from '../src/world/graph/bridges';
import type { BridgeList } from '../src/world/graph/graph';
import { MODEL_SPECS } from '../src/render/common/models/library';

const R = PLANET_RADIUS;
const c = latLonToDirection(30 * DEG, -10 * DEG);
const frame = gnomonic(c, R);

/** A line `len` m long sampled every 10 m, its deck and ground functions of x from its middle. */
function line(
  len: number,
  style: BridgeStyle,
  deck: (x: number) => number,
  ground: (x: number) => number,
  extra: Partial<BridgeLine> = {},
): BridgeLine {
  const n = Math.max(1, Math.round(len / 10));
  const xs = Array.from({ length: n + 1 }, (_, i) => -len / 2 + (i * len) / n);
  return {
    points: xs.map((x) => frame.toSphere(x, 0)),
    deck: xs.map(deck),
    ground: xs.map(ground),
    width: 14,
    style,
    ...extra,
  };
}
/** A river 76 m wide in a line of 96 m, its deck 11 m over the bed. */
const river = (style: BridgeStyle) =>
  line(
    96,
    style,
    () => 107,
    (x) => (Math.abs(x) > 40 ? 106.5 : 96),
    {
      river: true,
      span: 76,
      arches: style === 'stone' ? archCount(76) : 0,
    },
  );
/** A dry valley `depth` m deep across `len` m. */
const valley = (len: number, depth: number, extra: Partial<BridgeLine> = {}) =>
  line(
    len,
    'stone',
    () => 200,
    (x) => 200 - depth * (1 - (x / (len / 2)) ** 2),
    {
      river: false,
      span: len,
      arches: archCount(len),
      ...extra,
    },
  );
const count = (l: BridgeLine, model: string) =>
  placeBridge(l, R).filter((p) => p.model === model).length;
const heightOf = (p: Vec3d) => p.length() - R;

describe('stone arches', () => {
  it('lays one arch per archSpan of the span over a river, on piers with cutwaters', () => {
    const l = river('stone');
    expect(l.arches).toBe(3);
    expect(count(l, 'bridge-arch')).toBe(3);
    expect(count(l, 'bridge-pier')).toBe(2);
    expect(count(l, 'bridge-cutwater')).toBe(2);
    expect(count(l, 'bridge-abutment')).toBe(2);
    expect(count(l, 'bridge-parapet-stone')).toBe(2 * count(l, 'bridge-deck-stone'));
    const lay = archLayout(new DeckPath(l, R), l);
    // The arcade spans the river's span in the middle of the line.
    expect(lay.spacing).toBeCloseTo(76 / 3, 6);
    expect(lay.start).toBeCloseTo(10, 1);
    expect(lay.end - lay.start).toBeCloseTo(76, 1);
    // A low deck flattens the arches below round, but never under `flat`.
    const clear = lay.spacing - lay.pier;
    expect(lay.rise).toBeLessThan(STONE.round * clear);
    expect(lay.rise).toBeGreaterThanOrEqual(STONE.flat * clear - 1e-9);
    expect(lay.bays.every((b) => b.tiers === 1)).toBe(true);
  });

  it('reads the arch count from the record, and spaces a valley piece by the site', () => {
    const l = valley(250, 40, { arches: 5 });
    const lay = archLayout(new DeckPath(l, R), l);
    expect(lay.bays.length).toBe(5);
    expect(lay.spacing).toBeCloseTo(50, 1);
    // A piece of a longer site takes as many bays of the site's spacing as fit it.
    const piece = valley(250, 40, { span: 1000, arches: archCount(1000) });
    const p = archLayout(new DeckPath(piece, R), piece);
    expect(p.bays.length).toBe(Math.round(250 / (1000 / archCount(1000))));
    expect(BRIDGE_TUNING.archSpan).toBe(25);
  });

  it('adds a second and a third tier of arches where the deck stands high', () => {
    const l = valley(600, 90);
    const path = new DeckPath(l, R);
    const lay = archLayout(path, l);
    const sp = lay.spacing;
    // Tier 2 springs tierAt spacings below the deck.
    expect(lay.tierTop[1]! + lay.lowerRise).toBeCloseTo(STONE.tierAt * sp, 6);
    for (const b of lay.bays) {
      const mid = (b.s0 + b.s1) / 2;
      const h = path.deckAt(mid) - path.groundAt(mid);
      const want = h >= lay.tierTop[2]! + lay.lowerRise ? 3 : h >= STONE.tierAt * sp ? 2 : 1;
      expect(b.tiers).toBe(want);
    }
    const tiers = lay.bays.map((b) => b.tiers);
    expect(Math.max(...tiers)).toBe(3);
    expect(tiers[0]).toBe(1);
    expect(count(l, 'bridge-arch')).toBe(tiers.reduce((a, b) => a + b, 0));
    // A shallow valley takes a single tier.
    const low = valley(300, 30);
    expect(archLayout(new DeckPath(low, R), low).bays.every((b) => b.tiers === 1)).toBe(true);
  });

  it('stands piers on the ground under each, and joins valley pieces at one pier', () => {
    const l = valley(300, 60);
    const path = new DeckPath(l, R);
    // Each pier's lowest segment reaches FOOTING.pier into the lowest ground under its footprint
    // along the line (WP-2.98a: the line's samples here; the bridge layer gives the drawn ground).
    const lowest = new Map<number, number>();
    for (const p of placeBridge(l, R).filter((q) => q.model === 'bridge-pier')) {
      const s = Math.round(p.at.clone().normalize().distanceTo(l.points[0]!) * (R + 200) * 10);
      lowest.set(s, Math.min(lowest.get(s) ?? Infinity, heightOf(p.at)));
    }
    expect(lowest.size).toBe(archLayout(path, l).bays.length - 1);
    for (const [s, bottom] of lowest) {
      expect(bottom).toBeLessThanOrEqual(path.groundAt(s / 10) - FOOTING.pier + 0.05);
      expect(bottom).toBeGreaterThanOrEqual(path.groundAt(s / 10) - FOOTING.pier - 3);
    }
    // The first half of a valley, cut in the air: a pier at its end, an abutment at its start.
    const half = line(
      150,
      'stone',
      () => 200,
      (x) => 200 - 60 * (1 - ((x - 75) / 150) ** 2),
      {
        span: 300,
        arches: archCount(300),
      },
    );
    const parts = placeBridge(half, R);
    expect(parts.filter((p) => p.model === 'bridge-abutment').length).toBe(1);
    const end = half.points[half.points.length - 1]!;
    const piersAtEnd = parts.filter(
      (p) => p.model === 'bridge-pier' && p.at.clone().normalize().distanceTo(end) * R < 1,
    );
    expect(piersAtEnd.length).toBeGreaterThan(0);
  });
});

describe('timber trestles', () => {
  it('stands post bents at most `bent` m apart under a plank deck with rails', () => {
    const l = river('timber');
    const parts = placeBridge(l, R);
    const n = Math.ceil(96 / TIMBER.bent);
    expect(parts.filter((p) => p.model === 'bridge-deck-timber').length).toBe(n);
    expect(parts.filter((p) => p.model === 'bridge-rail-timber').length).toBe(2 * n);
    // Cribs at both ends on the banks; bents between with two posts each and two rail posts
    // at every bent and end.
    expect(parts.filter((p) => p.model === 'bridge-crib').length).toBe(2);
    const posts = parts.filter((p) => p.model === 'bridge-post-timber').length;
    expect(posts).toBe(2 * (n - 1) + 2 * (n + 1));
    // Braced: an X per story of the bents over the river (11 m deep: three stories).
    const braces = parts.filter((p) => p.model === 'bridge-beam-timber').length;
    expect(braces).toBeGreaterThan(2 * (n - 1));
    expect(TIMBER.width(9)).toBeCloseTo(5.4, 6);
  });
});

describe('rope bridges', () => {
  it('leads stone steps from a high landing down to the ground, along the path', () => {
    // Banks at 200 m, the deck 3 m over them, the path turning off square 4 m from the line's end.
    const groundAt = (d: Readonly<Vec3d>) => (Math.abs(frame.toPlane(d)[0]) < 14 ? 180 : 200);
    const flat = line(
      40,
      'rope',
      () => 203,
      () => 200,
    );
    const ways: [Vec3d[], Vec3d[]] = [
      [frame.toSphere(-24, 0), frame.toSphere(-24, 30)],
      [frame.toSphere(60, 0)],
    ];
    const steps = (deck: number) =>
      placeBridge({ ...flat, deck: flat.deck.map(() => deck), groundAt, ways }, R)
        .filter((p) => p.model === 'bridge-landing-step')
        .map((p) => {
          const [x, y] = frame.toPlane(p.at.clone().normalize());
          return { x, y, top: p.at.length() + p.y.length() - R, foot: p.at.length() - R };
        });
    const all = steps(203);
    const west = all.filter((q) => q.x < 0);
    // About ten steps of 0.3 m at either end, each in the ground, the last near it.
    expect(west.length).toBeGreaterThan(8);
    expect(all.length - west.length).toBe(west.length);
    for (const [i, q] of west.entries()) {
      expect(q.foot).toBeLessThan(200);
      if (i > 0) expect(west[i - 1]!.top - q.top).toBeCloseTo(0.3, 3);
    }
    expect(west.at(-1)!.top - 200).toBeLessThan(0.35);
    // They turn with the path; the other end's go straight on.
    expect(west.at(-1)!.y).toBeGreaterThan(1);
    expect(Math.max(...all.filter((q) => q.x > 0).map((q) => Math.abs(q.y)))).toBeLessThan(0.1);
    // A lower landing has fewer.
    expect(steps(200.1).length).toBeLessThan(all.length / 2);
  });

  it('hangs a catenary with the given sag at its middle', () => {
    for (const [span, sag] of [
      [120, 10],
      [40, 2],
      [150, 12.5],
    ] as const) {
      expect(catenaryDrop(0, span, sag)).toBeCloseTo(0, 6);
      expect(catenaryDrop(span, span, sag)).toBeCloseTo(0, 6);
      expect(catenaryDrop(span / 2, span, sag)).toBeCloseTo(sag, 6);
      // A catenary is flatter at its middle and steeper at its ends than a parabola of the
      // same sag, so at a quarter of the span it hangs a little deeper than the parabola's 3/4.
      expect(catenaryDrop(span / 4, span, sag)).toBeGreaterThan(0.75 * sag);
      expect(catenaryDrop(span / 4, span, sag)).toBeLessThan(0.77 * sag);
    }
  });

  it('sags a twelfth of its span over a deep gorge, less where the ground is close', () => {
    const deep = line(
      130,
      'rope',
      () => 100,
      (x) => (Math.abs(x) > 60 ? 99.5 : 30),
      {
        width: 9,
      },
    );
    const path = new DeckPath(deep, R);
    const sA = ROPE.gate;
    const sB = path.length - ROPE.gate;
    expect(ropeSag(path, sA, sB)).toBeCloseTo((sB - sA) / 12, 6);
    const shallow = line(
      130,
      'rope',
      () => 100,
      (x) => (Math.abs(x) > 60 ? 99.5 : 92),
      {
        width: 9,
      },
    );
    const s2 = ropeSag(new DeckPath(shallow, R), sA, sB);
    expect(s2).toBeLessThan((sB - sA) / 12);
    expect(s2).toBeGreaterThanOrEqual((sB - sA) / 24 - 1e-9);
    // The deck: planks about 2 m wide hanging to the sag, ropes and hangers, gates, no piers but
    // the masonry under each landing that reaches its footing (WP-2.98a).
    const parts = placeBridge(deep, R);
    const models = new Set(parts.map((p) => p.model));
    expect([...models].sort()).toEqual([
      'bridge-abutment',
      'bridge-deck-rope',
      'bridge-rope',
      'bridge-rope-gate',
    ]);
    expect(parts.filter((p) => p.model === 'bridge-abutment').length).toBe(2);
    expect(parts.filter((p) => p.model === 'bridge-rope-gate').length).toBe(2);
    const low = Math.min(
      ...parts.filter((p) => p.model === 'bridge-deck-rope').map((p) => heightOf(p.at)),
    );
    expect(100 - low).toBeCloseTo((sB - sA) / 12, 0);
    expect(BRIDGE_KIT.rope.width(9)).toBeCloseTo(2.2, 6);
  });
});

describe('assembly', () => {
  it('merges each kind into one geometry with unit normals, the road on its deck', () => {
    for (const style of ['stone', 'timber', 'rope'] as const) {
      const l =
        style === 'rope'
          ? line(
              130,
              'rope',
              () => 107,
              (x) => (Math.abs(x) > 60 ? 106.5 : 40),
            )
          : river(style);
      const g = assembleBridge(l, R);
      expect(g.triangles).toBe(
        placeBridge(l, R).reduce((n, p) => n + kitModel(p.model).triangles, 0),
      );
      let top = -Infinity;
      const p = new Vec3d();
      for (let i = 0; i < g.position.length; i += 3) {
        p.set(
          g.origin.x + g.position[i]!,
          g.origin.y + g.position[i + 1]!,
          g.origin.z + g.position[i + 2]!,
        );
        top = Math.max(top, heightOf(p));
      }
      // Parapets and rails stand about a meter over the deck; the rope gates' pylons six.
      const over = top - 107;
      if (style === 'rope') expect(over).toBeCloseTo(6.3, 0);
      else expect(over).toBeGreaterThan(0.8);
      if (style !== 'rope') expect(over).toBeLessThan(1.3);
      for (let i = 0; i < g.normal.length; i += 3)
        expect(Math.hypot(g.normal[i]!, g.normal[i + 1]!, g.normal[i + 2]!)).toBeCloseTo(1, 4);
    }
  });

  it('keeps faces outward under the sheared frames of a graded deck', () => {
    // A bay on a 10% grade: every face's normal points away from the part's center.
    const l = line(
      100,
      'stone',
      (x) => 150 + 0.1 * x,
      () => 100,
      { span: 100, arches: 4 },
    );
    const parts = placeBridge(l, R).filter((p) => p.model === 'bridge-arch');
    const g = assembleBridge({ ...l }, R);
    expect(parts.length).toBeGreaterThan(0);
    // Signed volume of the merged mesh is positive when faces point outward.
    let vol = 0;
    for (let i = 0; i < g.position.length; i += 9) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = g.position.subarray(
        i,
        i + 9,
      ) as unknown as number[];
      // Orientation from the stored normal rather than winding (the builder flips faces).
      const n = [g.normal[i]!, g.normal[i + 1]!, g.normal[i + 2]!];
      const e1 = [bx! - ax!, by! - ay!, bz! - az!];
      const e2 = [cx! - ax!, cy! - ay!, cz! - az!];
      const cr = [
        e1[1]! * e2[2]! - e1[2]! * e2[1]!,
        e1[2]! * e2[0]! - e1[0]! * e2[2]!,
        e1[0]! * e2[1]! - e1[1]! * e2[0]!,
      ];
      const sgn = Math.sign(cr[0]! * n[0]! + cr[1]! * n[1]! + cr[2]! * n[2]!);
      vol +=
        (sgn *
          (ax! * (by! * cz! - bz! * cy!) -
            ay! * (bx! * cz! - bz! * cx!) +
            az! * (bx! * cy! - by! * cx!))) /
        6;
    }
    expect(vol).toBeGreaterThan(0);
  });

  it('keeps every kit part in its class budget and every bridge within its measures', () => {
    for (const id of Object.keys(MODEL_SPECS).filter((k) => k.startsWith('bridge-'))) {
      const m = kitModel(id);
      expect(m.class).toBe('building');
      expect(m.triangles, id).toBeLessThanOrEqual(200);
    }
    const tris = (l: BridgeLine) => assembleBridge(l, R).triangles;
    // Per 100 m: a river's stone arches, a timber trestle, a rope span; a valley's arches in
    // one, two and three tiers; and the longest piece (1.2 km) of the deepest valley.
    expect(tris(river('stone'))).toBeLessThan(1200);
    expect(tris(river('timber'))).toBeLessThan(4500);
    expect(
      tris(
        line(
          130,
          'rope',
          () => 100,
          () => 30,
        ),
      ),
    ).toBeLessThan(4500);
    expect(tris(valley(300, 30))).toBeLessThan(3500);
    expect(tris(valley(1200, 120))).toBeLessThan(26_000);
  });
});

describe('causeways', () => {
  it('codes a segment’s surface and its fill in FILL_STEP m steps', () => {
    for (const surface of [RoadSurface.Paved, RoadSurface.Gravel, RoadSurface.Dirt]) {
      expect(roadCode(surface)).toBe(surface);
      expect(decodeRoadCode(roadCode(surface))).toEqual({ surface, fill: 0 });
      expect(decodeRoadCode(roadCode(surface, 7))).toEqual({ surface, fill: 8 });
      expect(decodeRoadCode(roadCode(surface, 24.9))).toEqual({ surface, fill: 26 });
    }
    expect(FILL_STEP).toBe(2);
  });

  it('faces the banks of fills from CAUSEWAY_FILL m, on the ground only', () => {
    // Fills along a link: earth, causeway, causeway, earth, a bridge's deck high over a river,
    // a valley's arches, a causeway again.
    const fills = [2, 8, 20, 4, 30, 40, 12, 0];
    const st = [0, 0, 0, 0, STRUCTURE.Bridge, STRUCTURE.Arches, 0, 0];
    const pts = fills.map((_, i) => frame.toSphere(i * 10, 0));
    const l: AlignedLink = {
      id: 0,
      network: NETWORK.Road,
      line: 0,
      points: Float64Array.from(pts.flatMap((q) => [q.x, q.y, q.z])),
      design: Float32Array.from(fills.map((f) => 100 + f)),
      ground: new Float32Array(fills.length).fill(100),
      structure: Uint8Array.from(st),
      cls: new Uint8Array(fills.length),
      fellBack: 0,
      forced: 0,
      unrouted: 0,
      violations: 0,
      expansions: 0,
      length: 70,
      crossings: new Float64Array(0),
    };
    const al = packAlignments([l], R, { ms: 0, tiles: 0 });
    const f = causewayFill(al);
    expect([...f]).toEqual([0, 8, 20, 0, 0, 0, 12, 0]);
    expect(CAUSEWAY_FILL).toBe(6);
    // Segments touching a causeway point take the larger fill.
    expect([0, 1, 2, 3, 4, 5, 6].map((i) => segmentFill(f, i))).toEqual([8, 20, 20, 0, 0, 12, 12]);
  });
});

describe('records', () => {
  // One link of 14 points 50 m apart: corridor, bridge (3 points), corridor, tunnel (3),
  // corridor, arches over a valley (2), corridor.
  const st = [0, 0, 3, 3, 3, 0, 0, 2, 2, 2, 0, 1, 1, 0].map((x) => x as number);
  const pts = st.map((_, i) => frame.toSphere(i * 50, 0));
  const link = (cls: 'main' | 'local', span: number, height = 6): AlignedLink => ({
    id: 0,
    network: NETWORK.Road,
    line: 3,
    points: Float64Array.from(pts.flatMap((q) => [q.x, q.y, q.z])),
    design: Float32Array.from(st.map((_, i) => 100 + i)),
    ground: Float32Array.from(
      st.map((s, i) =>
        s === STRUCTURE.Bridge
          ? 80
          : s === STRUCTURE.Tunnel
            ? 150
            : s === STRUCTURE.Arches
              ? 60 + i
              : 100 + i,
      ),
    ),
    structure: Uint8Array.from(st),
    cls: new Uint8Array(st.length).fill(CLASS_KEYS.indexOf(cls)),
    fellBack: 0,
    forced: 0,
    unrouted: 0,
    violations: 0,
    expansions: 0,
    length: 650,
    crossings: Float64Array.from([
      150,
      pts[3]!.x,
      pts[3]!.y,
      pts[3]!.z,
      7,
      40,
      span,
      100 + height,
      1,
      height,
    ]),
  });
  const pack = (l: AlignedLink) => packAlignments([l], R, { ms: 0, tiles: 0 });

  it('finds a crossing’s bridge and a valley’s arches in the alignment record', () => {
    const l = link('main', 70);
    expect(l.crossings.length).toBe(CROSSING_FIELDS);
    const recs = bridgeRecords(pack(l), { road: emptyRoad(), arches: ['the Kessar Arches'] });
    expect(recs.length).toBe(2);
    const [bridge, valley] = recs;
    expect(bridge!.crossing).toBe(0);
    expect(bridge!.site).toBe(-1);
    expect(bridge!.line.points.length).toBe(5); // the run and a neighbor each side
    expect(bridge!.length).toBeCloseTo(200, 0);
    expect(bridge!.line.width).toBe(2 * FORMATION_HALF_WIDTH.main);
    expect(valley!.crossing).toBe(-1);
    expect(valley!.site).toBe(0);
    expect(valley!.line.points.length).toBe(4);
    expect(valley!.span).toBeCloseTo(150, 0);
    expect(valley!.height).toBeCloseTo(40, 3);
    expect(valley!.kind).toBe(BridgeKind.Stone);
    expect(valley!.arches).toBe(archCount(150));
    expect(valley!.name).toBe('the Kessar Arches');
    // Each line carries what the kit lays its arches out by.
    expect(bridge!.line).toMatchObject({ river: true, span: 70, arches: archCount(70) });
    expect(valley!.line).toMatchObject({ river: false, arches: archCount(150) });
    expect(valley!.line.span).toBeCloseTo(150, 0);
    // On a local road, a valley bridge this short and deep hangs on ropes.
    const rope = bridgeRecords(pack(link('local', 70)))[1]!;
    expect(rope.kind).toBe(BridgeKind.Rope);
    expect(rope.arches).toBe(0);
  });

  it('gives an unmatched crossing the kind rule’s answer, a matched one its network kind', () => {
    const style = (cls: 'main' | 'local', span: number, height?: number) =>
      bridgeRecords(pack(link(cls, span, height)))[0]!.line.style;
    expect(style('local', 70)).toBe('timber');
    expect(style('main', 20)).toBe('timber');
    expect(style('main', 70)).toBe('stone');
    // A local road high over a gorge crosses on rope; a main road never does.
    expect(style('local', 70, 40)).toBe('rope');
    expect(style('local', 200, 40)).toBe('timber');
    expect(style('main', 70, 40)).toBe('stone');
    const al = pack(link('main', 70));
    al.crossingBridge[0] = 0;
    const road = emptyRoad();
    expect(bridgeRecords(al, { road })[0]!.line.style).toBe('timber');
    expect(bridgeRecords(al, { road })[0]!.name).toBe('Brann Bridge');
    // A matched bridge on a local road over a deep gorge becomes rope.
    const deep = pack(link('local', 70, 40));
    deep.crossingBridge[0] = 0;
    road.roadClass[0] = RoadClass.Local;
    expect(bridgeRecords(deep, { road })[0]!.kind).toBe(BridgeKind.Rope);
  });

  function emptyRoad(): BridgeList {
    return {
      cells: Int32Array.of(0),
      points: Float64Array.of(pts[3]!.x, pts[3]!.y, pts[3]!.z),
      riverWidth: Float32Array.of(40),
      road: Int32Array.of(3),
      roadClass: Uint8Array.of(RoadClass.Main),
      kind: Uint8Array.of(BridgeKind.Timber),
      span: Float32Array.of(70),
      traffic: Float32Array.of(0),
      detour: Float32Array.of(0),
      names: ['Brann Bridge'],
    };
  }
});

describe('the path crossings’ flaws (WP-2.135)', () => {
  it('raises a rope deck the drawn ground would bury, and leaves a clear one hung as before', () => {
    // The record's deck 2 m over a level-5 ground of 50 m; the drawn ground stands at 51.5 m.
    const low = line(
      80,
      'rope',
      () => 52,
      () => 50,
      { width: 4 },
    );
    const drawn = (d: Readonly<Vec3d>) => 51.5 + 0.02 * Math.abs(frame.toPlane(d)[0]);
    const lifted = new DeckPath({ ...low, groundAt: drawn }, R);
    const hang = ropeHang(lifted);
    const span = hang.sB - hang.sA;
    for (let i = 0; i <= 40; i++) {
      const s = hang.sA + (span * i) / 40;
      const e =
        hang.dA + ((hang.dB - hang.dA) * i) / 40 - catenaryDrop((span * i) / 40, span, hang.sag);
      expect(e - drawn(lifted.dir(s))).toBeGreaterThanOrEqual(ROPE.floor - 0.05);
    }
    expect(hang.dA - drawn(lifted.dir(hang.sA))).toBeGreaterThanOrEqual(ROPE.step - 1e-6);
    // Every plank of the kit's deck over the drawn ground too.
    for (const p of placeBridge({ ...low, groundAt: drawn }, R))
      if (p.model === 'bridge-deck-rope')
        expect(p.at.length() - R - drawn(p.at.clone().normalize())).toBeGreaterThan(0);
    // A gorge's deck far over its ground keeps the line's own hang.
    const deep = line(
      130,
      'rope',
      () => 100,
      (x) => (Math.abs(x) > 60 ? 99.5 : 30),
      { width: 9 },
    );
    const path = new DeckPath(deep, R);
    const h = ropeHang(path);
    expect(h.dA).toBeCloseTo(path.deckAt(h.sA), 9);
    expect(h.sag).toBeCloseTo(ropeSag(path, h.sA, h.sB), 9);
  });

  it('finds the drawn water along a ford’s chord, bridging a short dry gap', () => {
    const wet = (x: number) => (x > -9 && x < -2) || (x > -1 && x < 6);
    const run = fordWater(wet)!;
    expect(run.from).toBeCloseTo(-8.5, 6);
    expect(run.to).toBeCloseTo(5.5, 6);
    expect(fordWater(() => false)).toBeNull();
    // Water off the crossing's point is still found, the nearest run.
    const off = fordWater((x) => x > 12 && x < 20)!;
    expect(off.from).toBeGreaterThan(12);
    expect(off.to).toBeLessThan(20);
  });

  it('lays a ford’s stones across the drawn water on a seeded meander, at the water', () => {
    // A chord of 14 m over a stream the world draws from x = −9 to 7 m, its bed sloping.
    const chord = line(
      14,
      'ford',
      () => 200.06,
      () => 200,
      { width: 2.8, river: true, span: 12 },
    );
    const bed = (d: Readonly<Vec3d>) => 199 + 0.05 * frame.toPlane(d)[0];
    const waterAt = (d: Readonly<Vec3d>) => {
      const x = frame.toPlane(d)[0];
      return { level: bed(d), edge: x > -9 && x < 7 ? -1 : 1 };
    };
    const lay = (seed: number) => {
      let s = seed;
      const random = () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        return s / 2 ** 32;
      };
      return placeBridge({ ...chord, waterAt, random }, R).filter(
        (p) => p.model === 'bridge-step-stone',
      );
    };
    const stones = lay(7);
    const xs = stones.map((p) => frame.toPlane(p.at.clone().normalize()));
    // Bank to bank: from the water's edge on one side to the other's.
    expect(Math.min(...xs.map((v) => v[0]))).toBeLessThan(-8.5);
    expect(Math.max(...xs.map((v) => v[0]))).toBeGreaterThan(6.5);
    // Not a straight line: the stones swing across the chord, and the strides vary.
    expect(Math.max(...xs.map((v) => Math.abs(v[1])))).toBeGreaterThan(0.3);
    const strides = xs.slice(1).map((v, i) => v[0] - xs[i]![0]);
    expect(Math.max(...strides) - Math.min(...strides)).toBeGreaterThan(0.2);
    // Each top `rise` over the water under it, its base in the bed.
    for (const p of stones) {
      const d = p.at.clone().normalize();
      const top = p.at.length() + FORD.top * p.y.length() - R;
      expect(top - bed(d)).toBeCloseTo(FORD.rise, 3);
      expect(p.at.length() - R).toBeLessThan(bed(d));
    }
    // Given the way across (square to the river), the stones wade that way, not along the chord.
    const north = frame.toSphere(0, 1).sub(frame.toSphere(0, 0)).normalize();
    const square = placeBridge(
      {
        ...chord,
        across: north,
        waterAt: (d) => ({ level: bed(d), edge: Math.abs(frame.toPlane(d)[1]) < 5 ? -1 : 1 }),
      },
      R,
    ).filter((p) => p.model === 'bridge-step-stone');
    const ys = square.map((p) => frame.toPlane(p.at.clone().normalize())[1]);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(9.5);
    // In a carved channel the stones break the water, each on a boulder that stands on the bed.
    const deep = placeBridge(
      { ...chord, waterAt: (d) => ({ ...waterAt(d), level: bed(d) + 1.1, bed: bed(d) }) },
      R,
    );
    const feet = deep.filter((p) => p.model === 'bridge-step-foot');
    const tops = deep.filter((p) => p.model === 'bridge-step-stone');
    expect(feet.length).toBe(tops.length);
    for (const [i, p] of feet.entries()) {
      const d = p.at.clone().normalize();
      const over = (q: (typeof deep)[number], y: number) => q.at.length() + y * q.y.length() - R;
      expect(over(p, 0)).toBeCloseTo(bed(d), 3);
      expect(over(tops[i]!, FORD.top)).toBeCloseTo(bed(d) + 1.1 + FORD.proud, 3);
      expect(over(p, 1)).toBeGreaterThan(over(tops[i]!, -0.08));
    }
    // The same stream lays the same ford; another lays another.
    expect(lay(7).map((p) => p.at.x)).toEqual(stones.map((p) => p.at.x));
    expect(lay(8).map((p) => p.at.x)).not.toEqual(stones.map((p) => p.at.x));
  });
});
