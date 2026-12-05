/**
 * Plain throats for the openings of sites (WP-2.35a, P-025 §2): the closed sleeve of dark rock
 * behind a mouth in a slope or down a shaft that plugs the opening, so nothing but the interior
 * shows through it, and the dark recess an entrance shows while its opening is closed (D-110).
 *
 * - **A mouth in a slope**: an arched sleeve from the apron's outer edge to just past the
 *   opening's inner end, closed at the back; its walls `THROAT.wall` m thick, a floor slab
 *   `THROAT.slab` m deep under it, so the opening's margin and the ground under its floor stay
 *   inside the rock (the collar). Where the slope falls away, the sleeve stands out of it as a
 *   short porch.
 * - **A shaft**: a ring wall from under the floor slab to the opening's top, as thick, and a
 *   floor.
 *
 * The entrance kits that dress these (a ragged rock arch, a rim of fallen blocks) come with the
 * natural caves (WP-2.37); until then the throat is the whole entrance. Each vertex carries
 * its depth (m in from the face, or down from the rim) for the daylight's fade. Positions are
 * float32 offsets (m) from the site's origin, in the planet frame. Pure: no three.js.
 */
import { Vec3d } from '../../../core/vec3d';
import { localFrame } from '../../../world/edits/frame';
import { OPENING } from '../../../world/edits/openings';
import type { OpeningSite, Shaft, SlopeMouth } from '../../../world/edits/openings';

/** The throats' proportions (m). */
export const THROAT = {
  /** The walls' thickness: over the opening's margin, so its edge stays in the rock. */
  wall: 0.6,
  /** The floor slab's depth: under the opening's reach below the floor. */
  slab: OPENING.below + 0.4,
  /** Segments of an arch, and round a shaft. */
  arch: 10,
  ring: 20,
  /** The back wall stands this far past the opening's inner end. */
  back: 0.4,
  /** The recess stands this far behind a mouth's face, or under a shaft's top. */
  recess: 0.2,
} as const;

/** Rock in the throats (linear), and the recess's near black. */
export const THROAT_ROCK = [0.23, 0.2, 0.17] as const;
export const RECESS_COLOR = [0.012, 0.0105, 0.0095] as const;

export interface ThroatGeometry {
  origin: Vec3d;
  position: Float32Array;
  normal: Float32Array;
  /** Per vertex, its depth (m) in from the face or down from the rim. */
  depth: Float32Array;
  triangles: number;
}

class Builder {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly dep: number[] = [];
  /** With `facing`, every triangle is wound to face along it (a single-sided recess). */
  constructor(
    readonly origin: Vec3d,
    private readonly facing: Vec3d | null = null,
  ) {}

  /** A flat triangle (planet-frame points), with each corner's depth. */
  tri(a: Vec3d, b: Vec3d, c: Vec3d, da: number, db: number, dc: number): void {
    const n = b.clone().sub(a).cross(c.clone().sub(a));
    if (n.length() < 1e-9) return;
    n.normalize();
    if (this.facing && n.dot(this.facing) < 0) {
      this.tri(a, c, b, da, dc, db);
      return;
    }
    for (const [p, d] of [
      [a, da],
      [b, db],
      [c, dc],
    ] as const) {
      this.pos.push(p.x - this.origin.x, p.y - this.origin.y, p.z - this.origin.z);
      this.nor.push(n.x, n.y, n.z);
      this.dep.push(d);
    }
  }

  quad(a: Vec3d, b: Vec3d, c: Vec3d, d: Vec3d, da: number, db: number, dc: number, dd: number) {
    this.tri(a, b, c, da, db, dc);
    this.tri(a, c, d, da, dc, dd);
  }

  build(): ThroatGeometry {
    return {
      origin: this.origin,
      position: Float32Array.from(this.pos),
      normal: Float32Array.from(this.nor),
      depth: Float32Array.from(this.dep),
      triangles: this.pos.length / 9,
    };
  }
}

