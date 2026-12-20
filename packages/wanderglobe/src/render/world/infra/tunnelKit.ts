/**
 * The tunnel kit (visual-style Part I, Tunnels): a carved tunnel of the alignment tier
 * (`tunnelRecords`) becomes a rough-hewn bore along its design line, torches on its
 * walls and a carved stone portal at each mouth, built in chunks of at most
 * `TUNNEL.chunk` m so a long tunnel is built only where the camera comes near it.
 *
 * - **Bore.** Rings every `TUNNEL.ring` m or less along the floor's line, each a profile
 *   of walls rising `TUNNEL.spring` m to a flattened round arch (`profileHeight`), its
 *   vertices moved in or out along the profile's normal by a seeded jitter and a slow
 *   swell: rock in dark warm grays in patches two rings by two vertices, sooted over the
 *   torches, reading the painted kit's rock layer under the layer's shader (WP-2.82) and
 *   shading round on the arch's nominal normals — always smooth, the flat Lambert facets
 *   retired inside bores (D-424) — on a floor of packed gravel (main roads) or earth.
 *   Rings stand plumb, sheared to the
 *   grade like the bridge kit's frames. At each mouth the first rings run in the
 *   lining's own chord frame, `THROAT.margin` m outside its opening, blending back to
 *   the bore's true curve past the lining's rim (the throat, D-463): the lining is a
 *   straight tube while the bore curves, and the rock must follow it under the rim or
 *   the two part at the lining's back edge. The jitter is a pure function of the tunnel's
 *   key and the ring's index, so chunks meet seamlessly.
 * - **Torches** (`torchLayout`): an iron bracket on a wall plate and a pitch torch
 *   (spec `tunnel-torch`), set against the hewn wall, and a flame of ten triangles that
 *   the layer draws in an emissive material; two more flank each portal.
 * - **Portals** (spec `tunnel-portal`): a headwall of dressed stone with a voussoir ring,
 *   keystone, imposts and cornice, whose jambs and ring soffit line the mouth
 *   `TUNNEL.lining` m deep, set into the hillside where the cutting's cone ends.
 *
 * Every vertex carries its place in the bore's frame, (s, u, v): arc length, offset
 * to the right and height over the floor, and its smooth normal in that frame (along, right,
 * up), so the layer's shader lights it from the torches' positions along the run
 * without real lights, and its portal light (`tunnelLight.ts`): its view of each mouth's
 * opening and the bounce from it, baked when the chunk is built. The placed kit parts
 * among the bore (the portals, the torches' brackets) carry the
 * built models' payload besides: the painted kit's face coordinates and material, and the
 * soft forms' patch color with its occlusion (WP-2.82, D-424). Positions are float32
 * offsets (m) from the chunk's origin on the sphere, in the planet frame. Pure: no three.js.
 */
import { rng } from '../../../core/rng';
import type { WorldSeed } from '../../../core/rng';
import { Vec3d } from '../../../core/vec3d';
import { hexToLinear } from '../../common/models/palettes';
import { kitModel, mergeParts } from './bridgeKit';
import type { Placement } from './bridgeKit';
import { MATERIAL } from '../../../workers/materialKit';
import {
  mouthOpenReach,
  profileHeight,
  torchLayout,
  TUNNEL,
  tunnelFrame,
  tunnelPoint,
} from '../../../world/networks/tunnels';
import type { MouthApproach, TorchLayout, TunnelRecord } from '../../../world/networks/tunnels';
import { bakePortalLight } from './tunnelLight';
import { LINING, liningSurfaces, seamMouth } from './portalLining';
import type { LiningVertex, SeamMouth } from './portalLining';
import type { Seam } from '../../../world/edits/seams';

/** The portal spec's opening is this wide at half (m); narrower bores scale it across. */
export const PORTAL_HALF_WIDTH = 5.5;
/**
 * Depth (m) of the portal spec's lining, and of a mouth's lining (less in a short tunnel):
 * deep enough that the cutting's cone stands over the bore's crown behind it.
 */
export const PORTAL_DEPTH = 10;
/** The sett apron before each portal (m), as long as the terrain opens before the face. */
export const APRON = TUNNEL.apron;
/** The apron reaches this far beyond the opening on either side, under the jambs' feet (m). */
export const APRON_SIDE = TUNNEL.apronSide;
/** The portal spec's jambs reach this far beyond the opening (m, at full width). */
const JAMB_WIDTH = 3;
/** A portal's torches: their flames' height over the floor (m). */
export const PORTAL_TORCH_HEIGHT = 3.5;
/** The torch spec's flame foot (model frame, m). */
const FLAME_FOOT: [number, number] = [0.44, 0.42];

/** Wall rock (dark warm grays), soot, and the floors' gravel and earth (sRGB). */
export const TUNNEL_COLORS = {
  rock: ['#6E675E', '#7B7368', '#625B53', '#746B5F'] as const,
  soot: '#2E2925',
  gravel: '#8C806C',
  earth: '#7A6A52',
  /** The aprons before the portals: setts, as the bridge decks'. */
  setts: '#958B7C',
  /** A seamed mouth's lining (WP-2.96b): dressed stone, as the headwall's. */
  lining: '#9D9486',
  /** The paving's kerbs and skirts before a portal (WP-2.97a): dressed stone. */
  kerb: '#8F877B',
  /** The flame: its foot and its tip. */
  flame: ['#FFE2A0', '#FF8A2A'] as const,
};

export interface TunnelChunk {
  /** Index of the tunnel in its list, and of the chunk along it. */
  tunnel: number;
  index: number;
  /** Arc lengths of its ends. */
  s0: number;
  s1: number;
  /** Bore rings it holds (indices into `boreRings`), first and last. */
  r0: number;
  r1: number;
  /** Whether it holds the entry or exit portal (and the lining's floor). */
  entry: boolean;
  exit: boolean;
  /** Bounding sphere: center (unit direction) and radius (m). */
  center: Vec3d;
  radius: number;
}

/** A bore's linings and rough rings: the rings' arc lengths from lining to lining. */
export interface BoreRings {
  /** Depth of a mouth's lining of the portal kit (m; less in a short tunnel). */
  lining: number;
  /**
   * Each mouth's (entry, exit) depth to its first rough ring (m): `lining` at a portal of the
   * kit, the seam's reach and `LINING.ringPast` at a mouth built from its seam (WP-2.96b).
   */
  linings: [number, number];
  /** The mouths built from their seams (`seamMouth`), or null for the portal kit's. */
  mouths: [SeamMouth | null, SeamMouth | null];
  /** Arc lengths of the rough bore's rings; empty when the linings meet. */
  s: number[];
}

/** The mouths of no seam: both the portal kit's. */
const KIT_MOUTHS: [null, null] = [null, null];

/**
 * The rough bore's rings between the linings, overlapping a portal kit's lining by half a meter
 * and starting at a seamed mouth's first ring (WP-2.96b). A tunnel too short for its seamed
 * mouths' throats and a ring between them keeps the portal kit at both (`seamedMouths`).
 */
export function boreRings(
  t: TunnelRecord,
  mouths: readonly [SeamMouth | null, SeamMouth | null] = KIT_MOUTHS,
): BoreRings {
  const lining = Math.min(PORTAL_DEPTH, t.length / 2);
  const own: [SeamMouth | null, SeamMouth | null] = [mouths[0], mouths[1]];
  const linings: [number, number] = [own[0]?.depth ?? lining, own[1]?.depth ?? lining];
  if (!own[0] && !own[1]) {
    if (t.length <= 2 * PORTAL_DEPTH) return { lining, linings, mouths: own, s: [] };
    const a = t.portals[0] + lining - 0.5;
    const b = t.portals[1] - lining + 0.5;
    const n = Math.max(1, Math.ceil((b - a) / TUNNEL.ring));
    return {
      lining,
      linings,
      mouths: own,
      s: Array.from({ length: n + 1 }, (_, k) => a + ((b - a) * k) / n),
    };
  }
  const a = t.portals[0] + linings[0] - (own[0] ? 0 : 0.5);
  const b = t.portals[1] - linings[1] + (own[1] ? 0 : 0.5);
  const n = Math.max(1, Math.ceil((b - a) / TUNNEL.ring));
  return {
    lining,
    linings,
    mouths: own,
    s: Array.from({ length: n + 1 }, (_, k) => a + ((b - a) * k) / n),
  };
}

