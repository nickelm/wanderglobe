/**
 * The game's interface in the world (P-084, D-1513, WP-2.275): the compass with the name of the land one
 * walks in and the settlements round it, the round map from the world's own, the messages, the challenge
 * as a quest, oneself, and the main window. There are no fights in the world yet, so it has no targets and
 * no bars over the ground; the main window fills the same bars as on the proving ground.
 */
import type { Vec3d } from '@nickelm/wanderglobe/core';
import type { WorldGraph } from '@nickelm/wanderglobe/contract';
import { CLASSES } from '../../game/classes';
import type { Fighter } from '../../game/combat';
import { headingOf } from '../hud';
import type { InputManager } from '../input/inputManager';
import type { Keeper } from '../interface/stores';
import type { GameView, MarkView, Motion, QuestView } from '../interface/view';
import { distanceText } from '../challenge/words';
import { classWords, PlayerInterface } from '../proving/playerInterface';
import { PlaceNames } from './placeNames';
import type { Near } from './placeNames';
import { WorldPlayer } from './player';
import type { RoundMapView } from './roundMapView';

/** How often the place is asked for (ms), and how often a new one is to be told before it counts. */
const ASK = 400;
const SURE = 3;

/** What the walk knows each frame. */
export interface Walked {
  readonly eye: Readonly<Vec3d>;
  /** Where one stands, a unit direction, and whether one swims there. */
  readonly spot: Readonly<Vec3d>;
  readonly wet: boolean;
  /** The share of one's health that is left. */
  readonly health: number;
  /** The challenge under way, with the way to its goal (rad, clockwise from north; m). */
  readonly goal: (QuestView & { bearing: number; away: number }) | null;
}

export class WorldInterface extends PlayerInterface {
  private player!: WorldPlayer;
  private names: PlaceNames | null = null;
  private place = '';
  private round: readonly Near[] = [];
  private next = { name: '', times: 0 };
  private asked = -Infinity;
  private walked!: Walked;

  constructor(
    input: InputManager,
    keep: Keeper,
    skin: string | null,
    private readonly map: RoundMapView,
    others: Readonly<Record<string, string>>,
  ) {
    super(input, keep, skin);
    const player = (this.player = new WorldPlayer(this, keep, (text) => this.say(text)));
    const ui = this.raise({
      get fight() {
        return player.fight;
      },
      deeds: player.deeds,
      bars: player.bars,
      bag: player.bag,
      train: (of) => player.train(of),
      script: () => this.say('The group’s script is on the proving ground for now.'),
      others,
    });
    ui.el.classList.add('ni-calm');
    ui.el.hidden = true;
  }

  protected get me(): Fighter {
    return this.player.me;
  }

  /** Another world is shown. */
  open(graph: WorldGraph): void {
    this.names = new PlaceNames(graph);
    this.map.forget();
    this.place = '';
    this.next = { name: '', times: 0 };
    this.asked = -Infinity;
  }

  /** Looks where one is, now and then, and says so when that has another name. */
  private look({ spot, wet }: Walked, ms: number): void {
    if (!this.names || ms - this.asked < ASK) return;
    this.asked = ms;
    const { name, round } = this.names.at(spot, wet);
    this.round = round;
    if (name === this.place) return void (this.next = { name: '', times: 0 });
    // Along a border the name would flicker.
    this.next = { name, times: name === this.next.name ? this.next.times + 1 : 1 };
    if (this.place && this.next.times < SURE) return;
    const first = !this.place;
    this.place = name;
    if (name && !first) this.say(`You enter ${name}.`);
  }

  /** Draws it over a frame of the walk; `now` in ms. */
  frame(walked: Walked, forward: Readonly<Vec3d>, now: number): void {
    if (!this.ui || this.ui.el.hidden) return;
    this.walked = walked;
    // A fall is the walk's to count; the character's page reads it here.
    this.me.health = walked.health * this.me.full;
    this.look(walked, now);
    if (this.ui.tab) this.player.bars.update();
    this.draw(forward, now);
  }

  protected view(forward: Readonly<Vec3d>): GameView {
    const { me, walked, player } = this;
    const { goal } = walked;
    const { class: id, level } = player.playerClass;
    const marks: MarkView[] = this.round.map((n) => ({
      kind: 'place',
      bearing: n.bearing,
      away: n.away,
      label: `${n.name} · ${distanceText(n.away)}`,
    }));
    if (goal)
      marks.push({
        kind: 'goal',
        bearing: goal.bearing,
        away: goal.away,
        label: `${goal.name} · ${distanceText(goal.away)}`,
      });
    const unit = {
      id: me.id,
      level: null,
      health: walked.health,
      mana: me.spec.mana ? 1 : null,
      fallen: walked.health <= 0,
      effects: [],
    };
    return {
      self: {
        ...unit,
        name: classWords(CLASSES[id].name.one, level),
        points: Math.ceil(walked.health * me.full),
        full: me.full,
        endurance: 1,
        fighting: false,
        cast: null,
        swing: { done: 0, goes: false, color: null },
      },
      friend: null,
      enemy: null,
      group: [],
      plates: [],
      heading: headingOf(walked.eye, forward),
      zone: this.place,
      marks,
      quests: goal ? [goal] : [],
      sample: false,
      messages: this.messages,
      map: this.ui!.layout.windows.map.shown ? this.map.view(walked.spot, 1000 * this.now) : null,
    };
  }

  protected motion(forward: Readonly<Vec3d>): Motion {
    return {
      heading: headingOf(this.walked.eye, forward),
      cast: null,
      swing: 0,
      head: () => null,
    };
  }
}
