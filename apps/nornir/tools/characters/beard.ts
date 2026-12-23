/**
 * The great beard (P-051): a beard of our own for the peoples of the packs' heads, grown lock by
 * lock along the jaw as the troll's hair is, and painted with it.
 */
import { rng } from '@nickelm/wanderglobe/core';
import type { Rig } from '../../src/game/animation';
import { FACE_LANDMARKS } from '../../src/game/character/face';
import type { SkinnedMesh } from '../../src/game/character/manifest';
import type { BodyFrame } from '../../src/game/character/peoples';
import type { NamedMesh } from './skinGlb';
import { triangleCount } from './skinMesh';
import type { MeshData } from './skinMesh';
import { grow } from './troll/hair';
import type { Lock } from './troll/hair';
import { egg, limb } from './troll/sdf';
import type { Form } from './troll/sdf';
import type { V3 } from './vec';

const PART = 'greatbeard';

function beard(rig: Rig, frame: BodyFrame, level: number): MeshData {
  const l = FACE_LANDMARKS[frame];
  const [, cy, cz] = l.chin;
  const jz = l.jawCorner[2] + 0.004;
  // What the locks lie on: roughly the jaw, the throat and the chest.
  const form = (at: Form['at']): Form => ({
    name: 'head',
    at,
    join: 0.01,
    carry: () => [['Head', 1]],
  });
  const forms = [
    form(egg([0, cy + 0.045, jz + 0.012], [0.066, 0.06, cz - jz - 0.012])),
    form(limb([0, cy - 0.12, jz - 0.03], 0.058, [0, cy + 0.03, jz], 0.052)),
    form(egg([0, cy - 0.27, jz - 0.02], [0.2, 0.17, 0.095])),
  ];
  const r = rng(1983, `characters/${PART}`);
  const locks: Lock[] = [];
  for (const [row, n] of [13, 14, 13].entries())
    for (let i = 0; i < n; i++) {
      const t = ((i + 0.5) / n) * 2 - 1;
      const a = 1.5 * t;
      const side = Math.abs(t);
      const out = [0.8, 0.98, 1][row];
      const root: V3 = [
        Math.sin(a) * (l.jawCorner[0] + 0.001) * out,
        cy + 0.004 + (l.jawCorner[1] + 0.022 - cy) * side ** 1.7 + [-0.008, 0.004, 0.02][row],
        jz + Math.cos(a) * (cz - jz) * out - (row === 2 ? 0.004 : 0),
      ];
      locks.push({
        root,
        start: [Math.sin(a) * (0.75 - 0.1 * row), -0.75, 0.75 * Math.cos(a) + 0.1],
        // All of it ends in one broad point.
        fall: [-1.1 * Math.sin(a) * side, -1, -0.05],
        length:
          0.07 + 0.115 * (1 - side ** 1.5) + 0.02 * r.nextFloat() + [0.012, 0.004, -0.02][row],
        wide: 0.0125 + 0.004 * r.nextFloat(),
        off: 0.004 + 0.004 * row + 0.003 * r.nextFloat(),
      });
    }
  // The mustache: two thick locks a side, out over the corners of the mouth.
  const [, my, mz] = l.mouth;
  for (const x of [1, -1])
    for (const [k, w] of [0.0085, 0.007].entries())
      locks.push({
        root: [0.004 * x, my + 0.0135 + 0.003 * k, mz + 0.004 - 0.002 * k],
        start: [0.95 * x, -0.08 + 0.12 * k, 0.3],
        fall: [0.25 * x, -1.1, -0.45],
        length: 0.078 - 0.012 * k,
        wide: w,
        off: 0.003,
      });
  return grow({ rig }, forms, locks, level, PART);
}

/** The great beard on a frame, with its record. */
export function makeBeard(rig: Rig, frame: BodyFrame): { mesh: NamedMesh; record: SkinnedMesh } {
  const id = `${PART}.${frame}`;
  const levels = [0, 1, 2].map((k) => beard(rig, frame, k));
  return {
    mesh: { id, levels },
    record: {
      id,
      frame,
      kind: 'facialHair',
      part: PART,
      texture: 'troll',
      build: false,
      triangles: levels.map(triangleCount),
      doubleSided: false,
      source: { pack: 'nornir', file: 'apps/nornir/tools/characters/beard.ts' },
    },
  };
}
