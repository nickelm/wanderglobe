/**
 * _Face_, _Stick_ and _Follow_ on the page (P-084, D-1512). _Face_ stops the player dead, whatever is
 * held, and turns it to somebody in one go, so that a cast may begin; the camera swings after it. The
 * other two drive its controller by `game/character/pursuit.ts` until the player moves.
 */
import type { ChaseCamera } from '@nickelm/wanderglobe/render';
import { bearingTo, Pursuit, PURSUIT, turnBetween } from '../../game/character/pursuit';
import type { PursuitKind } from '../../game/character/pursuit';
import type { Action } from '../input/actions';
import type { ChaseControls, Steer } from '../input/chaseControls';
import type { InputManager } from '../input/inputManager';
import type { Moving } from './deedView';
import { PLAYER } from './fight';
import type { Bodied, Fight } from './fight';

const MOVES: readonly Action[] = [
  'moveForward',
  'moveBack',
  'sidestepLeft',
  'sidestepRight',
  'turnLeft',
  'turnRight',
  'autorun',
];
const SAYS: Readonly<Record<Moving, string>> = {
  face: 'You face',
  stick: 'You stick to',
  follow: 'You follow',
};

/** The body that is sent after somebody. */
export interface Led extends Bodied {
  /** Runs on, `forward` of the way from 0 to 1, and neither aside nor round. */
  run(forward: number): void;
}

export class Pursuing {
  private readonly pursuit = new Pursuit();

  constructor(
    private readonly fight: Fight,
    private readonly player: Led,
    private readonly input: InputManager,
    private readonly controls: ChaseControls,
    private readonly chase: ChaseCamera,
    private readonly say: (text: string) => void,
  ) {}

  /** Whom the player goes after now, null for nobody. */
  get now(): { kind: PursuitKind; id: string } | null {
    const { kind, id } = this.pursuit;
    return kind && id !== null ? { kind, id } : null;
  }

  go(how: Moving, id: string): void {
    const { combat } = this.fight;
    const { controller: c } = this.player;
    // What is held was for before: it counts again once it is pressed anew.
    this.input.halt();
    this.player.run(0);
    const to = combat.get(id);
    this.say(`${SAYS[how]} ${to.name}.`);
    if (how !== 'face') return this.pursuit.begin(how, id);
    this.pursuit.end();
    c.halt();
    const at = bearingTo(combat.get(PLAYER).feet, to.feet);
    if (at === null) return;
    const by = turnBetween(c.heading, at);
    c.turn(by);
    this.controls.turned(by, this.chase);
    // The rules know of it before the next spell is asked for.
    this.fight.stand(this.player);
    if (!c.velocity.forward && !c.velocity.right) combat.halt(PLAYER);
  }

  end(): void {
    this.pursuit.end();
  }

  /** The player's own hand ends it. */
  heed({ forward, sidestep, turn, jump }: Steer, pressed: ReadonlySet<Action>): void {
    // A key let go within the frame counts too.
    if (forward || sidestep || turn || jump || MOVES.some((a) => pressed.has(a))) this.end();
  }

  /** Drives the controller for a frame of `dt` s, after the fight's. */
  frame(dt: number): void {
    const { id } = this.pursuit;
    if (id === null) return;
    const { combat } = this.fight;
    const { controller: c } = this.player;
    const me = combat.get(PLAYER);
    const to = combat.fighters.get(id);
    const gap = to ? combat.distance(me, to) : Infinity;
    if (!to || to.dead || me.dead || gap > PURSUIT.lost) return this.end();
    if (me.out(combat.time)) return this.player.run(0);
    const top = c.swimming ? c.tuning.swim : c.tuning.run;
    const { turn, forward } = this.pursuit.steer(
      c.spot.clone().scale(this.fight.radius + c.height),
      c.heading,
      to,
      gap,
      top * Math.max(0.1, c.pace),
      dt,
    );
    c.turn(turn);
    // A cast is not broken off by one's own feet.
    this.player.run(me.casting ? 0 : forward);
  }
}