/** A slope mouth's frame: a point `along` m in, `across` m right, `up` m over the floor. */
function slopeFrame(m: SlopeMouth, R: number) {
  const right = m.axis.clone().cross(m.at).normalize();
  return (along: number, across: number, up: number) =>
    m.at
      .clone()
      .addScaled(m.axis, along / R)
      .normalize()
      .scale(R + m.floor + up)
      .addScaled(right, across);
}

/** The arch's profile (across, up) from the left foot round to the right, `grow` m out. */
function archProfile(half: number, spring: number, grow: number, foot: number): [number, number][] {
  const rise = Math.min(OPENING.rise, half) + grow;
  const w = half + grow;
  const out: [number, number][] = [[-w, foot]];
  for (let k = 0; k <= THROAT.arch; k++) {
    const a = Math.PI - (k / THROAT.arch) * Math.PI;
    out.push([w * Math.cos(a), spring + rise * Math.sin(a)]);
  }
  out.push([w, foot]);
  return out;
}

function slopeThroat(m: SlopeMouth, R: number): ThroatGeometry {
  const at = slopeFrame(m, R);
  const b = new Builder(at(0, 0, 0));
  const s0 = -m.apron;
  const s1 = m.depth * (1 + OPENING.overlap) + THROAT.back;
  const inner = archProfile(m.halfWidth, m.spring, 0, 0);
  const outer = archProfile(m.halfWidth, m.spring, THROAT.wall, -THROAT.slab);
  const d = (s: number) => Math.max(0, s);
  for (let k = 0; k + 1 < inner.length; k++) {
    const [u0, v0] = inner[k]!;
    const [u1, v1] = inner[k + 1]!;
    // Inside, facing the axis.
    b.quad(at(s0, u0, v0), at(s0, u1, v1), at(s1, u1, v1), at(s1, u0, v0), d(s0), d(s0), s1, s1);
    const [x0, y0] = outer[k]!;
    const [x1, y1] = outer[k + 1]!;
    // Outside, facing out.
    b.quad(at(s0, x0, y0), at(s1, x0, y0), at(s1, x1, y1), at(s0, x1, y1), 0, s1, s1, 0);
    // The front between them.
    b.quad(at(s0, u0, v0), at(s0, x0, y0), at(s0, x1, y1), at(s0, u1, v1), 0, 0, 0, 0);
  }
  const w = m.halfWidth;
  const W = w + THROAT.wall;
  // The floor, and the slab's front under it.
  b.quad(at(s0, w, 0), at(s0, -w, 0), at(s1, -w, 0), at(s1, w, 0), 0, 0, s1, s1);
  b.quad(
    at(s0, -w, 0),
    at(s0, w, 0),
    at(s0, W, -THROAT.slab),
    at(s0, -W, -THROAT.slab),
    0,
    0,
    0,
    0,
  );
  // The back wall, facing in.
  const c = at(s1, 0, m.spring * 0.5);
  for (let k = 0; k + 1 < inner.length; k++) {
    const [u0, v0] = inner[k]!;
    const [u1, v1] = inner[k + 1]!;
    b.tri(c, at(s1, u1, v1), at(s1, u0, v0), s1, s1, s1);
  }
  b.tri(c, at(s1, -w, 0), at(s1, w, 0), s1, s1, s1);
  return b.build();
}

