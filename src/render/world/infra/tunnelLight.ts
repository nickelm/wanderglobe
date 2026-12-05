/**
 * Light inside a carved tunnel (WP-2.36a, D-114, P-025 §5): daylight enters a bore only
 * through its mouths. Pure: no three.js; the layer's shaders read what this bakes.
 *
 * - **Portal light**, baked per vertex when a chunk is built (`bakePortalLight`): each vertex's
 *   view of each mouth's opening, the form factor of the opening's outline (the bore's profile
 *   at the portal face) from the vertex by Lambert's formula for a polygon (Baum, Rushmeier
 *   and Winget 1989), clipped to the vertex's hemisphere and weighted by the share of the
 *   opening it sees past the bore's own walls (`sightOf`: straight lines to four points of the
 *   opening, tested against the bore's profile along the way, so a bend hides a mouth); and a
 *   bounce that falls off with the path distance to the mouth, exp(−d / λ) with λ the
 *   passage's width, which carries light round a bend. At draw time both multiply the outdoor
 *   light at the mouth (`INDOOR.aperture` of what a level surface there takes), so a mouth is
 *   bright at noon, blue in the twilight and dark at night, and lightning flashes at it.
 * - **The sun through a mouth** is the shader's: a fragment whose ray toward the sun leaves by
 *   the opening (in the face's frame) takes the sunlight at the mouth, by the share of the
 *   opening the vertex sees (`sight`).
 * - **Enclosure** (`enclosure`): 0 outside a bore, rising to 1 over `INDOOR.depth` m in from
 *   the nearer face, which the scene's exposure follows (`INDOOR.stops` at 1).
 *
 * Distances in meters; points planet-centered (m), float64.
 */
import { Vec3d } from '../../../core/vec3d';
import {
  crownHeight,
  profileHeight,
  TUNNEL,
  tunnelFrame,
  tunnelPoint,
} from '../../../world/networks/tunnels';
import type { TorchLayout, TunnelPlace, TunnelRecord } from '../../../world/networks/tunnels';

/** The indoor light's tuning values (WP-2.36a, D-266, D-267). */
export const INDOOR = {
  /** Exposure raised by this many stops at full enclosure (P-025 §5: about +3). */
  stops: 3,
  /** Enclosure rises from 0 at a portal face to 1 this far in (m). */
  depth: 6,
  /** Time constants of the exposure's adaptation going in and coming out (s). */
  adaptIn: 1.5,
  adaptOut: 0.4,
  /**
   * The brightness of a mouth's opening seen from inside, as a share of the light on level
   * ground outside it: about half sky, half lit ground.
   */
  aperture: 0.6,
  /** The bounce off the lit floor and walls near a mouth, as a share of the opening's light. */
  bounce: 0.5,
  /** Portal light is baked for vertices within this far (m) of a face; beyond it is nil. */
  reach: 160,
  /** Over this far (m) in from a face, a surface's light hands over from the world's to the bore's. */
  shelter: 1.5,
  /** A line of sight may graze the rough rock by this much (m) beyond the bore's nominal profile. */
  graze: 0.9,
} as const;

/** The torches' light: warm, as the effects' fire (linear). */
export const TORCH_COLOR = [1, 0.58, 0.26] as const;
/**
 * A torch's light on a wall facing it at a meter (display units, before albedo), set for the
 * indoor exposure: about an eighth of WP-2.2e's 5, which lit the walls at the outdoor exposure.
 */
export const TORCH_LIGHT = 0.45;
/** A torch's light falls to a quarter at this distance (m), and on as its inverse fourth power. */
export const TORCH_REACH = 3.2;
/** The floor of light in a tunnel between torches (linear, display units, before albedo). */
export const TUNNEL_AMBIENT = [0.004, 0.0032, 0.0025] as const;
/**
 * Under the open sky (the portal's face, its cutting) the torches keep WP-2.2e's levels, set
 * for the outdoor exposure, which the indoor ones hand over to over `INDOOR.shelter` (D-268):
 * a torch's light at a meter, the floor of light, and the flames' brightness (the portals'
 * flames; those in the bore burn at `FLAME_INDOOR`).
 */
