/**
 * The wolves on the proving ground's page (WP-2.127): the wolves' rules over the fight's combat,
 * their figures through `WolfView`, the bite's telegraph under each, and the panel's buttons.
 *
 * - **Packs.** The buttons (and `?wolves=2|3|4`) start a pack resting at the layout's den,
 *   replacing any there; × takes them away; the page's reset (R) puts every pack back at its den.
 *   With `?dev`, `spawnAt(x, y, n)` adds a pack anywhere, for the tools. A pack may have a
 *   jättevarg above it (WP-2.161): the J button, `?wolves=3j` (`packOf`), `{ leader: true }`.
 * - **The jättevarg** is the wolf's figure in another look (`WolfLook`): 1.8 times the size, by
 *   its numbers, in a dark coat; its telegraph ring, the target's ring and its shape for a click
 *   are larger by as much.
 * - **Each frame** the rules read the combat events the fight drained and step with the frame's
 *   time; their events make and drop figures, and with the combat's they become cues: a bite's
 *   wind-up, the bite, a hit, the howl, fleeing, death. Each figure is drawn between its wolf's
 *   last two steps and placed relative to the eye (Rule 4).
 * - **The telegraph.** A ring under a wolf winding up its bite, filling as the bite nears (D-716).
 * - **The figure** is Quaternius's wolf once its file has loaded (`gltfWolf.ts`), the blocky
 *   stand-in before that, if it fails, and under `?wolf=blocky`.
 * - **The cost.** The rules' main-thread time each frame (`ms`, smoothed), for the readout.
 */
import {
  Color,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  MeshBasicNodeMaterial,
  RingGeometry,
  Vector3,
} from 'three/webgpu';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { localFrame } from '@nickelm/wanderglobe/edits';
import { placeCameraRelative } from '@nickelm/wanderglobe/render';
import type { Combat, CombatEvent } from '../../game/combat';
import type { DenPiece, ProvingGround } from '../../game/proving';
import { Wolves } from '../../game/wolves';
import type { Wolf, WolfObstacles } from '../../game/wolves';
import type { PickShape } from './fight';
import type { Projector } from './fightHud';
import type { SceneExtra } from './scene';
import { JATTEVARG_COAT } from './wolfView';
import type { WolfLook, WolfView, WolfViewFactory } from './wolfView';

const TELEGRAPH = 0xe0603a;

/** A pack as the page starts it: its wolves, and whether a jättevarg leads them. */
export interface PackSpec {
  n: number;
  leader: boolean;
}

/**
 * The pack `?wolves=` names: `2`, `3` or `4` wolves, and with a `j` after the number (`3j`) a
 * jättevarg above them; null for anything else.
 */
export function packOf(text: string | null): PackSpec | null {
  const m = /^([234])(j?)$/i.exec((text ?? '').trim());
  return m ? { n: Number(m[1]), leader: m[2] !== '' } : null;
}

/** How a wolf is drawn: a varg as the figure is, a pack's leader as a jättevarg. */
export function lookOf(w: Pick<Wolf, 'n' | 'leader'>): WolfLook {
  return w.leader ? { size: w.n.size, coat: JATTEVARG_COAT } : { size: w.n.size };
}

interface Entry {
  wolf: Wolf;
  view: WolfView;
  /** Under the figure's root, scaled to the wolf's size: the rings hang from it. */
  anchor: Group;
  ring: Mesh;
  ringMat: MeshBasicNodeMaterial;
  windup: { at: number; duration: number } | null;
  /** Where its feet were last drawn, planet-centered (m), once they were. */
  feet: Vec3d;
  placed: boolean;
}

const fwd = new Vector3();
const up = new Vector3();
const right = new Vector3();
const basis = new Matrix4();
const spot = new Vec3d();
const feet = new Vec3d();
const ax = new Vec3d();
const bx = new Vec3d();

