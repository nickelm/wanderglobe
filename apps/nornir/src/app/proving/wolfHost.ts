/**
 * The wolves on a page (WP-2.127), on whatever ground it has (WP-3.22b): the wolves' rules over the
 * fight's combat and their figures through `WolfView`. The proving ground's (`ProvingWolves`) starts
 * packs at its den; the world's (`world/fights.ts`) where they live.
 *
 * - **The jättevarg** is the wolf's figure in another look (`WolfLook`): 1.8 times the size, by
 *   its numbers, in a dark coat; the target's ring and its shape for a click are larger by as
 *   much.
 * - **Each frame** the rules read the combat events the fight drained and step with the frame's
 *   time; their events make and drop figures, and with the combat's they become cues: a bite's
 *   wind-up, the bite, a hit, the howl, fleeing, death. Each figure is drawn between its wolf's
 *   last two steps and placed relative to the eye (Rule 4).
 * - **The figure** is Quaternius's wolf once its file has loaded (`gltfWolf.ts`), the blocky
 *   stand-in before that, if it fails, and under `?wolf=blocky`.
 * - **The cost.** The rules' main-thread time each frame (`ms`, smoothed), for the readout.
 */
import { Group, Matrix4, Vector3 } from 'three/webgpu';
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { WorldSeed } from '@nickelm/wanderglobe/core';
import { localFrame } from '@nickelm/wanderglobe/edits';
import { placeCameraRelative } from '@nickelm/wanderglobe/render';
import { PLAIN } from '../../game/classes';
import type { Combat, CombatEvent } from '../../game/combat';
import { Wolves } from '../../game/wolves';
import type { BeastId, PackOptions, Wolf, WolfObstacles, WolfPack } from '../../game/wolves';
import type { Relight } from '../world/worldLit';
import type { PickShape } from './fight';
import type { Projector } from './fightHud';
import type { FoesGround } from './foeHost';
import type { SceneExtra } from './scene';
import { JATTEVARG_COAT } from './wolfView';
import type { WolfLook, WolfView, WolfViewFactory } from './wolfView';

export interface WolfHostOptions {
  seed: WorldSeed;
  attempt: number;
  obstacles?: WolfObstacles | null;
  /** Gives the figures the light of another place than the proving ground (`FoeHostOptions`). */
  relight?: Relight;
}

/** Coats unlike the pack's: an aurochs is a dark brown, a bäckahäst a wet gray. */
const COATS: Readonly<Partial<Record<BeastId, NonNullable<WolfLook['coat']>>>> = {
  uroxe: { main: 0x4f3a2c, light: 0x8d745a },
  backahast: { main: 0xb9c0bd, light: 0xd9dedb },
};

/** How a wolf is drawn: a varg as the figure is, a pack's leader as a jättevarg. */
export function lookOf(
  w: Pick<Wolf, 'n' | 'leader'> & { pack?: Pick<WolfPack, 'beast'> },
): WolfLook {
  const coat = w.pack?.beast && COATS[w.pack.beast];
  if (coat) return { size: w.n.size, coat };
  return w.leader ? { size: w.n.size, coat: JATTEVARG_COAT } : { size: w.n.size };
}

interface Entry {
  wolf: Wolf;
  view: WolfView;
  /** Under the figure's root, scaled to the wolf's size: the target's ring hangs from it. */
  anchor: Group;
  /** Where its feet were last drawn, planet-centered (m), once they were. */
  feet: Vec3d;
  placed: boolean;
  /** How far from the eye that was (m). */
  away: number;
}

const fwd = new Vector3();
const up = new Vector3();
const right = new Vector3();
const basis = new Matrix4();
const spot = new Vec3d();
const feet = new Vec3d();
const ax = new Vec3d();
const bx = new Vec3d();

export class WolfHost implements SceneExtra {
  readonly rules: Wolves;
  readonly group = new Group();
  readonly entries = new Map<string, Entry>();
  /** Which figure new wolves get. */
  figure: 'blocky' | 'gltf' = 'blocky';
  /** The rules' main-thread time a frame (ms), smoothed. */
  ms = 0;
  private factory: WolfViewFactory;

