/**
 * The heroes in the shell (WP-3.37, P-097): the list on the start screen, the one that walks, and its way
 * into the world and back into its record. The shell says where its walk is and takes a hero to a place;
 * what is kept and when is the keeper's (`keeper.ts`).
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import { GENERATOR_VERSION } from '@nickelm/wanderglobe/world';
import { defaultPlayer, playerOf, recordOf } from '../../game/character/player';
import type { PlayerCharacter } from '../../game/character/player';
import type { Pack } from '../../game/finds';
import { LEVELS } from '../../game/classes';
import type { ClassId } from '../../game/classes';
import { pointsLeft } from '../../game/rules';
import type { Given } from '../../game/rules';
import { POINTS_VERSION, trainingOf, wakesAt } from '../../game/hero';
import type {
  BarsPart,
  HeroRead,
  HeroRecord,
  PointsPart,
  Realm,
  Start,
  Towns,
  TrainingPart,
} from '../../game/hero';
import { historyKey } from '../../history/version';
import {
  characterIsMade,
  currentCharacter,
  onCharacterChange,
  setCurrentCharacter,
} from '../character/current';
import { firstLine } from '../proving/classRow';
import { HeroBox } from './heroBox';
import type { HeroBoxEvents } from './heroBox';
import { HeroKeeper, worldIsNew } from './keeper';
import type { Look } from './keeper';
import { LastWords } from './lastWord';
import type { HeroStore } from './store';
import type { WorldClocks } from './worldClock';

/** The class the creator begins with, and who hears which it became and how its points were given. */
export interface ClassAsked {
  class: ClassId;
  /** Before the class is chosen it is asked for a base alone, and afterwards for none. */
  level: number;
  /** A hero that is being made. */
  fresh?: boolean;
  /** The points it has given out, where it may still give them otherwise. */
  given?: Given;
  chose?(id: ClassId, given: Given | null): void;
}
/** What the creator offers first: dependable, and the first to be played (P-097). */
const FIRST_CLASS: ClassId = 'tank';

export interface HeroesHost {
  /** The start screen's box for them. */
  box: HTMLElement;
  /** How the hero and its place are now, null where that is not to be kept. */
  look: Look;
  /** What the hero carries besides what it wears, a fight or not; none on a page without one. */
  pack(): Pack | undefined;
  /** The walk is a visit from here on. */
  visits(): void;
  /** Gives the page's fighter a hero's class, level and bars. */
  train(training: TrainingPart | null, points: PointsPart | null, bars: BarsPart | null): void;
  /** What the browser had of a class and bars before there were heroes. */
  before(): { training?: TrainingPart; bars?: BarsPart };
  /** Opens the creator on the current character; asks for a class only where one may be chosen. */
  creator(accept: string, of?: ClassAsked): Promise<'taken' | 'back' | 'failed'>;
  /** Opens the hero's world and puts it at its place, or leaves it to `wake` where that world is new. */
  enter(hero: HeroRecord, anew: boolean): void;
  /** Puts the hero down at a village's middle. */
  put(dir: Vec3d, hero: HeroRecord): void;
  save(name: string, text: string): void;
  say(text: string): void;
}

const clone = (x: unknown) => JSON.stringify(x);

export class Heroes {
  readonly keeper: HeroKeeper;
  private readonly screen: HeroBox;
  private readonly words = new LastWords();
  /** Somebody else has the body now: a saved walk's character, or one being made. */
  private guest = false;
  /** A hero whose world is made anew, until it is known where it wakes. */
  private waking: HeroRecord | null = null;
  /** Settles once the stored heroes are read. */
  readonly ready: Promise<void>;
  /** What a list of them may ask for: the start screen's, and the first screen's (`first/`). */
  readonly does: HeroBoxEvents;
  /** Called with them whenever they have changed; none on a page without a first screen. */
  onList: ((heroes: readonly (HeroRead & { id: string })[]) => void) | null = null;

  constructor(
    private readonly store: HeroStore,
    private readonly clocks: WorldClocks,
    private readonly host: HeroesHost,
    recalled: Promise<unknown>,
  ) {
    this.keeper = new HeroKeeper(
      store,
      host.look,
      (t) => host.say(t),
      undefined,
      ({ world, time }) =>
        void clocks
          .set(world.params.seed, time)
          .catch((e: unknown) => console.warn('The world’s clock was not kept', e)),
    );
    this.does = {
      goOn: (id) => void this.goOn(id).catch(this.failed),
      make: () => void this.make('Make this hero').catch(this.failed),
      looks: () => void this.looks().catch(this.failed),
      save: (id) => void this.toFile(id).catch(this.failed),
      read: (file) => void this.fromFile(file).catch(this.failed),
      remove: (id) => this.remove(id).catch(this.failed),
      copies: (id) => store.copiesOf(id).catch(() => []),
      gone: () => store.gone().catch(() => []),
      restore: (copy) =>
        void store
          .restore(copy)
          .then((r) => (r.ok ? this.choose(r.hero) : host.say(r.reason)))
          .catch(this.failed),
    };
    this.screen = new HeroBox(host.box, this.does);
    onCharacterChange((c) => {
      const { hero } = this.keeper;
      const now = recordOf(c);
      if (this.guest || !hero || clone(now) === clone(hero.character)) return;
      void this.keeper.dress(now, this.host.pack()).then(() => this.list());
    });
    this.ready = this.begin(recalled).catch(this.failed);
  }

