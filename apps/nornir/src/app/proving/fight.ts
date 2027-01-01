/**
 * The fight on the proving ground (WP-2.126): the combat rules, the training dummies, their view
 * and the interim interface, wired to the page's input.
 *
 * Each frame the page hands it the character's state and what was pressed: Tab, Escape and the
 * ability keys from the input layer, the clicks on the view, the taps of the touch controls and
 * the interface's buttons. It poses the player in the rules from the controller (its feet and
 * heading as the last fixed step left them), asks the rules for the actions, runs their clock,
 * and hands their events to the view and the interface. A click or a tap selects the dummy it
 * lands on, measured on the screen with a thumb's margin.
 *
 * What the thirty places of the bars do is the player's to say (`barsView.ts`, WP-2.244): a key of one
 * does what stands there. When a style strikes, at once or with the next swing (WP-2.173), is the rules' to know: a key or a
 * button asks for the ability under either (`Combat.styles`, set by the page).
 *
 * The rules' rolls are seeded from `?seed=` (1983 by default) and `?attempt=` (1), D-710. Sight
 * is the proving ground's line of sight over its pieces and what stands on them (WP-2.127,
 * WP-2.122, D-838). The player swings what its character holds (`arm`, WP-2.172), and a hard
 * landing costs health (`land`, D-701); whoever hunts on the page, the wolves (`ProvingWolves`) and
 * the other foes (`ProvingFoes`, WP-2.161), steps after the rules each frame with the events
 * drained (`hunters`).
 */
import { Vector3 } from 'three/webgpu';
import type { PerspectiveCamera } from 'three/webgpu';
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { ObstacleField } from '@nickelm/wanderglobe/query';
import { armorWorn, LEVELS, PLAIN } from '../../game/classes';
import type { Build } from '../../game/classes';
import { partsOf } from '../../game/bars';
import { arm, Combat } from '../../game/combat';
import type { CombatEvent, StyleMode } from '../../game/combat';
import { addProvingDummies, provingObstacles, provingSight } from '../../game/proving';
import type { ProvingDummy, ProvingGround } from '../../game/proving';
import { fallHarm } from '../../game/character/controller';
import type { Landing } from '../../game/character/controller';
import type { PursuitKind } from '../../game/character/pursuit';
import type { PlayerCharacter } from '../../game/character/player';
import { gearSwiftness, heldSpeeds, heldWeapons } from '../../game/items';
import { PLACE_ACTIONS } from '../input/actions';
import type { Action } from '../input/actions';
import { FightHud } from './fightHud';
import type { Projector } from './fightHud';
import type { BarsHost } from './barsView';
import type { Moving } from './deedView';
import { FightView } from './fightView';
import type { ProvingPlayer } from './player';

export const PLAYER = 'player';

/** What the player is unless the page says otherwise: the equal of the foes that wear a hamn. */
/** What the page chooses of the player's build; its people come with the character. */
export type Trained = Pick<Build, 'class' | 'level' | 'trains'>;
/** Who one is here without asking: of the last level, where the original is played (D-1441). */
export const PLAIN_CLASS: Trained = { ...PLAIN, level: LEVELS.most };

/** How ready the player and its group are (D-1441): the best gear and all that strengthens, the gear, or nothing. */
export const READY = ['full', 'gear', 'none'] as const;
export type Ready = (typeof READY)[number];

/** Pressing a click or a tap counts within this of a dummy's drawn axis (px), or its width if wider. */
export const PICK_MARGIN = 28;

/**
 * A host of hostile fighters that are not the fight's own dummies: its rules step each frame
 * with the combat events drained, and it says where its fighters are drawn for a click or a tap.
 */
export interface Hunters {
  frame(dt: number, events: readonly CombatEvent[]): void;
  shapes(project: Projector): PickShape[];
}

export class ProvingFight {
  readonly combat: Combat;
  /** The trunks, the boulders and the standing dummies, for every body (WP-2.122). */
  readonly obstacles: ObstacleField;
  readonly dummies: ProvingDummy[];
  readonly view: FightView;
  readonly hud: FightHud;
  /**
   * The wolves (WP-2.127) and the other foes (WP-2.161), stepped with the fight in this order
   * once the page hands them over.
   */
  readonly hunters: Hunters[] = [];
  /** Takes the Hunter's other weapon in hand, the bow or the sword (WP-2.214). */
  onSwap: (() => void) | null = null;
  /** Turns the player to somebody or sends it after them, and whom it goes after now (`Pursuing`). */
  onGo: ((how: Moving, id: string) => void) | null = null;
  goes: (() => { kind: PursuitKind; id: string } | null) | null = null;
  /** Shows what is no refusal: a new thing on the bars (WP-2.244). */
  onSay: ((text: string) => void) | null = null;
  /** Told each of the frame's events: the player's figure acts them. */
  onEvent: ((e: Readonly<CombatEvent>) => void) | null = null;
  /** The eye of the last frame drawn, planet-centered (m), for the projection. */
  readonly eye = new Vec3d();
  /** The page's clock (s), for the interface's fades. */
  private now = 0;
  private readonly asked: (() => void)[] = [];
  private readonly feet = new Vec3d();
  private readonly v = new Vector3();
  private readonly look = new Vector3();

