/**
 * A character on the screen (P-051): one skinned mesh from an appearance and what it wears and
 * holds, posed by an animator of its own. One draw, and one more in the shadow pass.
 *
 * A change of looks or gear is worked out here, what it needs is fetched, built in the worker
 * (`assets.build`) and swapped in between two frames; until then the old mesh stays. A change of
 * colors or of the height needs no mesh, and a weapon drawn or sheathed only takes another matrix.
 *
 * A piece whose file does not come is left out, and put on when it comes after all. What the
 * weapon plays is fetched once the figure stands, and stood in for until then (`roles.ts`).
 *
 * In the world the engine's entity layer places it (`addTo`, `place`); in a plain scene its
 * `object` is added like any other.
 */
import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  PlaneGeometry,
  SkinnedMesh,
} from 'three/webgpu';
import type { EventDispatcher } from 'three/webgpu';
import type { Vec3d } from '@nickelm/wanderglobe/core';
import { EntitySkeleton } from '@nickelm/wanderglobe/render';
import type { Entity, EntityLayer } from '@nickelm/wanderglobe/render';
import { boneMatrix, CharacterAnimator, createDrive, fightRoles } from '../../game/animation';
import type { ActorDrive, ClipRole, ClipSet, DriveEvent } from '../../game/animation';
import type { Appearance } from '../../game/character/appearance';
import type { SocketFrame } from '../../game/character/manifest';
import type { BodyFrame } from '../../game/character/peoples';
import {
  bodyById,
  clipsInShape,
  gearInShape,
  inShape,
  shapeById,
} from '../../game/character/shapes';
import type { FigureShape } from '../../game/character/shapes';
import { emptyEquipment, itemType } from '../../game/items';
import type { Equipment } from '../../game/items';
import { clearOfBody, limbsOf, pointsOf } from './abody';
import type { Limbs } from './abody';
import { endsOf, layOnGround } from './aground';
import { BASE_ROLES } from './assets';
import type { CharacterAssets, CharacterFrame } from './assets';
import { BowPull } from './bow';
import { CloakSwing } from './cloak';
import { bodyFor, bodyProportions, carriageOf, heldSize } from './carriage';
import { SURFACE_TUNING } from './material';
import type { CharacterSurface, DrawnCharacter } from './material';
import {
  ARROW_ENTRY,
  AT_REST_RANK,
  HELD_ENTRIES,
  HELD_SLOTS,
  LEVELS,
  socketMatrix,
  STRING_ENTRY,
  SWING_ENTRY,
} from './plan';
import type { BuiltCharacter, BuiltLevel, CharacterPlan, HeldSlot } from './plan';
import type { HeldSets } from './textures';

export interface FigureOptions {
  appearance: Appearance;
  equipment?: Equipment;
  /** Shifts which frames a far figure's pose is worked out on; its index in the crowd will do. */
  stagger?: number;
  /** Whose own clips it plays (`CharacterManifest.peopleClips`), where not its people's: a foe's. */
  moves?: string;
  /** The shape it is in (`shapes.ts`), and the coat it has there; null for its own. */
  shape?: FigureShape | null;
  /** The leather that a people's own hide, the troll's kilt, is dyed; null for its own color. */
  kilt?: string | null;
}

export type FigureEvent =
  /** A foot came down: where, in the figure's own frame (m), and how fast the body moves (m/s). */
  | { type: 'footstep'; side: 'L' | 'R'; x: number; z: number; speed: number }
  /** The clip's blow lands, by the weapon in this hand. One struck with both tells of each. */
  | { type: 'impact'; hand: 'right' | 'left' }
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

/**
 * Goes along with what a figure holds, at every pose and between two frames (`fx/`): an arm that
 * strikes turns by half a round in a tenth of a second, which two frames a fifteenth apart do not
 * tell. It is called before the pose is drawn.
 */
export interface HeldWatcher {
  /** How many poses it wants of a frame of `dt` s: 1 but where an arm is fast. */
  poses(dt: number): number;
  /** The figure is posed as it is `left` s before the frame's end. */
  posed(figure: CharacterFigure, left: number): void;
}

