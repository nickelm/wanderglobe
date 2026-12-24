/**
 * The player's character in the game's views (P-051): the figure, its animator's drive and its
 * feet on the ground, for a host that draws a controller's pose between two fixed steps. The
 * world view and the proving ground are both hosts.
 *
 * The figure's assets are fetched on the side; until they are there, or if they never come, the
 * host's stand-in is shown in its place. Nothing here moves the body or waits for a file. What the
 * player is likely to do next is fetched ahead once the page is idle; an action asked for before
 * its clips are there begins when they are.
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
import {
  actRoles,
  Acts,
  ControllerDrive,
  createDrive,
  fightRoles,
  isUp,
  mayAct,
  Spring,
  wrapAngle,
} from '../../game/animation';
import type {
  Act,
  ActOptions,
  ActorDrive,
  BaseState,
  ClipRole,
  ControllerState,
  DrawnPose,
} from '../../game/animation';
import type { PlayerCharacter } from '../../game/character/player';
import type { FigureShape } from '../../game/character/shapes';
import { loadCharacterAssets } from './assets';
import type { CharacterAssets } from './assets';
import { currentCharacter, onCharacterChange } from './current';
import { CharacterFigure } from './figure';
import type { CharacterSurface } from './material';
import { drawnCapsule, playerBody } from './playerBody';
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
  /** Turns the body to a compass heading (rad); without it no action turns to its place. */
  turn?(heading: number): void;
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
  /** A shape it is drawn in (`shapes.ts`), for a look: the body it moves as stays the person's. */
  shape?: FigureShape | null;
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
  /** How fast the body turns to what it does something at (rad/s), and how near is enough. */
  turnRate: 4.5,
  facing: 0.12,
  /** A seat: how far behind the feet, and between which heights over them (m, for 1.8 m). */
  seat: { behind: 0.42, from: 0.24, to: 0.72 },
  /** The fallen lies until then and is gone so long after (s), as a wolf does. */
  lies: 2.4,
  fades: 1.4,
  /** How fast the camera's pivot follows the hips of a body that sits, lies or falls (s). */
  lowHalflife: 0.2,
  /** Seconds before a failed load is tried again: doubled each time, up to `most`. */
  again: { first: 20, most: 300 },
} as const;

/** What is fetched ahead: the bare hands' spells, and what the world asks for. The rest waits. */
const AHEAD: readonly ClipRole[] = [
  ...fightRoles('unarmed'),
  ...(['sit', 'gather', 'talk'] as const).flatMap(actRoles),
];

/** Where a body leaves its feet, and until it is on them again. */
const DOWN: ReadonlySet<BaseState> = new Set<BaseState>([
  'sitDown',
  'sit',
  'sitUp',
  'dead',
  'rise',
]);

