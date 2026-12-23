/**
 * A character on the screen (P-051): one skinned mesh from an appearance and what it wears and
 * holds, posed by an animator of its own. One draw, and one more in the shadow pass.
 *
 * A change of looks or gear is worked out here, built in the worker (`assets.build`) and swapped
 * in between two frames; until then the old mesh stays. A change of colors or of the height needs
 * no mesh, and a weapon drawn or sheathed only takes another matrix.
 *
 * In the world the engine's entity layer places it (`addTo`, `place`); in a plain scene its
 * `object` is added like any other.
 */
import { BufferAttribute, BufferGeometry, Group, SkinnedMesh } from 'three/webgpu';
import type { EventDispatcher } from 'three/webgpu';
import type { Vec3d } from '@nickelm/wanderglobe/core';
import { EntitySkeleton } from '@nickelm/wanderglobe/render';
import type { Entity, EntityLayer } from '@nickelm/wanderglobe/render';
import { boneMatrix, CharacterAnimator, createDrive } from '../../game/animation';
import type { ActorDrive } from '../../game/animation';
import type { Appearance } from '../../game/character/appearance';
import type { SocketFrame } from '../../game/character/manifest';
import { peopleById } from '../../game/character/peoples';
import type { BodyFrame } from '../../game/character/peoples';
import { emptyEquipment, itemType } from '../../game/items';
import type { Equipment } from '../../game/items';
import { endsOf, layOnGround } from './aground';
import type { CharacterAssets } from './assets';
import { BowPull } from './bow';
import { CloakSwing } from './cloak';
import { bodyProportions, carriageOf, sizeOf } from './carriage';
import type { CharacterSurface, DrawnCharacter } from './material';
import {
  AT_REST_RANK,
  HELD_ENTRIES,
  HELD_SLOTS,
  LEVELS,
  socketMatrix,
  STRING_ENTRY,
  SWING_ENTRY,
} from './plan';
import type { BuiltCharacter, BuiltLevel, CharacterPlan } from './plan';

export interface FigureOptions {
  appearance: Appearance;
  equipment?: Equipment;
  /** Shifts which frames a far figure's pose is worked out on; its index in the crowd will do. */
  stagger?: number;
}

export type FigureEvent =
  /** A foot came down: where, in the figure's own frame (m), and how fast the body moves (m/s). */
  | { type: 'footstep'; side: 'L' | 'R'; x: number; z: number; speed: number }
  /** The clip's blow lands. */
  | { type: 'impact' }
  /** A spell or an arrow leaves the hand. */
  | { type: 'release' };

export interface UpdateOptions {
  /** In place of the figure's own `drive`: a `ControllerDrive`'s or a `CombatDrive`'s. */
  drive?: ActorDrive;
  /**
   * From the camera (m); it picks the levels of detail. The entity layer's own by default, and
   * the finest in a plain scene.
   */
  distance?: number;
  /** Whether it is drawn; the entity layer knows by default. A figure unseen keeps its last pose. */
  visible?: boolean;
}

export interface FigureStats {
  /** The mesh's level of detail, −1 before there is one. */
  level: number;
  /** Of that level. */
  triangles: number;
  vertices: number;
  /** The worker's time for the last mesh (ms), and the page's for the swap. */
  buildMs: number;
  swapMs: number;
}

export const FIGURE_TUNING = {
  /** The next level's mesh from here on, in body heights from the camera. */
  levels: [6, 16],
  /** A level is kept until it is this share past its border, so that it does not flicker. */
  keep: 0.1,
  /** The pose: every frame with the feet on the ground up to the first distance (body heights). */
  full: 8,
  /** Beyond, a frame in so many up to each distance. */
  rates: [
    { to: 14, every: 2 },
    { to: 28, every: 3 },
    { to: Infinity, every: 6 },
  ],
} as const;

/** What a hanging item is moved by: its place in the hand and its place of rest. */
interface Hold {
  entry: number;
  drawn: Hang;
  sheathed: Hang;
}
interface Hang {
  bone: number;
  /** The socket's place on the bone as the body stretches it (m). */
  at: readonly number[];
  /** The socket's matrix with the item's size worked in. */
  matrix: Float32Array;
}

interface Shown {
  key: string;
  geometries: BufferGeometry[];
  built: BuiltCharacter;
}

