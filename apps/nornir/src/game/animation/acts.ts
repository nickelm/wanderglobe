/**
 * What a character does outside a fight (P-051): sits, rests, gathers, opens, talks, greets. The
 * game says what and where, this puts it in order for the animator: the weapon is put away, the
 * body turns to the thing, the clip plays, and whoever asked is told when the hand is there and
 * when it is over. Walking off, a jump, water, a blow or a fight ends it at once; nothing here
 * holds the body.
 */
import { flatLength } from './math';
import type { ActorDrive, BaseState, CharacterAnimator } from './stateMachine';
import { WHILE_WALKING } from './stateMachine';
import { CLIP_ROLES, EMOTES } from './roles';
import type { ClipRole, Emote, Posture } from './roles';

/** `sit` takes the seat behind the character, or the ground; `lie` is flat on the back. */
export const ACTS = ['sit', 'lie', 'gather', 'loot', 'open', 'door', 'talk', ...EMOTES] as const;
export type Act = (typeof ACTS)[number];

export interface ActOptions {
  /** Where it is done, as the host measures places; kept for the host. */
  at?: Readonly<{ x: number; y: number; z: number }>;
  /** Ends it after so many seconds; sitting, lying, gathering, talking and dancing go on. */
  seconds?: number;
  /** The seat's height over the feet (m): given, or found by the host; the ground without one. */
  seat?: number | null;
  /** The hand is at the thing: the lid lifts, the herb comes off. Again and again as it gathers. */
  touch?: () => void;
  /** It is over: by itself or by `stop` (true), or broken off (false). It may begin another. */
  then?: (done: boolean) => void;
}

export const ACTS_TUNING = {
  /** Faster than this is walking off (m/s). */
  walks: 0.35,
  /** A talk changes its gesture after so long (s). */
  gesture: 5,
  /** Gathering ends by itself after this, if nothing else was said (s). */
  gathers: 6,
  /** Longest wait for a weapon to be away or the body to face the thing (s). */
  patience: 2.5,
} as const;

/** What of an animator is read. */
type Shown = Pick<CharacterAnimator, 'state' | 'weaponInHand' | 'touched'>;

type Phase = 'ready' | 'does' | 'leaves';

export class Acts {
  /** What it does or is about to; null when nothing. */
  now: Act | null = null;
  private options: ActOptions = NONE;
  private phase: Phase = 'ready';
  private time = 0;
  /** The animator took it up: from then on its end is the end of the action. */
  private begun = false;
  private talk: 'talk1' | 'talk2' = 'talk1';
  /** How many actions were begun or ended. */
  private changes = 0;

  /** Where the action under way is done, or null. */
  get place(): ActOptions['at'] | null {
    return this.options.at ?? null;
  }

  /**
   * Begins `act`, in the place of another one. False where the character has no hands for it: in
   * a fight, in the air, swimming, or already walking.
   */
  start(act: Act, drive: ActorDrive, options: ActOptions = NONE): boolean {
    if (!mayAct(drive, act)) return false;
    const { then } = this.options;
    if (this.now) this.clear(drive, false);
    this.now = act;
    this.changes++;
    this.options = options;
    this.phase = 'ready';
    this.time = 0;
    this.begun = false;
    if (drive.drawn && !FULL_HANDS.has(act)) {
      drive.drawn = false;
      if (drive.weaponClass !== 'unarmed') drive.events.push(SHEATHE);
    }
    // Told last: what it calls finds the new action under way.
    then?.(false);
    return true;
  }

  /** Ends it as it ends of itself: up from the seat, up from the knee. */
  stop(drive: ActorDrive): void {
    const { now } = this;
    if (!now) return;
    if (this.phase !== 'does') {
      if (this.phase === 'ready') this.end(drive, false);
      return;
    }
    this.phase = 'leaves';
    this.time = 0;
    if (postureOf(now)) drive.sitting = false;
    else if (now === 'gather') drive.events.push({ type: 'life', action: 'gather', on: false });
    else drive.events.push(INTERRUPT);
  }

