/**
 * A foe on two legs as the page draws it (WP-2.161): a member of its people in its kind's gear
 * (`foeAppearance`, `foeOutfit`), drawn by the character system (`CharacterFigure`, P-051) on
 * the surface the page's characters share, and moved by the foe's rules: the bärsärk, the
 * ulvhedin, the galtbärsärk, the huskarl, the draug and the rövare of every people.
 *
 * - **Before the figure is there**, and if its files never come, a plain box of the body's size
 *   stands in: it takes the fall and fades as the figure would.
 * - **The body** follows the foe's controller as the player's figure follows the player's
 *   (`ControllerDrive`): the pose drawn between two steps, its feet on the ground that is drawn
 *   (`FootProbe`) while it is within `FIGURE_TUNING.full` body heights of the eye.
 * - **The fight** is the combat's events through `CombatDrive`: a wind-up swings the weapon, a
 *   blow taken flinches and flashes, the fall topples. A foe that has seen its target draws its
 *   weapon, and puts it away when it goes home; its head follows the target.
 * - **The bärsärk's roar**, which is the ulvhedin's howl and the galtbärsärk's too (the rules'
 *   `rouse`), lasts as long as they say, and a huskarl's bellow, in which it fights on, as long as no
 *   blow is due: the clip is made for it (`Rage_Roar`), at its fullest from 0.5 s; then both
 *   weapons are thrust to the sky, and are up at 1.1 s, as the dust thins on the beast, until the
 *   **rage** begins, whose first blow takes over from there. It is for the eye alone: no blow waits
 *   for it. While the clip is not there, it cheers and trembles.
 * - **Its shape** (`shapeTwin.ts`, P-056). In the roar it goes into its shape, a bear, a wolf, a
 *   boar or a stag with the same weapons, in a swirl of dust and fur, and out of it as it is spent, goes
 *   home or falls. The beast is made with the person, long before it is wanted, so its files are
 *   fetched where such a foe is placed and nowhere else. Where they do not come, or the shape has
 *   no record (`shapeById`), the person rages as it is and glows faintly.
 * - **Its charge** (D-1070), the galtbärsärk's: a second at 25 m/s, which no run keeps up with. The
 *   body lies forward over a long stride with its brow down (`ActorDrive.charging`), kicks up dust
 *   that stays along its way (`chargeDust.ts`), and has a short streak behind it (`fx/`).
 * - **The draug** has the stance and the gait of the dead (`clips/draug`). It lies in its ruin
 *   while it is dormant, gets up when it rises and lies down again at home; until it stands, the
 *   long blade on its back, which would go through its hip and the ground, is not drawn. When it
 *   falls it dissolves over `FOES.draug.dissolve` s as it goes down.
 * - **The others** fall, lie and fade within the time their rules leave them (`fallenFade`).
 *   No body stays.
 */
import {
  BoxGeometry,
  Color,
  Group,
  Matrix4,
  Mesh,
  MeshLambertNodeMaterial,
  Vector3,
} from 'three/webgpu';
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { WorldSeed } from '@nickelm/wanderglobe/core';
import { placeCameraRelative } from '@nickelm/wanderglobe/render';
import { actRoles, CombatDrive, ControllerDrive, createDrive } from '../../game/animation';
import type { ActorDrive, ClipRole } from '../../game/animation';
import { SHAPE_GIFTS } from '../../game/combat';
import type { Combat, CombatEvent } from '../../game/combat';
import { shapeById } from '../../game/character/shapes';
import { foeKilt, foeOutfit, FOES } from '../../game/foes';
import type { Foe, FoeEvent, FoeState } from '../../game/foes';
import { setDrawn } from '../../game/items';
import type { Equipment, NameSource } from '../../game/items';
import type { WeaponTypeId } from '../../game/rules';
import type { CharacterAssets } from '../character/assets';
import { CharacterFigure, FIGURE_TUNING } from '../character/figure';
import type { CharacterSurface } from '../character/material';
import { FootProbe } from '../character/playerGround';
import type { FloorAt } from '../character/playerGround';
import type { TraceActor } from '../fx/styleTraces';
import { ChargeDust } from './chargeDust';
import { SWIRL } from './shapeSwirl';
import { ShapeTwin } from './shapeTwin';
import { fallenFade } from './foeView';
import type { FoeDrawn, FoeView } from './foeView';