/**
 * Tunnel `t`'s (number `index`) mouths built from the world's seams (WP-2.96b, D-616 (a)), by
 * portal (`seams` keyed by `mouthPlug`); a mouth without a seam, or both of a tunnel too short to
 * hold their throats and a ring of rough bore between them, keep the portal kit.
 */
export function seamedMouths(
  t: TunnelRecord,
  index: number,
  R: number,
  seams: ReadonlyMap<number, Seam>,
): [SeamMouth | null, SeamMouth | null] {
  const own = ([0, 1] as const).map((end) => {
    const seam = seams.get(2 * index + end);
    return seam ? seamMouth(t, end, R, seam) : null;
  }) as [SeamMouth | null, SeamMouth | null];
  const kit = Math.min(PORTAL_DEPTH, t.length / 2);
  const need = (own[0]?.depth ?? kit) + (own[1]?.depth ?? kit) + TUNNEL.ring;
  return need < t.length ? own : [null, null];
}

/** The chunks of tunnel `t` (number `index` in its list): rings in runs of about `TUNNEL.chunk` m. */
export function tunnelChunks(
  t: TunnelRecord,
  index: number,
  R: number,
  bore: BoreRings = boreRings(t),
): TunnelChunk[] {
  const { s } = bore;
  const out: TunnelChunk[] = [];
  const rings = Math.max(0, s.length - 1);
  const per = Math.max(1, Math.round(TUNNEL.chunk / TUNNEL.ring));
  const n = Math.max(1, Math.ceil(rings / per));
  for (let c = 0; c < n; c++) {
    const r0 = Math.min(rings, c * per);
    const r1 = Math.min(rings, (c + 1) * per);
    const entry = c === 0;
    const exit = c === n - 1;
    const s0 = entry ? t.portals[0] : s[r0]!;
    const s1 = exit ? t.portals[1] : s[r1]!;
    const mid = tunnelPoint(t, (s0 + s1) / 2, R);
    const ends = [tunnelPoint(t, s0, R), tunnelPoint(t, s1, R)];
    const radius = Math.max(...ends.map((e) => e.distanceTo(mid))) + 20;
    out.push({
      tunnel: index,
      index: c,
      s0,
      s1,
      r0,
      r1,
      entry,
      exit,
      center: mid.normalize(),
      radius,
    });
  }
  return out;
}

/**
 * The chunks whose bounding sphere comes within `range` m (along the ground) of unit
 * direction `radial` under the camera: those a layer builds and draws.
 */
export function chunksNear(
  chunks: readonly TunnelChunk[],
  radial: Readonly<Vec3d>,
  range: number,
  R: number,
): number[] {
  const out: number[] = [];
  chunks.forEach((c, i) => {
    const d = Math.acos(Math.min(1, c.center.dot(radial))) * R;
    if (d <= range + c.radius) out.push(i);
  });
  return out;
}

/** The seeded key of a tunnel's rock: its walls' jitter and colors. */
export function tunnelKey(seed: WorldSeed, t: TunnelRecord): number {
  return Math.floor(rng(seed, 'tunnel-walls').fork(`${t.link}/${t.i0}`).nextFloat() * 2 ** 32);
}

/** A 0..1 hash of a key and two integers. */
function hash(key: number, a: number, b: number): number {
  let h = (key ^ Math.imul(a + 0x3c6ef372, 0x9e3779b1) ^ Math.imul(b + 0x7f4a7c15, 0x85ebca6b)) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 2 ** 32;
}

/** Profile vertices per ring: three up each wall, five inside the arch. */
const ARCH_STEPS = 6;

/** The bore's nominal profile: (u, v) and the outward normal (nu, nv) of each vertex. */
export function boreProfile(halfWidth: number): [number, number, number, number][] {
  const B = halfWidth;
  const Hs = TUNNEL.spring;
  const rho = Math.min(TUNNEL.rise, B);
  const out: [number, number, number, number][] = [
    [-B, 0, -1, 0],
    [-B, Hs / 2, -1, 0],
    [-B, Hs, -1, 0.15],
  ];
  for (let m = 1; m < ARCH_STEPS; m++) {
    const th = Math.PI - (Math.PI * m) / ARCH_STEPS;
    const nu = Math.cos(th) / B;
    const nv = Math.sin(th) / rho;
    const l = Math.hypot(nu, nv);
    out.push([B * Math.cos(th), Hs + rho * Math.sin(th), nu / l, nv / l]);
  }
  out.push([B, Hs, 1, 0.15], [B, Hs / 2, 1, 0], [B, 0, 1, 0]);
  return out;
}

/**
 * The rough profile of ring `k` of a bore (`boreRings`): (u, v, ds) per vertex, the nominal
 * profile moved along its normals by the jitter and the swell, which fade in over the first
 * and last rings so the bore meets its linings. Floor corners move only outward and stay on
 * the floor.
 */
export function roughRing(
  key: number,
  halfWidth: number,
  k: number,
  rings: number,
  s: number,
): [number, number, number][] {
  const fade = Math.min(1, Math.min(k, rings - k) / 2);
  const prof = boreProfile(halfWidth);
  // The swell: value noise over 9 m along the bore, per vertex.
  const cell = s / 9;
  const c0 = Math.floor(cell);
  const f = cell - c0;
  const w = f * f * (3 - 2 * f);
  return prof.map(([u, v, nu, nv], j) => {
    const swell = (hash(key, c0, j + 100) * (1 - w) + hash(key, c0 + 1, j + 100) * w - 0.5) * 2;
    let off = fade * (TUNNEL.jitter * (2 * hash(key, k, j) - 1) + TUNNEL.swell * swell + 0.1);
    const floor = v === 0;
    if (floor) off = Math.max(off, 0);
    const ds = floor ? 0 : fade * 0.35 * (2 * hash(key, k, j + 50) - 1);
    return [u + nu * off, floor ? 0 : v + nv * off, ds];
  });
}

export interface TunnelGeometry {
  /** The chunk's origin: the floor's axis point at its first end, on the sphere (m, planet frame). */
  origin: Vec3d;
  /**
   * Three vertices per triangle: offsets from `origin` (m) and the smooth normal in the
   * planet frame — the nominal arch's on the bore's own rock (D-379), the builder's on a
   * kit part, the face's own on a flat part; the bore shades smooth always (D-424) — and
   * linear colors: the rock's patch with its soot (no per-face tone, D-424), a kit part's
   * patch color with its occlusion, the floors' gravel or earth.
   */
  position: Float32Array;
  normal: Float32Array;
  color: Float32Array;
  /** Per vertex: arc length, offset to the right and height over the floor (m). */
  bore: Float32Array;
  /** Per vertex: the smooth normal of `normal` in the bore's frame (along, right, up). */
  boreNormal: Float32Array;
  /** Per vertex: the painted kit's material (255 none; WP-2.82) — the bore's own rock 5, the kit parts their spec's. */
  material: Float32Array;
  /**
   * Per vertex: its view of the entry's and the exit's opening and their bounce (four
   * values), and the share of each opening it sees (two), baked by `bakePortalLight`.
   */
  portal: Float32Array;
  sight: Float32Array;
  /** Per vertex: the painted kit's face coordinates (m, across and up; WP-2.82) — (0, 0) on the bore's own rock. */
  uv: Float32Array;
  triangles: number;
  /** Flames: offsets from `origin`, colors, and per vertex its flame's foot (offset) and number. */
  flames: { position: Float32Array; color: Float32Array; foot: Float32Array; triangles: number };
  /** Bounding radius about the origin (m). */
  radius: number;
}

/** Collects triangles with their attributes. */
class Sink {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly color: number[] = [];
  readonly bore: number[] = [];
  readonly boreNormal: number[] = [];
  /** Per vertex: the painted kit's material (255 none) and face coordinates (m, two). */
  readonly material: number[] = [];
  readonly uv: number[] = [];

  constructor(readonly origin: Vec3d) {}