export const TORCH_OPEN = { light: 5, ambient: [0.03, 0.024, 0.019], flame: 3.5 } as const;
/** The flames in a bore (display units): bright under the indoor exposure too. */
export const FLAME_INDOOR = 1.6;

/** The (u, v) outline of a bore's opening at a face: its walls and its flattened arch. */
export function apertureOutline(halfWidth: number): [number, number][] {
  const B = halfWidth;
  const Hs = TUNNEL.spring;
  const rho = Math.min(TUNNEL.rise, B);
  const out: [number, number][] = [
    [-B, 0],
    [-B, Hs],
  ];
  const steps = 8;
  for (let m = 1; m < steps; m++) {
    const th = Math.PI - (Math.PI * m) / steps;
    out.push([B * Math.cos(th), Hs + rho * Math.sin(th)]);
  }
  out.push([B, Hs], [B, 0]);
  return out;
}

/** Four points of the opening a line of sight is drawn to: low middle, both sides, high middle. */
function sightTargets(halfWidth: number): [number, number][] {
  const B = halfWidth;
  return [
    [0, 0.6],
    [-0.6 * B, 2],
    [0.6 * B, 2],
    [0, TUNNEL.spring + 0.5 * Math.min(TUNNEL.rise, B)],
  ];
}

/**
 * The form factor from a point `x` with unit normal `n` to a planar polygon (planet-centered
 * points): the share of a Lambertian surface's irradiance a uniformly bright polygon gives,
 * 1 for a whole hemisphere. The polygon is clipped to the half-space in front of the surface.
 */
export function formFactor(
  x: Readonly<Vec3d>,
  n: Readonly<Vec3d>,
  polygon: readonly Readonly<Vec3d>[],
): number {
  const rel = polygon.map((p) => p.clone().sub(x));
  const clipped: Vec3d[] = [];
  for (let i = 0; i < rel.length; i++) {
    const a = rel[i]!;
    const b = rel[(i + 1) % rel.length]!;
    const da = a.dot(n);
    const db = b.dot(n);
    if (da > 0) clipped.push(a);
    if (da > 0 !== db > 0) {
      const f = da / (da - db);
      clipped.push(
        a
          .clone()
          .scale(1 - f)
          .addScaled(b, f),
      );
    }
  }
  if (clipped.length < 3) return 0;
  let sum = 0;
  const c = new Vec3d();
  for (let i = 0; i < clipped.length; i++) {
    const a = clipped[i]!.clone();
    const b = clipped[(i + 1) % clipped.length]!.clone();
    const la = a.length();
    const lb = b.length();
    if (la < 1e-9 || lb < 1e-9) continue;
    a.scale(1 / la);
    b.scale(1 / lb);
    c.copy(a).cross(b);
    const len = c.length();
    if (len < 1e-12) continue;
    const theta = Math.atan2(len, a.dot(b));
    sum += (theta * c.dot(n)) / len;
  }
  return Math.min(1, Math.abs(sum) / (2 * Math.PI));
}

/**
 * The bore from one face inward, sampled every meter: the floor's axis point and the frame at
 * each, so the lines of sight test the profile without a search along the line.
 */
export class BoreSampler {
  readonly face: number;
  /** +1 from the entry inward (increasing arc length), −1 from the exit. */
  readonly dir: number;
  private readonly axis: Vec3d[] = [];
  private readonly frames: { u: Vec3d; f: Vec3d; r: Vec3d }[] = [];
  /** The opening's outline and its sight targets at the face (planet-centered). */
  readonly outline: Vec3d[];
  readonly targets: Vec3d[];

  constructor(
    readonly t: TunnelRecord,
    end: 0 | 1,
    readonly R: number,
    reach: number = INDOOR.reach,
  ) {
    this.face = t.portals[end];
    this.dir = end === 0 ? 1 : -1;
    const n = Math.max(1, Math.ceil(Math.min(reach + 2, t.length)));
    for (let k = 0; k <= n; k++) {
      const s = this.face + this.dir * Math.min(k, t.length);
      this.axis.push(tunnelPoint(t, s, R));
      this.frames.push(tunnelFrame(t, s));
    }
    const at = (u: number, v: number) => {
      const { u: up, r } = this.frames[0]!;
      return this.axis[0]!.clone().addScaled(up, v).addScaled(r, u);
    };
    this.outline = apertureOutline(t.halfWidth).map(([u, v]) => at(u, v));
    this.targets = sightTargets(t.halfWidth).map(([u, v]) => at(u, v));
  }

