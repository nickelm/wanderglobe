/**
 * The other body of a foe that goes into a shape (WP-2.165, P-056): the beast as a figure of its
 * own beside the person's, built when the foe is placed, so that the change costs no frame.
 *
 * - **Beside it.** Both figures are told the same and act the same from the beginning; the one
 *   that is not seen is not posed, which costs next to nothing. So the beast goes on with the roar,
 *   the step or the blow the person was in the middle of, whatever body and clips that has.
 * - **The change.** The beast is as tall as the person (D-1029), so either has parts that stand out
 *   of the other. Coming, it thickens over the person in the first half of the change and the person
 *   thins inside it in the second; going, the other way round. One of the two is always whole, so
 *   no body is ever seen through. The swirl (`shapeSwirl.ts`) covers it.
 * - **The weapons** are thrust up out of the dust as the change goes on (`Rage_Roar`), and both
 *   bodies hold the same ones in nearly the same place: they are the one's until the middle of the
 *   change, when both bodies are whole, and the other's from there, never both and never thinned.
 * - **Drawn beforehand.** A mesh costs its first frame the most. The beast's is drawn for a frame
 *   with nothing of it to be seen, its shadow included, as soon as it is there and whenever its
 *   level of detail is another, and the swirl with it.
 */
import { Vector3 } from 'three/webgpu';
import type { Group, Matrix4 } from 'three/webgpu';
import type { Vec3d } from '@nickelm/wanderglobe/core';
import { placeCameraRelative } from '@nickelm/wanderglobe/render';
import type { ActorDrive, ClipRole } from '../../game/animation';
import type { Appearance } from '../../game/character/appearance';
import { shapeById } from '../../game/character/shapes';
import type { FigureShape } from '../../game/character/shapes';
import type { Equipment } from '../../game/items';
import type { CharacterAssets } from '../character/assets';
import { CharacterFigure } from '../character/figure';
import type { CharacterSurface } from '../character/material';
import { ShapeSwirl, SWIRL } from './shapeSwirl';

/** Frames drawn unseen for each of the beast's meshes. */
const WARM = 2;
/** How much of a person's flash a beast shows when struck: a whole coat gone white hides it. */
const SHAPE_FLASH = 0.25;

/** The dust is about the middle of who leans, a troll above all: so much of the way to its head, after so long (s). */
const LEAN = { share: 0.5, after: 0.12 } as const;

export class ShapeTwin {
  readonly figure: CharacterFigure;
  readonly swirl: ShapeSwirl;
  /** Its mesh is there; without it the person stays as it is. */
  ready = false;
  /** 0 the person, 1 the beast, between them the change. */
  blend = 0;
  private goal = 0;
  private warm = 0;
  private level = -1;
  private gone = false;
  /** How far before the feet the swirl's middle is (m), and which way. */
  private lean = 0;
  private readonly ahead = new Vector3();

  constructor(
    assets: CharacterAssets,
    surface: CharacterSurface,
    group: Group,
    shape: FigureShape,
    person: { appearance: Appearance; equipment: Equipment; stagger: number },
    /** What the person plays beside its weapon's clips: the beast is not there before it can too. */
    plays: readonly ClipRole[],
    /** Puts it where the person is by then, a roar or a blow under way too: once, before its first pose. */
    joins: (beast: CharacterFigure) => void,
  ) {
    this.figure = new CharacterFigure(assets, surface, { ...person, shape });
    this.figure.dissolve = 1;
    const beast = shapeById(shape.id)!;
    this.swirl = new ShapeSwirl(
      person.appearance.height,
      beast.furs.find((f) => f.id === shape.fur) ?? beast.furs[0],
    );
    const clips = this.figure.clipKeys(plays).map((k) => assets.files.want(k));
    Promise.all([this.figure.ready, ...clips]).then(
      () => {
        if (this.gone) return;
        joins(this.figure);
        this.figure.object.visible = false;
        group.add(this.figure.object, this.swirl.object);
        this.ready = true;
      },
      (e: unknown) => {
        if (!this.gone) console.warn('A shape could not be drawn; the person stays.', e);
      },
    );
  }