  /**
   * A triangle of planet-frame points with their (s, u, v), its normal turned toward
   * `inside` (a planet-frame point), in the bore frame `fr`. `rock` (the bore's own rock)
   * gives the smooth normal per vertex and marks the triangle for the painted kit's rock
   * layer (WP-2.82, D-384), and its color per vertex when that varies — the patches and
   * their soot, read at each vertex's own place so they blend across the quads' edges
   * (D-424); without it, a flat part's smooth normal is the face's own. `part` names a
   * flat part's material in the painted kit with its face coordinates — the floors'
   * gravel, earth and sett (WP-2.83, D-441).
   */
  tri(
    p: [Vec3d, Vec3d, Vec3d],
    q: [number, number, number][],
    color: [number, number, number],
    inside: Vec3d,
    fr: { u: Vec3d; f: Vec3d; r: Vec3d },
    rock?: {
      n: [Vec3d, Vec3d, Vec3d];
      c?: [[number, number, number], [number, number, number], [number, number, number]];
    },
    part?: {
      material: number;
      uv?: readonly (readonly [number, number])[];
      /** The part's smooth normals per vertex (a seamed lining's, WP-2.96b); the face's without. */
      n?: readonly [Vec3d, Vec3d, Vec3d];
    },
  ): void {
    const e1 = p[1].clone().sub(p[0]);
    const e2 = p[2].clone().sub(p[0]);
    const n = e1.cross(e2);
    const len = n.length();
    if (len < 1e-9) return;
    n.scale(1 / len);
    const c = p[0]
      .clone()
      .add(p[1])
      .add(p[2])
      .scale(1 / 3);
    if (n.dot(inside.clone().sub(c)) < 0) n.scale(-1);
    for (let i = 0; i < 3; i++) {
      this.position.push(p[i]!.x - this.origin.x, p[i]!.y - this.origin.y, p[i]!.z - this.origin.z);
      // The smooth normal in both frames (D-424): the nominal arch's on the bore's rock,
      // the face's own on a flat part; a kit part's comes with its builder's payload.
      const sn = rock ? rock.n[i]! : (part?.n?.[i] ?? n);
      this.normal.push(sn.x, sn.y, sn.z);
      this.color.push(...(rock?.c?.[i] ?? color));
      this.bore.push(...q[i]!);
      this.boreNormal.push(sn.dot(fr.f), sn.dot(fr.r), sn.dot(fr.u));
      this.material.push(rock ? MATERIAL.bore : (part?.material ?? MATERIAL.none));
      const fuv = part?.uv?.[i];
      this.uv.push(fuv?.[0] ?? 0, fuv?.[1] ?? 0);
    }
  }
}

const linear = (hex: string) => hexToLinear(hex);

/**
 * The floor's planet-frame point at arc length `s`, `u` m to the right and `v` m up, `ds`
 * m further along: the ring's frame at `s`, plumb.
 */
function at(t: TunnelRecord, s: number, u: number, v: number, R: number, ds = 0): Vec3d {
  const { f, r } = tunnelFrame(t, s);
  return tunnelPoint(t, s, R, v).addScaled(r, u).addScaled(f, ds);
}

/**
 * Where the rough walls stand at arc length `s`, `height` m over the floor: |u| of the left
 * and right wall, between the wall's middle and its springing; the nominal half-width in
 * the linings.
 */
function wallAt(
  t: TunnelRecord,
  key: number,
  rings: BoreRings,
  s: number,
  height: number,
): { left: number; right: number } {
  const S = rings.s;
  const B = t.halfWidth;
  if (S.length < 2 || s <= S[0]! || s >= S[S.length - 1]!) return { left: B, right: B };
  let k = 0;
  while (k + 1 < S.length - 1 && S[k + 1]! <= s) k++;
  const f = (s - S[k]!) / (S[k + 1]! - S[k]!);
  const n = S.length - 1;
  const hs = TUNNEL.spring;
  const g = Math.min(1, Math.max(0, (height - hs / 2) / (hs / 2)));
  const last = boreProfile(B).length - 1;
  const sides = (ring: [number, number, number][]) => ({
    left: -(ring[1]![0] * (1 - g) + ring[2]![0] * g),
    right: ring[last - 1]![0] * (1 - g) + ring[last - 2]![0] * g,
  });
  const a = sides(roughRing(key, B, k, n, S[k]!));
  const b = sides(roughRing(key, B, k + 1, n, S[k + 1]!));
  return { left: a.left * (1 - f) + b.left * f, right: a.right * (1 - f) + b.right * f };
}

/**
 * The rough wall's floor corner at |u|, left and right, at arc length `s`: the rings' floor
 * corners, which move only outward, interpolated between the ring's neighbors — the foot a
 * boulder of dressing tucks against (D-442).
 */
function wallFoot(
  t: TunnelRecord,
  key: number,
  rings: BoreRings,
  s: number,
): { left: number; right: number } {
  const S = rings.s;
  const B = t.halfWidth;
  if (S.length < 2 || s <= S[0]! || s >= S[S.length - 1]!) return { left: -B, right: B };
  let k = 0;
  while (k + 1 < S.length - 1 && S[k + 1]! <= s) k++;
  const f = (s - S[k]!) / (S[k + 1]! - S[k]!);
  const n = S.length - 1;
  const a = roughRing(key, B, k, n, S[k]!);
  const b = roughRing(key, B, k + 1, n, S[k + 1]!);
  const corner = (ring: [number, number, number][], side: number) =>
    side < 0 ? ring[0]![0] : ring[ring.length - 1]![0];
  return {
    left: corner(a, -1) * (1 - f) + corner(b, -1) * f,
    right: corner(a, 1) * (1 - f) + corner(b, 1) * f,
  };
}

/** A torch on the wall: its bracket's placement and its flame's foot (planet frame). */
interface TorchAt {
  bracket: Placement;
  flame: Vec3d;
  /** The torch's number along the run (portal torches get −1 − their place). */
  k: number;
}

function wallTorch(
  t: TunnelRecord,
  key: number,
  rings: BoreRings,
  s: number,
  side: number,
  k: number,
  R: number,
): TorchAt {
  const v = TUNNEL.torchHeight - FLAME_FOOT[1];
  const wall = wallAt(t, key, rings, s, v);
  const reach = (side > 0 ? wall.right : wall.left) - 0.03;
  // Against the rock's own wall in its blended frame (D-463): under a lining the wall
  // runs in the lining's chord frame, and the bracket follows it.
  const place = throatPlace(t, s, R, throatFrames(t, rings, R));
  const plate = place.at(side * reach, v, 0);
  const x = place.x.clone().scale(-side);
  const bracket: Placement = {
    model: 'tunnel-torch',
    at: plate,
    x,
    y: place.y.clone(),
    z: place.z.clone(),
  };
  const flame = plate.clone().addScaled(x, FLAME_FOOT[0]).addScaled(place.y, FLAME_FOOT[1]);
  return { bracket, flame, k };
}

/** The (s, u, v) of the flames of a portal's two torches, at arc length `face`, inward `dir`. */
export function portalTorches(
  t: TunnelRecord,
  face: number,
  dir: number,
): [number, number, number][] {
  const u = t.halfWidth + (JAMB_WIDTH / 2) * (t.halfWidth / PORTAL_HALF_WIDTH);
  const s = face - dir * FLAME_FOOT[0];
  return [
    [s, -u, PORTAL_TORCH_HEIGHT],
    [s, u, PORTAL_TORCH_HEIGHT],
  ];
}

/** The headwall's depth (m) at a mouth built from its seam: the `tunnel-headwall` spec's, real size. */
export const HEADWALL_DEPTH = 1.6;

/**
 * A seamed mouth's headwall (WP-2.96b, D-616 (a)): the portal's face as dressing, from the face
 * `HEADWALL_DEPTH` m into the hill, its opening scaled across to the bore as the portal's.
 */
export function headwallPlacement(
  t: TunnelRecord,
  face: number,
  dir: number,
  R: number,
): Placement {
  const a = tunnelPoint(t, face, R);
  const b = tunnelPoint(t, face + dir * HEADWALL_DEPTH, R);
  const { u, r } = tunnelFrame(t, face + (dir * HEADWALL_DEPTH) / 2);
  return {
    model: 'tunnel-headwall',
    at: a.clone().add(b).scale(0.5),
    x: r.scale(t.halfWidth / PORTAL_HALF_WIDTH),
    y: u,
    z: b.sub(a).scale(1 / HEADWALL_DEPTH),
  };
}

/**
 * The wing walls beside a seamed mouth's headwall (WP-2.97a, D-636): spec `tunnel-wingwall`, its
 * inner end `WING.tuck` m inside the headwall's side at the face, splayed `WING.splay` off the road
 * out of the hill, toward `side` (+1 right, −1 left, as the bore's frame has it).
 */
export const WING = {
  /** The headwall's half-width (m) at full width, the spec's outer pilaster's edge. */
  headwall: 8.5,
  tuck: 0.4,
  splay: 30 * (Math.PI / 180),
} as const;

