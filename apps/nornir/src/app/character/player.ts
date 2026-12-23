/**
 * The player's character in the game's views (P-051): the figure, its animator's drive and its
 * feet on the ground, for a host that draws a controller's pose between two fixed steps. The
 * world view and the proving ground are both hosts.
 *
 * The figure's assets are fetched on the side; until they are there, or if they never come, the
 * host's stand-in is shown in its place. Nothing here moves the body or waits for a file.
 *
 * Each frame, after the controller's steps:
 *
 * 1. the drawn pose's own motion goes into the drive (`ControllerDrive`);
 * 2. a step up or down that the body takes at once is eased out of what is drawn;
 * 3. the look turns to the target, or to where the camera looks;
 * 4. the figure is placed, posed with its feet on the ground (`FootProbe`), and thinned out where
 *    the camera is inside it.
 */
import type { Object3D } from 'three/webgpu';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { ControllerDrive, createDrive } from '../../game/animation';
import type { ActorDrive, ControllerState, DrawnPose } from '../../game/animation';
import type { PlayerCharacter } from '../../game/character/player';
import { loadCharacterAssets } from './assets';
import type { CharacterAssets } from './assets';
import { currentCharacter, onCharacterChange } from './current';
import { CharacterFigure } from './figure';
import type { CharacterSurface } from './material';
import { playerBody } from './playerBody';
import type { PlayerBody } from './playerBody';
import { FootProbe } from './playerGround';
import type { FloorAt } from './playerGround';

/** Where the figure is drawn. */
export interface PlayerHost {
  /** The world's radius (m), and the floors the walk stands on. */
  readonly radius: number;
  readonly floorAt: FloorAt;
  surface(assets: CharacterAssets): CharacterSurface;
  /** Takes the figure in: into the engine's entity layer, or a plain scene. */
  add(figure: CharacterFigure): void;
  /** Places it: the feet, planet-centered (m), the up and the way it faces (unit vectors). */
  place(
    figure: CharacterFigure,
    feet: Readonly<Vec3d>,
    up: Readonly<Vec3d>,
    forward: Readonly<Vec3d>,
  ): void;
}

/** What the player looks from and at. */
export interface PlayerView {
  /** The camera, planet-centered (m), and where it looks. */
  readonly eye: Readonly<Vec3d>;
  readonly forward: Readonly<Vec3d>;
  /** Whether the head follows the camera: in the chase view, not in the free camera's. */
  readonly follows: boolean;
  /** Where the target's chest is, planet-centered (m), or null. */
  readonly target?: Readonly<Vec3d> | null;
}

export interface PlayerOptions {
  /** Shown while there is no figure. */
  standIn?: Object3D | null;
  /** The character drawn; the page's current one (`current.ts`) where left out, changes included. */
  character?: PlayerCharacter;
  load?: () => Promise<CharacterAssets>;
}

export const PLAYER_TUNING = {
  /** A rise in a frame beyond the steepest walk by more than this is a step (m), eased so (s). */
  step: 0.02,
  steepest: 1.05,
  stepHalflife: 0.055,
  /** A step higher than this is no step but a lift or a new floor (m). */
  most: 0.9,
  /** The figure is whole with the camera this far from its axis, and gone this near (m). */
  whole: 1.0,
  gone: 0.55,
  /** How much of the camera's up and down the head follows. */
  lookPitch: 0.5,
  /** Seconds before a failed load is tried again when it is asked for. */
  again: 20,
} as const;

export class PlayerFigure {
  /** Null until the assets are there. */
  figure: CharacterFigure | null = null;
  /** Why there is none, once loading failed. */
  problem: string | null = null;
  body: PlayerBody;
  /** Told when the body's size or gait changes: the camera's and the controller's host. */
  onBody: ((b: PlayerBody) => void) | null = null;
  readonly feet: FootProbe;
  readonly drive = new ControllerDrive();
  /** Takes the combat's events while there is no figure to act them. */
  private readonly waiting = createDrive();
  private character: PlayerCharacter;
  private loading = false;
  private failedAt = -Infinity;
  private shown = false;
  private gone = false;
  private surface: CharacterSurface | null = null;
  private lift = 0;
  private lastHeight = 0;
  private wasOnGround = false;
  private readonly look = { x: 0, y: 0, z: 1 };
  private readonly at = new Vec3d();
  private readonly east = new Vec3d();
  private readonly north = new Vec3d();
  private readonly ahead = new Vec3d();
  private readonly gaze = new Vec3d();
  private readonly unlisten: () => void;