export class CharacterFigure {
  /** +z forward, +y up, +x to its left, the origin between the feet, as glTF has it. */
  readonly object = new Group();
  /** What it does: fill it before each `update`, or give `update` another. */
  readonly drive: ActorDrive = createDrive();
  /** What happened in the last update; the array and what is in it are used again. */
  readonly events: FigureEvent[] = [];
  /** Resolves when the character is on screen for the first time; rejects if it cannot be built. */
  readonly ready: Promise<void>;
  /** Stature (m), and a sphere that holds every pose: its radius and its center over the feet. */
  readonly bounds = { height: 1.8, radius: 1.8, center: 0.9 };
  readonly stats: FigureStats = { level: -1, triangles: 0, vertices: 0, buildMs: 0, swapMs: 0 };

  private body: CharacterAnimator;
  private frame: BodyFrame;
  private look: Appearance;
  private gear: Equipment;
  private readonly mesh: SkinnedMesh;
  private readonly skeleton: EntitySkeleton;
  private readonly drawn: DrawnCharacter;
  private holds: Hold[] = [];
  /** The outermost points of what each of `HELD_SLOTS` holds. */
  private ends: readonly Float32Array[] = HELD_SLOTS.map(() => new Float32Array(0));
  private readonly bow = new BowPull();
  /** The palette entry of a bow: it is in the main hand's slot. */
  private get strung(): number {
    return this.body.rig.count + HELD_SLOTS.indexOf('mainHand');
  }
  private readonly cloak = new CloakSwing();
  private cloaked = false;
  /** Since the last pose (s). */
  private waited = 0;
  private handRank = 0;
  private shown: Shown | null = null;
  /** What is asked for and not yet drawn; the running work takes the newest. */
  private wanted: { plan: CharacterPlan; look: Appearance } | null = null;
  private busy = false;
  private working: Promise<void> = Promise.resolve();
  /** What it holds changed since the last pose. */
  private rehang = false;
  private gone = false;
  private layer: { of: EntityLayer; range: number | undefined; entity: Entity } | null = null;
  private stood: { feet: Vec3d; up: Vec3d; forward: Vec3d } | null = null;
  private readonly steps: Extract<FigureEvent, { type: 'footstep' }>[] = [
    { type: 'footstep', side: 'L', x: 0, z: 0, speed: 0 },
    { type: 'footstep', side: 'R', x: 0, z: 0, speed: 0 },
  ];

  constructor(
    private readonly assets: CharacterAssets,
    private readonly surface: CharacterSurface,
    private readonly options: FigureOptions,
  ) {
    this.look = options.appearance;
    this.gear = options.equipment ?? emptyEquipment();
    this.frame = this.look.body.frame;
    this.body = this.animate(this.look);
    this.drawn = { row: surface.dyes.take(), dissolve: 0, flash: 0, hold: 0 };
    this.skeleton = new EntitySkeleton(this.body.rig.count + HELD_ENTRIES);
    this.mesh = new SkinnedMesh(new BufferGeometry(), surface.material);
    this.mesh.name = 'character';
    this.mesh.userData.character = this.drawn;
    this.mesh.visible = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.skeleton.bindTo(this.mesh);
    this.object.add(this.mesh);
    this.measure(this.look);
    this.arm();
    this.ready = this.renew();
    // Whoever does not wait for it must not find an unhandled rejection.
    this.ready.catch(() => {});
  }

  /** Its animator; another one after a change of the body's frame. */
  get animator(): CharacterAnimator {
    return this.body;
  }

  get appearance(): Appearance {
    return this.look;
  }

  get equipment(): Equipment {
    return this.gear;
  }

  /** Its place in the engine's layer, once `addTo` put it there. */
  get entity(): Entity | null {
    return this.layer?.entity ?? null;
  }

  /** 0 there, 1 gone, by dithering. */
  get dissolve(): number {
    return this.drawn.dissolve;
  }

  set dissolve(d: number) {
    this.drawn.dissolve = Math.min(1, Math.max(0, d));
    this.castShadows = this.drawn.dissolve < 0.5;
  }

  /** Whether it casts a shadow. A dissolve past its half switches it off: set it again after. */
  get castShadows(): boolean {
    return this.layer ? this.layer.entity.castShadows : this.mesh.castShadow;
  }

  set castShadows(on: boolean) {
    if (this.layer) this.layer.entity.castShadows = on;
    else this.mesh.castShadow = on;
  }

  /** A flash of light on the whole figure when it is struck, 0 to 1. */
  get flash(): number {
    return this.drawn.flash;
  }

  set flash(f: number) {
    this.drawn.flash = f;
  }