/** A wing wall's placement (`WING`) at the face at arc length `face`, the bore inward `dir`. */
export function wingWallPlacement(
  t: TunnelRecord,
  face: number,
  dir: number,
  side: 1 | -1,
  R: number,
): Placement {
  const { u, f, r } = tunnelFrame(t, face);
  const half = (WING.headwall * t.halfWidth) / PORTAL_HALF_WIDTH - WING.tuck;
  const out = f.clone().scale(-dir);
  const x = out
    .scale(Math.cos(WING.splay))
    .addScaled(r, side * Math.sin(WING.splay))
    .normalize();
  return {
    model: 'tunnel-wingwall',
    at: tunnelPoint(t, face, R).addScaled(r, side * half),
    x,
    y: u.clone(),
    z: u.clone().cross(x).normalize(),
  };
}

/** The portal's placement at the face at arc length `face`, its lining `depth` m inward `dir`. */
export function portalPlacement(
  t: TunnelRecord,
  face: number,
  dir: number,
  depth: number,
  R: number,
): Placement {
  const a = tunnelPoint(t, face, R);
  const b = tunnelPoint(t, face + dir * depth, R);
  const { u, r } = tunnelFrame(t, face + (dir * depth) / 2);
  return {
    model: 'tunnel-portal',
    at: a.clone().add(b).scale(0.5),
    x: r.scale(t.halfWidth / PORTAL_HALF_WIDTH),
    y: u,
    z: b.sub(a).scale(1 / PORTAL_DEPTH),
  };
}

/**
 * The throat at each mouth (WP-2.83a, D-463): the rough bore's first rings run in its
 * lining's chord frame, `THROAT.margin` m outside the lining's opening, blending back
 * to the bore's true curve over `THROAT.hold` + `THROAT.blend` m past the rim. The
 * lining is a straight tube set on the chord of its middle station while the bore
 * curves; held to that chord, the rock meets the lining's rim from behind at every
 * winding, and stands clear of the soffit's face by the margin. Without the hold the
 * frames part at the rim and a crescent opens between the lining's back edge and the
 * rock (see-through to the bank beside the mouth); where the bore runs straight the
 * two faces coincide instead and flicker against each other.
 */
export const THROAT = {
  /** The rock stands this far outside the lining's opening under it (m). */
  margin: 0.12,
  /** The chord frame holds this far past the lining's rim before blending back (m). */
  hold: 1,
  /** The blend back to the bore's true curve spans this much more (m). */
  blend: 2.5,
} as const;

/** One mouth's chord frame: the lining's own placement, as a frame for the rock to meet. */
interface ThroatFrame {
  /** The lining's midpoint (planet frame) and its arc length. */
  mid: Vec3d;
  sMid: number;
  /** The chord's axes: along the bore's arc `z` (toward increasing s), the middle
   * station's right `x` and up `y`. */
  x: Vec3d;
  y: Vec3d;
  z: Vec3d;
  /**
   * Arc length of the lining's back rim: the soffit's band runs a quarter meter past
   * the lining's back at full depth.
   */
  rim: number;
  /** Whether the rock follows the chord: a portal kit's straight lining; not a seamed mouth's. */
  held: boolean;
}

/** The chord frame of the mouth at `face`, running inward `dir`, its lining `lining` m deep. */
function throatFrame(
  t: TunnelRecord,
  face: number,
  dir: number,
  lining: number,
  R: number,
): ThroatFrame {
  const a = tunnelPoint(t, face, R);
  const b = tunnelPoint(t, face + dir * lining, R);
  const sMid = face + (dir * lining) / 2;
  const { u, r } = tunnelFrame(t, sMid);
  return {
    mid: a.clone().add(b).scale(0.5),
    sMid,
    x: r,
    y: u,
    // Along the chord toward increasing arc length: the lining's own placement runs
    // into the hill, which is against the arc at an exit.
    z: b.clone().sub(a).normalize().scale(dir),
    rim: face + dir * 1.025 * lining,
    held: true,
  };
}

/**
 * Both mouths' chord frames, for the rings and the fittings that meet them; a mouth built from
 * its seam (WP-2.96b) holds none: its lining is the bore's own sweep, not a straight tube.
 */
function throatFrames(t: TunnelRecord, rings: BoreRings, R: number): [ThroatFrame, ThroatFrame] {
  const frames: [ThroatFrame, ThroatFrame] = [
    throatFrame(t, t.portals[0], 1, rings.lining, R),
    throatFrame(t, t.portals[1], -1, rings.lining, R),
  ];
  frames[0].held = !rings.mouths[0];
  frames[1].held = !rings.mouths[1];
  return frames;
}

/**
 * How the rock follows the mouths at arc length `s` (D-463): a weight per mouth's chord
 * frame, 1 under its lining and past its rim, faded to 0 over the blend; and the margin
 * the rock stands outside the lining's opening, kept under the lining and a little past
 * the rim.
 */
export function throatWeights(
  s: number,
  entry: ThroatFrame,
  exit: ThroatFrame,
): { we: number; wx: number; margin: number } {
  const step = (past: number) => {
    const c = Math.min(1, Math.max(0, (past - THROAT.hold) / THROAT.blend));
    return 1 - c * c * (3 - 2 * c);
  };
  const de = entry.held ? s - entry.rim : Infinity;
  const dx = exit.held ? exit.rim - s : Infinity;
  return {
    we: entry.held ? step(de) : 0,
    wx: exit.held ? step(dx) : 0,
    margin: THROAT.margin * Math.min(1, Math.max(0, 1 - Math.min(de, dx) / 2)),
  };
}

/**
 * The rock's own frame at `s` (D-463): the bore's true frame blended with the mouths'
 * chord frames by their weights, so the rings and the fittings placed against them
 * (the torches' brackets) follow the lining under its rim and the bore's curve between
 * the throats. Between the throats the blend is the bore's frame itself, and `at` its
 * own placement, unchanged.
 */
function throatPlace(
  t: TunnelRecord,
  s: number,
  R: number,
  frames: readonly ThroatFrame[],
): {
  /** The profile point (u, v) at this station, `ds` m further along the frame's axis. */
  at: (u: number, v: number, ds: number) => Vec3d;
  /** The frame's right, up and along, for the normals and the fittings' placement. */
  x: Vec3d;
  y: Vec3d;
  z: Vec3d;
} {
  const { we, wx } = throatWeights(s, frames[0]!, frames[1]!);
  if (we === 0 && wx === 0) {
    const { u, f, r } = tunnelFrame(t, s);
    return {
      at: (uu, v, ds) => tunnelPoint(t, s, R, v).addScaled(r, uu).addScaled(f, ds),
      x: r,
      y: u,
      z: f,
    };
  }
  const ft = tunnelFrame(t, s);
  // The three frames weighted so the coefficients sum to 1: each mouth's chord by how
  // much the rock follows it, the true frame by the rest, the cross term renormalized.
  const w = 1 + we * wx;
  const ce = we / w;
  const cx = wx / w;
  const ct = ((1 - we) * (1 - wx)) / w;
  const e = frames[0]!;
  const x = frames[1]!;
  const axis = (a: Vec3d, b: Vec3d, c: Vec3d): Vec3d =>
    a.clone().scale(ce).add(b.clone().scale(cx)).addScaled(c, ct).normalize();
  const right = axis(e.x, x.x, ft.r);
  const up = axis(e.y, x.y, ft.u);
  const along = axis(e.z, x.z, ft.f);
  const base = e.mid
    .clone()
    .addScaled(e.z, s - e.sMid)
    .scale(ce)
    .add(
      x.mid
        .clone()
        .addScaled(x.z, s - x.sMid)
        .scale(cx),
    )
    .addScaled(tunnelPoint(t, s, R, 0), ct);
  return {
    at: (uu, v, ds) => base.clone().addScaled(right, uu).addScaled(up, v).addScaled(along, ds),
    x: right,
    y: up,
    z: along,
  };
}

/** The bore's dressing (WP-2.83, D-442): rubble in the verge between the road and the wall. */
const DRESSING = {
  /** A rubble site about this far apart along a main road's bore, and a local road's (m). */
  mainSpacing: 55,
  localSpacing: 34,
  /** A site keeps this far inside the rough bore's ends, clear of the linings' fade (m). */
  inset: 4,
  /** How far a boulder's roadward edge may cross the road's edge (m). */
  encroach: 0.2,
} as const;

/**
 * The bore's dressing (WP-2.83, D-442): rubble in the verge between the road and the wall —
 * a boulder tucked against the rough wall's foot, stones and pebbles spilling roadward — at
 * sites on a global lattice of `spacing` m, jittered and sided by hashes of the tunnel's
 * key, so the chunks agree on every rebuild and a site belongs to exactly one chunk. Main
 * roads, kept for traffic, are sparser and their rocks smaller than a local road's. Only the
 * rough bore wears it, never the linings, and none of it is collision: the walker's ground
 * does not know it (D-442).
 */