export const FOE_FIGURE = {
  /** How far one without a clip of the roar trembles to either side (m), and how often a second. */
  tremble: 0.015,
  trembleRate: 11,
  /** The rage's glow: its least and most (of a full flash), and its beats a second. */
  glow: { from: 0.02, to: 0.1, rate: 1.6 },
  /** A blow taken flashes this much, gone after so long (s). */
  flash: 0.7,
  flashFor: 0.18,
  /** The stand-in falls over this long (s). */
  topple: 0.6,
} as const;

/** What a foe's figure is made in: the page's scene, combat and ground. */
export interface FoeStage {
  /** Where the figures and their stand-ins hang: at the scene's origin, unturned. */
  readonly group: Group;
  readonly combat: Combat;
  /** The world's radius (m), and the floors the feet find. */
  readonly radius: number;
  readonly floorAt: FloorAt;
  /** The world's seed: the kinds' styles are drawn from it. */
  readonly seed: WorldSeed;
  readonly names: NameSource;
  /** A fighter's part in the traces of the styles (WP-2.166), where the page draws them. */
  readonly trace?: (id: string) => TraceActor;
}

/** The states in which a foe has its weapon out. */
const ARMED: ReadonlySet<FoeState> = new Set<FoeState>([
  'alert',
  'chase',
  'held',
  'flee',
  'cornered',
]);

/** Whose clips a kind plays, where not its people's (`FigureOptions.moves`). */
const movesOf = (foe: Foe): string | undefined => (foe.kind.id === 'draug' ? 'draug' : undefined);

/** What a kind plays beside its weapon's clips. */
function extraRoles(foe: Foe): readonly ClipRole[] {
  // Whoever goes into a shape rages into it: an ulvhedin's howl is the bärsärk's roar.
  if (foe.hamn) return ['frenzy.roar'];
  if (foe.kind.id === 'draug') return actRoles('lie');
  return [];
}

const STAND_IN = 0x6f6a62;

export class FoeFigure implements FoeView {
  /** Null until its files are there and its mesh is built. */
  figure: CharacterFigure | null = null;
  /** Why there is none, once making it failed. */
  problem: string | null = null;
  /** The beast it goes into; null for a foe that goes into none. */
  twin: ShapeTwin | null = null;
  /** What its charge raises; null for a foe whose shape has none. */
  dust: ChargeDust | null = null;
  readonly standIn = new Group();
  private readonly box: Mesh;
  private readonly boxMaterial: MeshLambertNodeMaterial;
  private readonly follow = new ControllerDrive();
  private readonly acts: CombatDrive;
  /** Takes what happens while there is no figure to act it. */
  private readonly waiting = createDrive();
  /** A friend's weapon as it is drawn, and its outfit with another in its place (WP-2.220). */
  private held: WeaponTypeId | null = null;
  private outfit: ((weapon: WeaponTypeId | null) => Equipment) | null = null;
  private readonly probe: FootProbe;
  private readonly trace: TraceActor | null;
  private coming: CharacterFigure | null = null;
  private readonly feet = new Vec3d();
  private readonly side = new Vector3();
  private readonly up = new Vector3();
  private readonly ahead = new Vector3();
  private readonly basis = new Matrix4();
  private readonly look = { x: 0, y: 0, z: 1 };
  private clock = 0;
  private armed = false;
  private lies: boolean;
  private roaring = false;
  private raging = false;
  private turned = false;
  /** Until the swirl of a change that is told ahead begins (s). */
  private stirIn = Infinity;
  private flash = 0;
  private diedAt: number | null = null;
  private gone = false;
  private disposed = false;

  constructor(
    private readonly stage: FoeStage,
    private readonly foe: Foe,
  ) {
    const { radius, height } = foe.person;
    this.boxMaterial = new MeshLambertNodeMaterial({
      color: new Color(STAND_IN),
      flatShading: true,
    });
    this.box = new Mesh(new BoxGeometry(radius * 1.6, height, radius * 1.1), this.boxMaterial);
    this.box.position.y = height / 2;
    this.box.castShadow = this.box.receiveShadow = true;
    this.standIn.add(this.box);
    stage.group.add(this.standIn);
    // The weapon goes by what the foe does (`bear`): a draug struck where it lies draws none yet.
    this.acts = new CombatDrive({ id: foe.id, toward: this.toward, drawsWeapon: false });
    this.probe = new FootProbe(stage.floorAt, stage.radius, height / 1.75);
    this.trace = stage.trace?.(foe.id) ?? null;
    this.lies = foe.state === 'dormant';
    this.armed = ARMED.has(foe.state);
    if (this.armed) Object.assign(this.waiting, { stance: 'combat', drawn: true });
  }