  /**
   * Changes the looks or the gear. Both resolve when the change is on screen, at once where no
   * new mesh is needed, and the old look stays until then. Of changes in quick succession the
   * last one counts.
   */
  setAppearance(a: Appearance): Promise<void> {
    this.look = a;
    return this.renew();
  }

  setEquipment(e: Equipment): Promise<void> {
    this.gear = e;
    this.arm();
    return this.renew();
  }

  /** Puts the figure in the world. Not drawn until it is placed. */
  addTo(layer: EntityLayer, options: { range?: number } = {}): Entity {
    const { castShadows } = this;
    this.layer?.entity.remove();
    const { radius, center, height } = this.bounds;
    const entity = layer.add(this.object, {
      radius,
      height: center,
      lightHeight: 0.6 * height,
      forward: 'z',
      indoor: true,
      castShadows,
      ...(options.range === undefined ? {} : { range: options.range }),
    });
    this.layer = { of: layer, range: options.range, entity };
    if (this.stood) entity.place(this.stood.feet, this.stood.up, this.stood.forward);
    return entity;
  }

  /** In the world: the feet, planet-centered (m), the up and the way it faces (unit vectors). */
  place(feet: Readonly<Vec3d>, up: Readonly<Vec3d>, forward: Readonly<Vec3d>): void {
    if (this.stood) {
      this.stood.feet.copy(feet);
      this.stood.up.copy(up);
      this.stood.forward.copy(forward);
    } else this.stood = { feet: feet.clone(), up: up.clone(), forward: forward.clone() };
    this.layer?.entity.place(feet, up, forward);
  }

  /** One frame of `dt` s: the drive's events are taken, the pose and the held things follow. */
  update(dt: number, options: UpdateOptions = NOTHING): void {
    const { body, events } = this;
    const entity = this.layer?.entity;
    const drive = options.drive ?? this.drive;
    const visible = options.visible ?? (entity ? entity.visible : true);
    const away = options.distance ?? (entity ? entity.distance : 0);
    this.refine(Number.isFinite(away) ? away / this.bounds.height : 1e3, visible);

    const moved = body.update(drive, dt);
    events.length = 0;
    if (body.footfallL) this.step(0, drive);
    if (body.footfallR) this.step(1, drive);
    if (body.impact) events.push(IMPACT);
    if (body.released) events.push(RELEASE);
    this.bow.wait(dt);
    this.waited += dt;
    if (!moved && !this.rehang) return;
    this.rehang = false;
    const { palette } = this.skeleton;
    this.drawn.hold = body.weaponInHand ? this.handRank : AT_REST_RANK;
    palette.set(body.palette);
    for (let i = 0; i < this.holds.length; i++) {
      const h = this.holds[i];
      this.hang(body.weaponInHand ? h.drawn : h.sheathed, palette, h.entry * 16);
      if (drive.onGround && !drive.swimming)
        layOnGround(palette, h.entry * 16, this.ends[h.entry - body.rig.count]);
    }
    if (this.bow.rest) {
      const { count } = body.rig;
      this.bow.hang(body, palette, this.strung * 16, (count + STRING_ENTRY) * 16);
    }
    if (this.cloaked) {
      const { forward, right } = drive.velocity;
      const first = body.rig.count + SWING_ENTRY;
      this.cloak.update(body, this.waited, forward, right, palette, first);
    }
    this.waited = 0;
    this.skeleton.commit();
  }

  dispose(): void {
    if (this.gone) return;
    this.gone = true;
    this.wanted = null;
    this.layer?.entity.remove();
    this.layer = null;
    this.object.removeFromParent();
    // The renderer keeps what it made for a mesh until the mesh or its material goes, and the
    // material is everybody's.
    (this.mesh as EventDispatcher<{ dispose: object }>).dispatchEvent({ type: 'dispose' });
    this.shown?.geometries.forEach((g) => g.dispose());
    this.skeleton.dispose();
    this.surface.dyes.release(this.drawn.row);
  }

  // --- What is drawn -------------------------------------------------------------------------

  /** The weapon the animator's stances and swings go by, on the figure's own drive. */
  private arm(): void {
    const { mainHand, offHand } = this.gear.items;
    this.drive.weaponClass = mainHand?.weaponClass ?? 'unarmed';
    const other = offHand && itemType(offHand.type)?.offHandClass;
    // A second blade hangs beside the first: it has no pose of its own.
    this.drive.offHand = other === 'shield' || other === 'focus' ? other : 'none';
    this.drive.drawn = this.gear.drawn;
  }

