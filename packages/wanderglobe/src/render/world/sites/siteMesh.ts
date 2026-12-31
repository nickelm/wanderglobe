/**
 * A site's stones as one merged mesh: parts of the building kit and masonry (`masonryMesh.ts`), in
 * the color of their own stone, with what the years have done to each corner (`siteLook.ts`).
 */
import { BufferAttribute } from 'three/webgpu';
import type { Mesh, MeshBasicNodeMaterial } from 'three/webgpu';
import { Vec3d } from '../../../core/vec3d';
import { MATERIAL } from '../../../workers/materialKit';
import { die, isMasonry, seedOf } from '../../../world/sites/masonry';
import type { SiteLook, SiteStone } from '../../../world/sites/site';
import { placeStone } from '../../../world/sites/stones';
import { faceUv } from '../../common/models/materials';
import { hexToLinear } from '../../common/models/palettes';
import { kitModel, mergeParts } from '../infra/bridgeKit';
import type { BridgeGeometry } from '../infra/bridgeKit';
import { kitMesh } from '../infra/bridgeLayer';
import { buildMasonry, Corners, MASON_KIND } from './masonryMesh';
import { SITE_LOOK } from './siteLook';

type Rgb = readonly [number, number, number];

/** The attributes of a site's mesh: a kit mesh's, and per corner its age and the dust of the land. */
export interface SiteGeometry extends BridgeGeometry {
  /** Its height over the ground (m), moss, soot and dust, 0 to 1. */
  age: Float32Array;
  dust: Float32Array;
}

const onGround = (s: SiteStone): boolean => s.shape === 'floor' || s.shape === 'basin';

/**
 * The kit's paint on each kind of masonry. Rock takes none here: its layer holds masks, which read as
 * a tone turn it yellow, and `agedStone` gives every stone its grain.
 */
const PAINT = [MATERIAL.stone, MATERIAL.none, MATERIAL.earth, MATERIAL.none];
/** The share of a wall's soot that a floor keeps: feet and rain have worn it off. */
const SOOT_UNDERFOOT = 0.4;