export class ProvingWolves implements SceneExtra {
  readonly rules: Wolves;
  readonly group = new Group();
  readonly entries = new Map<string, Entry>();
  /** Which figure new wolves get. */
  figure: 'blocky' | 'gltf' = 'blocky';
  /** The rules' main-thread time a frame (ms), smoothed. */
  ms = 0;
  private factory: WolfViewFactory;
  private readonly den: DenPiece | null;
  private clock = 0;

  constructor(
    readonly ground: ProvingGround,
    readonly combat: Combat,
    opts: { seed: number; attempt: number; obstacles?: WolfObstacles },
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
    this.den = (ground.layout.pieces.find((p) => p.kind === 'den') as DenPiece | undefined) ?? null;
  }

  /** A pack of `n` at the den, replacing those there; with `leader`, a jättevarg above it. */
  spawn(n: number, opts: { leader?: boolean } = {}): void {
    if (!this.den) return;
    this.rules.clear();
    this.spawnAt(this.den.x, this.den.y, n, opts);
  }

  /** A pack of `n` resting at local (x, y) of the proving ground, beside any others. */
  spawnAt(x: number, y: number, n: number, opts: { leader?: boolean } = {}): void {
    this.rules.spawn(this.ground.direction(x, y), n, { leader: opts.leader });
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

  /** Triangles of the wolves' figures. */
  get triangles(): number {
    let t = 0;
    for (const e of this.entries.values()) if (e.view.root.visible) t += e.view.triangles;
    return t;
  }

  /** One frame of `dt` seconds: the rules, then the figures. */
  frame(dt: number, events: readonly CombatEvent[]): void {
    this.clock += dt;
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
          en.windup = { at: this.clock, duration: ev.duration };
          en.view.cue({ type: 'windup', duration: ev.duration });
        }
      } else if (ev.type === 'hit' || ev.type === 'miss') {
        const by = this.entries.get(ev.id);
        if (by) {
          by.windup = null;
          by.view.cue({ type: 'bite' });
        }
        if (ev.type === 'hit') this.entries.get(ev.target)?.view.cue({ type: 'hit' });
      } else if (ev.type === 'slow') {
        this.entries.get(ev.target)?.view.cue({ type: 'hit' });
      } else if (ev.type === 'death') {
        const en = this.entries.get(ev.id);
        if (en) {
          en.windup = null;
          en.view.cue({ type: 'death' });
        }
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
          slowed: !w.removed && w.fighter.speedFactor(now) < 1,
        },
        dt,
      );
      const k = e.windup
        ? Math.min(1, Math.max(0, (this.clock - e.windup.at) / Math.max(0.05, e.windup.duration)))
        : 0;
      if (e.windup && k >= 1 && this.clock - e.windup.at > e.windup.duration + 0.3) e.windup = null;
      e.ringMat.opacity = e.windup ? 0.85 * (0.35 + 0.65 * k) : 0;
      e.ring.visible = e.windup !== null;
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
  private sync(): void {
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
    const view = this.factory();
    const look = lookOf(w);
    view.look?.(look);
    const anchor = new Group();
    anchor.scale.setScalar(look.size);
    const ringMat = new MeshBasicNodeMaterial({
      color: new Color(TELEGRAPH),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: DoubleSide,
      fog: false,
    });
    const ring = new Mesh(new RingGeometry(0.85, 1.1, 32), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    ring.renderOrder = 3;
    ring.visible = false;
    anchor.add(ring);
    view.root.add(anchor);
    this.group.add(view.root);
    this.entries.set(w.id, {
      wolf: w,
      view,
      anchor,
      ring,
      ringMat,
      windup: null,
      feet: new Vec3d(),
      placed: false,
    });
  }

  private drop(id: string): void {
    const e = this.entries.get(id);
    if (!e) return;
    e.ring.geometry.dispose();
    e.ringMat.dispose();
    e.view.dispose();
    this.entries.delete(id);
  }
}