  constructor(
    readonly ground: FoesGround,
    readonly combat: Combat,
    private readonly opts: WolfHostOptions,
    factory: WolfViewFactory,
  ) {
    this.rules = new Wolves({
      combat,
      ground,
      radius: ground.radius,
      seed: opts.seed,
      attempt: opts.attempt,
      obstacles: opts.obstacles ?? null,
    });
    this.factory = factory;
  }

  /** The level of the packs spawned from now on (D-1238): this place's. */
  level: number = PLAIN.level;

  /** A pack of `n` resting about `home` (a unit direction), beside any others. */
  spawn(home: Readonly<Vec3d>, n: number, opts: PackOptions = {}): WolfPack {
    const pack = this.rules.spawn(home, n, { level: this.level, ...opts });
    this.sync();
    return pack;
  }

  /** Takes one pack away. */
  dismiss(pack: WolfPack): void {
    this.rules.dismissPack(pack);
    this.sync();
  }

  clear(): void {
    this.rules.clear();
    this.sync();
  }

  /** Every pack back at its den, resting (the page's reset). */
  reset(): void {
    this.rules.reset();
    this.sync();
  }

  /** New figures from `factory` for every wolf (the animated wolf has loaded). */
  setFactory(factory: WolfViewFactory, figure: 'blocky' | 'gltf'): void {
    this.factory = factory;
    this.figure = figure;
    for (const [id, e] of [...this.entries]) {
      if (!e.wolf.alive) continue;
      this.drop(id);
    }
    this.sync();
  }

  /**
   * Where the target's ring hangs from a wolf, if it is drawn: at its feet, scaled to its size,
   * so a jättevarg's ring is as much larger as it is.
   */
  rootOf(id: string): Group | undefined {
    return this.entries.get(id)?.anchor;
  }

  /** Where a wolf's feet are drawn, planet-centered (m), as of the last frame. */
  readonly feetOf = (id: string): Readonly<Vec3d> | undefined => {
    const e = this.entries.get(id);
    return e?.placed ? e.feet : undefined;
  };

  /** Whom an animal attacks unasked now, null for one that is not here. */
  temperOf(id: string): 'hostile' | 'neutral' | null {
    const w = this.entries.get(id)?.wolf;
    return w ? (this.rules.hunts(w.pack) ? 'hostile' : 'neutral') : null;
  }

  /** Triangles of the wolves' figures. */
  get triangles(): number {
    let t = 0;
    for (const e of this.entries.values()) if (e.view.root.visible) t += e.view.triangles;
    return t;
  }

  /** One frame of `dt` seconds: the rules, then the figures. */
  frame(dt: number, events: readonly CombatEvent[]): void {
    const t0 = performance.now();
    this.rules.observe(events);
    this.rules.step(dt);
    const ms = performance.now() - t0;
    this.ms += (ms - this.ms) * 0.1;
    for (const e of this.rules.drain()) {
      if (e.type === 'howl') this.entries.get(e.id)?.view.cue({ type: 'howl' });
      if (e.type === 'state' && e.state === 'flee')
        this.entries.get(e.id)?.view.cue({ type: 'flee' });
    }
    this.sync();
    for (const ev of events) {
      if (ev.type === 'windup') {
        const en = this.entries.get(ev.id);
        if (en) {
          en.view.cue({ type: 'windup', duration: ev.duration });
        }
      } else if (ev.type === 'hit' || ev.type === 'miss') {
        const by = this.entries.get(ev.id);
        if (by) by.view.cue({ type: 'bite' });
        if (ev.type === 'hit') this.entries.get(ev.target)?.view.cue({ type: 'hit' });
      } else if (ev.type === 'slow' && !ev.hit) {
        this.entries.get(ev.target)?.view.cue({ type: 'hit' });
      } else if (ev.type === 'death') {
        this.entries.get(ev.id)?.view.cue({ type: 'death' });
      }
    }
    const now = this.combat.time;
    for (const e of this.entries.values()) {
      const w = e.wolf;
      e.view.update(
        {
          state: w.state,
          activity: w.activity,
          speed: w.speed,
          walked: w.walked,
          slowed: !w.removed && w.fighter.slowed(now),
          away: e.away,
        },
        dt,
      );
    }
  }