export function dressingParts(
  t: TunnelRecord,
  key: number,
  rings: BoreRings,
  c: TunnelChunk,
  R: number,
): { place: Placement; s: number }[] {
  const out: { place: Placement; s: number }[] = [];
  const a = Math.max(c.s0, t.portals[0] + rings.linings[0] + DRESSING.inset);
  const b = Math.min(c.s1, t.portals[1] - rings.linings[1] - DRESSING.inset);
  if (b - a < 8) return out;
  const spacing = t.main ? DRESSING.mainSpacing : DRESSING.localSpacing;
  for (let k = Math.ceil((a - spacing) / spacing); k * spacing < b; k++) {
    const s = k * spacing + (hash(key, k, 1) - 0.5) * spacing * 0.5;
    if (s < a || s >= b) continue;
    const side = hash(key, k, 2) < 0.5 ? -1 : 1;
    dressingCluster(t, key, k, 0, s, side, rings, R, out);
    if (hash(key, k, 3) < 0.3) {
      const s1 = s + spacing * 0.3;
      if (s1 < b) dressingCluster(t, key, k, 1, s1, -side, rings, R, out);
    }
  }
  return out;
}

/**
 * One rubble cluster at `s` on `side`: a boulder of the cover kit (`cover-boulder`, scaled)
 * tucked against the rough wall's foot — its center inside the wall's own, jittered face by
 * over half its reach, so it reads embedded — stones about it and a patch or two of pebbles
 * toward the road's edge, all yawed and sized by the site's hashes. The boulder's roadward
 * edge keeps within `DRESSING.encroach` of the road's edge, so the carriageway stays clear.
 */
function dressingCluster(
  t: TunnelRecord,
  key: number,
  k: number,
  salt: number,
  s: number,
  side: number,
  rings: BoreRings,
  R: number,
  out: { place: Placement; s: number }[],
): void {
  const h = (n: number) => hash(key, k * 4 + salt, n);
  const roadHalf = t.halfWidth - TUNNEL.margin;
  const scale = (t.main ? 0.42 : 0.52) + h(4) * (t.main ? 0.3 : 0.42);
  const foot = wallFoot(t, key, rings, s);
  const wall = Math.abs(side > 0 ? foot.right : foot.left);
  const reach = Math.max(roadHalf - DRESSING.encroach + 0.9 * scale, wall - 0.55 * scale);
  const { u, f, r } = tunnelFrame(t, s);
  const yaw = h(5) * 2 * Math.PI;
  const roll = (h(6) - 0.5) * 0.24;
  const cy = Math.cos(yaw);
  const sn = Math.sin(yaw);
  out.push({
    place: {
      model: 'cover-boulder',
      at: at(t, s, side * reach, 0, R),
      x: f
        .clone()
        .scale(cy * scale)
        .addScaled(r, side * sn * scale),
      y: u
        .clone()
        .scale(scale)
        .addScaled(r, side * roll),
      z: r
        .clone()
        .scale(side * cy * scale)
        .addScaled(f, -sn * scale),
    },
    s,
  });
  const stones = Math.floor(h(7) * 3.2);
  for (let i = 0; i < stones; i++) {
    const ss = s + (h(8 + i * 3) - 0.5) * 3.2;
    const span = Math.max(0.1, reach - roadHalf - 0.3);
    const uu = side * (roadHalf + 0.12 + h(9 + i * 3) * span);
    const st = 1.1 + h(10 + i * 3) * 1.3;
    const ya = h(11 + i * 3) * 2 * Math.PI;
    out.push({
      place: {
        model: 'cover-stone',
        at: at(t, ss, uu, 0, R),
        x: f
          .clone()
          .scale(Math.cos(ya) * st)
          .addScaled(r, Math.sin(ya) * st),
        y: u.clone().scale(st),
        z: r
          .clone()
          .scale(Math.cos(ya) * st)
          .addScaled(f, -Math.sin(ya) * st),
      },
      s: ss,
    });
  }
  if (h(12) < 0.55) {
    const patches = 1 + Math.floor(h(13) * 1.9);
    for (let i = 0; i < patches; i++) {
      const ss = s + (h(14 + i * 2) - 0.5) * 2.6;
      const uu = side * (roadHalf + 0.1 + h(15 + i * 2) * 0.5);
      out.push({
        place: {
          model: 'cover-pebbles',
          at: at(t, ss, uu, 0, R),
          x: f.clone().scale(1.4),
          y: u.clone().scale(1.4),
          z: r.clone().scale(1.4),
        },
        s: ss,
      });
    }
  }
}

/** A flame: a five-sided double cone 0.55 m tall on its foot, standing up `up`. */
function flame(sink: number[][], foot: Vec3d, up: Vec3d, across: Vec3d, origin: Vec3d, k: number) {
  const side = up.clone().cross(across).normalize();
  const tip = foot.clone().addScaled(up, 0.55);
  const base = foot.clone().addScaled(up, -0.04);
  const ring: Vec3d[] = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * 2 * Math.PI;
    ring.push(
      foot
        .clone()
        .addScaled(up, 0.14)
        .addScaled(across, 0.11 * Math.cos(a))
        .addScaled(side, 0.11 * Math.sin(a)),
    );
  }
  const hot = linear(TUNNEL_COLORS.flame[0]);
  const cool = linear(TUNNEL_COLORS.flame[1]);
  const put = (p: Vec3d, c: number[]) => {
    sink[0]!.push(p.x - origin.x, p.y - origin.y, p.z - origin.z);
    sink[1]!.push(...c);
    sink[2]!.push(foot.x - origin.x, foot.y - origin.y, foot.z - origin.z, k);
  };
  for (let i = 0; i < 5; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % 5]!;
    put(a, hot);
    put(b, hot);
    put(tip, cool);
    put(b, hot);
    put(a, hot);
    put(base, hot);
  }
}