  /** Whether the person is seen: until the beast is whole. */
  get person(): boolean {
    return this.blend < 1;
  }

  get beast(): boolean {
    return this.blend > 0;
  }

  /** Whether the beast has the weapons, or the person still has. */
  get armed(): boolean {
    return this.blend >= 0.5;
  }

  /** How much of the person is gone, 0 to 1: nothing before the beast is whole. */
  get thinned(): number {
    return Math.max(0, 2 * this.blend - 1);
  }

  /** Begins the swirl ahead of a change that is coming. */
  stir(): void {
    if (this.ready) this.swirl.start();
  }

  /** Lets a swirl that was stirred for a change that does not come settle at once. */
  calm(): void {
    if (this.goal === 0 && this.blend === 0) this.swirl.calm();
  }

  /** How far before its feet a figure has its head (m). */
  private static headOf({ animator }: CharacterFigure): number {
    return animator.model.t[animator.rig.role.head * 3 + 2];
  }

  /**
   * One frame: whether the foe is in its shape now, the person's figure (before it takes in what
   * it is told), how it is turned, and how far a fallen one is gone.
   */
  update(
    turned: boolean,
    person: CharacterFigure,
    frame: { basis: Matrix4; distance: number; fade: number; flash: number },
    dt: number,
  ): void {
    if (!this.ready) return;
    const { figure: f, swirl } = this;
    const goal = turned ? 1 : 0;
    if (goal !== this.goal) {
      this.goal = goal;
      // The one that was told ahead is under way.
      if (!swirl.running || swirl.time > SWIRL.thin) swirl.start();
    }
    swirl.update(dt);
    if (this.blend !== goal && swirl.covers) {
      const by = dt / (SWIRL.thin - SWIRL.thick);
      this.blend = goal ? Math.min(1, this.blend + by) : Math.max(0, this.blend - by);
    }
    f.object.quaternion.setFromRotationMatrix(frame.basis);
    // Of the two the one that is seen is posed. It is there at once where a swirl begins.
    const lean = LEAN.share * ShapeTwin.headOf(this.person ? person : f);
    this.lean += (lean - this.lean) * (swirl.time <= dt ? 1 : 1 - Math.exp(-dt / LEAN.after));
    this.ahead.setFromMatrixColumn(frame.basis, 2);
    swirl.object.quaternion.copy(f.object.quaternion);
    f.dissolve = Math.max(1 - 2 * this.blend, frame.fade);
    const changing = this.blend > 0 && this.blend < 1;
    f.heldDissolve = changing ? (this.armed ? frame.fade : 1) : null;
    person.heldDissolve = changing ? (this.armed ? 1 : frame.fade) : null;
    f.flash = SHAPE_FLASH * frame.flash;
    tell(person.drive, f.drive);
    f.update(dt, { distance: frame.distance, visible: this.beast });
    if (f.stats.level !== this.level) {
      this.level = f.stats.level;
      this.warm = WARM;
    }
    f.object.visible = this.beast || this.warm > 0;
    if (this.warm > 0) {
      swirl.object.visible = true;
      // Into the shadow pass as well, where nothing of it is seen either.
      f.castShadows = true;
    } else swirl.object.visible = swirl.running;
  }

  /** Before each frame is drawn. */
  place(feet: Readonly<Vec3d>, eye: Readonly<Vec3d>): void {
    if (!this.ready) return;
    placeCameraRelative(this.figure.object, feet, eye);
    placeCameraRelative(this.swirl.object, feet, eye);
    this.swirl.object.position.addScaledVector(this.ahead, this.lean);
    if (this.warm > 0) this.warm--;
  }

  dispose(): void {
    this.gone = true;
    this.ready = false;
    this.figure.dispose();
    this.swirl.dispose();
  }
}

/** Tells one drive what the other is told, its events included. */
function tell(from: Readonly<ActorDrive>, to: ActorDrive): void {
  const { velocity, events, weaponClass: _w, offHand: _o, ...rest } = from;
  Object.assign(to.velocity, velocity);
  Object.assign(to, rest);
  to.events.push(...events.map((e) => ({ ...e })));
}
