/**
 * The bridge kit's assembly: the parts the kit's layout places (`src/world/structures/bridges.ts`,
 * headless since WP-2.119), each a built model, merged into one flat-shaded geometry per
 * structure. Every structure is unique in length, height and grade, so it is merged per structure
 * (one draw call) rather than instanced. Positions are float32 offsets (m) from the structure's
 * origin (its first deck point on the sphere), in the planet frame. Pure: no three.js.
 */
import { Vec3d } from '../../../core/vec3d';
import { placeBridge } from '../../../world/structures/bridges';
import type { BridgeLine, Placement } from '../../../world/structures/bridges';
import { buildModel } from '../../common/models/builder';
import { faceUv } from '../../common/models/materials';
import type { BuiltModel } from '../../common/models/builder';
import { modelSpec } from '../../common/models/library';

export * from '../../../world/structures/bridges';

const kit = new Map<string, BuiltModel>();
/** A kit part's built model (cached). */
export function kitModel(id: string): BuiltModel {
  let m = kit.get(id);
  if (!m) kit.set(id, (m = buildModel(modelSpec(id))));
  return m;
}

export interface BridgeGeometry {
  /** The structure's origin: its first deck point on the sphere (m, planet frame). */
  origin: Vec3d;
  position: Float32Array;
  normal: Float32Array;
  color: Float32Array;
  ao: Float32Array;
  /**
   * The painted kit's texture coordinates (m, across each face and up it) and material per
   * vertex (WP-2.55a).
   */
  paint: Float32Array;
  /** The soft forms per vertex (WP-2.55b): the smooth normal and its occlusion (`BuiltModel.soft`). */
  soft: Float32Array;
  /** The soft forms' color per vertex (WP-2.55b, `BuiltModel.tint`). */
  tint: Float32Array;
  triangles: number;
  /** Bounding radius about the origin (m). */
  radius: number;
}

/** Merges the placed parts into one geometry about the structure's origin. */
export function assembleBridge(line: BridgeLine, R: number): BridgeGeometry {
  return mergeParts(placeBridge(line, R), line.points[0]!.clone().scale(R));
}

/** A face this near to level (its normal along the up) takes the courses of its part's own top. */
const OWN_TOP = 0.8;

/**
 * Merges placed parts into one geometry about `origin`. The paint on level faces runs along the
 * origin's east and north, so that a deck of many parts has one pattern; with `own` it runs along
 * each part's length from its near edge, as the courses of a wall's top do.
 */