  /** How far in from the face (m) the samples reach. */
  get length(): number {
    return this.axis.length - 1;
  }

  /** Where `q` lies: inward distance from the face, offset right, height over the floor. */
  place(q: Readonly<Vec3d>, inward: number): { g: number; lateral: number; height: number } {
    let g = inward;
    const d = new Vec3d();
    for (let it = 0; it < 2; it++) {
      const k = Math.min(this.length - 1, Math.max(0, Math.floor(g)));
      const f = Math.min(1, Math.max(0, g - k));
      const a = d
        .copy(this.axis[k]!)
        .scale(1 - f)
        .addScaled(this.axis[k + 1]!, f);
      const fr = this.frames[f < 0.5 ? k : k + 1]!;
      const rel = new Vec3d().copy(q).sub(a);
      if (it === 1) return { g, lateral: rel.dot(fr.r), height: rel.dot(fr.u) };
      g += this.dir * rel.dot(fr.f);
    }
    return { g, lateral: 0, height: 0 };
  }

  /**
   * Whether the straight line from `x` (`inward` m in from the face) to `target` stays inside
   * the bore's profile, grown by `INDOOR.graze`: a winding bore hides its mouth.
   */
  sees(x: Readonly<Vec3d>, inward: number, target: Readonly<Vec3d>): boolean {
    const B = this.t.halfWidth;
    const len = x.distanceTo(target);
    const steps = Math.min(60, Math.max(2, Math.ceil(len / 3)));
    const q = new Vec3d();
    for (let k = 1; k < steps; k++) {
      const f = k / steps;
      q.copy(x)
        .scale(1 - f)
        .addScaled(target, f);
      const p = this.place(q, inward * (1 - f));
      if (p.g < -1 || p.g > this.length) return false;
      const lateral = Math.abs(p.lateral);
      if (lateral > B + INDOOR.graze) return false;
      if (p.height < -INDOOR.graze) return false;
      if (p.height > profileHeight(B, Math.min(lateral, B)) + INDOOR.graze) return false;
    }
    return true;
  }

  /** The share of the opening's sight targets point `x` (`inward` m in) sees, 0..1. */
  sightOf(x: Readonly<Vec3d>, inward: number): number {
    let n = 0;
    for (const t of this.targets) if (this.sees(x, inward, t)) n++;
    return n / this.targets.length;
  }
}

/** Portal light per vertex: (form factor, bounce) for the entry and the exit, and each one's sight. */
export interface PortalLight {
  /** Per vertex: entry's form factor, exit's form factor, entry's bounce, exit's bounce. */
  portal: Float32Array;
  /** Per vertex: the share of the entry's and of the exit's opening it sees, 0..1. */
  sight: Float32Array;
}

/** The bounce's falloff length in a bore (m): the passage's width. */
export function bounceLength(t: TunnelRecord): number {
  return 2 * t.halfWidth;
}

/**
 * Bakes the portal light of a chunk's vertices (`position` offsets from `origin`, flat
 * `normal`s pointing into the air, and each vertex's (s, u, v) in `bore`). Vertices outside a
 * face, or beyond `INDOOR.reach` from it, take no view of that mouth and a bounce of 1 outside,
 * 0 beyond the reach.
 */