  constructor(
    readonly ground: ProvingGround,
    private readonly camera: PerspectiveCamera,
    opts: {
      seed: number;
      attempt: number;
      touch: boolean;
      styles?: StyleMode;
      /** The bars' place in the game's interface (P-084), null for the interim one. */
      bars?: BarsHost | null;
    },
    rise: () => void,
  ) {
    this.combat = new Combat({ seed: opts.seed, attempt: opts.attempt, styles: opts.styles });
    this.obstacles = provingObstacles(ground, (i) => !this.combat.fighters.get(`dummy-${i}`)?.dead);
    // Line of sight over the pieces and past the trunks and boulders (D-838): the wolves' aggro,
    // Tab and attacks.
    this.combat.sight = provingSight(ground, this.obstacles);
    this.combat.add(this.combat.playerSpec());
    this.dummies = addProvingDummies(ground, this.combat);
    this.view = new FightView(this.combat, this.dummies);
    this.hud = new FightHud(
      document.body,
      this.combat,
      PLAYER,
      {
        act: (placed) => {
          const { deed, on } = partsOf(placed);
          this.asked.push(() => this.hud.deeds.press(deed, on));
        },
        swap: () => this.onSwap?.(),
        go: (how, id) => this.onGo?.(how, id),
        goes: () => this.goes?.() ?? null,
        say: (text) => this.onSay?.(text),
        choose: (id) => this.asked.push(() => this.hud.deeds.choose(id)),
        assist: (id) => this.asked.push(() => this.assistWith(id)),
        lead: (id) => this.asked.push(() => this.follow(id)),
        tab: () => this.asked.push(() => this.combat.tab(PLAYER)),
        clear: () => this.asked.push(() => this.combat.clear(PLAYER)),
        rise,
      },
      opts.touch,
      opts.bars,
    );
  }

  /** Of what class and level the player is (WP-2.195), until a character has its own. */
  private of: Trained = PLAIN_CLASS;
  private character: PlayerCharacter | null = null;
  private readiness: Ready = 'full';

  get ready(): Ready {
    return this.readiness;
  }

  set ready(how: Ready) {
    this.readiness = how;
    if (this.character) this.arm(this.character);
    this.prepare();
  }

  /** Lays on the player what makes it ready, or takes it off. */
  private prepare(): void {
    this.combat.strengthen(PLAYER, this.readiness === 'full');
  }

  /**
   * The player swings what this character holds, by its people's quickness and strength (WP-2.172),
   * and has the health of its class, level and people: told of it at the start and at every change,
   * in the middle of a fight too.
   */
  arm(character: PlayerCharacter): void {
    this.character = character;
    const { appearance, equipment } = character;
    const held = heldWeapons(equipment);
    const of = { ...this.of, people: appearance.people, geared: this.readiness !== 'none' };
    const { offHand, chest } = equipment.items;
    arm(
      this.combat,
      PLAYER,
      of,
      {
        weapons: held,
        shield: offHand?.type === 'shield',
        armor: armorWorn(of, chest?.armorWeight),
      },
      { speeds: heldSpeeds(equipment), gear: gearSwiftness(equipment) },
    );
    this.hud.deeds.other = of.class !== 'archer' ? null : held[0] === 'bow' ? 'Spear' : 'Bow';
    this.hud.bare = held.length === 0;
    this.hud.setClass(of);
    // Whoever changes weapons has bars for each: a bow's shots and a spear's styles share no place.
    this.hud.bars.take(of.class + (this.hud.deeds.other === 'Bow' ? '.spear' : ''));
  }

  /** Takes what a member of the group fights as the player's own target. */
  assistWith(id: string): void {
    const { target } = this.combat.get(id);
    if (target !== null) this.combat.select(PLAYER, target);
  }

  /** Makes a member the main assist, or leaves that to the tank again. */
  follow(id: string): void {
    const { group } = this.hud.deeds;
    if (group) group.chosen = group.chosen === id ? null : id;
  }

  get playerClass(): Trained {
    return this.of;
  }

  /** Makes the player one of another class or level. */
  train(of: Trained): void {
    this.of = of;
    if (this.character) this.arm(this.character);
    this.prepare();
  }

  get playerDead(): boolean {
    return this.combat.get(PLAYER).dead;
  }

  /** Stands the player up again, its target cleared (the page's reset). */
  revive(): void {
    this.combat.revive(PLAYER);
    this.prepare();
    this.combat.clear(PLAYER);
  }

  /** Tells the rules where the player stands. */
  stand({ controller: c }: ProvingPlayer): void {
    this.feet.copy(c.spot).scale(this.ground.radius + c.height);
    this.combat.pose(PLAYER, this.feet, c.heading);
  }

