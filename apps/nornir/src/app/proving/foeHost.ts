/**
 * The foes on a page (WP-2.161), on whatever ground it has (WP-3.22b): the foes' rules over the fight's
 * combat, their figures through `FoeView`, and the ring of a mood under each. The proving ground's
 * (`ProvingFoes`) puts groups at its spots; the world's (`world/fights.ts`) where somebody lives.
 *
 * - **Each frame** the rules read the combat events the fight drained and step with the frame's
 *   time. Their events make and drop figures and are told to them with the combat's: a wind-up,
 *   a blow, a hit, the roar, the rage, the rise, the fall. Each figure is drawn between its
 *   foe's last two steps and placed relative to the eye (Rule 4).
 * - **The ring.** Under a bärsärk's roar (a galtbärsärk's and a huskarl's bellow too), an ulvhedin's howl
 *   and a draug's rise, filling as the rage or the fight nears; one that rages keeps a faint one beating under it. A blow has none:
 *   nobody steps out of it (D-1066).
 * - **The figures** are the character system's on the page's shared surface (`foeFigure.ts`),
 *   plain boxes until the characters' files are there, and the yarn hare (`bjaraView.ts`).
 * - **The cost.** The rules' main-thread time each frame (`ms`) and the figures' (`viewMs`),
 *   both smoothed, for the readout.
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
import type { WorldSeed } from '@nickelm/wanderglobe/core';
import { localFrame } from '@nickelm/wanderglobe/edits';
import { placeCameraRelative } from '@nickelm/wanderglobe/render';
import { PLAIN } from '../../game/classes';
import type { ClassId } from '../../game/classes';
import type { Combat, CombatEvent } from '../../game/combat';
import { Foes } from '../../game/foes';
import type { Foe, FoeGroup, FoeObstacles, KindId, SpawnOptions } from '../../game/foes';
import { GROUP } from '../../game/group';
import type { Company } from '../../game/group';
import type { CharacterGround } from '../../game/character/controller';
import { phonemeNameSource } from '../../game/items';
import type { CharacterAssets } from '../character/assets';
import type { CharacterSurface } from '../character/material';
import type { FloorAt } from '../character/playerGround';
import type { TraceActor } from '../fx/styleTraces';
import type { Relight } from '../world/worldLit';
import { BjaraView } from './bjaraView';
import { firstLine } from './classRow';
import type { PickShape, Ready } from './fight';
import type { Projector } from './fightHud';
import { FoeFigure } from './foeFigure';
import type { FoeStage } from './foeFigure';
import type { FoeDrawn, FoeView } from './foeView';
import type { SurfaceSource } from '../character/sharedSurface';
import type { SceneExtra } from './scene';

/** The ground foes stand on, and the radius of its world (m). */
export interface FoesGround extends CharacterGround {
  readonly radius: number;
}

/** The color of the ring that tells of the roar, the howl, the rise and the rage. */
const MOOD_RING = 0xe0603a;
/** The ring is made for a body of this radius (m), and is larger or smaller by the foe's. */
const RING_BODY = 0.35;
/** How large the rings under a foe are, for the body it has now. */
const ringScale = (f: Foe): number => Math.max(0.55, Math.min(2, f.capsule.radius / RING_BODY));

/** What the fight's interface says of a foe's mood; null for a calm one. */
const MOOD_WORDS = {
  calm: null,
  rouse: 'roars',
  rage: 'raging',
  spent: 'spent',
} as const;
/** What it says of one in a shape that does not rage in it, by the shape. */
const SHAPE_WORDS: Readonly<Record<string, string>> = { stag: 'as a stag' };
/** What a kind does in place of roaring. */
const CALLS: Partial<Record<KindId, string>> = {
  ulvhedin: 'howls',
  huskarl: 'bellows',
};
/** What it says of one that charges, and how long at the least (s): a charge may be over in 0.3. */
const CHARGES = { word: 'charges', most: 0.8 } as const;

export interface FoeHostOptions {
  seed: WorldSeed;
  attempt: number;
  obstacles?: FoeObstacles | null;
  /** The floors the figures' feet find (`provingFloor`). */
  floorAt: FloorAt;
  /** Fetches the characters' assets; without it the foes on two legs stay plain boxes. */
  assets?: () => Promise<CharacterAssets>;
  /** The page's shared surface for its characters; needed with `assets`. */
  surface?: SurfaceSource;
  /** Gives what is made for the proving ground's plain sun the light of another place. */
  relight?: Relight;
  /** A fighter's part in the traces of the styles; none are drawn without it. */
  trace?: (id: string) => TraceActor;
}