  /** What the combat's and the foes' events are written into. */
  get actor(): ActorDrive {
    return this.figure?.drive ?? this.waiting;
  }

  get done(): boolean {
    return this.gone;
  }

  get triangles(): number {
    if (this.gone) return 0;
    const { figure, twin } = this;
    if (!figure) return 12;
    const beast = twin?.beast ? twin.figure.stats.triangles : 0;
    return (!twin || twin.person ? figure.stats.triangles : 0) + beast;
  }

  /**
   * Makes the figure, once the page has the characters' assets: the foe's looks and its kind's
   * outfit on the shared surface. The stand-in goes when its mesh is there.
   */
  dress(assets: CharacterAssets, surface: CharacterSurface): void {
    const { foe, stage } = this;
    const { appearance, people } = foe;
    if (this.figure || this.coming || this.disposed || !appearance || !people) return;
    const outfit = (instead: WeaponTypeId | null = null) =>
      foeOutfit(
        foe.kind,
        people,
        foe.rolls.fork('outfit'),
        stage.seed,
        assets.catalog,
        stage.names,
        foe.hamn,
        instead,
      );
    this.held = foe.arms[0] ?? null;
    this.outfit = (weapon) => setDrawn(outfit(weapon), this.armed);
    const equipment = setDrawn(outfit(this.held), false);
    const stagger = foe.index + foe.group.id;
    const figure = (this.coming = new CharacterFigure(assets, surface, {
      appearance,
      equipment,
      stagger,
      moves: movesOf(foe),
      kilt: foeKilt(foe.kind, foe.hamn),
    }));
    // What the kind plays beside its weapon's clips: the draug is not shown before it can lie.
    const plays = extraRoles(foe);
    const extras = Promise.all(figure.clipKeys(plays).map((k) => assets.files.want(k)));
    void Promise.all([figure.ready, extras])
      .then(() => {
        this.coming = null;
        // Gone meanwhile, or fallen: the stand-in has taken the fall and fades.
        if (this.disposed || this.diedAt !== null) {
          figure.dispose();
          return;
        }
        stage.group.add(figure.object);
        const { stance, drawn } = this.waiting;
        figure.drive.stance = stance;
        // The weapon is in the hand at once where the fight began before the figure came.
        figure.drive.drawn ||= drawn;
        figure.drive.events.push(...this.waiting.events.splice(0));
        if (foe.kind.ghost) figure.ghost = true;
        this.figure = figure;
        this.follow.reset();
        this.probe.reset();
        if (this.lies) {
          // Dormant from the start: it lies there already, without the lying down.
          figure.drive.sitting = true;
          figure.drive.posture = 'lying';
          figure.showsStowed = false;
          for (let i = 0; i < 3; i++) figure.update(4, POSED);
        }
        this.standIn.visible = false;
        if (foe.hamn && SHAPE_GIFTS[foe.hamn.id]?.charges) {
          this.dust = new ChargeDust(appearance.height);
          stage.group.add(this.dust.object);
        }
        // After the person, who is seen first. A shape without a record is raged in as the person.
        if (foe.hamn && shapeById(foe.hamn.id))
          this.twin = new ShapeTwin(
            assets,
            surface,
            stage.group,
            foe.hamn,
            { appearance, equipment, stagger },
            plays,
            (beast) => beast.animator.takeOver(figure.animator),
          );
      })
      .catch((e: unknown) => {
        this.coming = null;
        figure.dispose();
        this.problem = e instanceof Error ? e.message : String(e);
        console.warn('A foe could not be drawn; its stand-in stays.', e);
      });
  }

  take(e: Readonly<CombatEvent>, now: number): void {
    const { id } = this.foe;
    if (e.type === 'hit' && e.target === id && e.amount > 0) this.flash = FOE_FIGURE.flash;
    if (e.type === 'death' && e.id === id) this.fall();
    if (e.type === 'revive' && e.id === id) this.diedAt = null;
    this.acts.take(e, this.actor, now);
  }