  private renew(): Promise<void> {
    if (this.gone) return Promise.resolve();
    const { look } = this;
    const people = peopleById(look.people)!;
    const plan = this.assets.wardrobe.plan(look, people, this.gear);
    if (!this.busy && this.shown?.key === plan.mesh.key) {
      this.wear(plan, look);
      return Promise.resolve();
    }
    this.wanted = { plan, look };
    if (!this.busy) {
      this.busy = true;
      this.working = this.work();
    }
    return this.working;
  }

  /** Builds and shows what is wanted until nothing more is. */
  private async work(): Promise<void> {
    try {
      while (this.wanted) {
        const { plan, look } = this.wanted;
        this.wanted = null;
        const same = this.shown?.key === plan.mesh.key;
        let built = this.shown?.built;
        if (!same || !built)
          try {
            built = await this.assets.build(plan.mesh);
          } catch (e) {
            // What was asked for since may still be built.
            if (this.wanted) continue;
            throw e;
          }
        if (this.gone) return;
        const t0 = performance.now();
        if (!same) this.stand(built);
        this.wear(plan, look);
        this.stats.swapMs = performance.now() - t0;
      }
    } finally {
      this.busy = false;
    }
  }

  /** Takes a new mesh in the old one's place. */
  private stand(built: BuiltCharacter): void {
    const old = this.shown;
    this.shown = { key: built.key, built, geometries: built.levels.map(geometryOf) };
    this.stats.buildMs = built.ms;
    this.ends = HELD_SLOTS.map((_, k) => endsOf(built.levels[0], this.body.rig.count + k));
    this.bow.rest = middleOf(built.levels[0], this.body.rig.count + STRING_ENTRY);
    this.show(Math.max(0, this.stats.level));
    this.mesh.visible = true;
    old?.geometries.forEach((g) => g.dispose());
  }

  /** What needs no mesh: the colors, the body's size, and what hangs where. */
  private wear(plan: CharacterPlan, look: Appearance): void {
    this.surface.dyes.write(this.drawn.row, plan.dyes);
    if (plan.mesh.frame !== this.frame) {
      this.frame = plan.mesh.frame;
      this.body = this.animate(look);
    } else {
      const { rig, measures } = this.assets.frames[this.frame];
      const people = peopleById(look.people)!;
      this.body.setProportions(bodyProportions(rig, look, people, measures));
      this.body.carriage = carriageOf(rig, people);
    }
    this.measure(look);
    const { rig } = this.body;
    const size = sizeOf(look, this.assets.frames[this.frame].measures);
    const hand = this.body.proportions.scale * this.stretchOf(rig.role.handR);
    // A people with a body mesh of its own says how large its things are and where its sockets
    // lie (`People.held`); on the others both follow the body's shape. There a grip fits the hand,
    // but a small people's sword is no toy.
    const { held } = peopleById(look.people)!;
    const own = held.size !== 1;
    const scale = own ? held.size : Math.sqrt(size * hand);
    const hang = (socket: SocketFrame): Hang => {
      const matrix = Float32Array.from(socketMatrix(socket));
      for (let i = 0; i < 12; i++) matrix[i] *= scale;
      const bone = rig.index(socket.bone);
      const reach = socket.bone.startsWith('hand') ? held.hand : held.trunk;
      const { stretch } = this.body.proportions;
      const at = socket.position.map((v, k) =>
        own ? (v * reach) / (this.body.proportions.scale * stretch[bone * 6 + k]) : v,
      );
      return { bone, at, matrix };
    };
    this.handRank = plan.handRank;
    this.cloaked = plan.mesh.pieces.some((p) => p.swing !== undefined);
    this.cloak.settle(plan.robed);
    this.rehang = true;
    this.holds = plan.held.map((h) => ({
      entry: rig.count + HELD_SLOTS.indexOf(h.slot),
      drawn: hang(h.drawn),
      sheathed: hang(h.sheathed),
    }));
  }

  private stretchOf(bone: number): number {
    const { stretch } = this.body.proportions;
    return Math.cbrt(stretch[bone * 6] * stretch[bone * 6 + 1] * stretch[bone * 6 + 2]);
  }

  private animate(look: Appearance): CharacterAnimator {
    const { rig, clips, measures } = this.assets.frames[this.frame];
    const people = peopleById(look.people)!;
    const carriage = carriageOf(rig, people);
    return new CharacterAnimator(clips, {
      proportions: bodyProportions(rig, look, people, measures),
      stagger: this.options.stagger ?? 0,
      ...(carriage ? { carriage } : {}),
    });
  }