/** `siteGeometry` in steps of a stone or a few thousand corners: a town's ruin takes tens of milliseconds. */
export function* siteGeometrySteps(
  stones: readonly SiteStone[],
  feet: readonly number[],
  origin: Vec3d,
  R: number,
  look: SiteLook | undefined,
  dust: Rgb,
  fall: (s: SiteStone, foot: number) => (x: number, z: number) => number,
): Generator<void, SiteGeometry> {
  const parts = stones.flatMap((s, i) =>
    isMasonry(s) || onGround(s) ? [] : [{ part: placeStone(s, feet[i]!, R), foot: feet[i]!, s }],
  );
  const kit = mergeParts(
    parts.map((p) => p.part),
    origin,
    true,
  );
  const built = new Corners();
  const ends: { s: SiteStone; end: number }[] = [];
  for (const [i, s] of stones.entries()) {
    if (!isMasonry(s) && !onGround(s)) continue;
    buildMasonry(built, s, feet[i]!, R, origin, fall(s, feet[i]!));
    ends.push({ s, end: built.count });
    yield;
  }

  const k = kit.position.length / 3;
  const n = k + built.count;
  const grown = (a: Float32Array, size: number): Float32Array => {
    const b = new Float32Array(n * size);
    b.set(a);
    return b;
  };
  const g = {
    origin,
    position: grown(kit.position, 3),
    normal: grown(kit.normal, 3),
    color: grown(kit.color, 3),
    ao: new Float32Array(0),
    paint: grown(kit.paint, 3),
    soft: grown(kit.soft, 4),
    tint: grown(kit.tint, 3),
    age: new Float32Array(n * 4),
    dust: new Float32Array(n * 3),
    triangles: n / 3,
    radius: kit.radius,
  };
  const own = look?.color ? hexToLinear(look.color) : null;
  const base = hexToLinear(SITE_LOOK.base);
  // The land's dust has worked into every stone, in dry country most.
  if (own) for (let c = 0; c < 3; c++) own[c]! += (dust[c]! - own[c]!) * SITE_LOOK.patina * (look?.dust ?? 0); // prettier-ignore
  const [moss, soot, much] = [look?.moss ?? 0, look?.soot ?? 0, look?.dust ?? 0];
  // One wall burned longer than the next, and some hardly at all.
  const burned = (s: SiteStone): number => {
    const d = die(seedOf(s), 501);
    return soot * (d < 0.2 ? 0.25 : 0.55 + 0.6 * d);
  };

  let v = 0;
  const { x, y, z } = origin;
  for (const { part, foot, s } of parts) {
    const smoke = burned(s);
    for (const end = v + 3 * kitModel(part.model).triangles; v < end; v++) {
      const px = x + g.position[v * 3]!;
      const py = y + g.position[v * 3 + 1]!;
      const pz = z + g.position[v * 3 + 2]!;
      g.age.set([Math.sqrt(px * px + py * py + pz * pz) - R - foot, moss, smoke, much], v * 4);
      for (let c = 0; c < 3; c++) {
        const to = own ? own[c]! / base[c]! : 1;
        g.color[v * 3 + c]! *= kit.ao[v]! * to;
        g.tint[v * 3 + c]! *= to;
      }
      if (g.paint[v * 3 + 2] === MATERIAL.rock) g.paint[v * 3 + 2] = MATERIAL.none;
    }
  }
  g.position.set(built.position, k * 3);
  g.normal.set(built.normal, k * 3);
  const up = origin.clone().normalize();
  const east = new Vec3d(0, 1, 0).cross(up).normalize();
  const north = up.clone().cross(east);
  const [U, E, N] = [up, east, north].map((d) => [d.x, d.y, d.z] as const);
  const uv = new Float32Array(6);
  let from = 0;
  for (const { s, end } of ends) {
    const smoke = burned(s) * (onGround(s) ? SOOT_UNDERFOOT : 1);
    for (let q = from; q < end; q++, v++) {
      const kind = built.kind[q]!;
      const earth = kind === MASON_KIND.earth;
      const tone = built.tone[q]!;
      const color = earth ? dust : (own ?? base);
      for (let c = 0; c < 3; c++) {
        const value = color[c]! * tone;
        g.color[v * 3 + c] = value;
        g.tint[v * 3 + c] = value;
        g.soft[v * 4 + c] = g.normal[v * 3 + c]!;
      }
      g.soft[v * 4 + 3] = 1;
      // Earth has its own color already; moss grows on it as on the stones, thinner.
      const over = onGround(s) ? 0.9 : built.over[q]!;
      g.age.set(earth ? [1.3, 0.55 * moss, 0, 0] : [over, moss, smoke, much], v * 4);
      g.radius = Math.max(
        g.radius,
        Math.hypot(g.position[v * 3]!, g.position[v * 3 + 1]!, g.position[v * 3 + 2]!),
      );
      if (q % 3 !== 2) continue;
      const o = (v - 2) * 3;
      const corner = (c: number) => g.position.subarray(o + 3 * c, o + 3 * c + 3);
      if (built.uv[q * 2]! === built.uv[q * 2]!)
        for (let c = 0; c < 6; c++) uv[c] = built.uv[(q - 2) * 2 + c]!;
      else faceUv(corner(0), corner(1), corner(2), U!, E!, N!, uv, 0);
      for (let c = 0; c < 3; c++)
        g.paint.set([uv[c * 2]!, uv[c * 2 + 1]!, PAINT[kind]!], o + c * 3);
    }
    from = end;
    yield;
  }
  for (let q = 0; q < n; q++) g.dust.set(dust, q * 3);
  return g;
}

/**
 * The stones on ground `feet` m high under each, about `origin`; `fall` tells for a stone how much
 * higher the ground is so many meters along it and across. `dust` is the land's color, linear.
 */
export function siteGeometry(...of: Parameters<typeof siteGeometrySteps>): SiteGeometry {
  const steps = siteGeometrySteps(...of);
  for (;;) {
    const s = steps.next();
    if (s.done) return s.value;
  }
}

export function siteMesh(g: SiteGeometry, material: MeshBasicNodeMaterial): Mesh {
  const mesh = kitMesh(g, material);
  // A mesh has eight attributes at most: the occlusion lies in the color.
  mesh.geometry.deleteAttribute('ao');
  mesh.geometry.setAttribute('age', new BufferAttribute(g.age, 4));
  mesh.geometry.setAttribute('dust', new BufferAttribute(g.dust, 3));
  return mesh;
}