export function bakePortalLight(
  t: TunnelRecord,
  R: number,
  origin: Readonly<Vec3d>,
  position: Float32Array,
  normal: Float32Array,
  bore: Float32Array,
): PortalLight {
  const count = position.length / 3;
  const portal = new Float32Array(count * 4);
  const sight = new Float32Array(count * 2);
  const lambda = bounceLength(t);
  const samplers: (BoreSampler | null)[] = [null, null];
  const x = new Vec3d();
  const n = new Vec3d();
  /** A point's sight of each mouth, shared by the triangles that meet there. */
  const seen = new Map<string, number>();
  for (let i = 0; i < count; i++) {
    const s = bore[i * 3]!;
    for (const end of [0, 1] as const) {
      const face = t.portals[end];
      const g = end === 0 ? s - face : face - s;
      if (g <= 0) {
        portal[i * 4 + 2 + end] = 1;
        sight[i * 2 + end] = 1;
        continue;
      }
      if (g > INDOOR.reach) continue;
      portal[i * 4 + 2 + end] = Math.exp(-g / lambda);
      const sampler = (samplers[end] ??= new BoreSampler(t, end, R));
      x.set(
        origin.x + position[i * 3]!,
        origin.y + position[i * 3 + 1]!,
        origin.z + position[i * 3 + 2]!,
      );
      n.set(normal[i * 3]!, normal[i * 3 + 1]!, normal[i * 3 + 2]!);
      const key = `${end}:${Math.round(x.x * 20)},${Math.round(x.y * 20)},${Math.round(x.z * 20)}`;
      let v = seen.get(key);
      if (v === undefined) {
        v = sampler.sightOf(x, g);
        seen.set(key, v);
      }
      sight[i * 2 + end] = v;
      if (v > 0) portal[i * 4 + end] = formFactor(x, n, sampler.outline) * v;
    }
  }
  return { portal, sight };
}

/** Whether a place lies inside a bore (between its faces, within its profile and a margin). */
export function insideBore(t: TunnelRecord, p: TunnelPlace, margin = 0.5): boolean {
  return (
    p.s > t.portals[0] &&
    p.s < t.portals[1] &&
    Math.abs(p.lateral) < t.halfWidth + margin &&
    p.height > -1.5 &&
    p.height < crownHeight(t.halfWidth) + margin + 1
  );
}

/** How far in from the nearer face (m) a place inside a bore lies; 0 outside it. */
export function inwardDistance(t: TunnelRecord, p: TunnelPlace): number {
  return insideBore(t, p) ? Math.min(p.s - t.portals[0], t.portals[1] - p.s) : 0;
}

const smooth = (a: number, b: number, x: number) => {
  const f = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return f * f * (3 - 2 * f);
};

/** The enclosure at an inward distance (m): 0 at a face, 1 from `INDOOR.depth` in. */
export function enclosure(inward: number): number {
  return smooth(0, INDOOR.depth, inward);
}

/** How far a surface or a body an inward distance (m) in is under the rock, 0..1 (`INDOOR.shelter`). */
export function shelter(inward: number): number {
  return smooth(0, INDOOR.shelter, inward);
}

/** One torch's light at a distance² (m²), as the bore's shader has it, with a mean facing. */
function torchFall(d2: number, reach: number): number {
  const r2 = reach * reach;
  return (r2 / (r2 + Math.max(d2, 0.04))) ** 2;
}

/**
 * The torches' light at a place in a bore (display units, before the torch color and albedo):
 * the three run torches nearest along it and the two at the nearer portal, as the bore's
 * shader sums them, with the facing of a body's faces averaged (0.6) and no flicker. The CPU
 * twin of the shader's sum, for figures in a tunnel.
 */
export function torchLightAt(
  t: TunnelRecord,
  layout: TorchLayout,
  portalOffset: number,
  p: TunnelPlace,
  light = TORCH_LIGHT,
  reach = TORCH_REACH,
): number {
  const { first, spacing, count, side } = layout;
  const k0 = Math.min(Math.max(Math.round((p.s - first) / spacing), 0), Math.max(count - 1, 0));
  let sum = 0;
  const u = t.halfWidth - (TUNNEL.torchInset + 0.03);
  for (let dk = -1; dk <= 1; dk++) {
    const k = k0 + dk;
    if (k < 0 || k >= count) continue;
    const ts = first + k * spacing;
    const tu = side * (k % 2 === 0 ? 1 : -1) * u;
    const d2 = (ts - p.s) ** 2 + (tu - p.lateral) ** 2 + (TUNNEL.torchHeight - p.height) ** 2;
    sum += torchFall(d2, reach);
  }
  const entry = Math.abs(p.s - t.portals[0]) < Math.abs(p.s - t.portals[1]);
  const ps = entry ? t.portals[0] - 0.44 : t.portals[1] + 0.44;
  for (const sd of [-1, 1]) {
    const d2 = (ps - p.s) ** 2 + (sd * portalOffset - p.lateral) ** 2 + (3.5 - p.height) ** 2;
    sum += torchFall(d2, reach);
  }
  return light * 0.6 * sum;
}