/** The bore, torches and portals of chunk `c` of tunnel `t`, its rock seeded by `key`. */
export function buildTunnelChunk(
  t: TunnelRecord,
  c: TunnelChunk,
  R: number,
  key: number,
  mouths: readonly [SeamMouth | null, SeamMouth | null] = KIT_MOUTHS,
): TunnelGeometry {
  const origin = tunnelDirection0(t, c.s0, R);
  const sink = new Sink(origin);
  const rings = boreRings(t, mouths);
  const S = rings.s;
  const n = S.length - 1;
  const B = t.halfWidth;
  const rock = TUNNEL_COLORS.rock.map(linear);
  const soot = linear(TUNNEL_COLORS.soot);
  const floorColor = linear(t.main ? TUNNEL_COLORS.gravel : TUNNEL_COLORS.earth);
  /** The floors' material in the painted kit: packed gravel on a main road's bore, earth else. */
  const floorMat = t.main ? MATERIAL.gravel : MATERIAL.earth;
  /** A flat part's payload: its material and its face coordinates (s, u) per vertex. */
  const flat = (
    material: number,
    Q: readonly (readonly [number, number, number])[],
  ): { material: number; uv: [number, number][] } => ({
    material,
    uv: Q.map((q) => [q[0], q[1]] as [number, number]),
  });
  const torches = torchLayout(t);
  const torchS = (k: number) => torches.first + k * torches.spacing;
  const sideOf = (k: number) => torches.side * (k % 2 === 0 ? 1 : -1);
  /** How sooted the rock is at (s, u, v): over the nearest torch, up its side of the arch. */
  const sooted = (s: number, u: number, v: number) => {
    const k = Math.min(
      torches.count - 1,
      Math.max(0, Math.round((s - torches.first) / torches.spacing)),
    );
    const along = Math.abs(s - torchS(k));
    const across = Math.abs(u - sideOf(k) * B);
    const up = v - TUNNEL.torchHeight;
    if (up < 0.2) return 0;
    return Math.max(0, 1 - Math.hypot(along / 2.2, across / 3)) * Math.min(1, up / 1.2);
  };

  // The rough bore's rings in this chunk: walls and floor. At the mouths the rings run
  // in their lining's chord frame, a margin outside the opening, blending back to the
  // true curve past the rim (the throat, D-463).
  if (n > 0) {
    const prof = boreProfile(B);
    const frames = throatFrames(t, rings, R);
    const ringPts: { p: Vec3d[]; q: [number, number, number][]; n: Vec3d[] }[] = [];
    for (let k = c.r0; k <= c.r1; k++) {
      const s = S[k]!;
      const place = throatPlace(t, s, R, frames);
      const { margin } = throatWeights(s, frames[0]!, frames[1]!);
      const rough = roughRing(key, B, k, n, s);
      // The margin moves the profile out along its own normals, the floor corners only
      // outward on the floor, so the rock clears the lining's soffit under it.
      const out = rough.map(([u, v, ds], j): [number, number, number] => {
        const [, pv, nu, nv] = prof[j]!;
        return [u + nu * margin, pv === 0 ? 0 : v + nv * margin, ds];
      });
      ringPts.push({
        p: out.map(([u, v, ds]) => place.at(u, v, ds)),
        q: out.map(([u, v, ds]) => [s + ds, u, v] as [number, number, number]),
        // The nominal arch's smooth normal, into the bore (D-379's curved crease):
        // boreProfile's outward one negated, in the ring's own frame.
        n: prof.map(
          ([, , nu, nv]) => place.x.clone().scale(-nu).addScaled(place.y, -nv).normalize() as Vec3d,
        ),
      });
    }
    for (let k = c.r0; k < c.r1; k++) {
      const A = ringPts[k - c.r0]!;
      const Bq = ringPts[k + 1 - c.r0]!;
      const sm = (S[k]! + S[k + 1]!) / 2;
      const fr = tunnelFrame(t, sm);
      const inside = tunnelPoint(t, sm, R, TUNNEL.spring * 0.6);
      for (let j = 0; j + 1 < A.p.length; j++) {
        // Rock in patches two rings by two vertices (D-423) — each patch's color and its
        // soot read at the vertex's own place, so the patches and the torches' soot blend
        // across the quads' edges and the bore reads smooth from inside (D-424): a per-quad
        // color steps on every mesh line and reads as facets under the mouths' light.
        const patchAt = (
          kk: number,
          jj: number,
          q: readonly [number, number, number],
        ): [number, number, number] => {
          const base = rock[Math.floor(hash(key, kk >> 1, (jj >> 1) + 200) * rock.length)]!;
          const sw = sooted(q[0], q[1], q[2]);
          return base.map((x, i) => x * (1 - 0.75 * sw) + soot[i]! * 0.75 * sw) as [
            number,
            number,
            number,
          ];
        };
        const quad = (i0: number, i1: number, i2: number) => {
          const pts = [A, A, Bq, Bq];
          const ring = [k, k, k + 1, k + 1];
          const idx = [j, j + 1, j + 1, j];
          const P = [i0, i1, i2].map((i) => pts[i]!.p[idx[i]!]!) as [Vec3d, Vec3d, Vec3d];
          const Q = [i0, i1, i2].map((i) => pts[i]!.q[idx[i]!]!) as [
            [number, number, number],
            [number, number, number],
            [number, number, number],
          ];
          const C = [i0, i1, i2].map((i, m) => patchAt(ring[i]!, idx[i]!, Q[m]!)) as [
            [number, number, number],
            [number, number, number],
            [number, number, number],
          ];
          const N = [i0, i1, i2].map((i) => pts[i]!.n[idx[i]!]!) as [Vec3d, Vec3d, Vec3d];
          sink.tri(P, Q, C[0]!, inside, fr, { n: N, c: C });
        };
        quad(0, 1, 2);
        quad(0, 2, 3);
      }
      // The floor between the walls' feet.
      const last = A.p.length - 1;
      const P = [A.p[0]!, A.p[last]!, Bq.p[last]!, Bq.p[0]!];
      const Q = [A.q[0]!, A.q[last]!, Bq.q[last]!, Bq.q[0]!];
      const above = tunnelPoint(t, sm, R, 3);
      sink.tri(
        [P[0]!, P[1]!, P[2]!],
        [Q[0]!, Q[1]!, Q[2]!],
        floorColor,
        above,
        fr,
        undefined,
        flat(floorMat, [Q[0]!, Q[1]!, Q[2]!]),
      );
      sink.tri(
        [P[0]!, P[2]!, P[3]!],
        [Q[0]!, Q[2]!, Q[3]!],
        floorColor,
        above,
        fr,
        undefined,
        flat(floorMat, [Q[0]!, Q[2]!, Q[3]!]),
      );
    }
  }

  // The mouths built from their seams (WP-2.96b, D-616 (a)): over the patch of the tube that
  // stands over the ground, the lining's soffit (the cutter's own surface) and its extrados (the
  // dressed stone the hill opens onto, meeting the ground on the seam's vertices, under the sky);
  // from the seam to the first rough ring, the throat's rock.
  const liningColor = linear(TUNNEL_COLORS.lining);
  for (const m of rings.mouths) {
    if (!m || !(m.end === 0 ? c.entry : c.exit)) continue;
    const face = t.portals[m.end];
    const dir = m.end === 0 ? 1 : -1;
    const ring = boreProfile(B).map(([u, v]) => [u, v] as [number, number]);
    // The extrados covers the terrain's whole opening into the hill (WP-2.97a, D-635).
    const cover = Math.min(t.length, mouthOpenReach(t, m.reach) + LINING.coverPast);
    const L = liningSurfaces(t, m, R, ring, rings.linings[m.end], cover);
    const tri3 =
      <T>(f: (v: LiningVertex) => T) =>
      (tri: LiningVertex[]) =>
        [f(tri[0]!), f(tri[1]!), f(tri[2]!)] as [T, T, T];
    const dressed = (tri: LiningVertex[], outdoor: boolean) => {
      const P = tri3((v) => v.p)(tri);
      // Under the sky the extrados reads as outside the face, so it takes the world's light.
      const Q = tri3((v): [number, number, number] => [
        outdoor ? face - dir * 0.05 : v.s,
        v.u,
        v.v,
      ])(tri);
      const sm = (tri[0]!.s + tri[1]!.s + tri[2]!.s) / 3;
      sink.tri(
        P,
        Q,
        liningColor,
        tunnelPoint(t, sm, R, TUNNEL.spring * 0.6),
        tunnelFrame(t, sm),
        undefined,
        {
          material: MATERIAL.stone,
          uv: tri3((v): [number, number] => [v.lam, v.g])(tri),
          n: tri3((v) => v.n)(tri),
        },
      );
    };
    for (const tri of L.soffit) dressed(tri, false);
    for (const tri of L.extrados) dressed(tri, true);
    for (const tri of L.rock) {
      const P = tri3((v) => v.p)(tri);
      const Q = tri3((v): [number, number, number] => [v.s, v.u, v.v])(tri);
      // Rock in patches about two rings by two profile vertices, as the rings', with their soot.
      const C = tri3((v): [number, number, number] => {
        const base =
          rock[
            Math.floor(
              hash(key, Math.floor(v.g / 6) + 500 * (m.end + 1), Math.floor(v.lam / 2.2) + 300) *
                rock.length,
            )
          ]!;
        const sw = sooted(v.s, v.u, v.v);
        return base.map((x, i) => x * (1 - 0.75 * sw) + soot[i]! * 0.75 * sw) as [
          number,
          number,
          number,
        ];
      })(tri);
      const sm = (tri[0]!.s + tri[1]!.s + tri[2]!.s) / 3;
      sink.tri(P, Q, C[0], tunnelPoint(t, sm, R, TUNNEL.spring * 0.6), tunnelFrame(t, sm), {
        n: tri3((v) => v.n)(tri),
        c: C,
      });
    }
  }

  // The linings' floors, from each face to the rough bore (or across a short tunnel).
  const floorRun = (s0: number, s1: number) => {
    const m = Math.max(1, Math.ceil(Math.abs(s1 - s0) / TUNNEL.ring));
    for (let i = 0; i < m; i++) {
      const a = s0 + ((s1 - s0) * i) / m;
      const b = s0 + ((s1 - s0) * (i + 1)) / m;
      const sm = (a + b) / 2;
      const fr = tunnelFrame(t, sm);
      const P = [at(t, a, -B, 0, R), at(t, a, B, 0, R), at(t, b, B, 0, R), at(t, b, -B, 0, R)];
      const Q: [number, number, number][] = [
        [a, -B, 0],
        [a, B, 0],
        [b, B, 0],
        [b, -B, 0],
      ];
      const above = tunnelPoint(t, sm, R, 3);
      sink.tri(
        [P[0]!, P[1]!, P[2]!],
        [Q[0]!, Q[1]!, Q[2]!],
        floorColor,
        above,
        fr,
        undefined,
        flat(floorMat, [Q[0]!, Q[1]!, Q[2]!]),
      );
      sink.tri(
        [P[0]!, P[2]!, P[3]!],
        [Q[0]!, Q[2]!, Q[3]!],
        floorColor,
        above,
        fr,
        undefined,
        flat(floorMat, [Q[0]!, Q[2]!, Q[3]!]),
      );
    }
  };
  const mid = (t.portals[0] + t.portals[1]) / 2;
  if (c.entry) floorRun(t.portals[0], n > 0 ? S[0]! + 0.5 : mid);
  if (c.exit) floorRun(n > 0 ? S[n]! - 0.5 : mid, t.portals[1]);
  // Before each portal: with a cutting, its paved floor on the carved formation (setts
  // over the apron, the road's own floor beyond — its banks are the terrain's own carve,
  // D-456); without, the apron. Both edged by a kerb and skirted into the ground (WP-2.97a).
  const setts = linear(TUNNEL_COLORS.setts);
  const kerbColor = linear(TUNNEL_COLORS.kerb);
  for (const [face, dir, mine, ap] of [
    [t.portals[0], 1, c.entry, t.approaches[0]],
    [t.portals[1], -1, c.exit, t.approaches[1]],
  ] as const) {
    if (!mine) continue;
    for (const q of pavedFloor(t, face, dir, ap, R, floorMat)) {
      const color =
        q.material === MATERIAL.sett ? setts : q.material === floorMat ? floorColor : kerbColor;
      sink.tri(q.p, q.q, color, q.inside, q.frame, undefined, { material: q.material, uv: q.uv });
    }
  }

  // Placed parts: torches in this chunk, and the portals with their torches.
  const parts: {
    place: Placement;
    s: number;
    flame?: Vec3d;
    k: number;
    /** A seamed mouth's headwall: its face and inward way; outside the bore's profile it is under the sky. */
    face?: { s: number; dir: number };
  }[] = [];
  for (let k = 0; k < torches.count; k++) {
    const s = torchS(k);
    const mine = (s >= c.s0 || c.entry) && (s < c.s1 || c.exit);
    if (!mine) continue;
    const w = wallTorch(t, key, rings, s, sideOf(k), k, R);
    parts.push({ place: w.bracket, s, flame: w.flame, k });
  }
  // The bore's dressing (WP-2.83, D-442): rubble in the verge, hashed per site.
  for (const d of dressingParts(t, key, rings, c, R)) parts.push({ ...d, k: 0 });
  const faces: [number, number, boolean][] = [
    [t.portals[0], 1, c.entry],
    [t.portals[1], -1, c.exit],
  ];
  faces.forEach(([face, dir, mine], m) => {
    if (!mine) return;
    if (rings.mouths[m]) {
      parts.push({
        place: headwallPlacement(t, face, dir, R),
        s: face + (dir * HEADWALL_DEPTH) / 2,
        k: 0,
        face: { s: face, dir },
      });
      for (const side of [-1, 1] as const)
        parts.push({
          place: wingWallPlacement(t, face, dir, side, R),
          s: face,
          k: 0,
          face: { s: face, dir },
        });
    } else
      parts.push({
        place: portalPlacement(t, face, dir, rings.lining, R),
        s: face + (dir * rings.lining) / 2,
        k: 0,
      });
    const { u, f } = tunnelFrame(t, face);
    const out = f.clone().scale(-dir);
    portalTorches(t, face, dir).forEach(([s, uu, v], i) => {
      const { r } = tunnelFrame(t, face);
      const plate = tunnelPoint(t, face, R, v - FLAME_FOOT[1])
        .addScaled(r, uu)
        .addScaled(out, 0.02);
      const flameAt = plate.clone().addScaled(out, FLAME_FOOT[0]).addScaled(u, FLAME_FOOT[1]);
      parts.push({
        place: { model: 'tunnel-torch', at: plate, x: out.clone(), y: u.clone(), z: r.clone() },
        s,
        flame: flameAt,
        k: -1 - (m * 2 + i),
      });
    });
  });
  const placed = mergeParts(
    parts.map((p) => p.place),
    origin,
  );
  // Their vertices in the bore's frame, each part's by the frame at its own place.
  let v = 0;
  for (const p of parts) {
    const tris = kitModel(p.place.model).triangles;
    const sAt = p.s;
    const fr = tunnelFrame(t, sAt);
    const axis = tunnelPoint(t, sAt, R);
    for (let i = 0; i < tris * 3; i++, v++) {
      const x = origin.x + placed.position[v * 3]!;
      const y = origin.y + placed.position[v * 3 + 1]!;
      const z = origin.z + placed.position[v * 3 + 2]!;
      const d = new Vec3d(x - axis.x, y - axis.y, z - axis.z);
      // The built models' payload (WP-2.82, D-424): the portal's masonry and the torches'
      // brackets take the painted kit and the soft forms
      // exactly as every placed model does (`modelSurface`, threeModel.ts) — the builder's
      // smooth normal in both frames, the patch color with its occlusion — inside the
      // bore's light.
      const sn = new Vec3d(placed.soft[v * 4]!, placed.soft[v * 4 + 1]!, placed.soft[v * 4 + 2]!);
      const w = placed.soft[v * 4 + 3]!;
      sink.position.push(
        placed.position[v * 3]!,
        placed.position[v * 3 + 1]!,
        placed.position[v * 3 + 2]!,
      );
      sink.normal.push(sn.x, sn.y, sn.z);
      sink.color.push(
        placed.tint[v * 3]! * w,
        placed.tint[v * 3 + 1]! * w,
        placed.tint[v * 3 + 2]! * w,
      );
      const bs = sAt + d.dot(fr.f);
      const bu = d.dot(fr.r);
      const bv = d.dot(fr.u);
      // A seamed mouth's headwall outside the bore's opening stands under the sky (WP-2.96b): it
      // reads as outside the face, so its back and top take the world's light, not the bore's.
      const open =
        p.face !== undefined &&
        (Math.abs(bu) > t.halfWidth + 0.02 || bv > profileHeight(t.halfWidth, bu) + 0.02);
      sink.bore.push(open ? p.face!.s - p.face!.dir * 0.05 : bs, bu, bv);
      sink.boreNormal.push(sn.dot(fr.f), sn.dot(fr.r), sn.dot(fr.u));
      sink.material.push(placed.paint[v * 3 + 2]!);
      sink.uv.push(placed.paint[v * 3]!, placed.paint[v * 3 + 1]!);
    }
  }
  // Flames, in their own geometry.
  const fl: number[][] = [[], [], []];
  for (const p of parts) {
    if (!p.flame) continue;
    flame(fl, p.flame, p.place.y.clone().normalize(), p.place.z.clone().normalize(), origin, p.k);
  }
  const position = Float32Array.from(sink.position);
  let radius = 0;
  for (let i = 0; i < position.length; i += 3)
    radius = Math.max(radius, Math.hypot(position[i]!, position[i + 1]!, position[i + 2]!));
  const normal = Float32Array.from(sink.normal);
  const bore = Float32Array.from(sink.bore);
  const lit = bakePortalLight(t, R, origin, position, normal, bore);
  return {
    origin,
    position,
    normal,
    color: Float32Array.from(sink.color),
    bore,
    boreNormal: Float32Array.from(sink.boreNormal),
    material: Float32Array.from(sink.material),
    portal: lit.portal,
    sight: lit.sight,
    uv: Float32Array.from(sink.uv),
    triangles: position.length / 9,
    flames: {
      position: Float32Array.from(fl[0]!),
      color: Float32Array.from(fl[1]!),
      foot: Float32Array.from(fl[2]!),
      triangles: fl[0]!.length / 9,
    },
    radius,
  };
}