/** What a hanging item is moved by: its place in the hand and its place of rest. */
interface Hold {
  entry: number;
  /** In the off hand, which draws at its own moment. */
  other: boolean;
  /** Whether it is kept out of the legs while it is in the hand: not a shield, which is strapped on. */
  clear: boolean;
  /** How it is turned for that (rad, along the turn's axis, the model's space). */
  turned: Float32Array;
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

/** What is to be drawn: the character as it is, or the shape it is in and what that holds. */
interface Wish {
  look: Appearance;
  gear: Equipment;
  /** Whose hands the gear is in: the character itself, in a shape or not. */
  bearer: Appearance;
}

function wishOf(look: Appearance, gear: Equipment, shape: FigureShape | null): Wish {
  const s = shape && shapeById(shape.id);
  if (!s) return { look, gear, bearer: look };
  return { look: inShape(s, shape.fur, look), gear: gearInShape(s, gear), bearer: look };
}

/**
 * Fetches what a character would be drawn from, where nothing waits for it yet: the creator's,
 * for a choice that is only pointed at, or the shape of one who may change in the next fight.
 */
export function fetchAhead(
  assets: CharacterAssets,
  own: Appearance,
  worn: Equipment,
  shape: FigureShape | null = null,
): void {
  const { files, wardrobe } = assets;
  const { look, gear } = wishOf(own, worn, shape);
  const { mesh, needs } = wardrobe.plan(look, bodyById(look.people)!, gear, files.lacks);
  const beast = shapeById(look.people);
  const whose = beast ? clipsInShape(beast, gear.items.mainHand?.weaponClass) : look.people;
  for (const key of [...needs, ...assets.clipKeys(mesh.frame, BASE_ROLES, whose)])
    if (!files.has(key)) void files.want(key, true);
}

/** The quad of a ghost's light, everybody's. */
const HAZE = new PlaneGeometry(2, 2);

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
  /** Who goes along with what it holds. */
  watcher: HeldWatcher | null = null;

  private body: CharacterAnimator;
  private frame: BodyFrame;
  private look: Appearance;
  private gear: Equipment;
  private shape: FigureShape | null;
  private readonly mesh: SkinnedMesh;
  private readonly skeleton: EntitySkeleton;
  private readonly drawn: DrawnCharacter;
  /** A ghost's light round it. */
  private haze: Mesh | null = null;
  private holds: Hold[] = [];
  /** The outermost points of what each of `HELD_SLOTS` holds. */
  private ends: readonly Float32Array[] = HELD_SLOTS.map(() => new Float32Array(0));
  /** Points on each (`abody.ts`), and the limbs they stay out of. */
  private points: readonly Float32Array[] = HELD_SLOTS.map(() => new Float32Array(0));
  private limbs: Limbs | null = null;
  /** The mesh the limbs were read from. */
  private limbed: BuiltCharacter | null = null;
  private readonly bow = new BowPull();
  /** The palette entry of a bow: it is in the main hand's slot. */
  private get strung(): number {
    return this.body.rig.count + HELD_SLOTS.indexOf('mainHand');
  }
  private readonly cloak = new CloakSwing();
  private cloaked = false;
  /** Since the last pose, and since the last one that is drawn (s). */
  private waited = 0;
  private undrawn = 0;
  /** The frame's events, until the pose they are taken at. */
  private readonly told: DriveEvent[] = [];
  private handRank = 0;
  private shown: Shown | null = null;
  /** What is asked for and not yet drawn; the running work takes the newest. */
  private wanted: Wish | null = null;
  /** Tells the running work that something newer is wanted. */
  private hurry: () => void = () => {};
  /** The texture sets of what is shown. */
  private held: HeldSets | null = null;
  /** What ends the waits for the pieces and for the clips that did not come. */
  private pieces: (() => void)[] = [];
  private moves: (() => void)[] = [];
  private busy = false;
  private working: Promise<void> = Promise.resolve();
  /** What it holds changed since the last pose. */
  private rehang = false;
  private stowed = true;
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
    this.shape = options.shape ?? null;
    const { look } = this.wish();
    this.frame = look.body.frame;
    this.body = this.animate(look);
    this.drawn = { row: surface.dyes.take(), dissolve: 0, held: null, flash: 0, hold: 0 };
    this.skeleton = new EntitySkeleton(this.body.rig.count + HELD_ENTRIES);
    this.mesh = new SkinnedMesh(new BufferGeometry(), surface.material);
    this.mesh.name = 'character';
    this.mesh.userData.character = this.drawn;
    this.mesh.visible = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.skeleton.bindTo(this.mesh);
    this.object.add(this.mesh);
    this.measure(look);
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

  /** Whether it goes without something whose file did not come, and puts it on when it does. */
  get waits(): boolean {
    return this.pieces.length > 0;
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
    this.castShadows = !this.drawn.ghost && this.drawn.dissolve < 0.5;
    if (this.haze) this.haze.visible = this.drawn.dissolve < 0.5;
  }