export class PlayerFigure {
  /** Null until the assets are there. */
  figure: CharacterFigure | null = null;
  /** Why there is none, once loading failed. */
  problem: string | null = null;
  body: PlayerBody;
  /** The capsule round what is drawn (m): `body` is what it moves as, in a shape too. */
  capsule: Readonly<{ radius: number; height: number }>;
  /** Told when the body's size or gait changes: the camera's and the controller's host. */
  onBody: ((b: PlayerBody) => void) | null = null;
  readonly feet: FootProbe;
  readonly drive = new ControllerDrive();
  /** Takes the combat's events while there is no figure to act them. */
  private readonly waiting = createDrive();
  private character: PlayerCharacter;
  private loading = false;
  /** Waits to try once more after a failure, and how often there was one. */
  private retry: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;
  /** The figure whose mesh is on its way. */
  private coming: CharacterFigure | null = null;
  private shown = false;
  private gone = false;
  private assets: CharacterAssets | null = null;
  private surface: CharacterSurface | null = null;
  /** An action whose clips are on their way. */
  private asked: { what: Act; options: ActOptions } | null = null;
  private lift = 0;
  private lastHeight = 0;
  private wasOnGround = false;
  private readonly look = { x: 0, y: 0, z: 1 };
  private readonly acts = new Acts();
  /** How far the camera's pivot is under the standing head (m). */
  private readonly low = new Spring();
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
    this.capsule = drawnCapsule(this.character.appearance, options.shape);
    this.feet = new FootProbe(host.floorAt, host.radius, this.body.size);
    this.unlisten = options.character ? () => {} : onCharacterChange((c) => this.become(c));
    this.show();
  }

  /** Whether the character is in the picture at all; off in the map and the benchmark. */
  get visible(): boolean {
    return this.shown;
  }

  set visible(v: boolean) {
    if (v !== this.shown) this.snap();
    this.shown = v;
    this.show();
  }

  /** Fetches the figure, once. After a failure it tries again by itself. */
  load(): void {
    if (this.figure || this.loading || this.retry || this.gone) return;
    this.loading = true;
    void this.fetch()
      .catch((e: unknown) => {
        this.problem = e instanceof Error ? e.message : String(e);
        if (this.gone) return;
        if (this.failures === 0)
          console.warn('The character could not be loaded; the plain figure stays for now.', e);
        const { first, most } = PLAYER_TUNING.again;
        const pause = Math.min(most, first * 2 ** this.failures++);
        this.retry = setTimeout(this.tryAgain, pause * 1000);
        if (typeof addEventListener === 'function') addEventListener('online', this.tryAgain);
      })
      .finally(() => (this.loading = false));
  }

  /** The pause after a failure is over, or the network is back. */
  private readonly tryAgain = (): void => {
    this.rest();
    this.load();
  };

  private rest(): void {
    if (this.retry !== null) clearTimeout(this.retry);
    this.retry = null;
    if (typeof removeEventListener === 'function') removeEventListener('online', this.tryAgain);
  }

  private async fetch(): Promise<void> {
    const assets = await (this.options.load ?? loadCharacterAssets)();
    if (this.gone) return;
    this.assets = assets;
    const surface = (this.surface ??= this.host.surface(assets));
    const figure = (this.coming = new CharacterFigure(assets, surface, {
      ...this.character,
      shape: this.options.shape ?? null,
    }));
    try {
      // Not in the scene before its mesh is there: the stand-in goes when it comes.
      await figure.ready;
    } catch (e) {
      figure.dispose();
      throw e;
    } finally {
      this.coming = null;
    }
    if (this.gone) return;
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
    whenIdle(() => this.fetchAhead());
  }

  private fetchAhead(): void {
    if (this.gone || !this.assets || this.assets.sparing) return;
    this.want(AHEAD, true);
  }

  /** The files of some roles' clips for the body that is drawn: a shape's, where it is in one. */
  private keysOf(roles: readonly ClipRole[]): string[] {
    return (this.figure ?? this.coming)?.clipKeys(roles) ?? [];
  }

  /** Asks for the clips of some roles; whether all of them are there already. */
  private want(roles: readonly ClipRole[], ahead = false): boolean {
    const { files } = this.assets!;
    const keys = this.keysOf(roles);
    for (const k of keys) if (!files.has(k)) void files.want(k, ahead);
    return keys.every((k) => files.has(k));
  }

  /**
   * What the chase camera turns about, over the feet (m): the standing head's center, and lower by
   * what the hips have come down where the body sits, lies or has fallen (D-935).
   */
  get eye(): number {
    return this.body.eye - this.low.value;
  }

  /** What the combat's events are written into (`CombatDrive.take`). */
  get actor(): ActorDrive {
    return this.figure?.drive ?? this.waiting;
  }

  /** Another character, or other gear on the same one. */
  become(c: PlayerCharacter): void {
    const { appearance, equipment } = c;
    const before = { ...this.body, frame: this.character.appearance.body.frame };
    this.character = c;
    this.body = playerBody(appearance);
    this.capsule = drawnCapsule(appearance, this.options.shape);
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
      if (before.frame !== appearance.body.frame) this.fetchAhead();
    }
    if (before.height !== this.body.height || before.tuning !== this.body.tuning)
      this.onBody?.(this.body);
  }

  /** What it is doing beside walking and fighting, or null. */
  get acting(): Act | null {
    return this.asked?.what ?? this.acts.now;
  }

  /** Fetches the clips of some actions, before one of them is chosen. */
  prepare(acts: readonly Act[]): void {
    if (this.assets) this.want(acts.flatMap(actRoles));
  }

  /**
   * Does something: `player.act('gather', { at, touch, then })`. The weapon is put away first and
   * the body turns to `at`, planet-centered (m), and looks there; `touch` tells when the hand is
   * there, `then` when it is over (true) or was broken off (false). Any movement, a blow or a
   * fight breaks it off, so what it gives is given in `touch` or `then`, by the game. False where
   * it cannot be done now, or there is no figure to do it. Where its clips are not there yet it
   * begins when they are, unless the body has gone off meanwhile.
   */
  act(what: Act, options: ActOptions = {}): boolean {
    const f = this.figure;
    if (!f || !this.shown || !isUp(f.animator.state.base) || !mayAct(f.drive, what)) return false;
    this.forget();
    if (this.want(actRoles(what))) return this.begin(f, what, options);
    const asked = (this.asked = { what, options });
    const { files } = this.assets!;
    const keys = this.keysOf(actRoles(what));
    // Those that do not come are stood in for.
    void Promise.all(keys.map((k) => files.want(k))).then(() => {
      if (this.asked !== asked) return;
      this.asked = null;
      if (this.figure !== f || !this.begin(f, what, options)) options.then?.(false);
    });
    return true;
  }

  private begin(f: CharacterFigure, what: Act, options: ActOptions): boolean {
    const { at, seat } = options;
    return this.acts.start(what, f.drive, {
      ...options,
      ...(at ? { at: { x: at.x, y: at.y, z: at.z } } : {}),
      ...(what === 'sit' && seat === undefined ? { seat: this.seatBehind() } : {}),
    });
  }

  /** Gives up an action that waits for its clips. */
  private forget(): void {
    const { asked } = this;
    this.asked = null;
    asked?.options.then?.(false);
  }

  /** Ends what it is doing, by getting up where it sits or kneels. */
  stopAct(): void {
    this.forget();
    if (this.figure) this.acts.stop(this.figure.drive);
  }

  /** Draws the weapon or puts it away outside a fight; false where the fight decides that. */
  toggleWeapon(): boolean {
    const f = this.figure;
    if (!f || !isUp(f.animator.state.base)) return false;
    const d = f.drive;
    if (d.stance === 'combat' || d.weaponClass === 'unarmed' || d.swimming) return false;
    this.forget();
    this.acts.drop(d);
    d.drawn = !d.drawn;
    d.events.push({ type: d.drawn ? 'draw' : 'sheathe' });
    return true;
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
      // Out of sight what happens still happens, or a fight's end would be shown late.
      f?.update(dt, UNSEEN);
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
    if (this.asked && !(isUp(f.animator.state.base) && mayAct(drive, this.asked.what)))
      this.forget();
    if (this.acts.now) this.acts.update(drive, f.animator, this.faces(drawn.heading, dt), dt);
    // Whoever was told of its end may have done away with the figure.
    if (this.figure !== f) return;
    drive.waterline = this.body.tuning.swimDepth;
    drive.lookAt = this.gazeAt(spot, view);
    this.host.place(f, this.at, spot, this.ahead);
    this.thin(f, view.eye, spot, this.fading(f));
    f.update(dt, NEAR);
    this.low.to(this.sunk(f), PLAYER_TUNING.lowHalflife, dt);
  }

  /** How far the hips of a body off its feet are under where they are when it stands (m). */
  private sunk(f: CharacterFigure): number {
    const { rig, model, proportions, state } = f.animator;
    if (!DOWN.has(state.base)) return 0;
    const y = rig.role.pelvis * 3 + 1;
    const stood = rig.restModelT[y] * proportions.scale * proportions.pelvis;
    // A swimmer who falls floats up: the camera stays.
    return Math.max(0, stood - model.t[y]);
  }

  dispose(): void {
    if (this.gone) return;
    this.gone = true;
    this.rest();
    this.unlisten();
    this.letGo();
    this.coming?.dispose();
    this.figure?.dispose();
    this.figure = null;
    this.surface?.dispose();
    this.surface = null;
  }

  private letGo(): void {
    this.forget();
    if (this.figure) this.acts.drop(this.figure.drive);
    this.feet.reset();
    this.figure?.animator.snap();
    this.lift = 0;
    this.low.reset();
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

  /** Turns the body to what it does something at; whether it faces it. */
  private faces(heading: number, dt: number): boolean {
    const T = PLAYER_TUNING;
    const { gaze, host } = this;
    const { place } = this.acts;
    if (!place || !host.turn) return true;
    gaze.set(place.x, place.y, place.z).sub(this.at);
    const off = wrapAngle(Math.atan2(gaze.dot(this.east), gaze.dot(this.north)) - heading);
    if (Math.abs(off) < T.facing) return true;
    const most = T.turnRate * dt;
    host.turn(heading + Math.max(-most, Math.min(most, off)));
    return false;
  }

  /** How high the seat behind the body is over its feet, or null where there is none. */
  private seatBehind(): number | null {
    const { behind, from, to } = PLAYER_TUNING.seat;
    const { size } = this.body;
    const { gaze, at } = this;
    gaze.copy(at).addScaled(this.ahead, -behind * size);
    const feet = at.length();
    // Not placed yet.
    if (feet === 0) return null;
    const top = this.host.floorAt(gaze.normalize(), feet - this.host.radius, to * size);
    const seat = top === null ? 0 : top - (feet - this.host.radius);
    return seat > from * size && seat < to * size ? seat : null;
  }

  /** How far the fallen is gone, 0 to 1: it topples, lies a while and dissolves. */
  private fading(f: CharacterFigure): number {
    const { base, baseTime } = f.animator.state;
    if (base !== 'dead') return 0;
    return Math.max(0, Math.min(1, (baseTime - PLAYER_TUNING.lies) / PLAYER_TUNING.fades));
  }

  /** Where to look, in the figure's own frame. */
  private gazeAt(spot: Readonly<Vec3d>, view: PlayerView): ActorDrive['lookAt'] {
    const { gaze, look } = this;
    let pitch = 1;
    const to = view.target ?? this.acts.place;
    if (to)
      gaze
        .set(to.x, to.y, to.z)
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
  private thin(
    f: CharacterFigure,
    eye: Readonly<Vec3d>,
    up: Readonly<Vec3d>,
    fallen: number,
  ): void {
    const T = PLAYER_TUNING;
    const { size, height } = this.body;
    const { gaze } = this;
    gaze.copy(eye).sub(this.at);
    const along = Math.max(0, Math.min(height, gaze.dot(up)));
    const off = gaze.addScaled(up, -along).length() / Math.max(1, size);
    const near = Math.max(0, Math.min(1, (T.whole - off) / (T.whole - T.gone)));
    const gone = Math.max(near, fallen);
    if (gone !== f.dissolve) f.dissolve = gone;
    // Its shadow stays while only the camera is in the way.
    const casts = fallen < 0.5;
    if (casts !== f.castShadows) f.castShadows = casts;
  }

  private show(): void {
    const { standIn } = this.options;
    if (standIn) standIn.visible = this.shown && this.figure === null;
    if (this.figure) this.figure.object.visible = this.shown;
  }
}

/** Runs `f` when the page has nothing better to do; some browsers cannot tell. */
function whenIdle(f: () => void): void {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(f, { timeout: 5000 });
  else setTimeout(f, 1500);
}

const NEAR = { distance: 0, visible: true };
const UNSEEN = { distance: 0, visible: false };
const complain = (e: unknown) => console.warn('The character could not be changed.', e);