  private readonly failed = (e: unknown): void => {
    console.warn('The heroes', e);
    this.host.say('The heroes of this browser could not be read or written (see the console).');
  };

  /** Takes up the hero played last; where there never was one, whoever the player had before. */
  private async begin(recalled: Promise<unknown>): Promise<void> {
    for (const word of this.words.take()) {
      const place = (await this.store.hear(word))?.place;
      if (place) await this.clocks.set(place.world.params.seed, place.time);
    }
    const all = await this.store.all();
    await recalled;
    const last = all.find((h) => h.ok);
    if (last?.ok) this.wear(last.hero);
    else if (characterIsMade() && all.length === 0 && (await this.store.gone()).length === 0)
      await this.keeper.make(recordOf(currentCharacter()), this.host.before());
    await this.list();
  }

  get hero(): Readonly<HeroRecord> | null {
    return this.keeper.hero;
  }

  /** Makes the hero the one that walks: its looks, and nobody else's. */
  private wear(hero: HeroRecord): void {
    this.keeper.take(hero);
    this.waking = null;
    this.guest = true;
    setCurrentCharacter(playerOf(hero.character));
    this.guest = false;
  }

  /** Lists them anew, on every screen that does. */
  async list(): Promise<void> {
    const all = await this.store.all();
    this.screen.set(all, this.hero?.id ?? null);
    this.onList?.(all);
  }

  /** Makes this one the hero that walks, without going anywhere. False if it cannot be read. */
  async take(id: string): Promise<boolean> {
    if (id === this.hero?.id) return true;
    const read = await this.store.get(id);
    if (read?.ok) await this.choose(read.hero);
    return read?.ok === true;
  }

  private async choose(hero: HeroRecord): Promise<void> {
    await this.keeper.leave();
    this.wear(hero);
    await this.list();
  }

  /** Before a walk from the start screen: makes a hero if there is none. False if the player went back. */
  async walks(): Promise<boolean> {
    await this.ready;
    const { hero } = this;
    if (!hero) return (await this.make('Enter the world')) !== 'back';
    // After a saved walk of somebody else, its own looks again.
    if (this.guest) this.wear(hero);
    return true;
  }

  /** Opens the creator for another hero, who then is the one that walks. */
  async make(accept: string): Promise<'taken' | 'back' | 'failed'> {
    await this.ready;
    await this.keeper.leave();
    const was = this.hero;
    const other = currentCharacter();
    const guest = this.guest;
    this.guest = true;
    if (was) setCurrentCharacter(defaultPlayer());
    let id = FIRST_CLASS;
    let given: Given = {};
    const r = await this.host.creator(accept, {
      class: id,
      level: 1,
      fresh: true,
      chose: (c, points) => {
        id = c;
        given = points ?? {};
      },
    });
    if (r === 'taken') {
      await this.keeper.make(recordOf(currentCharacter()), {
        training: this.trained(id, 1),
        points: { v: POINTS_VERSION, given },
      });
      this.guest = false;
      await this.list();
    } else {
      if (was) setCurrentCharacter(other);
      this.guest = guest;
    }
    return r;
  }

  private async looks(): Promise<void> {
    if (!(await this.walks())) return;
    const { hero } = this;
    const { class: was, level } = hero?.training ?? { class: FIRST_CLASS, level: 1 };
    const had = hero?.points?.given ?? {};
    let id = was;
    let given: Given = had;
    const chose = (c: ClassId, points: Given | null) => {
      id = c;
      given = points ?? had;
    };
    // Until the class is chosen the points may be given anew, and later as long as some are left.
    const may = level <= LEVELS.classAt || pointsLeft(had) > 0;
    const asked = { class: was, level, chose, ...(may ? { given: had } : {}) };
    if ((await this.host.creator('Save', asked)) !== 'taken') return;
    if (id === was && clone(given) === clone(had)) return;
    const training = id === was && hero?.training ? hero.training : this.trained(id, level);
    await this.keeper.become(training, { v: POINTS_VERSION, given });
    // Who stands in the world already is of it at once.
    if (this.keeper.onJourney) this.arm();
    await this.list();
  }