  /** Places every figure at its wolf's drawn pose, relative to the eye (Rule 4). */
  place(eye: Readonly<Vec3d>): void {
    const a = this.rules.alpha;
    const r = this.ground.radius;
    for (const e of this.entries.values()) {
      const w = e.wolf;
      const c = w.controller;
      spot
        .copy(w.prevSpot)
        .scale(1 - a)
        .addScaled(c.spot, a)
        .normalize();
      const height = w.prevHeight + (c.height - w.prevHeight) * a;
      let dh = c.heading - w.prevHeading;
      dh -= 2 * Math.PI * Math.round(dh / (2 * Math.PI));
      const heading = w.prevHeading + dh * a;
      feet.copy(spot).scale(r + height);
      e.feet.copy(feet);
      e.placed = true;
      e.away = feet.distanceTo(eye);
      placeCameraRelative(e.view.root, feet, eye);
      const { east, north } = localFrame(spot);
      const s = Math.sin(heading);
      const k = Math.cos(heading);
      fwd.set(north.x * k + east.x * s, north.y * k + east.y * s, north.z * k + east.z * s);
      up.set(spot.x, spot.y, spot.z);
      right.copy(fwd).cross(up);
      basis.makeBasis(fwd, up, right);
      e.view.root.quaternion.setFromRotationMatrix(basis);
    }
  }

  /** The wolves as drawn on the screen, for a click or a tap: nose to tail at the back's height. */
  shapes(project: Projector): PickShape[] {
    const out: PickShape[] = [];
    for (const e of this.entries.values()) {
      const w = e.wolf;
      if (w.removed || !e.view.root.visible) continue;
      const f = w.fighter;
      // A varg's measures (m), larger for a larger wolf.
      const size = w.n.size;
      const { east, north } = localFrame(f.up);
      const s = Math.sin(f.heading);
      const k = Math.cos(f.heading);
      const fx = north.x * k + east.x * s;
      const fy = north.y * k + east.y * s;
      const fz = north.z * k + east.z * s;
      ax.copy(f.feet).addScaled(f.up, 0.5 * size);
      ax.x -= fx * 0.7 * size;
      ax.y -= fy * 0.7 * size;
      ax.z -= fz * 0.7 * size;
      bx.copy(f.feet).addScaled(f.up, 0.6 * size);
      bx.x += fx * 0.75 * size;
      bx.y += fy * 0.75 * size;
      bx.z += fz * 0.75 * size;
      const pa = project(ax);
      const pb = project(bx);
      if (!pa || !pb) continue;
      const span = Math.hypot(pb.x - pa.x, pb.y - pa.y);
      // A wolf seen end on is short on the screen: its height gives the width.
      const top = project(ax.copy(f.feet).addScaled(f.up, 0.9 * size));
      const foot = project(bx.copy(f.feet));
      const tall = top && foot ? Math.hypot(top.x - foot.x, top.y - foot.y) : 0;
      out.push({ id: w.id, a: pa, b: pb, width: Math.max(span * 0.35, tall * 0.6) });
    }
    return out;
  }

  /** Makes figures for new wolves and drops those that have left or faded. */
  protected sync(): void {
    const live = new Set<string>();
    for (const w of this.rules.all) {
      if (w.removed) continue;
      live.add(w.id);
      // A dead wolf keeps the figure it has until it fades; it never gets a new one.
      if (!this.entries.has(w.id) && w.alive) this.make(w);
    }
    for (const [id, e] of [...this.entries]) if (!live.has(id) || e.view.done) this.drop(id);
  }

  private make(w: Wolf): void {
    const view = this.factory(w);
    const look = lookOf(w);
    view.look?.(look);
    this.opts.relight?.(view.root);
    const anchor = new Group();
    anchor.scale.setScalar(look.size);
    view.root.add(anchor);
    this.group.add(view.root);
    this.entries.set(w.id, {
      wolf: w,
      view,
      anchor,
      feet: new Vec3d(),
      placed: false,
      away: 0,
    });
  }

  private drop(id: string): void {
    const e = this.entries.get(id);
    if (!e) return;
    e.view.dispose();
    this.entries.delete(id);
  }
}