  constructor(
    private readonly host: PlayerHost,
    private readonly options: PlayerOptions = {},
  ) {
    this.character = options.character ?? currentCharacter();
    this.body = playerBody(this.character.appearance);
    this.feet = new FootProbe(host.floorAt, host.radius, this.body.size);
    this.unlisten = options.character ? () => {} : onCharacterChange((c) => this.become(c));
    this.show();
  }

  /** Whether the character is in the picture at all; off in the map and the benchmark. */
  get visible(): boolean {
    return this.shown;
  }

  set visible(v: boolean) {
    if (v && !this.shown) this.snap();
    this.shown = v;
    this.show();
  }

  /** Fetches the figure, once; a call some time after a failure tries again. */
  load(): void {
    if (this.figure || this.loading) return;
    const now = performance.now() / 1000;
    if (now - this.failedAt < PLAYER_TUNING.again) return;
    this.loading = true;
    void this.fetch()
      .catch((e: unknown) => {
        this.failedAt = performance.now() / 1000;
        this.problem = e instanceof Error ? e.message : String(e);
        console.warn('The character could not be loaded; the plain figure stays.', e);
      })
      .finally(() => (this.loading = false));
  }

  private async fetch(): Promise<void> {
    const assets = await (this.options.load ?? loadCharacterAssets)();
    const surface = (this.surface ??= this.host.surface(assets));
    const figure = new CharacterFigure(assets, surface, this.character);
    try {
      // Not in the scene before its mesh is there: the stand-in goes when it comes.
      await figure.ready;
    } catch (e) {
      figure.dispose();
      throw e;
    }
    if (this.gone) {
      figure.dispose();
      surface.dispose();
      return;
    }
    this.host.add(figure);
    // What happened meanwhile is known: a fight that began, a weapon that was drawn.
    const { stance, drawn } = this.waiting;
    figure.drive.stance = stance;
    figure.drive.drawn ||= drawn;
    figure.drive.probe = this.feet.probe;
    this.figure = figure;
    this.problem = null;
    this.become(this.character);
    this.snap();
    this.show();
  }

  /** What the combat's events are written into (`CombatDrive.take`). */
  get actor(): ActorDrive {
    return this.figure?.drive ?? this.waiting;
  }

  /** Another character, or other gear on the same one. */
  become(c: PlayerCharacter): void {
    const { appearance, equipment } = c;
    const before = this.body;
    this.character = c;
    this.body = playerBody(appearance);
    this.feet.size = this.body.size;
    const f = this.figure;
    if (f) {
      if (f.appearance !== appearance) f.setAppearance(appearance).catch(complain);
      if (f.equipment !== equipment) {
        const { drawn } = f.drive;
        f.setEquipment(equipment).catch(complain);
        // A weapon that is out in a fight stays out.
        if (f.drive.stance === 'combat') f.drive.drawn = drawn;
      }
    }
    if (before.height !== this.body.height || before.tuning !== this.body.tuning)
      this.onBody?.(this.body);
  }

  /** After a teleport: nothing is read as a motion, and no pose is carried over. */
  snap(): void {
    this.drive.reset();
    this.letGo();
  }

