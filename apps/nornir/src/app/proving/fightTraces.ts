/**
 * The traces of the styles on the proving ground's page (WP-2.166): the module `fx/styleTraces.ts`
 * told of the fight's events and of where its fighters are drawn. It goes first among the fight's
 * `hunters`, so that a blow is announced before the figures that strike it are posed.
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { Combat, CombatEvent } from '../../game/combat';
import { StyleTraces } from '../fx/styleTraces';
import type { TraceActor, TraceBody } from '../fx/styleTraces';
import type { Hunters } from './fight';
import type { SceneExtra } from './scene';

/** Where a fighter's feet are drawn, planet-centered (m); undefined for one that is not. */
export type DrawnFeet = (id: string) => Readonly<Vec3d> | undefined;

/** How large a fighter is drawn (m); undefined for one that is as large as the rules have it. */
export type DrawnSize = (id: string) => Readonly<{ radius: number; height: number }> | undefined;

interface Body extends TraceBody {
  feet: Vec3d;
  up: Vec3d;
  radius: number;
  height: number;
}

export class FightTraces implements Hunters, SceneExtra {
  readonly traces: StyleTraces;
  /** Asked before the rules, whose bodies go in steps. */
  readonly drawn: DrawnFeet[] = [];
  /** The same for its size: the rules have one capsule for the player, whatever its people. */
  readonly sized: DrawnSize[] = [];
  private readonly bodies = new Map<string, Body>();

  constructor(private readonly combat: Combat) {
    this.traces = new StyleTraces((id) => this.body(id));
  }

  /** The part of a fighter's figure in it. */
  readonly actor = (id: string): TraceActor => this.traces.actor(id);

  frame(dt: number, events: readonly CombatEvent[]): void {
    this.traces.frame(dt, events, this.combat.time);
  }

  /** Nobody of its own to click on. */
  shapes(): [] {
    return [];
  }

  place(eye: Readonly<Vec3d>): void {
    this.traces.place(eye);
  }

  /** The page begins anew. */
  clear(): void {
    this.traces.clear();
    this.bodies.clear();
  }

  private body(id: string): TraceBody | null {
    const f = this.combat.fighters.get(id);
    if (!f) {
      this.bodies.delete(id);
      return null;
    }
    let b = this.bodies.get(id);
    if (!b)
      this.bodies.set(id, (b = { feet: new Vec3d(), up: new Vec3d(), radius: 0.35, height: 1.8 }));
    let feet: Readonly<Vec3d> | undefined;
    for (const of of this.drawn) if ((feet = of(id))) break;
    b.feet.copy(feet ?? f.feet);
    b.up.copy(f.up);
    let size: ReturnType<DrawnSize>;
    for (const of of this.sized) if ((size = of(id))) break;
    ({ radius: b.radius, height: b.height } = size ?? f.spec);
    return b;
  }
}
