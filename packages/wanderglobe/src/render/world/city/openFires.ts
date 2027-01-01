/**
 * The fires that burn in the open in a settlement (P-098, WP-2.297): every prop of its plan whose
 * kit part has the anchor `fire`. The great fire, whose ring is on the ground, blazes through the
 * evening and sinks to embers after midnight; a basket on its post burns until dawn. The flames are
 * the effects system's (`effects/hearthFire.ts`), the light is the lanterns' (`lanternLights.ts`),
 * and from afar a glow in the lanterns' draw stands for each.
 */
import { Vector3 } from 'three/webgpu';
import { Vec3d } from '../../../core/vec3d';
import type { SettlementFrame } from '../../../world/settlements/frame';
import type { KitManifest } from '../../../world/settlements/grown/kitManifest';
import type { Prop } from '../../../world/settlements/grown/types';
import { hash01, planBasis } from '../../common/kit/cellMesh';

export const OPEN_LIGHT = {
  /** Firelight (linear), its strength and where it ends (m), of the great fire and of a basket. */
  color: [1, 0.37, 0.085] as const,
  great: { strength: 3.6, end: 20, size: 1.2 },
  basket: { strength: 3, end: 16, size: 0.7 },
  /** How far its light swings, slower than a hearth's in a room. */
  flicker: 0.13,
  /** The glow seen from afar: its width (m) and light, as a lantern's. */
  glow: { great: 2.6, basket: 1.9, color: [0.42, 0.15, 0.035] as const },
  /** The solar hours over which the great fire burns down, and the share of it left. */
  down: [24.4, 27] as const,
  embers: 0.2,
} as const;

/** An anchor this high over its foot is a basket's (m). */
const RAISED = 1;

export interface OpenFire {
  /** In the plan, its height over the datum (m), and the same place on the planet. */
  x: number;
  y: number;
  z: number;
  at: Vec3d;
  along: Vector3;
  out: Vector3;
  great: boolean;
  seed: number;
}

/** The open fires of a plan. */
export function openFiresOf(
  kit: KitManifest | null,
  props: readonly Prop[],
  frame: SettlementFrame,
): OpenFire[] {
  const out: OpenFire[] = [];
  for (const p of props) {
    const a = kit?.parts[p.part]?.anchors.fire;
    if (!a) continue;
    const [c, s] = [Math.cos(p.angle), Math.sin(p.angle)];
    const [x, y] = [p.x + p.scale * (c * a[0] + s * a[2]), p.y + p.scale * (s * a[0] - c * a[2])];
    const z = p.z + p.scale * a[1];
    const basis = planBasis(frame, x, y, z, p.angle, [0, 0, 0]);
    out.push({
      x,
      y,
      z,
      at: new Vec3d(...basis.o),
      // along × out is up.
      along: new Vector3(...basis.x),
      out: new Vector3(...basis.z).negate(),
      great: a[1] < RAISED,
      seed: hash01(p.seed, 61),
    });
  }
  return out;
}

/** How a fire burns, 0..1, at night at a solar hour. */
export function burnsAt(great: boolean, hour: number): number {
  if (!great) return 1;
  const [a, b] = OPEN_LIGHT.down;
  // From noon to noon, so that midnight is no edge.
  const t = Math.min(1, Math.max(0, ((hour < 12 ? hour + 24 : hour) - a) / (b - a)));
  return 1 - (1 - OPEN_LIGHT.embers) * t * t * (3 - 2 * t);
}

/** The swing of its light at `time` (s), about 1. */
export function waver(time: number, seed: number): number {
  const t = time + seed * 97;
  return (
    1 +
    OPEN_LIGHT.flicker *
      (0.5 * Math.sin(t * 1.9) + 0.3 * Math.sin(t * 4.3 + 1.1) + 0.2 * Math.sin(t * 7.7 + 2.3))
  );
}