  private trained(id: ClassId, level: number): TrainingPart {
    return trainingOf({ class: id, level, trains: firstLine(id) });
  }

  /** Plays a hero from where it stands; one that has not begun is chosen only. */
  async goOn(id: string): Promise<void> {
    const read = await this.store.get(id);
    if (!read?.ok) return this.host.say(read ? read.reason : 'That hero is not here any more.');
    if (read.notes.length) console.info(`The hero: ${read.notes.join('; ')}.`);
    await this.choose(read.hero);
    const { place: left } = read.hero;
    if (!left) return;
    // The world has gone on with whoever played in it since.
    const time = (await this.clocks.at(left.world.params.seed)) ?? left.time;
    const place = { ...left, time };
    const hero = { ...read.hero, place };
    const anew = worldIsNew(place, { generator: GENERATOR_VERSION, history: historyKey() });
    this.waking = anew ? hero : null;
    this.host.enter(hero, anew);
  }

  /**
   * Called as a world is there, and again once its realms are laid out (`starts`): wakes a hero whose world
   * was made anew.
   */
  wake(towns: Towns, starts: readonly Start[] | null): void {
    const hero = this.waking;
    if (!hero?.place) return;
    const at = wakesAt(hero.place, hero.realm, towns, starts);
    if (!at) {
      if (starts) this.waking = null;
      else this.host.say('The world has changed: looking for a village to wake in…');
      return;
    }
    this.waking = null;
    this.host.put(at.dir, hero);
    this.host.say(at.say);
  }

  /** The world goes, and `own` if it goes for the hero's own. */
  worldGoes(own: boolean): void {
    void this.keeper.leave();
    if (!own) this.waking = null;
  }

  /** The walk that begins now is the hero's own. */
  setOut(realm?: Realm, anew = false): void {
    const { hero } = this;
    if (!hero) return;
    this.keeper.set(realm, anew ? 'before the world changed' : 'before this visit');
    void this.keeper.keep().then(() => this.list());
  }

  /** The walk that begins now is a visit; `guest` where it brings a character of its own. */
  visit(guest = false): void {
    this.waking = null;
    if (guest) this.guest = true;
    void this.keeper.leave().then(() => this.list());
    this.host.visits();
  }

  /** Wears something on a visit, which the hero does not keep. */
  tries(c: PlayerCharacter): void {
    this.guest = true;
    setCurrentCharacter(c);
  }

  /** The class and bars the hero's walk begins with. */
  arm(): void {
    const { hero } = this;
    if (hero) this.host.train(hero.training ?? null, hero.points ?? null, hero.bars ?? null);
  }

  /** The page is hidden or closes: the hero as it is, at once, and into the database if there is time. */
  leaving(): void {
    const last = this.keeper.asItIs();
    if (!last) return;
    this.words.set(last.hero, last.known);
    void this.keeper.keep();
  }

  /** For the creator over the walk, which changes looks alone: the class that says of which peoples. */
  get calling(): ClassAsked | undefined {
    const t = this.guest ? undefined : this.hero?.training;
    return t && { class: t.class, level: Math.max(t.level, LEVELS.classAt + 1) };
  }

  /** Keeps the hero now, and says so. */
  async keep(): Promise<void> {
    const name = this.hero?.character.appearance.name;
    if (await this.keeper.keep()) this.host.say(`${name} is kept.`);
    else if (this.keeper.onJourney) this.host.say('Not in a fight.');
    await this.list();
  }

  private async toFile(id: string): Promise<void> {
    if (id === this.hero?.id) await this.keeper.keep();
    const text = await this.store.file(id);
    const read = await this.store.get(id);
    if (text === null || !read?.ok) return;
    const name = read.hero.character.appearance.name.replace(/[^\p{L}\p{N}]+/gu, '-');
    const level = read.hero.training?.level;
    this.host.save(`${name || 'hero'}${level ? `-level-${level}` : ''}.nornir.json`, text);
  }

  private async fromFile(file: File): Promise<void> {
    const read = await this.store.take(await file.text());
    if (!read.ok) return this.host.say(read.reason);
    await this.choose(read.hero);
    this.host.say(`${read.hero.character.appearance.name} is here.`);
  }

  private async remove(id: string): Promise<void> {
    if (id === this.hero?.id) {
      await this.keeper.leave();
      this.keeper.take(null);
    }
    await this.store.remove(id);
    if (!this.hero) {
      const next = (await this.store.all()).find((h) => h.ok);
      if (next?.ok) this.wear(next.hero);
    }
    await this.list();
  }
}