function shaftThroat(s: Shaft, R: number): ThroatGeometry {
  const { east, north } = localFrame(s.at);
  const p = (r: number, ang: number, z: number) =>
    s.at
      .clone()
      .scale(R + z)
      .addScaled(east, r * Math.cos(ang))
      .addScaled(north, r * Math.sin(ang));
  const b = new Builder(s.at.clone().scale(R + s.top));
  const r0 = s.radius;
  const r1 = s.radius + THROAT.wall;
  const zb = s.floor - THROAT.slab;
  const down = s.top - s.floor;
  for (let k = 0; k < THROAT.ring; k++) {
    const a0 = (k / THROAT.ring) * 2 * Math.PI;
    const a1 = ((k + 1) / THROAT.ring) * 2 * Math.PI;
    // Inside, facing the axis; outside, facing out; the rim on top; the floor.
    b.quad(
      p(r0, a0, s.floor),
      p(r0, a0, s.top),
      p(r0, a1, s.top),
      p(r0, a1, s.floor),
      down,
      0,
      0,
      down,
    );
    b.quad(p(r1, a0, zb), p(r1, a1, zb), p(r1, a1, s.top), p(r1, a0, s.top), down, down, 0, 0);
    b.quad(p(r0, a0, s.top), p(r1, a0, s.top), p(r1, a1, s.top), p(r0, a1, s.top), 0, 0, 0, 0);
    b.tri(p(0, 0, s.floor), p(r0, a0, s.floor), p(r0, a1, s.floor), down, down, down);
  }
  return b.build();
}

/** The throat of a site. */
export function buildThroat(site: OpeningSite, R: number): ThroatGeometry {
  return site.kind === 'shaft' ? shaftThroat(site, R) : slopeThroat(site, R);
}

/**
 * The recess a site's entrance shows while its opening is closed: the passage's profile just
 * behind its face, or the shaft's disc just under its top, near black (`RECESS_COLOR`), facing
 * out only, so from inside the view out is not blocked.
 */
export function buildRecess(site: OpeningSite, R: number): ThroatGeometry {
  if (site.kind === 'shaft') {
    const { east, north } = localFrame(site.at);
    const z = site.top - THROAT.recess;
    const b = new Builder(site.at.clone().scale(R + z), site.at.clone());
    const p = (ang: number) =>
      site.at
        .clone()
        .scale(R + z)
        .addScaled(east, (site.radius + 0.05) * Math.cos(ang))
        .addScaled(north, (site.radius + 0.05) * Math.sin(ang));
    const c = site.at.clone().scale(R + z);
    for (let k = 0; k < THROAT.ring; k++)
      b.tri(
        c,
        p(((k + 1) / THROAT.ring) * 2 * Math.PI),
        p((k / THROAT.ring) * 2 * Math.PI),
        0,
        0,
        0,
      );
    return b.build();
  }
  const at = slopeFrame(site, R);
  const s = -THROAT.recess;
  const b = new Builder(at(s, 0, 0), site.axis.clone().scale(-1));
  const profile = archProfile(site.halfWidth, site.spring, 0.05, 0);
  const c = at(s, 0, site.spring * 0.5);
  for (let k = 0; k + 1 < profile.length; k++) {
    const [u0, v0] = profile[k]!;
    const [u1, v1] = profile[k + 1]!;
    b.tri(c, at(s, u0, v0), at(s, u1, v1), 0, 0, 0);
  }
  b.tri(c, at(s, profile.at(-1)![0], 0), at(s, profile[0]![0], 0), 0, 0, 0);
  return b.build();
}

/**
 * The recess of a carved portal while its opening is closed: the bore's profile `THROAT.recess`
 * m behind the face, closed along the floor, facing out of the bore only; `point(s, u, v)`
 * gives the planet-frame point at arc length s, u m right of the axis, v m over the floor.
 */
export function portalRecess(
  point: (s: number, u: number, v: number) => Vec3d,
  face: number,
  inward: 1 | -1,
  halfWidth: number,
  spring: number,
): ThroatGeometry {
  const s = face + inward * THROAT.recess;
  const profile = archProfile(halfWidth, spring, 0.05, 0);
  const c = point(s, 0, spring * 0.5);
  const b = new Builder(c, point(s - inward, 0, spring * 0.5).sub(c));
  for (let k = 0; k < profile.length; k++) {
    const [u0, v0] = profile[k]!;
    const [u1, v1] = profile[(k + 1) % profile.length]!;
    b.tri(c, point(s, u0, v0), point(s, u1, v1), 0, 0, 0);
  }
  return b.build();
}