  /** The same for its weapons alone, where they do not go with the body; null where they do. */
  get heldDissolve(): number | null {
    return this.drawn.held;
  }

  set heldDissolve(d: number | null) {
    this.drawn.held = d;
  }

  /** Whether it casts a shadow. A dissolve past its half switches it off: set it again after. */
  get castShadows(): boolean {
    return this.layer ? this.layer.entity.castShadows : this.mesh.castShadow;
  }

  set castShadows(on: boolean) {
    if (this.layer) this.layer.entity.castShadows = on;
    else this.mesh.castShadow = on;
  }

  /** Whether it is a ghost's: pale, seen through, and without a shadow. */
  set ghost(on: boolean) {
    this.drawn.ghost = on;
    this.castShadows = !on && this.dissolve < 0.5;
    this.haze?.removeFromParent();
    this.haze = null;
    if (!on || !this.surface.haze) return;
    const { height } = this.bounds;
    this.haze = new Mesh(HAZE, this.surface.haze);
    this.haze.name = 'ghostlight';
    this.haze.position.y = height / 2;
    this.haze.scale.setScalar((height * SURFACE_TUNING.ghostlight.wide) / 2);
    this.haze.visible = this.dissolve < 0.5;
    this.object.add(this.haze);
  }

  /** A flash of light on the whole figure when it is struck, 0 to 1. */
  get flash(): number {
    return this.drawn.flash;
  }

  set flash(f: number) {
    this.drawn.flash = f;
  }

  /**
   * Whether what it bears but does not hold is drawn, where it hangs. A long blade on the back of
   * one that lies goes through its hip and the ground.
   */
  get showsStowed(): boolean {
    return this.stowed;
  }