interface Entry {
  foe: Foe;
  view: FoeView;
  /** At the feet, turned to the heading, scaled to the body: the rings hang from it. */
  anchor: Group;
  ring: Mesh;
  ringMat: MeshBasicNodeMaterial;
  /** What the kind tells ahead: the roar, the rise. */
  telegraph: { at: number; duration: number } | null;
  /** When its last charge began (s). */
  chargedAt: number;
  drawn: FoeDrawn & { spot: Vec3d; forward: Vec3d; feet: Vec3d };
}

const fwd = new Vector3();
const up = new Vector3();
const right = new Vector3();
const basis = new Matrix4();
const ax = new Vec3d();
const bx = new Vec3d();

export class FoeHost implements SceneExtra {
  readonly rules: Foes;
  readonly group = new Group();
  readonly entries = new Map<string, Entry>();
  /** The rules' and the figures' main-thread time a frame (ms), smoothed. */
  ms = 0;
  viewMs = 0;
  /** The characters' assets, once they are there. */
  assets: CharacterAssets | null = null;
  private surface: CharacterSurface | null = null;
  private loading: Promise<void> | null = null;
  private readonly stage: FoeStage;
  private readonly eye = new Vec3d();
  private placed = false;
  private clock = 0;

  constructor(
    readonly ground: FoesGround,
    readonly combat: Combat,
    protected readonly opts: FoeHostOptions,
  ) {
    this.rules = new Foes({
      combat,
      ground,
      radius: ground.radius,
      seed: opts.seed,
      attempt: opts.attempt,
      obstacles: opts.obstacles ?? null,
    });
    this.stage = {
      group: this.group,
      combat,
      radius: ground.radius,
      floorAt: opts.floorAt,
      seed: opts.seed,
      names: phonemeNameSource(opts.seed, 'foes'),
      trace: opts.trace,
    };
  }

  /** After sunset: the foes see farther, and the draugar walk. */
  get night(): boolean {
    return this.rules.night;
  }

  set night(on: boolean) {
    this.rules.night = on;
  }

  /** The level of the groups spawned from now on (D-1238): this place's. */
  level: number = PLAIN.level;
  /** How ready the groups' members are (D-1441), those that come and those that are here. */
  private readiness: Ready = 'full';

  get ready(): Ready {
    return this.readiness;
  }

  set ready(how: Ready) {
    this.readiness = how;
    for (const { foe } of this.entries.values())
      if (foe.of && !foe.fighter.dead) this.rules.outfit(foe, undefined, this.outfit);
  }

  private get outfit() {
    return { geared: this.readiness !== 'none', strengthened: this.readiness === 'full' };
  }

  /** A group of `kind` resting about `home` (a unit direction), beside any others. */
  spawn(kind: KindId, home: Readonly<Vec3d>, opts: SpawnOptions = {}): FoeGroup {
    const group = this.rules.spawn(kind, home, { level: this.level, ...opts });
    this.sync();
    return group;
  }

  /** Takes one group away. */
  dismiss(group: FoeGroup): void {
    this.rules.dismissGroup(group);
    this.sync();
  }

  /** The group a fighter leads (WP-2.220). */
  companyOf(leader: string): Company {
    return this.rules.companyOf(leader);
  }

  /**
   * Calls one of a class to `leader`'s group; where that is full, in place of who came first. Null
   * sends all of them away.
   */
  befriend(leader: string, of: ClassId | null, level = this.level): void {
    const { members } = this.companyOf(leader);
    if (of === null) this.rules.dismissFriends(leader);
    else {
      if (members.length >= GROUP.most - 1) this.rules.dismissFriend(members[0]);
      const { feet, up, forward } = this.combat.get(leader);
      // Two steps to the right of where it looks, the next one to the left.
      const side = members.some((m) => this.sideOf(leader, m) > 0) ? -2 : 2;
      const at = feet.clone().addScaled(new Vec3d().copy(forward).cross(up), side).normalize();
      const trains = firstLine(of);
      this.rules.spawn(of, at, { count: 1, level, friendOf: leader, trains, ...this.outfit });
    }
    this.sync();
  }

  /** How far to the right of a leader a member stands (m). */
  private sideOf(leader: string, m: Foe): number {
    const { feet, up, forward } = this.combat.get(leader);
    const right = new Vec3d().copy(forward).cross(up);
    return m.fighter.feet.clone().sub(feet).dot(right);
  }

  clear(): void {
    this.rules.clear();
    this.sync();
  }

  /** Every group back at its home, resting, the fallen ones too (the page's reset). */
  reset(): void {
    this.rules.reset();
    this.sync();
  }

  /** Where the target's ring hangs from a foe, if it is drawn: at its feet, scaled to its body. */
  rootOf(id: string): Group | undefined {
    return this.entries.get(id)?.anchor;
  }

  /** Where a foe's feet are drawn, planet-centered (m). */
  readonly feetOf = (id: string): Readonly<Vec3d> | undefined => this.entries.get(id)?.drawn.feet;

