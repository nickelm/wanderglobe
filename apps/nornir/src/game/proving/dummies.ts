/**
 * The proving ground's training dummies (WP-2.126, D-813): the layout's `dummy` pieces as
 * fighters of the combat rules, standing on the ground where the layout puts them. Until the
 * slice's village exists (WP-2.125) the dummies stand here. Each has a wolf's 70 health and
 * stands again 5 s after it falls; one marked `strikesBack` takes whoever hits it as its target
 * and bites back with a wolf's numbers (`COMBAT.dummy`).
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { Combat, FighterSpec } from '../combat';
import type { DummyPiece } from './layout';
import type { ProvingGround } from './provingGround';

export interface ProvingDummy {
  piece: DummyPiece;
  spec: FighterSpec;
  /** The feet, planet-centered (m). */
  feet: Vec3d;
}

/** The layout's dummies as fighters, ids `dummy-0`, `dummy-1`, … in the layout's order. */
export function provingDummies(ground: ProvingGround, combat: Combat): ProvingDummy[] {
  const n = combat.n.dummy;
  const out: ProvingDummy[] = [];
  for (const p of ground.layout.pieces) {
    if (p.kind !== 'dummy') continue;
    const spec: FighterSpec = {
      id: `dummy-${out.length}`,
      name: p.label ?? 'Training dummy',
      side: 'hostile',
      health: n.health,
      radius: n.radius,
      height: n.height,
      regen: n.regen,
      rise: n.rise,
      ...(p.strikesBack ? { swing: n.swing, retaliates: true } : {}),
    };
    // One that does not strike back never takes a target, so it never swings.
    const feet = ground.point(p.x, p.y, ground.groundAt(p.x, p.y) ?? 0);
    out.push({ piece: p, spec, feet });
  }
  return out;
}

/** Adds the layout's dummies to `combat`, posed where they stand. */
export function addProvingDummies(ground: ProvingGround, combat: Combat): ProvingDummy[] {
  const list = provingDummies(ground, combat);
  for (const dm of list) {
    combat.add(dm.spec);
    combat.pose(dm.spec.id, dm.feet, dm.piece.heading);
  }
  return list;
}