  private measure(look: Appearance): void {
    const { height } = look;
    if (this.bounds.height === height) return;
    // Arms up with a long blade in them, or laid out dead: a body's length and a half round.
    this.bounds.height = height;
    this.bounds.center = 0.6 * height;
    this.bounds.radius = 1.25 * height;
    if (this.layer) this.addTo(this.layer.of, optionsOf(this.layer.range));
  }

  /** Picks the mesh's level and how often the pose is worked out, by the distance in heights. */
  private refine(away: number, visible: boolean): void {
    const T = FIGURE_TUNING;
    const { stats, body } = this;
    if (this.shown) {
      let level = 0;
      for (let i = 0; i < LEVELS - 1; i++)
        if (away > T.levels[i] * (stats.level > i ? 1 - T.keep : 1)) level = i + 1;
      if (level !== stats.level) this.show(level);
    }
    if (!visible) {
      if (body.detail !== 2) body.setDetail(2);
      return;
    }
    const near = away <= T.full * (body.detail === 0 ? 1 + T.keep : 1);
    let every = 1;
    if (!near)
      for (let i = 0; i < T.rates.length; i++) {
        every = T.rates[i].every;
        if (away <= T.rates[i].to) break;
      }
    body.setDetail(near ? 0 : 1, every);
  }

  private show(level: number): void {
    const g = this.shown!.geometries[level];
    this.mesh.geometry = g;
    this.stats.level = level;
    this.stats.triangles = g.index!.count / 3;
    this.stats.vertices = g.attributes.position.count;
  }

  private step(side: 0 | 1, drive: ActorDrive): void {
    const { rig, model } = this.body;
    const bone = side === 0 ? rig.role.footL : rig.role.footR;
    const s = this.steps[side];
    s.x = model.t[bone * 3];
    s.z = model.t[bone * 3 + 2];
    const { forward, right } = drive.velocity;
    s.speed = Math.sqrt(forward * forward + right * right);
    this.events.push(s);
  }

  /** Hangs an item: at its socket on the body as it is shaped, but not stretched with the bone. */
  private hang(h: Hang, out: Float32Array, o: number): void {
    const { model, proportions, matrices } = this.body;
    boneMatrix(model, proportions, h.bone, turn, 0, false);
    // The bone's own size is in the item's already.
    const k = 1 / proportions.scale;
    const m = h.matrix;
    const b = h.bone * 16;
    const [px, py, pz] = h.at;
    for (let c = 0; c < 12; c += 4)
      for (let r = 0; r < 3; r++)
        out[o + c + r] = k * (turn[r] * m[c] + turn[4 + r] * m[c + 1] + turn[8 + r] * m[c + 2]);
    out[o + 3] = out[o + 7] = out[o + 11] = 0;
    for (let r = 0; r < 3; r++)
      out[o + 12 + r] =
        matrices[b + r] * px +
        matrices[b + 4 + r] * py +
        matrices[b + 8 + r] * pz +
        matrices[b + 12 + r];
    out[o + 15] = 1;
  }
}

/** The middle of the vertices bound to `entry`, null where there are none. */
function middleOf(l: BuiltLevel, entry: number): number[] | null {
  const sum = [0, 0, 0];
  let n = 0;
  for (let v = 0; v * 4 < l.joints.length; v++)
    if (l.joints[v * 4] === entry && l.weights[v * 4] === 255) {
      for (let k = 0; k < 3; k++) sum[k] += l.position[v * 3 + k];
      n++;
    }
  return n > 0 ? sum.map((s) => s / n) : null;
}

const NOTHING: UpdateOptions = {};
const IMPACT: FigureEvent = { type: 'impact' };
const RELEASE: FigureEvent = { type: 'release' };
const turn = new Float32Array(16);
const optionsOf = (range: number | undefined) => (range === undefined ? {} : { range });

function geometryOf(l: BuiltLevel): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(l.position, 3));
  g.setAttribute('normal', new BufferAttribute(l.normal, 4, true));
  g.setAttribute('uv', new BufferAttribute(l.uv, 2));
  g.setAttribute('skinIndex', new BufferAttribute(l.joints, 4));
  g.setAttribute('skinWeight', new BufferAttribute(l.weights, 4, true));
  g.setAttribute('piece', new BufferAttribute(l.piece, 4));
  g.setIndex(new BufferAttribute(l.index, 1));
  return g;
}