  tell(e: Readonly<FoeEvent>): void {
    const d = this.actor;
    switch (e.type) {
      case 'telegraph':
        if (e.what === 'rouse') {
          d.events.push({ type: 'frenzy', phase: 'roar' });
          this.roaring = true;
          this.stirIn =
            FOES[this.foe.kind.id === 'huskarl' ? 'huskarl' : 'rage'].turn - SWIRL.thick;
        }
        break;
      case 'mood':
        this.raging = e.mood === 'rage';
        if (e.from === 'rouse') {
          this.roaring = false;
          this.stirIn = Infinity;
          // Broken off: a huskarl is calm again too, but in its shape.
          if (!this.raging && !this.turned) this.twin?.calm();
        }
        break;
      case 'shape':
        this.turned = e.shape !== null;
        // Its hits have its shape's mark from here on, whether the beast can be drawn or not.
        if (this.trace) this.trace.hamn = e.shape?.id ?? null;
        break;
      case 'state':
        if (e.state === 'dead') this.fall();
        // Raised (WP-2.218).
        else if (e.from === 'dead') this.diedAt = null;
        break;
      case 'spawn':
      case 'shout':
      case 'gone':
        break;
    }
  }

  update(foe: Foe, drawn: Readonly<FoeDrawn>, dt: number): void {
    this.clock += dt;
    this.feet.copy(drawn.feet);
    this.up.set(drawn.spot.x, drawn.spot.y, drawn.spot.z);
    this.ahead.set(drawn.forward.x, drawn.forward.y, drawn.forward.z);
    // The model's frame: +x to its left, +y up, +z forward.
    this.side.crossVectors(this.up, this.ahead);
    this.basis.makeBasis(this.side, this.up, this.ahead);
    this.flash = Math.max(0, this.flash - (dt * FOE_FIGURE.flash) / FOE_FIGURE.flashFor);
    const t = this.diedAt === null ? -1 : this.clock - this.diedAt;
    const fade =
      t < 0
        ? 0
        : foe.kind.id === 'draug'
          ? Math.min(1, t / FOES.draug.dissolve)
          : fallenFade(t, foe.gone);
    if (fade >= 1) this.gone = true;

    const d = this.actor;
    this.bear(foe, d);
    const f = this.figure;
    if (!f) {
      // Nobody to act them: the stand-in only stands, falls and fades.
      d.events.length = 0;
      this.standIn.quaternion.setFromRotationMatrix(this.basis);
      const fell = t < 0 ? 0 : Math.min(1, t / FOE_FIGURE.topple);
      const { capsule, person } = foe;
      const wide = capsule.radius / person.radius;
      this.box.scale.set(wide, capsule.height / person.height, wide);
      this.box.rotation.z = (Math.PI / 2) * fell * fell;
      this.box.position.y = (capsule.height / 2) * (1 - fell) + capsule.radius * 0.55 * fell;
      this.box.position.x = (-capsule.height / 2) * fell;
      if (fade > 0 && !this.boxMaterial.transparent) {
        this.boxMaterial.transparent = true;
        this.boxMaterial.depthWrite = false;
        this.boxMaterial.needsUpdate = true;
      }
      this.boxMaterial.opacity = 1 - fade;
      this.box.castShadow = fade < 0.5;
      this.standIn.visible = !this.gone;
      return;
    }
    const weapon = foe.arms[0] ?? null;
    if (weapon !== this.held && this.outfit) {
      this.held = weapon;
      void f.setEquipment(this.outfit(weapon));
    }
    f.object.quaternion.setFromRotationMatrix(this.basis);
    // What it leaves in the air is the weapon's that is seen: the beast's, once that has it.
    this.trace?.attach(this.twin?.armed ? this.twin.figure : f);
    this.trace?.stand(this.feet, f.object.quaternion);
    this.follow.update(foe.controller, d, dt, drawn);
    // The feet find the ground that is drawn while the eye is near enough to see them.
    const near = drawn.distance < FIGURE_TUNING.full * f.bounds.height;
    if (near) this.probe.place(drawn.spot, drawn.heading, drawn.height, dt);
    d.probe = near ? this.probe.probe : null;
    d.lookAt = this.gaze(foe);
    d.charging = foe.fighter.charging !== null;
    const { glow } = FOE_FIGURE;
    const beat = 0.5 - 0.5 * Math.cos(this.clock * glow.rate * 2 * Math.PI);
    // The beast says it better, and light on its fur would only gray it.
    const glows =
      this.raging && !this.twin?.ready && t < 0 ? glow.from + (glow.to - glow.from) * beat : 0;
    f.flash = Math.max(this.flash, glows);
    // One struck down before it stood keeps it hidden.
    if (t < 0) f.showsStowed = foe.state !== 'dormant' && foe.state !== 'rise';
    const { twin } = this;
    if (twin) {
      twin.figure.showsStowed = f.showsStowed;
      this.stirIn -= dt;
      if (this.stirIn <= 0) {
        this.stirIn = Infinity;
        twin.stir();
      }
      const { distance } = drawn;
      twin.update(this.turned, f, { basis: this.basis, distance, fade, flash: f.flash }, dt);
    }
    this.dust?.update(d.charging, this.feet, this.basis, dt);
    const thin = Math.max(fade, twin?.thinned ?? 0);
    if (f.dissolve !== thin) f.dissolve = thin;
    const seen = !this.gone && (!twin || twin.person);
    f.object.visible = seen;
    f.update(dt, { distance: drawn.distance, visible: seen });
  }

