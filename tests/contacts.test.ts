/**
 * WP-2.98a: the contact seams without a hole, hidden by overlap (D-639, D-640). Every fixed mesh
 * that stands on the drawn ground reaches under the lowest ground of its own footprint by its
 * margin, so neither a hollow between the points it was sampled at nor a coarser level's facets
 * open a gap under it: a bridge's piers, abutments and bents under the ground the bridge layer
 * gives the kit (not the record's points, up to hundreds of meters apart), a rope bridge's
 * landing at a gorge's lip on masonry to the ground, and the planned settlements' buildings,
 * landmarks and walls over a ditch their corners straddle. The drawn ground of real worlds
 * against these figures is measured by tools/contacts.preview.ts.
 */
import { describe, expect, it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { DEG, PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import {
  DeckPath,
  FOOTING,
  kitModel,
  placeBridge,
  ROPE,
} from '../src/render/world/infra/bridgeKit';
import type { BridgeLine, Placement } from '../src/render/world/infra/bridgeKit';
import {
  GeometryWriter,
  Lod,
  PLINTH,
  writeBuilding,
  writeLandmark,
  writeWallGate,
  writeWallSection,
  writeWallTower,
} from '../src/render/world/city/cityMesh';
import type { GroundAt } from '../src/render/world/city/cityMesh';
import { archCount } from '../src/world/graph/bridges';
import { gnomonic } from '../src/world/networks/pieces';
import { SettlementFrame } from '../src/world/settlements/frame';
import { BUILDING_FIELDS, packPlan } from '../src/world/settlements/pack';
import { planSettlement } from '../src/world/settlements/plan';
import { Style, Tier } from '../src/world/settlements/types';
import type { SettlementInput } from '../src/world/settlements/types';

const R = PLANET_RADIUS;
const c = latLonToDirection(30 * DEG, -10 * DEG);
const frame = gnomonic(c, R);

/** A part's lowest vertices (model frame) in the planet frame. */
function bottom(p: Placement): Vec3d[] {
  const m = kitModel(p.model);
  let y0 = Infinity;
  for (let i = 1; i < m.position.length; i += 3) y0 = Math.min(y0, m.position[i]!);
  const out: Vec3d[] = [];
  for (let i = 0; i < m.position.length; i += 3)
    if (m.position[i + 1]! < y0 + 1e-3)
      out.push(
        p.at
          .clone()
          .addScaled(p.x, m.position[i]!)
          .addScaled(p.y, m.position[i + 1]!)
          .addScaled(p.z, m.position[i + 2]!),
      );
  return out;
}

/** The lowest ground under a set of points and their outline's middles, sampled finely. */
function lowestUnder(pts: Vec3d[], ground: (d: Readonly<Vec3d>) => number): number {
  let lo = Infinity;
  for (const a of pts)
    for (const b of pts)
      for (let k = 0; k <= 8; k++)
        lo = Math.min(
          lo,
          ground(
            a
              .clone()
              .scale(1 - k / 8)
              .addScaled(b, k / 8)
              .normalize(),
          ),
        );
  return lo;
}

describe('bridge footings under the drawn ground (D-639)', () => {
  // A V valley 80 m deep whose record carries only its rims and one point 150 m down the side:
  // the line's own samples miss the floor under the piers between them.
  const valleyGround = (d: Readonly<Vec3d>) => {
    const [x, y] = frame.toPlane(d);
    return 120 + Math.abs(x) * 0.5 + 0.05 * y;
  };
  const xs = [-170, -160, -10, 160, 170];
  const sparse: BridgeLine = {
    points: xs.map((x) => frame.toSphere(x, 0)),
    deck: xs.map(() => 205),
    ground: xs.map((x) => (Math.abs(x) >= 160 ? 205 : 200)),
    width: 14,
    style: 'stone',
    river: false,
    span: 340,
    arches: archCount(340),
  };

  it('stands every pier and abutment under the lowest drawn ground of its footprint', () => {
    const parts = placeBridge({ ...sparse, groundAt: valleyGround }, R);
    // The piers' stacks: only each stack's lowest tier meets the ground.
    const stacks = new Map<string, Placement>();
    for (const p of parts.filter((q) => q.model === 'bridge-pier')) {
      const d = p.at.clone().normalize();
      const k = `${Math.round(d.x * R)},${Math.round(d.y * R)},${Math.round(d.z * R)}`;
      const was = stacks.get(k);
      if (!was || p.at.length() < was.at.length()) stacks.set(k, p);
    }
    expect(stacks.size).toBeGreaterThan(5);
    for (const p of stacks.values()) {
      const feet = bottom(p);
      const foot = Math.max(...feet.map((f) => f.length() - R));
      expect(foot).toBeLessThanOrEqual(lowestUnder(feet, valleyGround) - FOOTING.pier + 0.3);
    }
    for (const p of parts.filter((q) => q.model === 'bridge-abutment')) {
      const feet = bottom(p);
      const foot = Math.max(...feet.map((f) => f.length() - R));
      expect(foot).toBeLessThanOrEqual(lowestUnder(feet, valleyGround) - FOOTING.abutment + 0.3);
    }
    // Without the drawn ground, the piers stand on the line's samples, tens of meters up.
    const blind = placeBridge(sparse, R).filter((q) => q.model === 'bridge-pier');
    const lowestBlind = Math.min(...blind.map((p) => p.at.length() - R));
    const lowestSeen = Math.min(...[...stacks.values()].map((p) => p.at.length() - R));
    expect(lowestBlind - lowestSeen).toBeGreaterThan(30);
  });

  it('puts masonry under a rope landing where the ground falls away at a gorge’s lip', () => {
    // The ground under the line's end at the deck, falling 6 m within the landing's footprint.
    const lip = (d: Readonly<Vec3d>) => {
      const [x] = frame.toPlane(d);
      const fromEnd = x + 60;
      return fromEnd < 1 ? 200 : fromEnd < 6 ? 194 : 120;
    };
    const ends = [-60, -50, 50, 60];
    const rope: BridgeLine = {
      points: ends.map((x) => frame.toSphere(x, 0)),
      deck: ends.map(() => 200),
      ground: ends.map((x) => (Math.abs(x) === 60 ? 200 : 120)),
      width: 6,
      style: 'rope',
    };
    const parts = placeBridge({ ...rope, groundAt: lip }, R);
    const masonry = parts.filter((p) => p.model === 'bridge-abutment');
    expect(masonry.length).toBeGreaterThanOrEqual(1);
    const path = new DeckPath(rope, R);
    const sA = Math.min(ROPE.gate, path.length * 0.1);
    for (const p of masonry) {
      const feet = bottom(p);
      const foot = Math.max(...feet.map((f) => f.length() - R));
      expect(foot).toBeLessThanOrEqual(194 - FOOTING.landing + 1e-3);
      // It reaches the landing's foot.
      const top = p.at.clone().add(p.y).length() - R;
      expect(top).toBeGreaterThanOrEqual(path.deckAt(sA) - ROPE.landing);
    }
    // On level banks the masonry lies buried: its top at the landing's foot, under the ground,
    // its foot FOOTING.landing under that (it is there for the coarser levels' facets at a lip).
    // The gorge stays between the banks: over ground level with the deck all the way across, the
    // rope is lifted clear of it (`ropeHang`, WP-2.135) and its landings stand on their blocks.
    const banks = (d: Readonly<Vec3d>) => (Math.abs(frame.toPlane(d)[0]) >= 50 ? 200 : 120);
    const level = placeBridge({ ...rope, groundAt: banks }, R);
    for (const p of level.filter((q) => q.model === 'bridge-abutment')) {
      expect(p.at.clone().add(p.y).length() - R).toBeLessThan(200);
      expect(Math.max(...bottom(p).map((f) => f.length() - R))).toBeLessThanOrEqual(
        200 - FOOTING.landing + 1e-3,
      );
    }
  });
});

describe('settlement plinths under the drawn ground (D-640)', () => {
  const RADIUS = 1e6;
  const input: SettlementInput = {
    key: 's9',
    name: 'Testgrad',
    center: [0, 0, 1],
    population: 60_000,
    tier: Tier.Town,
    style: Style.Mediterranean,
    flavor: 1,
    outline: Array.from({ length: 32 }, () => 2400),
    arterials: [{ points: [-4000, 30, 4000, -30], roadClass: 0 }],
    rivers: [],
    coasts: [],
    port: false,
    ground: { height: () => 50, water: () => false },
  };
  const plan = packPlan(planSettlement(input, 11, { radius: RADIUS }));
  const sf = new SettlementFrame(plan.center, RADIUS);
  /** A ground on a 10% slope crossed by ditches 4 m wide and 5 m deep every 23 m. */
  const ground: GroundAt = (x) => 50 + 0.1 * x - (((x % 23) + 23) % 23 < 4 ? 5 : 0);
  const below = (cs: number[], closed = true) => {
    let lo = Infinity;
    const n = cs.length / 2;
    for (let i = 0; i < (closed ? n : n - 1); i++)
      for (let k = 0; k <= 40; k++) {
        const t = k / 40;
        const j = (i + 1) % n;
        lo = Math.min(
          lo,
          ground!(
            cs[i * 2]! + (cs[j * 2]! - cs[i * 2]!) * t,
            cs[i * 2 + 1]! + (cs[j * 2 + 1]! - cs[i * 2 + 1]!) * t,
          )!,
        );
      }
    return lo;
  };
  /** A written piece's lowest vertex height (m over the sea-level sphere). */
  const footOf = (w: GeometryWriter) => {
    const g = w.finish();
    let lo = Infinity;
    for (let v = 0; v < g.position.length / 3; v++) {
      const p = new Vec3d(
        g.position[v * 3]!,
        g.position[v * 3 + 1]!,
        g.position[v * 3 + 2]! + RADIUS,
      );
      lo = Math.min(lo, p.length() - RADIUS + g.ground[v]!);
    }
    return lo;
  };

  it('sinks every building, at the kit’s and the boxes’ detail, under a ditch its corners straddle', () => {
    const b = plan.buildings;
    const n = b.length / BUILDING_FIELDS;
    expect(n).toBeGreaterThan(200);
    let straddling = 0;
    for (const lod of [Lod.Kit, Lod.Box]) {
      for (let i = 0; i < n; i++) {
        const o = i * BUILDING_FIELDS;
        const [x, y, a, hl, hw] = [b[o]!, b[o + 1]!, b[o + 2]!, b[o + 3]!, b[o + 4]!];
        const cs = [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ].flatMap(([u, v]) => [
          x + u! * hl * Math.cos(a) - v! * hw * Math.sin(a),
          y + u! * hl * Math.sin(a) + v! * hw * Math.cos(a),
        ]);
        const corners = Math.min(...[0, 2, 4, 6].map((k) => ground(cs[k]!, cs[k + 1]!)!));
        const lo = below(cs);
        if (lo < corners - 1) straddling++;
        const w = new GeometryWriter(sf, [0, 0, RADIUS]);
        expect(writeBuilding(w, plan, i, lod, ground)).toBe(true);
        expect(footOf(w)).toBeLessThanOrEqual(lo - PLINTH[lod]! + 0.35);
      }
    }
    expect(straddling).toBeGreaterThan(50);
  });

  it('sinks the landmarks, the wall, its towers and its gates under the ground round them', () => {
    expect(plan.wall).not.toBeNull();
    const wall = plan.wall!;
    for (const lod of [Lod.Kit, Lod.Box]) {
      for (let i = 0; i < plan.landmarks.length; i++) {
        const l = plan.landmarks[i]!;
        const w = new GeometryWriter(sf, [0, 0, RADIUS]);
        expect(writeLandmark(w, plan, i, lod, ground)).toBe(true);
        if (w.triangles === 0) continue;
        // Standing alone on its own footprint (a temple's tower beside its hall is the hall's).
        if (l.building >= 0) continue;
        const r = l.size;
        const ring = Array.from({ length: 16 }, (_, k) => [
          l.x + r * Math.cos((k / 16) * 2 * Math.PI),
          l.y + r * Math.sin((k / 16) * 2 * Math.PI),
        ]).flat();
        expect(footOf(w)).toBeLessThanOrEqual(below(ring) - PLINTH[lod]! + 0.35);
      }
      for (let i = 0; i < wall.towers.length; i++) {
        const t = wall.towers[i]!;
        const w = new GeometryWriter(sf, [0, 0, RADIUS]);
        expect(writeWallTower(w, wall, i, lod, ground)).toBe(true);
        const ring = Array.from({ length: 16 }, (_, k) => [
          t.x + t.size * Math.cos((k / 16) * 2 * Math.PI),
          t.y + t.size * Math.sin((k / 16) * 2 * Math.PI),
        ]).flat();
        expect(footOf(w)).toBeLessThanOrEqual(below(ring) - PLINTH[lod]! + 0.35);
      }
      for (let i = 0; i < wall.gates.length; i++) {
        const g = wall.gates[i]!;
        const w = new GeometryWriter(sf, [0, 0, RADIUS]);
        expect(writeWallGate(w, wall, i, lod, ground)).toBe(true);
        const ring = Array.from({ length: 16 }, (_, k) => [
          g.x + g.halfLength * Math.cos((k / 16) * 2 * Math.PI),
          g.y + g.halfLength * Math.sin((k / 16) * 2 * Math.PI),
        ]).flat();
        expect(footOf(w)).toBeLessThanOrEqual(below(ring) - PLINTH[lod]! + 0.35);
      }
      for (let i = 0; i < wall.sections.length; i++) {
        const w = new GeometryWriter(sf, [0, 0, RADIUS]);
        expect(writeWallSection(w, wall, i, lod, ground)).toBe(true);
        const p = wall.sections[i]!.points;
        expect(footOf(w)).toBeLessThanOrEqual(below(p, false) - PLINTH[lod]! + 0.35);
      }
    }
  });
});
