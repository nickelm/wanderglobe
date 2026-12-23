/** Two lower teeth that never fit (P-051): small, and more comical than fierce. */
import type { MeshData } from '../skinMesh';
import type { V3 } from '../vec';
import { trollForms, trollMarks } from './body';
import type { Stand } from './stand';
import { Growth } from './strand';
import type { Patch } from './strand';

export const TUSK_PATCH: Patch = [908 / 1024, 888 / 1024, 1018 / 1024, 1018 / 1024];

export function trollTusks(s: Stand, level: number): MeshData {
  const { head, size: H } = trollMarks(s);
  const g = new Growth(
    s,
    trollForms(s).filter((f) => f.name === 'head'),
  );
  for (const x of [1, -1]) {
    const at = (a: number, b: number, c: number): V3 => [
      x * H * a,
      head[1] + H * b,
      head[2] + H * c,
    ];
    const long = x > 0 ? 1 : 0.8;
    const r = [
      { at: at(0.122, -0.235, 0.175), wide: 0.026, thick: 0.022 },
      { at: at(0.13, -0.235 + 0.06 * long, 0.2), wide: 0.021, thick: 0.018 },
      { at: at(0.14, -0.235 + 0.1 * long, 0.206), wide: 0.012, thick: 0.011 },
      { at: at(0.147, -0.235 + 0.125 * long, 0.2), wide: 0, thick: 0 },
    ];
    g.tube(level === 2 ? [r[0], r[3]] : r, [0, 0, 1], [6, 4, 3][level], TUSK_PATCH);
  }
  return g.mesh();
}