  /** Whether a foe is there and not to be seen: a draug that lies in its ground. */
  hides(id: string): boolean {
    return this.entries.get(id)?.foe.state === 'dormant';
  }

  /** What the fight's interface says of a foe beside its health: the mood of one that rages. */
  moodOf(id: string): string | null {
    const e = this.entries.get(id);
    if (!e?.foe.alive) return null;
    const { mood, kind, shape } = e.foe;
    if (mood === 'rage' && this.clock - e.chargedAt < CHARGES.most) return CHARGES.word;
    // A huskarl has no mood in its shape.
    if (mood === 'calm' && shape) return SHAPE_WORDS[shape.id] ?? null;
    return (mood === 'rouse' && CALLS[kind.id]) || MOOD_WORDS[mood];
  }

  /** Triangles of the foes' figures. */
  get triangles(): number {
    let t = 0;
    for (const e of this.entries.values()) t += e.view.triangles;
    return t;
  }

  /** How many foes there are and what they do, for the readout: `5: 3 rest, 2 chase`. */
  get summary(): string | undefined {
    const counts = new Map<string, number>();
    let n = 0;
    for (const f of this.rules.all) {
      if (f.removed) continue;
      n++;
      const what = f.mood === 'calm' || !f.alive ? f.state : f.mood;
      counts.set(what, (counts.get(what) ?? 0) + 1);
    }
    if (n === 0) return undefined;
    return `${n}: ${[...counts].map(([s, k]) => `${k} ${s}`).join(', ')}`;
  }

  /** One frame of `dt` seconds: the rules, then the figures. */
  frame(dt: number, events: readonly CombatEvent[]): void {
    this.clock += dt;
    const t0 = performance.now();
    this.rules.observe(events);
    this.rules.step(dt);
    const told = this.rules.drain();
    const t1 = performance.now();
    this.ms += (t1 - t0 - this.ms) * 0.1;
    this.sync();
    for (const e of told) {
      const en = this.entries.get(e.id);
      if (!en) continue;
      if (e.type === 'telegraph') en.telegraph = { at: this.clock, duration: e.duration };
      // A roar or a rise that is over or was broken off takes its ring with it.
      if ((e.type === 'mood' && e.from === 'rouse') || (e.type === 'state' && e.from === 'rise'))
        en.telegraph = null;
      if (e.type === 'state' && (e.state === 'return' || e.state === 'dead')) en.telegraph = null;
      en.view.tell(e);
    }
    const now = this.combat.time;
    for (const ev of events) {
      if (ev.type === 'charge') {
        const en = this.entries.get(ev.id);
        if (en) en.chargedAt = this.clock;
      }
      for (const en of this.entries.values()) en.view.take(ev, now);
    }
    const a = this.rules.alpha;
    const r = this.ground.radius;
    for (const e of this.entries.values()) {
      const { foe, drawn } = e;
      const c = foe.controller;
      // Between the foe's last two steps, as the wolves are drawn.
      drawn.spot
        .copy(foe.prevSpot)
        .scale(1 - a)
        .addScaled(c.spot, a)
        .normalize();
      drawn.height = foe.prevHeight + (c.height - foe.prevHeight) * a;
      let dh = c.heading - foe.prevHeading;
      dh -= 2 * Math.PI * Math.round(dh / (2 * Math.PI));
      drawn.heading = foe.prevHeading + dh * a;
      drawn.feet.copy(drawn.spot).scale(r + drawn.height);
      const { east, north } = localFrame(drawn.spot);
      drawn.forward
        .set(0, 0, 0)
        .addScaled(north, Math.cos(drawn.heading))
        .addScaled(east, Math.sin(drawn.heading));
      // Before the first frame is drawn nobody knows where the eye is: near, then.
      drawn.distance = this.placed ? drawn.feet.distanceTo(this.eye) : 0;
      e.view.update(foe, drawn, dt);
      // They widen and narrow with a change of shape.
      const { scale } = e.anchor;
      scale.setScalar(scale.x + (ringScale(foe) - scale.x) * Math.min(1, dt * 8));
      if (e.telegraph && this.clock - e.telegraph.at > e.telegraph.duration + 0.3)
        e.telegraph = null;
      const beat = 0.5 - 0.5 * Math.cos(this.clock * 1.6 * 2 * Math.PI);
      const rage = foe.alive && foe.mood === 'rage' ? 0.2 + 0.2 * beat : 0;
      e.ringMat.opacity = Math.max(this.filled(e.telegraph), rage);
      e.ring.visible = e.ringMat.opacity > 0;
    }
    this.viewMs += (performance.now() - t1 - this.viewMs) * 0.1;
  }