  set showsStowed(on: boolean) {
    if (on !== this.stowed) this.rehang = true;
    this.stowed = on;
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

  /** The shape it is in, or null; `appearance` and `equipment` stay the character's own. */
  get inShape(): FigureShape | null {
    return this.shape;
  }

  /**
   * Goes into a shape, or out of it with null: another mesh and another size, at one moment and
   * in one pose, once its files are there (`fetchAhead` before a fight). Of a body on the shape's
   * own frame and on everyone's clips the animator stays; another body gets a new one, as at any
   * change of frame (`animator`). Either way it goes on where it was: a step, a stance or a blow
   * under way is not lost.
   */
  setShape(shape: FigureShape | null): Promise<void> {
    this.shape = shape;
    return this.renew();
  }

  /** The files with the clips it would play in these roles, in the body it is to be drawn in. */
  clipKeys(roles: readonly ClipRole[]): string[] {
    const { look } = this.wish();
    return this.assets.clipKeys(look.body.frame, roles, this.movesOf(look));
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

    events.length = 0;
    const watcher = visible ? this.watcher : null;
    const poses = watcher ? Math.max(1, watcher.poses(dt)) : 1;
    const step = dt / poses;
    let moved = false;
    // What happened this frame is taken at its end, as in a frame of one pose.
    if (poses > 1) pour(drive.events, this.told);
    for (let i = 1; i <= poses; i++) {
      if (i === poses && poses > 1) pour(this.told, drive.events);
      const posed = body.update(drive, step);
      if (body.footfallL) this.step(0, drive);
      if (body.footfallR) this.step(1, drive);
      if (body.impact) events.push(body.strikes === 'left' ? IMPACT_LEFT : IMPACT);
      if (body.second) events.push(IMPACT_LEFT);
      if (body.released) events.push(RELEASE);
      this.waited += step;
      if (!posed && !this.rehang) continue;
      moved = true;
      this.hold(drive);
      watcher?.posed(this, dt - i * step);
    }
    this.bow.wait(dt);
    this.undrawn += dt;
    if (!moved) return;
    const { palette } = this.skeleton;
    if (this.bow.rest) {
      const { count } = body.rig;
      if (this.hidden)
        for (const entry of [STRING_ENTRY, ARROW_ENTRY]) this.hide(palette, count + entry);
      else this.bow.hang(body, palette, this.strung * 16, (count + STRING_ENTRY) * 16);
    }
    if (this.cloaked) {
      const { forward, right } = drive.velocity;
      const first = body.rig.count + SWING_ENTRY;
      this.cloak.update(body, this.undrawn, forward, right, palette, first);
    }
    this.undrawn = 0;
    this.skeleton.commit();
  }

  /** Whether nothing it bears is drawn. */
  private get hidden(): boolean {
    return !this.stowed && !this.body.weaponInHand;
  }

  /** Takes the pose over and hangs what is held on it, clear of the legs and the ground. */
  private hold(drive: Readonly<ActorDrive>): void {
    const { body, hidden } = this;
    this.rehang = false;
    const { palette } = this.skeleton;
    this.drawn.hold = body.weaponInHand ? this.handRank : AT_REST_RANK;
    palette.set(body.palette);
    for (let i = 0; i < this.holds.length; i++) {
      const h = this.holds[i];
      if (hidden) {
        this.hide(palette, h.entry);
        continue;
      }
      const inHand = h.other ? body.otherInHand : body.weaponInHand;
      this.hang(inHand ? h.drawn : h.sheathed, palette, h.entry * 16);
      const slot = h.entry - body.rig.count;
      if (inHand && h.clear && this.limbs)
        clearOfBody(
          palette,
          h.entry * 16,
          this.points[slot],
          this.limbs,
          this.freeHand(h),
          h.turned,
          this.waited,
        );
      else h.turned.fill(0);
      if (drive.onGround && !drive.swimming) layOnGround(palette, h.entry * 16, this.ends[slot]);
    }
    this.waited = 0;
  }

  /**
   * What is in a hand now: its outermost points in its own frame (x, y, z of each), whose +y goes
   * along the haft and +z the way its edge looks; null for nothing.
   */
  inHand(slot: HeldSlot): Float32Array | null {
    const entry = this.body.rig.count + HELD_SLOTS.indexOf(slot);
    const h = this.holds.find((o) => o.entry === entry);
    const there = h && (h.other ? this.body.otherInHand : this.body.weaponInHand);
    return there ? this.ends[HELD_SLOTS.indexOf(slot)] : null;
  }

  /** The way a haft in a hand points, in that hand's own frame. */
  haftIn(slot: HeldSlot): readonly [number, number, number] {
    const entry = this.body.rig.count + HELD_SLOTS.indexOf(slot);
    const m = this.holds.find((o) => o.entry === entry)?.drawn.matrix;
    if (!m) return [0, 1, 0];
    const long = Math.hypot(m[4], m[5], m[6]);
    return [m[4] / long, m[5] / long, m[6] / long];
  }

  /** Where a point of what a hand holds is, in the figure's frame (m), written to `out` at `o`. */
  heldPoint(slot: HeldSlot, p: readonly number[], out: Float64Array, o: number): void {
    const m = this.skeleton.palette;
    const at = (this.body.rig.count + HELD_SLOTS.indexOf(slot)) * 16;
    for (let k = 0; k < 3; k++)
      out[o + k] = m[at + k] * p[0] + m[at + 4 + k] * p[1] + m[at + 8 + k] * p[2] + m[at + 12 + k];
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
    this.held?.release();
    this.held = null;
    for (const end of [...this.pieces, ...this.moves]) end();
    this.hurry();
  }

  // --- What is drawn -------------------------------------------------------------------------

  /** The weapon the animator's stances and swings go by, on the figure's own drive. */
  private arm(): void {
    const { mainHand, offHand } = this.gear.items;
    this.drive.weaponClass = mainHand?.weaponClass ?? 'unarmed';
    this.drive.thrusts = mainHand?.type === 'spear';
    const other = offHand && itemType(offHand.type)?.offHandClass;
    this.drive.offHand =
      other === 'shield' || other === 'focus' ? other : offHand?.weaponClass ? 'dual' : 'none';
    this.drive.drawn = this.gear.drawn;
    this.learn();
  }

  /** Fetches the clips of what it holds, once it stands: the body and the clothes come first. */
  private learn(): void {
    if (!this.shown || this.gone) return;
    const { files } = this.assets;
    const { weaponClass, offHand } = this.drive;
    const keys = this.clipKeys(fightRoles(weaponClass, offHand));
    for (const end of this.moves.splice(0)) end();
    for (const key of keys)
      if (!files.has(key))
        void files.want(key).then((came) => {
          if (!came && !this.gone) this.moves.push(files.whenHere(key, () => {}));
        });
  }

  private wish(): Wish {
    return wishOf(this.look, this.gear, this.shape);
  }

  private planOf({ look, gear }: Wish): CharacterPlan {
    const { wardrobe, files } = this.assets;
    return wardrobe.plan(
      look,
      bodyById(look.people)!,
      gear,
      files.lacks,
      this.options.kilt ?? null,
    );
  }

  private renew(): Promise<void> {
    if (this.gone) return Promise.resolve();
    const wish = this.wish();
    if (!this.busy && this.shown) {
      const plan = this.planOf(wish);
      if (this.shown.key === plan.mesh.key) {
        this.wear(plan, wish);
        this.waitFor(plan.lacks);
        return Promise.resolve();
      }
    }
    this.wanted = wish;
    this.hurry();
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
        const wish = this.wanted;
        this.wanted = null;
        let plan: CharacterPlan | null;
        let held: HeldSets | null = null;
        let built: BuiltCharacter;
        try {
          plan = await this.fetch(wish);
          if (!plan) continue;
          held = this.surface.textures.hold(plan.sets);
          [built] = await Promise.all([
            this.shown?.key === plan.mesh.key ? this.shown.built : this.assets.build(plan.mesh),
            held.ready,
          ]);
        } catch (e) {
          held?.release();
          // What was asked for since may still be built.
          if (this.wanted) continue;
          throw e;
        }
        if (this.gone) return held.release();
        const t0 = performance.now();
        if (this.shown?.key !== built.key) this.stand(built);
        this.wear(plan, wish);
        this.held?.release();
        this.held = held;
        this.stats.swapMs = performance.now() - t0;
        this.waitFor(plan.lacks);
        this.learn();
      }
    } finally {
      this.busy = false;
    }
  }

  /**
   * Fetches what a wish is drawn from and says how: without the pieces that do not come, and
   * null where another wish came first. It rejects if the body itself or its first clips are not
   * to be had.
   */
  private async fetch(wish: Wish): Promise<CharacterPlan | null> {
    const { assets } = this;
    const { files } = assets;
    const newer = new Promise<void>((resolve) => (this.hurry = resolve));
    const asked = new Set<string>();
    for (;;) {
      const plan = this.planOf(wish);
      const base = assets.clipKeys(plan.mesh.frame, BASE_ROLES, this.movesOf(wish.look));
      const coming = [...plan.needs, ...base].filter((k) => !files.has(k));
      if (coming.length === 0) return plan;
      // It was asked for and did not come, and the plan made since cannot do without it.
      const lost = coming.filter((k) => asked.has(k));
      if (lost.length > 0) {
        this.waitFor(lost);
        throw new Error(`There is no body without ${lost.join(', ')}`);
      }
      for (const k of coming) asked.add(k);
      await Promise.race([Promise.all(coming.map((k) => files.want(k))), newer]);
      if (this.gone || this.wanted) return null;
    }
  }

  /** Puts on what is missing as soon as its file is there after all. */
  private waitFor(keys: readonly string[]): void {
    for (const end of this.pieces) end();
    const again = () => void this.renew().catch(() => {});
    this.pieces = keys.map((k) => this.assets.files.whenHere(k, again));
  }

  /** Takes a new mesh in the old one's place. */
  private stand(built: BuiltCharacter): void {
    const old = this.shown;
    this.shown = { key: built.key, built, geometries: built.levels.map(geometryOf) };
    this.stats.buildMs = built.ms;
    this.ends = HELD_SLOTS.map((_, k) => endsOf(built.levels[0], this.body.rig.count + k));
    this.points = HELD_SLOTS.map((_, k) => pointsOf(built.levels[0], this.body.rig.count + k));
    this.bow.rest = middleOf(built.levels[0], this.body.rig.count + STRING_ENTRY);
    this.show(Math.max(0, this.stats.level));
    this.mesh.visible = true;
    old?.geometries.forEach((g) => g.dispose());
  }

  /** What needs no mesh: the colors, the body's size, and what hangs where. */
  private wear(plan: CharacterPlan, { look, bearer }: Wish): void {
    this.surface.dyes.write(this.drawn.row, plan.dyes, this.surface.textures.layerOf);
    const frame = this.assets.frames[plan.mesh.frame];
    if (this.body.clips !== this.clipsFor(frame, look)) {
      const before = this.body;
      this.frame = plan.mesh.frame;
      this.body = this.animate(look);
      // Another body, in the middle of the same step and the same blow.
      this.body.takeOver(before);
    } else {
      const { rig, measures } = frame;
      const people = bodyById(look.people)!;
      this.body.setProportions(bodyProportions(rig, look, people, measures));
      this.body.carriage = carriageOf(rig, people);
      this.body.restless = shapeById(look.people) !== null;
    }
    this.measure(look);
    const { rig } = this.body;
    const { built } = this.shown!;
    if (this.limbed !== built) {
      this.limbs = limbsOf(built.levels[0], rig, plan.mesh.pieces);
      this.limbed = built;
    }
    const people = bodyById(look.people)!;
    const { held } = people;
    const own = held.hand !== 1;
    const { measures } = this.assets.frames[this.frame];
    let made = this.body.proportions;
    let scale = 1;
    if (look === bearer) scale = heldSize(rig, look, people, measures, made);
    else {
      // In a shape a thing stays as large as it was in its bearer's hands, or as large as the paws
      // can swing past the belly where that is less, and the sockets stay where they are on the
      // body the beast was modeled as, however large its bones are now.
      const its = this.assets.frames[bearer.body.frame];
      scale = Math.min(
        heldSize(its.rig, bearer, bodyById(bearer.people)!, its.measures),
        (held.size * look.height) / people.height.mean,
      );
      made = bodyFor(rig, people, measures);
    }
    const hang = (socket: SocketFrame): Hang => {
      const matrix = Float32Array.from(socketMatrix(socket));
      for (let i = 0; i < 12; i++) matrix[i] *= scale;
      const bone = rig.index(socket.bone);
      const reach = socket.bone.startsWith('hand') ? held.hand : held.trunk;
      const at = socket.position.map((v, k) =>
        own ? (v * reach) / (made.scale * made.stretch[bone * 6 + k]) : v,
      );
      return { bone, at, matrix };
    };
    this.handRank = plan.handRank;
    this.cloaked = plan.mesh.pieces.some((p) => p.swing !== undefined);
    this.cloak.settle(plan.robed);
    this.rehang = true;
    this.holds = plan.held.map((h) => ({
      entry: rig.count + HELD_SLOTS.indexOf(h.slot),
      other: h.slot === 'offHand',
      clear: itemType(h.item.type)?.offHandClass !== 'shield',
      turned: new Float32Array(3),
      drawn: hang(h.drawn),
      sheathed: hang(h.sheathed),
    }));
  }

  /** Whose clips it plays, of those with clips of their own. */
  private movesOf(look: Appearance): string {
    const shape = shapeById(look.people);
    if (shape) return clipsInShape(shape, this.gear.items.mainHand?.weaponClass);
    return this.options.moves ?? look.people;
  }

  /** The clips a body plays: its people's own, or its foe's, where there are some. */
  private clipsFor(f: CharacterFrame, look: Appearance): ClipSet {
    return f.own[this.movesOf(look)] ?? f.clips;
  }

  private animate(look: Appearance): CharacterAnimator {
    const frame = this.assets.frames[this.frame];
    const { rig, measures } = frame;
    const people = bodyById(look.people)!;
    const carriage = carriageOf(rig, people);
    return new CharacterAnimator(this.clipsFor(frame, look), {
      proportions: bodyProportions(rig, look, people, measures),
      stagger: this.options.stagger ?? 0,
      restless: shapeById(look.people) !== null,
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

  /**
   * Where the hand that does not hold `h` closes (m, the model's space): it may lie on the same
   * haft. Null where it holds a thing of its own.
   */
  private freeHand(h: Hold): Float32Array | null {
    if (this.holds.length > 1) return null;
    const { rig, model } = this.body;
    const r = rig.role;
    const right = h.drawn.bone !== r.handR;
    const a = right ? r.middle1R : r.middle1L;
    const b = right ? r.middle3R : r.middle3L;
    const hand = right ? r.handR : r.handL;
    const [i, j] = a < 0 || b < 0 ? [hand, hand] : [a, b];
    for (let k = 0; k < 3; k++) grip[k] = (model.t[i * 3 + k] + model.t[j * 3 + k]) / 2;
    return grip;
  }

  /** Draws nothing of an item: all of it in one point. */
  private hide(out: Float32Array, entry: number): void {
    out.fill(0, entry * 16, entry * 16 + 15);
    out[entry * 16 + 15] = 1;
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

/** Moves what is in one list to the end of the other. */
function pour(from: DriveEvent[], to: DriveEvent[]): void {
  for (let i = 0; i < from.length; i++) to.push(from[i]);
  from.length = 0;
}

const NOTHING: UpdateOptions = {};
const IMPACT: FigureEvent = { type: 'impact', hand: 'right' };
const IMPACT_LEFT: FigureEvent = { type: 'impact', hand: 'left' };
const RELEASE: FigureEvent = { type: 'release' };
const turn = new Float32Array(16);
const grip = new Float32Array(3);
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