  /**
   * One frame: `dt` is the time the controller was stepped through (s), 0 while it stands still
   * because the page holds it. `drawn` is the pose drawn.
   */
  update(c: ControllerState, drawn: Readonly<DrawnPose>, view: PlayerView, dt: number): void {
    const f = this.figure;
    if (!f || !this.shown) {
      this.waiting.events.length = 0;
      return;
    }
    const { drive } = f;
    this.drive.update(c, drive, dt, drawn);
    if (this.drive.jumped) this.letGo();
    this.settle(drawn, drive, dt);

    const { spot } = drawn;
    const height = drawn.height + this.lift;
    const n = Math.sqrt(spot.x * spot.x + spot.z * spot.z);
    if (n < 1e-9) this.east.set(1, 0, 0);
    else this.east.set(spot.z / n, 0, -spot.x / n);
    this.north.copy(spot).cross(this.east);
    this.ahead
      .set(0, 0, 0)
      .addScaled(this.north, Math.cos(drawn.heading))
      .addScaled(this.east, Math.sin(drawn.heading));
    this.at.copy(spot).scale(drawn.radius + height);
    this.feet.place(spot, drawn.heading, height, dt);
    drive.waterline = this.body.tuning.swimDepth;
    drive.lookAt = this.gazeAt(spot, view);
    this.host.place(f, this.at, spot, this.ahead);
    this.thin(f, view.eye, spot);
    f.update(dt, NEAR);
  }

  dispose(): void {
    this.gone = true;
    this.unlisten();
    if (!this.figure) return;
    this.figure.dispose();
    this.figure = null;
    this.surface?.dispose();
  }

  private letGo(): void {
    this.feet.reset();
    this.figure?.animator.snap();
    this.lift = 0;
    this.wasOnGround = false;
  }

  /** A step the body takes at once: the figure goes up it, or down, over a few frames. */
  private settle(drawn: Readonly<DrawnPose>, drive: ActorDrive, dt: number): void {
    const T = PLAYER_TUNING;
    const { forward, right } = drive.velocity;
    const onGround = drive.onGround && !drive.swimming;
    if (onGround && this.wasOnGround && dt > 0) {
      const rise = drawn.height - this.lastHeight;
      const walked = Math.sqrt(forward * forward + right * right) * dt * T.steepest;
      const over = Math.abs(rise) - walked;
      if (over > T.step && over < T.most) this.lift -= rise - Math.sign(rise) * walked;
    } else if (!onGround) this.lift *= 0.5;
    this.lift *= Math.exp((-Math.LN2 * dt) / T.stepHalflife);
    if (Math.abs(this.lift) < 1e-4) this.lift = 0;
    this.lastHeight = drawn.height;
    this.wasOnGround = onGround;
  }

  /** Where to look, in the figure's own frame. */
  private gazeAt(spot: Readonly<Vec3d>, view: PlayerView): ActorDrive['lookAt'] {
    const { gaze, look } = this;
    let pitch = 1;
    if (view.target)
      gaze
        .copy(view.target)
        .sub(this.at)
        .addScaled(spot, -0.93 * this.body.height);
    else if (view.follows) {
      gaze.copy(view.forward);
      pitch = PLAYER_TUNING.lookPitch;
    } else return null;
    const north = gaze.dot(this.north);
    const east = gaze.dot(this.east);
    const s = this.ahead.dot(this.east);
    const c = this.ahead.dot(this.north);
    look.x = north * s - east * c;
    look.y = gaze.dot(spot) * pitch;
    look.z = north * c + east * s;
    return look;
  }

  /** Thins the figure out where the camera comes too near to its axis. */
  private thin(f: CharacterFigure, eye: Readonly<Vec3d>, up: Readonly<Vec3d>): void {
    const T = PLAYER_TUNING;
    const { size, height } = this.body;
    const { gaze } = this;
    gaze.copy(eye).sub(this.at);
    const along = Math.max(0, Math.min(height, gaze.dot(up)));
    const off = gaze.addScaled(up, -along).length() / Math.max(1, size);
    const gone = Math.max(0, Math.min(1, (T.whole - off) / (T.whole - T.gone)));
    if (gone !== f.dissolve) {
      f.dissolve = gone;
      // Its shadow stays: only the camera is in the way.
      f.castShadows = true;
    }
  }

  private show(): void {
    const { standIn } = this.options;
    if (standIn) standIn.visible = this.shown && this.figure === null;
    if (this.figure) this.figure.object.visible = this.shown;
  }
}

const NEAR = { distance: 0, visible: true };
const complain = (e: unknown) => console.warn('The character could not be changed.', e);