  /** How strong the ring of something coming is: it fills as the moment nears. */
  private filled(w: { at: number; duration: number } | null): number {
    if (!w) return 0;
    const k = Math.min(1, Math.max(0, (this.clock - w.at) / Math.max(0.05, w.duration)));
    return 0.85 * (0.35 + 0.65 * k);
  }

  /** Places every figure and its rings at the foe's drawn pose, relative to the eye (Rule 4). */
  place(eye: Readonly<Vec3d>): void {
    this.eye.copy(eye);
    this.placed = true;
    for (const e of this.entries.values()) {
      const { drawn } = e;
      e.view.place(eye);
      placeCameraRelative(e.anchor, drawn.feet, eye);
      fwd.set(drawn.forward.x, drawn.forward.y, drawn.forward.z);
      up.set(drawn.spot.x, drawn.spot.y, drawn.spot.z);
      right.copy(fwd).cross(up);
      e.anchor.quaternion.setFromRotationMatrix(basis.makeBasis(fwd, up, right));
    }
  }

  /** The foes as drawn on the screen, for a click or a tap: from the feet to over the head. */
  shapes(project: Projector): PickShape[] {
    const out: PickShape[] = [];
    for (const e of this.entries.values()) {
      const { foe } = e;
      if (foe.removed || e.view.done) continue;
      const f = foe.fighter;
      const { radius, height } = foe.capsule;
      // A fallen foe lies low; a dormant draug too.
      const low = !foe.alive || foe.state === 'dormant';
      const top = low ? Math.max(0.4, radius) : height + 0.1;
      const pa = project(ax.copy(f.feet).addScaled(f.up, Math.min(0.2, top / 2)));
      const pb = project(bx.copy(f.feet).addScaled(f.up, top));
      if (!pa || !pb) continue;
      const span = Math.hypot(pb.x - pa.x, pb.y - pa.y);
      const perMeter = span / (top - Math.min(0.2, top / 2));
      out.push({
        id: foe.id,
        a: pa,
        b: pb,
        width: perMeter * (low ? height / 2 : radius + 0.25),
      });
    }
    return out;
  }

  /** Makes figures for new foes and drops those that have left or are gone. */
  protected sync(): void {
    const live = new Set<string>();
    for (const f of this.rules.all) {
      if (f.removed) continue;
      live.add(f.id);
      // A fallen foe keeps the figure it has until it is gone; it never gets a new one.
      if (!this.entries.has(f.id) && f.alive) this.make(f);
    }
    for (const [id, e] of [...this.entries]) if (!live.has(id) || e.view.done) this.drop(id);
  }

  /**
   * Fetches the characters' assets, once; the figures waiting for them are made when they come.
   * Asked for by a new foe's figure, never by the frame, so a failed load is not tried again
   * until new foes come.
   */
  private load(): void {
    const { assets, surface } = this.opts;
    if (this.assets || this.loading || !assets || !surface) return;
    this.loading = assets().then(
      (a) => {
        this.assets = a;
        this.surface = surface(a);
        for (const e of this.entries.values())
          if (e.view instanceof FoeFigure) e.view.dress(a, this.surface);
      },
      (err: unknown) => {
        // The boxes stay; the next group asks again, and dresses these too.
        this.loading = null;
        console.warn('The foes’ figures could not be loaded; plain boxes stand in.', err);
      },
    );
  }

  private make(f: Foe): void {
    let view: FoeView;
    if (f.kind.body === 'bjara') {
      const hare = new BjaraView(this.group, f.id);
      this.opts.relight?.(hare.root);
      view = hare;
    } else {
      const figure = new FoeFigure(this.stage, f);
      if (this.assets && this.surface) figure.dress(this.assets, this.surface);
      else this.load();
      view = figure;
    }
    const anchor = new Group();
    anchor.scale.setScalar(ringScale(f));
    const ringMat = new MeshBasicNodeMaterial({
      color: new Color(MOOD_RING),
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
    this.group.add(anchor);
    const c = f.controller;
    const drawn = {
      spot: c.spot.clone(),
      forward: new Vec3d(0, 0, 1),
      feet: c.spot.clone().scale(this.ground.radius + c.height),
      heading: c.heading,
      height: c.height,
      radius: this.ground.radius,
      distance: 0,
    };
    this.entries.set(f.id, {
      foe: f,
      view,
      anchor,
      ring,
      ringMat,
      telegraph: null,
      chargedAt: -Infinity,
      drawn,
    });
  }

  private drop(id: string): void {
    const e = this.entries.get(id);
    if (!e) return;
    // The target's ring, if it hangs here, is the fight's own: it is taken off, not disposed.
    for (const child of [...e.anchor.children]) if (child !== e.ring) e.anchor.remove(child);
    e.ring.geometry.dispose();
    e.ringMat.dispose();
    e.anchor.removeFromParent();
    e.view.dispose();
    this.entries.delete(id);
  }
}