/**
 * The paved floor's edges before a portal (WP-2.97a, D-634): a kerb along each edge, its inner
 * face just inside the discard box's side (`tunnelMouthSegments`: the throat's half-width over a
 * cutting, the bore's over an apron), so the slot the box cuts in a bank standing over the paving
 * lies behind the kerb; and from the paving's outer edge a skirt down under the floor, battered
 * outward, and across the paving's outer end, so wherever the drawn ground sags below the paving
 * the stone runs on into it and no gap opens under the edge.
 */
export const PAVING = {
  /** The kerb: this wide and this high over the paving (m). */
  kerbWidth: 0.35,
  kerbHeight: 0.25,
  /** The kerb's inner face stands this far inside the discard box's side (m). */
  kerbInside: 0.1,
  /** The skirt reaches this far under the floor (m), and outward this share of its depth. */
  skirt: 3,
  batter: 0.15,
} as const;

/** A triangle of the paved floor (`pavedFloor`), as `Sink.tri` takes it. */
export interface PavedTri {
  p: [Vec3d, Vec3d, Vec3d];
  q: [[number, number, number], [number, number, number], [number, number, number]];
  material: number;
  uv: [number, number][];
  /** A point its face turns toward, and the bore's frame at its place. */
  inside: Vec3d;
  frame: { u: Vec3d; f: Vec3d; r: Vec3d };
}

