/**
 * The game's interface in the world (P-084, D-1513, WP-2.275, WP-3.22b): `GameInterface` over the walk's
 * fight, and where one is: the compass with the name of the land one walks in and the settlements round
 * it, the round map from the world's own, and the challenge as a quest.
 */
import type { Vec3d } from '@nickelm/wanderglobe/core';
import type { WorldGraph } from '@nickelm/wanderglobe/contract';
import { headingOf } from '../hud';
import type { InputManager } from '../input/inputManager';
import type { KeyLine } from '../interface/keyList';
import type { Keeper } from '../interface/stores';
import type { Area } from '../../game/director';
import { levelsText } from '../levels/areaTitle';
import type { LearnedView, MarkView, SkyView, QuestView } from '../interface/view';
import { distanceText } from '../challenge/words';
import { GameInterface } from '../proving/gameInterface';
import type { Here } from '../proving/gameInterface';
import { groundMarks, whereTo } from './huntingMarks';
import type { Landmarks, Sight } from './landmarks';
import { PlaceNames, titled } from './placeNames';
import type { Near } from './placeNames';
import type { RoundMapView } from './roundMapView';
import type { WorldFight } from './worldFight';

/** How often the place is asked for (ms), and how often a new one is to be told before it counts. */
const ASK = 400;
const SURE = 3;

/** What the walk knows each frame. */
export interface Walked {
  readonly sky: SkyView | null;
  readonly eye: Readonly<Vec3d>;
  /** Where one stands, a unit direction, and whether one swims there. */
  readonly spot: Readonly<Vec3d>;
  readonly wet: boolean;
  /** The zone of the level map one is in, null for none. */
  readonly area: Pick<Area, 'name' | 'low' | 'high'> | null;
  /** The challenge under way, with the way to its goal (rad, clockwise from north; m). */
  readonly goal: (QuestView & { bearing: number; away: number }) | null;
}

export class WorldInterface extends GameInterface {
  private names: PlaceNames | null = null;
  private place = '';
  private round: readonly Near[] = [];
  private sights: readonly Sight[] = [];
  private grounds: readonly MarkView[] = [];
  /** The level one was last told for where to go. */
  private told = 0;
  private hunts: Pick<WorldFight, 'groundsNear' | 'playerClass'> | null = null;
  private next = { name: '', times: 0 };
  private asked = -Infinity;
  private walked!: Walked;
  private learning: WorldFight['learning'] | null = null;

  constructor(
    input: InputManager,
    keep: Keeper,
    skin: string | null,
    private readonly map: RoundMapView,
    private readonly others: Readonly<Record<string, string>>,
    private readonly keyLines: readonly KeyLine[],
    private readonly landmarks: Landmarks,
  ) {
    super(input, keep, skin);
  }

  /** The fight it is over, once that is there. */
  join(fight: WorldFight): void {
    this.over(fight, fight.company, {
      bag: fight.bag,
      train: (of) => fight.train(of),
      script: () => this.say('The group’s script is on the proving ground for now.'),
      others: this.others,
      keyLines: this.keyLines,
    });
    this.learning = fight.learning;
    this.hunts = fight;
    this.shown = false;
  }

  /** Another world is shown. */
  open(graph: WorldGraph): void {
    this.names = new PlaceNames(graph);
    this.map.forget();
    this.told = 0;
    this.place = '';
    this.next = { name: '', times: 0 };
    this.asked = -Infinity;
  }

  /** Looks where one is, now and then, and says so when that has another name. */
  private lookRound({ spot, wet }: Walked, ms: number): void {
    if (!this.names || ms - this.asked < ASK) return;
    this.asked = ms;
    const { name, round } = this.names.at(spot, wet);
    this.round = round;
    this.sights = this.landmarks.near(spot);
    this.hunt(spot);
    if (name === this.place) return void (this.next = { name: '', times: 0 });
    // Along a border the name would flicker.
    this.next = { name, times: name === this.next.name ? this.next.times + 1 : 1 };
    if (this.place && this.next.times < SURE) return;
    const first = !this.place;
    this.place = name;
    if (name && !first) this.say(`You enter ${name}.`, 'place');
  }

  /** Marks the grounds one knows of, and says at each new level where to go. */
  private hunt(spot: Readonly<Vec3d>): void {
    const { hunts } = this;
    if (!hunts) return;
    const { level } = hunts.playerClass;
    const near = hunts.groundsNear(spot);
    this.grounds = groundMarks(near, spot, level);
    if (level === this.told) return;
    const words = whereTo(near, spot, level);
    if (!words) return;
    this.told = level;
    this.say(words, 'lesson');
  }

  /** Draws it over a frame of the walk; `now` in ms. */
  frame(walked: Walked, forward: Readonly<Vec3d>, now: number): void {
    if (!this.ui || this.ui.el.hidden) return;
    this.walked = walked;
    this.lookRound(walked, now);
    this.draw(forward, now);
  }

  protected here(): Here {
    const { walked } = this;
    const { goal, area } = walked;
    const marks: MarkView[] = this.round.map((n) => ({
      kind: 'place',
      bearing: n.bearing,
      away: n.away,
      label: `${n.name} · ${distanceText(n.away)}`,
    }));
    for (const { kind, tag, name, bearing, away } of this.sights)
      marks.push({ kind, tag, bearing, away, label: `${titled(name)} · ${distanceText(away)}` });
    marks.push(...this.grounds);
    if (goal)
      marks.push({
        kind: 'goal',
        bearing: goal.bearing,
        away: goal.away,
        label: `${goal.name} · ${distanceText(goal.away)}`,
      });
    return {
      zone: area ? titled(area.name) : this.place,
      place: area ? [this.place, levelsText(area)].filter(Boolean).join(' · ') : '',
      marks,
      quests: goal ? [goal] : [],
      sample: false,
      sky: walked.sky,
      map: this.ui!.layout.windows.map.shown
        ? this.map.view(walked.spot, this.ui!.layout.zoom, 1000 * this.now)
        : null,
    };
  }

  protected override get learned(): LearnedView | null {
    return this.learning?.view ?? null;
  }

  protected heading(forward: Readonly<Vec3d>): number {
    return headingOf(this.walked.eye, forward);
  }
}