  /** One frame, before the animator's own. `faces`: whether the body has turned to the thing. */
  update(drive: ActorDrive, body: Shown, faces: boolean, dt: number): void {
    const { now, options } = this;
    if (!now) return;
    const T = ACTS_TUNING;
    const { action, base } = body.state;
    if (!mayAct(drive, now) || broken(drive) || !isUp(base)) {
      this.end(drive, false);
      return;
    }
    this.time += dt;
    const posture = postureOf(now);
    if (this.phase === 'ready') {
      const away = FULL_HANDS.has(now) || (!body.weaponInHand && action !== 'sheathe');
      const stands = base === 'locomotion' || base === 'land';
      if (!((away && faces && stands) || this.time > T.patience)) return;
      this.phase = 'does';
      this.time = 0;
      if (posture) {
        drive.posture = posture === 'sit' && options.seat == null ? 'ground' : posture;
        drive.seat = options.seat ?? null;
        drive.sitting = true;
      } else this.play(now, drive);
      return;
    }
    if (body.touched && options.touch) {
      const { changes } = this;
      options.touch();
      // It may have ended this action, or begun another.
      if (this.changes !== changes) return;
    }
    const busy = posture
      ? base === 'sitDown' || base === 'sit' || base === 'sitUp'
      : action === 'life' || action === 'emote';
    if (busy) this.begun = true;
    else if (this.begun || this.time > 0.5) {
      this.end(drive, this.begun);
      return;
    }
    if (this.phase === 'leaves') return;
    if (this.time > (options.seconds ?? (now === 'gather' ? T.gathers : Infinity)))
      this.stop(drive);
    else if (now === 'talk' && this.time > T.gesture) {
      this.time -= T.gesture;
      if (options.seconds) this.options = { ...options, seconds: options.seconds - T.gesture };
      this.play(now, drive);
    }
  }

  /** Breaks it off (a teleport). */
  drop(drive: ActorDrive): void {
    if (this.now) this.end(drive, false);
  }

  private play(act: Act, drive: ActorDrive): void {
    if (act === 'talk') {
      this.talk = this.talk === 'talk1' ? 'talk2' : 'talk1';
      drive.events.push({ type: 'life', action: this.talk, on: true });
    } else if (isEmote(act)) drive.events.push({ type: 'emote', emote: act });
    else if (act !== 'sit' && act !== 'lie')
      drive.events.push({ type: 'life', action: act, on: true });
  }

  private end(drive: ActorDrive, done: boolean): void {
    const { then } = this.options;
    this.clear(drive, done);
    then?.(done);
  }

  private clear(drive: ActorDrive, done: boolean): void {
    const { now } = this;
    this.now = null;
    this.changes++;
    this.options = NONE;
    drive.sitting = false;
    // Told before anything else of this frame: a blow that breaks off a talk is still struck.
    if (!done && now && this.phase !== 'ready' && !postureOf(now)) drive.events.unshift(INTERRUPT);
  }
}

const NONE: ActOptions = {};
const SHEATHE = { type: 'sheathe' } as const;
const INTERRUPT = { type: 'interrupt' } as const;
const isEmote = (a: Act): a is Emote => (EMOTES as readonly string[]).includes(a);
const postureOf = (a: Act): Posture | null => (a === 'sit' ? 'sit' : a === 'lie' ? 'lying' : null);

/** What goes on as the character walks. */
const WALKS: ReadonlySet<Act> = new Set(
  ACTS.filter((a) => (a === 'talk' ? true : isEmote(a) && WHILE_WALKING.has(a))),
);
/** One hand is enough for these: a drawn weapon stays in the other. */
const FULL_HANDS: ReadonlySet<Act> = new Set<Act>(['shrug', 'no', 'laugh']);

/** Whether a body in this state has its hands and its wits: not dead, dazed or getting up. */
export const isUp = (base: BaseState): boolean =>
  base !== 'dead' && base !== 'stunned' && base !== 'rise';

/** The roles an action plays: a seat may turn out to be the ground. */
export function actRoles(act: Act): ClipRole[] {
  const of = isEmote(act)
    ? [`emote.${act}`]
    : act === 'sit'
      ? ['sit.', 'ground.']
      : act === 'lie'
        ? ['lying.']
        : [`life.${act}`];
  return CLIP_ROLES.map((s) => s.role).filter((r) => of.some((o) => r.startsWith(o)));
}

/** Whether the body is free for it: not in a fight, in the air, in the water or walking off. */
export function mayAct(d: Readonly<ActorDrive>, act: Act): boolean {
  if (d.stance === 'combat' || !d.onGround || d.swimming || d.sliding) return false;
  return WALKS.has(act) || flatLength(d.velocity.forward, d.velocity.right) < ACTS_TUNING.walks;
}

/** Whether something happened in this frame that ends it. */
function broken(d: Readonly<ActorDrive>): boolean {
  for (let i = 0; i < d.events.length; i++) {
    const { type } = d.events[i];
    if (type !== 'emote' && type !== 'life' && type !== 'interrupt' && type !== 'sheathe')
      return true;
  }
  return false;
}