  /**
   * One frame of `dt` seconds: the player posed from the controller, the actions asked for, the
   * rules' clock, and their events to the view and the interface.
   */
  frame(
    dt: number,
    player: ProvingPlayer,
    pressed: ReadonlySet<Action>,
    picks: readonly { x: number; y: number }[],
  ): void {
    this.now += dt;
    this.obstacles.update();
    const c = player.controller;
    this.stand(player);
    for (const p of picks) {
      const id = this.pick(p.x, p.y);
      // A member of the group is chosen for what one does for a friend; a foe is the target.
      if (id && this.hud.deeds.group?.has(id)) this.hud.deeds.choose(id);
      else if (id) this.combat.select(PLAYER, id);
    }
    // Escape before Tab: both within one frame leave a target.
    if (pressed.has('clearTarget')) this.combat.clear(PLAYER);
    if (pressed.has('targetNext')) this.combat.tab(PLAYER);
    if (pressed.has('sprint')) this.combat.sprint(PLAYER);
    // Quick Cast before the spell: both within one frame go together.
    const keys = PLACE_ACTIONS.flatMap((a, at) => (pressed.has(a) ? [at] : []));
    const quick = (at: number) => Number(this.hud.bars.on(at) === 'quick');
    for (const at of keys.sort((a, b) => quick(b) - quick(a))) this.hud.bars.key(at);
    for (const ask of this.asked.splice(0)) ask();
    this.hud.deeds.give();
    this.combat.step(dt);
    const me = this.combat.get(PLAYER);
    c.pace = me.dead ? 1 : me.speedFactor(this.combat.time);
    const events = this.combat.drain();
    for (const h of this.hunters) h.frame(dt, events);
    if (this.onEvent) for (const e of events) this.onEvent(e);
    this.view.apply(events, PLAYER);
    this.hud.events(events, this.now);
    this.view.update(dt, PLAYER);
  }

  /** The player came down: what the fall costs, by its speed into the ground and the water (D-701, D-1485). */
  land(fall: Landing): void {
    this.combat.fall(PLAYER, fallHarm(fall));
  }

  /** Shows `text` as a refusal, where the rules' refusals show (a save refused, WP-2.130). */
  refuse(text: string, action = 'save'): void {
    this.hud.refuse(text, this.now, action);
  }

  /** Redraws the interface, after the frame is drawn (the camera's matrices are this frame's). */
  drawHud(eye: Readonly<Vec3d>): void {
    this.eye.copy(eye);
    this.hud.update(this.now, this.project);
  }

  /** Where a planet-centered point lands on the screen (CSS px), null behind the eye. */
  readonly project: Projector = (p) => {
    const v = this.v.set(p.x - this.eye.x, p.y - this.eye.y, p.z - this.eye.z);
    if (v.dot(this.camera.getWorldDirection(this.look)) <= 0.1) return null;
    v.project(this.camera);
    return { x: ((v.x + 1) / 2) * window.innerWidth, y: ((1 - v.y) / 2) * window.innerHeight };
  };

  /** The dummy, wolf or foe a click or a tap at (x, y) (CSS px) lands on, or null. */
  pick(x: number, y: number): string | null {
    const shown: PickShape[] = [];
    const a = new Vec3d();
    const b = new Vec3d();
    for (const d of this.dummies) {
      const f = this.combat.get(d.spec.id);
      const lie = this.view.dummies.get(d.spec.id)?.fall ?? 0;
      // A fallen dummy lies low: its axis is read from its foot to just over the ground.
      a.copy(f.feet).addScaled(f.up, 0.2);
      b.copy(f.feet).addScaled(f.up, lie > 0.5 ? 0.5 : f.spec.height + 0.1);
      const pa = this.project(a);
      const pb = this.project(b);
      if (!pa || !pb) continue;
      const span = Math.hypot(pb.x - pa.x, pb.y - pa.y);
      // About the body's width on the screen: its height's share of the drawn axis.
      shown.push({
        id: d.spec.id,
        a: pa,
        b: pb,
        width: (span * 0.6) / (f.spec.height + 0.1 - 0.2),
      });
    }
    for (const h of this.hunters) shown.push(...h.shapes(this.project));
    return pickShape(x, y, shown);
  }
}

/** A dummy as drawn: its axis on the screen from `a` to `b` and its width there (CSS px). */
export interface PickShape {
  id: string;
  a: { x: number; y: number };
  b: { x: number; y: number };
  width: number;
}

/**
 * What a click or a tap at (x, y) lands on: the shape whose axis passes nearest, within its width
 * or PICK_MARGIN px (a thumb's), whichever is more; null if none.
 */
export function pickShape(x: number, y: number, shapes: readonly PickShape[]): string | null {
  let best: string | null = null;
  let bestDist = Infinity;
  for (const s of shapes) {
    const dist = segmentDistance(x, y, s.a, s.b);
    if (dist <= Math.max(PICK_MARGIN, s.width) && dist < bestDist) {
      bestDist = dist;
      best = s.id;
    }
  }
  return best;
}

function segmentDistance(
  x: number,
  y: number,
  a: { x: number; y: number },
  b: { x: number; y: number },
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2)) : 0;
  return Math.hypot(x - (a.x + t * dx), y - (a.y + t * dy));
}