  place(eye: Readonly<Vec3d>): void {
    const o = this.figure?.object ?? this.standIn;
    placeCameraRelative(o, this.feet, eye);
    this.twin?.place(this.feet, eye);
    this.dust?.place(eye);
    if (this.trembles) {
      const { tremble, trembleRate } = FOE_FIGURE;
      const k = tremble * Math.sin(this.clock * trembleRate * 2 * Math.PI);
      o.position.addScaledVector(this.side, k);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.trace?.release();
    this.figure?.dispose();
    this.figure = null;
    this.twin?.dispose();
    this.dust?.dispose();
    this.box.geometry.dispose();
    this.boxMaterial.dispose();
    this.standIn.removeFromParent();
  }

  /** Whether it roars without the clip of it, which shakes the body itself. */
  private get trembles(): boolean {
    if (!this.roaring) return false;
    const clips = this.figure?.animator.clips;
    return !clips || clips.get('frenzy.roar') === clips.get('emote.cheer');
  }

  /** The stance, the weapon and the posture, by what the foe is doing. */
  private bear(foe: Foe, d: ActorDrive): void {
    const s = foe.state;
    if (s === 'dead') return;
    const armed = ARMED.has(s);
    if (armed !== this.armed) {
      this.armed = armed;
      d.stance = armed ? 'combat' : 'relaxed';
      if (d.drawn !== armed) {
        d.drawn = armed;
        if (d.weaponClass !== 'unarmed') d.events.push({ type: armed ? 'draw' : 'sheathe' });
      }
    }
    this.lies = s === 'dormant';
    d.sitting = this.lies;
    if (this.lies) d.posture = 'lying';
  }

  private fall(): void {
    if (this.diedAt !== null) return;
    this.diedAt = this.clock;
    this.roaring = this.raging = false;
    this.stirIn = Infinity;
    this.twin?.calm();
  }

  /** Where the target's chest is, in the figure's own frame; null where it has none. */
  private gaze(foe: Foe): ActorDrive['lookAt'] {
    const id = foe.fighter.target ?? foe.group.target;
    const t = id !== null && foe.fighting ? this.stage.combat.fighters.get(id) : undefined;
    if (!t || t.dead) return null;
    const { feet, side, up, ahead, look } = this;
    const chest = 0.75 * t.spec.height;
    const head = 0.93 * foe.capsule.height;
    const x = t.feet.x + t.up.x * chest - feet.x - up.x * head;
    const y = t.feet.y + t.up.y * chest - feet.y - up.y * head;
    const z = t.feet.z + t.up.z * chest - feet.z - up.z * head;
    look.x = x * side.x + y * side.y + z * side.z;
    look.y = x * up.x + y * up.y + z * up.z;
    look.z = x * ahead.x + y * ahead.y + z * ahead.z;
    return look;
  }

  /** Where another fighter stands, in the figure's own frame (a blow's side). */
  private readonly toward = (id: string, out: { x: number; z: number }): boolean => {
    const o = this.stage.combat.fighters.get(id);
    if (!o) return false;
    const { feet, side, ahead } = this;
    const x = o.feet.x - feet.x;
    const y = o.feet.y - feet.y;
    const z = o.feet.z - feet.z;
    out.x = x * side.x + y * side.y + z * side.z;
    out.z = x * ahead.x + y * ahead.y + z * ahead.z;
    return true;
  };
}

/** Posed in full, before anybody looks. */
const POSED = { distance: 0, visible: true };