/** A station of the paved floor before a portal (`pavedStations`). */
export interface PavedStation {
  /** Its distance from the face along the road, and its arc length (outside the face). */
  d: number;
  s: number;
  /** Its point `u` m right (as the bore's frame has it) and `v` m over the floor (planet frame). */
  at: (u: number, v: number) => Vec3d;
}

/**
 * The stations of the paved floor before the face at arc length `face` (the bore inward `dir`),
 * from the face out: over the cutting `ap`, its samples, or with none the apron's two ends; and
 * the paving's half-width.
 */
export function pavedStations(
  t: TunnelRecord,
  face: number,
  dir: number,
  ap: MouthApproach | null,
  R: number,
): { stations: PavedStation[]; halfWidth: number } {
  const st: PavedStation[] = [];
  if (!ap) {
    for (const d of [0, APRON]) {
      const s = face - dir * d;
      st.push({ d, s, at: (u, v) => at(t, s, u, v, R) });
    }
    return { stations: st, halfWidth: t.halfWidth + APRON_SIDE };
  }
  const n = ap.points.length;
  for (let q = 0; q < n; q++) {
    const u = ap.points[q]!.clone();
    const f =
      q + 1 < n
        ? ap.points[q + 1]!.clone().sub(ap.points[q]!)
        : ap.points[q]!.clone().sub(ap.points[q - 1]!);
    f.addScaled(u, -f.dot(u)).normalize();
    // Right as the bore's frame has it (along increasing arc length): the entry's road out
    // runs against it.
    const r = f.clone().cross(u).normalize().scale(-dir);
    const base = ap.points[q]!;
    const floor = ap.floor[q]!;
    st.push({
      d: ap.d[q]!,
      s: face - dir * ap.d[q]!,
      at: (uu, v) =>
        base
          .clone()
          .scale(R + floor + v)
          .addScaled(r, uu),
    });
  }
  return { stations: st, halfWidth: ap.halfWidth };
}

/**
 * The paved floor before the face at arc length `face` (the bore inward `dir`): over the cutting
 * `ap` its road, or with none the apron, `TUNNEL.pave` m over the floor, edged by kerbs and
 * skirted into the ground (`PAVING`). The road's paving is setts over the apron's `APRON` m and
 * `roadMat` beyond; the kerbs and skirts dressed stone.
 */
export function pavedFloor(
  t: TunnelRecord,
  face: number,
  dir: number,
  ap: MouthApproach | null,
  R: number,
  roadMat: number,
): PavedTri[] {
  const pave = TUNNEL.pave;
  const B = t.halfWidth;
  const { stations: st, halfWidth: H } = pavedStations(t, face, dir, ap, R);
  const box = ap ? B + TUNNEL.holeMargin : B;
  const w = PAVING.kerbWidth;
  const K = pave + PAVING.kerbHeight;
  const k = Math.max(0.5, Math.min(H - w, box - PAVING.kerbInside));
  const verge = k + w < H - 1e-3;
  const D = PAVING.skirt;
  const foot = H + PAVING.batter * D;
  const stone = MATERIAL.stone;
  const fr = tunnelFrame(t, face);
  const out: PavedTri[] = [];
  const quad = (
    a: (typeof st)[number],
    b: (typeof st)[number],
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    material: number,
    toward: [number, number],
    flat: boolean,
  ) => {
    const corners: [number, number, number, number][] = [
      [0, u0, v0, 0],
      [0, u1, v1, 0],
      [1, u1, v1, 0],
      [1, u0, v0, 0],
    ];
    const P = corners.map(([e, u, v]) => (e ? b : a).at(u, v));
    const Q = corners.map(([e, u, v]): [number, number, number] => [(e ? b : a).s, u, v]);
    const UV = Q.map(([s, u, v]): [number, number] => [s, flat ? u : v]);
    const inside = a.at(toward[0], toward[1]).add(b.at(toward[0], toward[1])).scale(0.5);
    for (const [i, j, m] of [
      [0, 1, 2],
      [0, 2, 3],
    ] as const)
      out.push({
        p: [P[i]!, P[j]!, P[m]!],
        q: [Q[i]!, Q[j]!, Q[m]!],
        material,
        uv: [UV[i]!, UV[j]!, UV[m]!],
        inside,
        frame: fr,
      });
  };
  for (let q = 0; q + 1 < st.length; q++) {
    const a = st[q]!;
    const b = st[q + 1]!;
    const road = !ap || a.d < APRON - 1e-6 ? MATERIAL.sett : roadMat;
    quad(a, b, -k, pave, k, pave, road, [0, 3], true);
    for (const side of [-1, 1]) {
      // Kerb's inner face, its top, then (where the paving runs on past it) its outer face and
      // the verge; then the skirt down into the ground.
      quad(a, b, side * k, pave, side * k, K, stone, [0, K], false);
      quad(a, b, side * k, K, side * (k + w), K, stone, [side * k, K + 3], true);
      let top = K;
      if (verge) {
        quad(a, b, side * (k + w), K, side * (k + w), pave, stone, [side * (H + 3), K], false);
        quad(a, b, side * (k + w), pave, side * H, pave, road, [side * H, pave + 3], true);
        top = pave;
      }
      quad(a, b, side * H, top, side * foot, -D, stone, [side * (H + 3), top + 1], false);
    }
  }
  // Across the outer end, the skirt and the kerbs' ends, facing out along the road; across the
  // face, under the headwall, the skirt alone, closing the space under the paving there.
  const last = st[st.length - 1]!;
  const prev = st[st.length - 2]!;
  const beyond = last.at(0, 0).scale(2).sub(prev.at(0, 0));
  const cap = (pts: [number, number][], at = last, toward = beyond) => {
    const P = pts.map(([u, v]) => at.at(u, v));
    const Q = pts.map(([u, v]): [number, number, number] => [at.s, u, v]);
    for (let i = 1; i + 1 < pts.length; i++)
      out.push({
        p: [P[0]!, P[i]!, P[i + 1]!],
        q: [Q[0]!, Q[i]!, Q[i + 1]!],
        material: stone,
        uv: [Q[0]!, Q[i]!, Q[i + 1]!].map(([, u, v]): [number, number] => [u, v]),
        inside: toward,
        frame: fr,
      });
  };
  cap(
    [
      [-foot, -D],
      [foot, -D],
      [H, pave],
      [-H, pave],
    ],
    st[0]!,
    st[1]!.at(0, 0),
  );
  cap([
    [-foot, -D],
    [foot, -D],
    [H, verge ? pave : K],
    [-H, verge ? pave : K],
  ]);
  for (const side of [-1, 1])
    cap([
      [side * k, pave],
      [side * (k + w), pave],
      [side * (k + w), K],
      [side * k, K],
    ]);
  if (!verge) {
    // Where no verge runs on past the kerbs (a cutting's paving), the outer end's face stands to
    // the kerbs' height across the whole paving: the front kerb. It is a block like the side
    // kerbs (WP-2.133, Niklas 2026-12-18): its top and its inner face `w` m in from the end,
    // between the side kerbs' inner faces.
    const f = Math.min(1, w / Math.max(1e-6, Math.abs(last.d - prev.d)));
    const inner: PavedStation = {
      d: last.d + (prev.d - last.d) * f,
      s: last.s + (prev.s - last.s) * f,
      at: (u, v) =>
        last
          .at(u, v)
          .scale(1 - f)
          .addScaled(prev.at(u, v), f),
    };
    quad(inner, last, -k, K, k, K, stone, [0, K + 3], true);
    const back = inner.at(0, K).scale(2).sub(last.at(0, K));
    cap(
      [
        [-k, pave],
        [k, pave],
        [k, K],
        [-k, K],
      ],
      inner,
      back,
    );
  }
  return out;
}

/** The chunk's origin: the axis at arc length `s` on the sphere (m, planet frame). */
function tunnelDirection0(t: TunnelRecord, s: number, R: number): Vec3d {
  return tunnelPoint(t, s, R).normalize().scale(R);
}

export type { TorchLayout };