export function mergeParts(
  parts: readonly Placement[],
  origin: Vec3d,
  own = false,
): BridgeGeometry {
  let tris = 0;
  for (const p of parts) tris += kitModel(p.model).triangles;
  const position = new Float32Array(tris * 9);
  const normal = new Float32Array(tris * 9);
  const color = new Float32Array(tris * 9);
  const ao = new Float32Array(tris * 3);
  const paint = new Float32Array(tris * 9);
  const soft = new Float32Array(tris * 12);
  const tint = new Float32Array(tris * 9);
  // The faces' level axes: east and north at the origin, its radial up.
  const up = origin.clone().normalize();
  const east = new Vec3d(0, 1, 0).cross(up).normalize();
  const north = up.clone().cross(east);
  const U = [up.x, up.y, up.z] as const;
  const E = [east.x, east.y, east.z] as const;
  const N = [north.x, north.y, north.z] as const;
  const uv = new Float32Array(6);
  let v = 0;
  let radius = 0;
  for (const p of parts) {
    const m = kitModel(p.model);
    const { x: X, y: Y, z: Z } = p;
    // Normals under a general linear map: its cofactor matrix (the inverse transpose × det).
    const yz = Y.clone().cross(Z);
    const zx = Z.clone().cross(X);
    const xy = X.clone().cross(Y);
    const sign = X.dot(yz) < 0 ? -1 : 1;
    const ox = p.at.x - origin.x;
    const oy = p.at.y - origin.y;
    const oz = p.at.z - origin.z;
    const along = X.clone().addScaled(up, -X.dot(up)).normalize();
    const across = along.clone().cross(up);
    for (let k = 0; k < m.triangles * 3; k++, v++) {
      const x = m.position[k * 3]!;
      const y = m.position[k * 3 + 1]!;
      const z = m.position[k * 3 + 2]!;
      const px = ox + X.x * x + Y.x * y + Z.x * z;
      const py = oy + X.y * x + Y.y * y + Z.y * z;
      const pz = oz + X.z * x + Y.z * y + Z.z * z;
      position[v * 3] = px;
      position[v * 3 + 1] = py;
      position[v * 3 + 2] = pz;
      radius = Math.max(radius, Math.hypot(px, py, pz));
      const nx = m.normal[k * 3]!;
      const ny = m.normal[k * 3 + 1]!;
      const nz = m.normal[k * 3 + 2]!;
      const wx = yz.x * nx + zx.x * ny + xy.x * nz;
      const wy = yz.y * nx + zx.y * ny + xy.y * nz;
      const wz = yz.z * nx + zx.z * ny + xy.z * nz;
      const nl = (Math.hypot(wx, wy, wz) || 1) * sign;
      normal[v * 3] = wx / nl;
      normal[v * 3 + 1] = wy / nl;
      normal[v * 3 + 2] = wz / nl;
      // The soft forms (WP-2.55b): the smooth normal under the same map, its occlusion, its color.
      const sx = m.soft[k * 4]!;
      const sy = m.soft[k * 4 + 1]!;
      const sz = m.soft[k * 4 + 2]!;
      const qx = yz.x * sx + zx.x * sy + xy.x * sz;
      const qy = yz.y * sx + zx.y * sy + xy.y * sz;
      const qz = yz.z * sx + zx.z * sy + xy.z * sz;
      const ql = (Math.hypot(qx, qy, qz) || 1) * sign;
      soft[v * 4] = qx / ql;
      soft[v * 4 + 1] = qy / ql;
      soft[v * 4 + 2] = qz / ql;
      soft[v * 4 + 3] = m.soft[k * 4 + 3]!;
      tint[v * 3] = m.tint[k * 3]!;
      tint[v * 3 + 1] = m.tint[k * 3 + 1]!;
      tint[v * 3 + 2] = m.tint[k * 3 + 2]!;
      color[v * 3] = m.color[k * 3]!;
      color[v * 3 + 1] = m.color[k * 3 + 1]!;
      color[v * 3 + 2] = m.color[k * 3 + 2]!;
      ao[v] = m.ao[k]!;
      if (k % 3 === 2) {
        const o = (v - 2) * 3;
        faceUv(
          position.subarray(o, o + 3),
          position.subarray(o + 3, o + 6),
          position.subarray(o + 6, o + 9),
          U,
          E,
          N,
          uv,
          0,
        );
        // The part's own top: from its middle along it, from its near edge across it.
        const [fx, fy, fz] = normal.subarray(o, o + 3);
        if (own && Math.abs(fx! * up.x + fy! * up.y + fz! * up.z) > OWN_TOP)
          for (let c = 0; c < 3; c++) {
            const [ax, ay, az] = position.subarray(o + c * 3, o + c * 3 + 3);
            const [dx, dy, dz] = [ax! - ox, ay! - oy, az! - oz];
            uv[c * 2] = dx * along.x + dy * along.y + dz * along.z;
            uv[c * 2 + 1] = dx * across.x + dy * across.y + dz * across.z;
          }
        for (let c = 0; c < 3; c++) {
          paint[o + c * 3] = uv[c * 2]!;
          paint[o + c * 3 + 1] = uv[c * 2 + 1]!;
          paint[o + c * 3 + 2] = m.material[(k - 2) / 3]!;
        }
      }
    }
  }
  return { origin, position, normal, color, ao, paint, soft, tint, triangles: tris, radius };
}