/**
 * A figure's portal light at a planet-centered point `x` `p` in a bore: per mouth, the form
 * factor of its opening for a surface facing it, halved for a figure's faces turned every way,
 * by the share of it seen; and the bounce. As `PortalLight`'s four values.
 */
export function figurePortalLight(
  samplers: readonly [BoreSampler, BoreSampler],
  x: Readonly<Vec3d>,
  p: TunnelPlace,
): [number, number, number, number] {
  const out: [number, number, number, number] = [0, 0, 0, 0];
  const t = samplers[0].t;
  for (const end of [0, 1] as const) {
    const sm = samplers[end];
    const g = end === 0 ? p.s - sm.face : sm.face - p.s;
    if (g <= 0) {
      out[2 + end] = 1;
      continue;
    }
    if (g > INDOOR.reach) continue;
    out[2 + end] = Math.exp(-g / bounceLength(t));
    const v = sm.sightOf(x, g);
    if (v <= 0) continue;
    const center = sm.targets[0]!.clone().add(sm.targets[3]!).scale(0.5);
    const n = center.sub(x).normalize();
    out[end] = 0.5 * formFactor(x, n, sm.outline) * v;
  }
  return out;
}

/**
 * Boxes that hold the bore's air from arc length `from` to `to` (clipped to its faces), in
 * pieces of at most `piece` m, each a chord of the line widened by its sag (sideways on a bend,
 * upward over a crest), for keeping precipitation and fog out: per box its center on the
 * floor's chord and its half-length, the unit chord and the half-width, the unit right and the
 * height over the floor (12 numbers, planet-centered), so a point is inside while |along| <
 * half-length, |across| < half-width and −1 < up < height (up = right × along). At most `max`
 * boxes; returns how many.
 */
export function boreBoxes(
  t: TunnelRecord,
  from: number,
  to: number,
  R: number,
  piece: number,
  max: number,
  out: number[],
): number {
  const a = Math.max(t.portals[0], from);
  const b = Math.min(t.portals[1], to);
  if (b <= a || max <= 0) return 0;
  const n = Math.min(max, Math.max(1, Math.ceil((b - a) / piece)));
  // The rough rock stands up to 0.67 m out of the nominal profile (its facets and its swell).
  const top = crownHeight(t.halfWidth) + 1;
  for (let k = 0; k < n; k++) {
    const s0 = a + ((b - a) * k) / n;
    const s1 = a + ((b - a) * (k + 1)) / n;
    const p0 = tunnelPoint(t, s0, R);
    const p1 = tunnelPoint(t, s1, R);
    const pm = tunnelPoint(t, (s0 + s1) / 2, R);
    const c = p0.clone().add(p1).scale(0.5);
    const f = p1.clone().sub(p0);
    const len = f.length();
    f.scale(1 / Math.max(len, 1e-6));
    const up = pm.clone().normalize();
    up.addScaled(f, -up.dot(f)).normalize();
    const r = f.clone().cross(up).normalize();
    const sag = pm.clone().sub(c);
    const sideways = Math.abs(sag.dot(r));
    const upward = Math.max(0, sag.dot(up));
    // Neighbors overlap by 0.6 m; at a face a box reaches 0.3 m past it, into the portal's stone.
    const half = len / 2 + 0.3;
    out.push(
      c.x,
      c.y,
      c.z,
      half,
      f.x,
      f.y,
      f.z,
      t.halfWidth + 1 + sideways,
      r.x,
      r.y,
      r.z,
      top + upward,
    );
  }
  return n;
}
