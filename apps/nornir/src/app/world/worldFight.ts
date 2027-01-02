/**
 * The fight in the walk (WP-3.22b): the player's fight (`proving/fight.ts`) with its foes, where the walk
 * goes. Its bodies stand on the walk's ground, among the world's obstacles and by its line of sight; the
 * figures hang in the world view's scene, in its light.
 *
 * - **Who is there** is not decided here: `groups` brings who is asked for and takes them away again.
 * - **A frame.** The page tells what was pressed (`take`) and, before the walk's own steps, where the player
 *   is to go (`steer`). The walk's play then steps the rules (`step`, `ChallengePlay`): a card that holds
 *   the clock holds the fight, and so does the map. `place` puts everybody before the eye as the world is
 *   drawn, `after` the numbers over it.
 * - **The player** is one body in the rules for the whole visit: `fresh` makes it whole for a new walk, a
 *   new attempt or a rise.
 */
import type { PerspectiveCamera, WebGPURenderer } from 'three/webgpu';
import { Quaternion } from 'three/webgpu';
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { Rng, WorldSeed } from '@nickelm/wanderglobe/core';
import type { ObstacleField } from '@nickelm/wanderglobe/query';
import type { ChaseCamera, WorldScene } from '@nickelm/wanderglobe/render';
import type { Walker } from '@nickelm/wanderglobe/reference';
import { LEVELS } from '../../game/classes';
import type { CharacterController } from '../../game/character/controller';
import { querySight } from '../../game/combat';
import { groundsNear, Wake } from '../../game/director';
import type { GroundNear, Haunt, Haunts, Land, SheetPlace } from '../../game/director';
import { Learning, LogBook } from '../../game/hero';
import type { HeroRecord, Lesson } from '../../game/hero';
import { peopleById } from '../../game/character/peoples';
import type { CombatEvent } from '../../game/combat';
import { deriveStyle, partCatalog, phonemeNameSource } from '../../game/items';
import type { Item, Part, PartCatalog } from '../../game/items';
import type { PlayBody } from '../challenge/play';
import { loadCharacterAssets } from '../character/assets';
import { currentCharacter, onCharacterChange, setCurrentCharacter } from '../character/current';
import type { PlayerCharacter } from '../../game/character/player';
import type { CharacterFigure } from '../character/figure';
import type { PlayerFigure } from '../character/player';
import type { SurfaceSource } from '../character/sharedSurface';
import type { Action } from '../input/actions';
import type { ChaseControls, Steer } from '../input/chaseControls';
import type { InputManager } from '../input/inputManager';
import type { MessageKind } from '../interface/talk';
import type { BarsHost } from '../proving/barsView';
import { Bag } from '../proving/bag';
import { AnimalFigures } from '../proving/animals';
import type { ClassStore } from '../proving/classStore';
import { Fight, PLAYER } from '../proving/fight';
import type { Trained } from '../proving/fight';
import { FightingHero } from '../proving/fightingHero';
import { FightTraces } from '../proving/fightTraces';
import { FoeHost } from '../proving/foeHost';
import type { FoesGround } from '../proving/foeHost';
import type { Company } from '../proving/gameInterface';
import { Pursuing } from '../proving/pursuing';
import type { Led } from '../proving/pursuing';
import { TargetMark } from '../proving/targetMark';
import { WolfHost } from '../proving/wolfHost';
import type { WalkGround } from '../walkGround';
import { Bundles } from './bundles';
import { CampFires } from './campFires';
import { Crowd } from './crowd';
import { HeroFinds } from './heroFinds';
import { holds, WorldGroups } from './worldGroups';
import type { WorldGroup } from './worldGroups';
import { worldLit } from './worldLit';

/** How much ground the target's ring lies on, from its middle (m). */
const RING = 0.6;
/** The sun this far under the horizon (sine of its height) makes it night for the foes. */
const DARK = -0.05;

/** Slower than this one stands (m/s). */
const STILL = 0.5;

/** What the fight asks of the page. */
export interface FightPage {
  globe: Pick<WorldScene, 'actors' | 'lighting' | 'chase' | 'sun' | 'effects'> & {
    readonly camera: PerspectiveCamera;
    readonly obstacles: ObstacleField;
  };
  renderer: WebGPURenderer;
  radius: number;
  seed: WorldSeed;
  walk: WalkGround;
  walker: Walker<CharacterController>;
  hero: PlayerFigure;
  /** The characters' one surface. */
  surface: SurfaceSource;
  input: InputManager;
  controls: ChaseControls;
  bars: BarsHost;
  /** What the player is, kept in the browser. */
  classes: ClassStore;
  trained: Trained;
  say(text: string, kind?: MessageKind): void;
  /** Whether the hero is on its journey, and what it learns is its own. */
  onJourney(): boolean;
  /** The hero has risen a level. */
  rose(level: number): void;
  /** The player puts on something that is there for trying only. */
  tries(c: PlayerCharacter): void;
  /** It has found gear. */
  found(gear: readonly Item[]): void;
  /** The names of the towns round here, for what is called after one. */
  towns(): readonly string[];
}

/** Who lives round here: the sheet's, which knows its places, or any other haunts. */
type Lives = Pick<Haunts, 'near'> &
  Partial<Pick<Land, 'fires' | 'foundAt' | 'grounds' | 'placeOf'>>;

export class WorldFight extends Fight implements PlayBody {
  readonly wolves: WolfHost;
  readonly foes: FoeHost;
  /** Who comes and goes. */
  readonly groups: WorldGroups;
  /** Many animals at once, where they are to be measured (WP-3.42). */
  readonly crowd: Crowd;
  readonly bag = new Bag({
    character: currentCharacter,
    // What one tries on a visit is not the hero's.
    change: (c) => (this.page.onJourney() ? setCurrentCharacter(c) : this.page.tries(c)),
  });
  /** What the interface asks of everybody. */
  readonly company: Company;
  readonly pursuing: Pursuing;
  private readonly hero: FightingHero;
  private readonly traces: FightTraces;
  private readonly mark = new TargetMark();
  private readonly turned = new Quaternion();
  private readonly body: Led;
  private pressed: ReadonlySet<Action> = new Set();
  private picks: readonly { x: number; y: number }[] = [];
  /** The world is not walked in: the map lies over it, or the main window. */
  paused = false;
  killer: string | null = null;
  private wake: Wake<WorldGroup> | null = null;
  private lives: Lives | null = null;
  /** What the hero learns on its way (WP-3.38). */
  readonly learning = new Learning({
    on: () => this.page.onJourney(),
    level: () => this.playerClass.level,
    rise: (level) => {
      this.train({ ...this.playerClass, level });
      const me = this.combat.get(PLAYER);
      me.health = me.full;
      this.page.rose(level);
    },
  });
  /** What it did, evening by evening (WP-3.39). */
  readonly log = new LogBook(() => Date.now() / 1000);
  /** What foes leave it, and what it carries. */
  readonly finds: HeroFinds;
  private readonly bundles: Bundles;
  private catalog: PartCatalog | null = null;
  private seed: WorldSeed = '';
  private realm = '';
  /** Where it stood at the step before, to tell walking from standing. */
  private readonly stoodAt = new Vec3d();
  /** The place of the sheet it stands in. */
  private within: SheetPlace | null = null;
  private fires: CampFires | null | undefined = null;

  constructor(private readonly page: FightPage) {
    super(
      page.radius,
      page.globe.camera,
      { seed: page.seed, attempt: 1, touch: false, styles: 'lines', bars: page.bars },
      // The walk's own card raises the player.
      () => undefined,
    );
    const { globe, walk, walker, radius, seed } = page;
    const { combat } = this;
    combat.sight = (a, b) => (walk.query ? querySight(walk.query)(a, b) : true);
    this.body = {
      controller: walker.body,
      // The walker hands its own input on at each of its steps.
      run: (forward) => void Object.assign(walker.input, { forward, right: 0, turn: 0, run: true }),
    };

    const relight = worldLit(globe.lighting);
    this.traces = new FightTraces(combat);
    const { traces } = this;
    this.hero = new FightingHero(
      combat,
      PLAYER,
      () => page.hero.actor,
      (dust) => {
        relight(dust);
        globe.actors.add(dust);
      },
    );
    this.hero.trace = traces.actor(PLAYER);

    const ground: FoesGround = { ...walk.ground, radius };
    const obstacles = globe.obstacles;
    this.wolves = new WolfHost(ground, combat, { seed, attempt: 1, obstacles, relight }, (w) =>
      figures.figure(w),
    );
    const figures = new AnimalFigures(this.wolves, import.meta.env.BASE_URL);
    this.foes = new FoeHost(ground, combat, {
      seed,
      attempt: 1,
      obstacles,
      floorAt: (d, feet, reach) => walk.query?.floorAt(d, feet, reach)?.floor ?? null,
      assets: () => loadCharacterAssets(),
      surface: page.surface,
      relight,
      trace: traces.actor,
    });
    const { wolves, foes } = this;
    this.groups = new WorldGroups(wolves, foes, {
      query: () => walk.query,
      ready: (d) => walk.laid(d),
      first: (animal) => void figures.load(animal),
    });
    this.crowd = new Crowd(this.groups, radius);
    this.bundles = new Bundles(relight);
    this.finds = new HeroFinds(
      {
        bag: this.bag,
        log: this.log,
        finder: () => {
          const { appearance, equipment } = currentCharacter();
          const { people } = appearance;
          return {
            of: { ...this.playerClass, people },
            people: peopleById(people)!,
            wears: equipment,
          };
        },
        makers: () => this.makers(),
        say: page.say,
        worth: (gear) => page.found(gear),
      },
      radius,
    );
    const figure = () => page.hero.figure !== null;
    const mine = (id: string) => id === PLAYER && figure();
    const drawnFeet = (id: string) =>
      mine(id) ? this.hero.feet : (foes.feetOf(id) ?? wolves.feetOf(id));
    const drawnTall = (id: string) => (mine(id) ? page.hero.capsule.height : undefined);
    traces.drawn.push(drawnFeet);
    traces.sized.push((id) => (mine(id) ? page.hero.capsule : undefined));
    this.hud.tallOf = drawnTall;
    this.hunters.push(traces, wolves, foes);
    this.hud.moodOf = (id) => foes.moodOf(id);
    globe.actors.add(
      this.mark.group,
      wolves.group,
      foes.group,
      traces.traces.group,
      this.bundles.group,
    );
    this.company = {
      feetOf: drawnFeet,
      tallOf: drawnTall,
      hides: (id) => foes.hides(id),
      leads: (id) => wolves.rules.all.some((w) => w.leader && w.id === id),
      calm: (id) => this.temperOf(id) === 'neutral',
    };

    this.pursuing = new Pursuing(
      this,
      this.body,
      page.input,
      page.controls,
      globe.chase as ChaseCamera,
      page.say,
    );
    this.onGo = (how, id) => this.pursuing.go(how, id);
    this.goes = () => this.pursuing.now;
    this.onSay = page.say;

    this.ready = 'gear';
    super.train(page.trained);
    this.arm(currentCharacter());
    onCharacterChange((c) => this.arm(c));
    void fetch(`${import.meta.env.BASE_URL}characters/manifest.json`)
      .then((r) => r.json())
      .then((m: { parts: readonly Part[] }) => {
        this.catalog = partCatalog(m.parts);
        this.bag.fill(this.catalog);
      })
      .catch((e: unknown) => console.warn('An empty bag:', e));
  }

  /**
   * A hero sets out in this world, or null where the walk is no hero's. On its journey it has what it has
   * found; on any other walk the best gear of its level (D-1441).
   */
  sets(hero: Readonly<HeroRecord> | null, seed: WorldSeed): void {
    this.ready = hero ? 'none' : 'gear';
    if (!hero) return this.finds.end();
    [this.seed, this.realm] = [seed, hero.realm ?? 'norse'];
    this.learning.begin(String(seed), hero.learned);
    this.log.begin(hero.log);
    this.finds.begin(seed, hero.id, hero.pack);
  }

  private makers() {
    const { catalog, seed, realm } = this;
    const towns = this.page.towns();
    const spoken = phonemeNameSource(seed, realm);
    return (
      catalog && {
        catalog,
        style: deriveStyle(seed, realm),
        names: towns.length
          ? {
              ...spoken,
              place: (r: Rng) => r.pick(towns),
              epithet: (r: Rng) => `of ${r.pick(towns)}`,
            }
          : spoken,
      }
    );
  }

  /** Who lives round here, or nobody (`Wake`): they come as the hero nears them. */
  populate(haunts: Lives | null): void {
    this.lives = haunts;
    this.within = null;
    this.wake?.clear();
    this.fires?.clear();
    this.fires =
      haunts?.fires && new CampFires(haunts.fires, this.page.globe.effects, this.page.radius);
    this.wake = haunts && new Wake(haunts, this.groups, this.page.radius);
  }

  /** Whether who is there attacks unasked now; null for who is not. */
  temperOf(id: string): 'hostile' | 'neutral' | null {
    if (!this.combat.fighters.has(id) || id === PLAYER) return null;
    const foe = this.foes.entries.get(id)?.foe;
    // A bjära runs from everybody and bites only when it is cornered.
    const calm = foe && (foe.kind.id === 'bjara' || !this.foes.rules.hunts(foe));
    return this.wolves.temperOf(id) ?? (calm ? 'neutral' : 'hostile');
  }

  override train(of: Trained): void {
    super.train(of);
    this.page.classes.write(of);
  }

  /** Nobody is there any more: another world is opened, or none. */
  empty(): void {
    this.combat.clear(PLAYER);
    this.pursuing.end();
    this.crowd.clear();
    this.wolves.clear();
    this.foes.clear();
    this.traces.clear();
    this.groups.forget();
    this.finds.end();
    this.bundles.show([]);
    this.wake = null;
    this.lives = null;
    this.within = null;
    this.fires?.clear();
    this.fires = null;
  }

  // ---- The page's frame.

  /** What was pressed and clicked in this frame. */
  take(pressed: ReadonlySet<Action>, picks: readonly { x: number; y: number }[]): void {
    this.pressed = pressed;
    this.picks = picks;
  }

  /** Where the player goes, after its own keys and before the walk's steps. */
  steer(dt: number, by: Steer, pressed: ReadonlySet<Action>): void {
    this.pursuing.heed(by, pressed);
    this.pursuing.frame(dt);
  }

  // ---- The walk's play (`PlayBody`).

  step(dt: number): void {
    const { pressed, picks } = this;
    this.take(new Set(), []);
    if (this.paused) return;
    const { spot } = this.page.walker;
    this.groups.step();
    this.crowd.step();
    this.foes.night = this.wolves.rules.night = spot.dot(this.page.globe.sun) < DARK;
    this.wake?.step(this.combat.time, spot.x, spot.y, spot.z);
    const { query } = this.page.walk;
    if (query) this.fires?.step(this.combat.time, spot, query, this.groups);
    this.frame(dt, this.body, pressed, picks);
    this.find(spot);
    if (!this.page.onJourney()) return;
    const me = this.combat.get(PLAYER);
    this.finds.step(spot, this.combat.time, me.dead);
    this.bundles.show(this.finds.lying.all);
    const went = spot.distanceTo(this.stoodAt) * this.page.radius;
    this.stoodAt.copy(spot);
    const doing = me.inCombat ? 'fighting' : went > STILL * dt ? 'walking' : 'still';
    this.log.pass(dt, doing, this.playerClass.level);
  }

  /** Runs what may teach something that counts once; whether it did. */
  private first(teach: () => readonly Lesson[]): boolean {
    const before = this.learning.learned.done.length;
    this.tell(teach());
    return this.learning.learned.done.length > before;
  }

  /** The grounds the hero knows of round here, the nearest first (WP-3.41). */
  groundsNear(spot: Readonly<Vec3d>): readonly GroundNear[] {
    const known = (id: string) => this.learning.knows(id);
    const { radius } = this.page;
    return groundsNear(this.lives?.grounds ?? [], spot, this.playerClass.level, known, radius);
  }

  /** Learns of the place one comes to, the first time. */
  private find(spot: Readonly<Vec3d>): void {
    const at = this.playerDead ? null : (this.lives?.foundAt?.(spot) ?? null);
    if (at && at !== this.within) {
      const lesson = () => this.learning.at(at.id, `You find a place: ${at.title}`);
      if (this.first(lesson)) this.log.found(at.title);
    }
    this.within = at;
  }

  private hauntOf(id: string): Haunt | null {
    for (const { haunt, group } of this.wake?.awake.values() ?? [])
      if (holds(group, id)) return haunt;
    return null;
  }

  private tell(lessons: readonly Lesson[]): void {
    for (const { text, points, rose } of lessons) {
      this.page.say(`${text}. ${points} experience.`, 'lesson');
      if (rose)
        this.page.say(
          rose === LEVELS.classAt
            ? `You are level ${rose} now and may choose your class: the map (M), then Class.`
            : `You are level ${rose} now.`,
          'lesson',
        );
    }
  }

  /** What the fall of a foe teaches. */
  private felled({ id, shares }: Extract<CombatEvent, { type: 'death' }>): void {
    const { spec } = this.combat.get(id);
    if (spec.side === 'player' || spec.level === undefined) return;
    const haunt = this.hauntOf(id);
    const place = haunt && this.lives?.placeOf?.(haunt.id);
    const share = shares[PLAYER] ?? 0;
    const { name, level } = spec;
    const own = this.playerClass.level;
    const lesson = () => this.learning.felled(name, level, share, place?.leads);
    if (this.first(lesson)) this.log.did(`The first fall of ${place?.title ?? name}`);
    if (!haunt || share <= 0 || !this.page.onJourney()) return;
    this.log.felled(haunt.kind, { name, level, own });
    const on = this.company.feetOf(id);
    if (on)
      this.finds.fell(id, { name, kind: haunt.kind, level }, on, this.combat.time, place?.find);
  }

  fresh(): void {
    this.pursuing.end();
    if (this.playerDead) this.revive();
    this.combat.mend(PLAYER);
    this.combat.clear(PLAYER);
    this.stand(this.body);
  }

  protected override showed(events: readonly CombatEvent[], dt: number): void {
    for (const e of events)
      if (e.type === 'death') {
        if (e.id !== PLAYER) this.felled(e);
        else {
          this.killer = e.by && e.by !== PLAYER ? this.combat.get(e.by).name : null;
          if (this.page.onJourney()) this.log.fell(this.killer ?? 'nobody');
        }
      }
    this.hero.frame(this.page.walker.body, dt);
  }

  /** The player's figure acts what happened. */
  readonly act = (e: Readonly<CombatEvent>): void => this.hero.take(e);

  /** What the player's figure looks at. */
  get looksAt(): Vec3d | null {
    return this.hero.looksAt;
  }

  /** The player's figure stands here now. */
  stood(f: CharacterFigure, feet: Readonly<Vec3d>, up: Readonly<Vec3d>, on: Readonly<Vec3d>): void {
    this.hero.stood(f, feet, up, on, this.turned);
  }

  /** Puts everybody before the eye, once the player's figure is posed. */
  place(eye: Readonly<Vec3d>): void {
    this.hero.place(eye);
    for (const o of [this.wolves, this.foes, this.traces]) o.place(eye);
    this.bundles.place(eye, this.combat.time);
    const { target } = this.combat.get(PLAYER);
    const feet = target === null ? undefined : this.company.feetOf(target);
    if (target === null || !feet) return this.mark.place(null, eye, 0);
    const lies = this.page.walk.query?.slope(feet.clone().normalize(), { footprint: RING });
    const { spec, dead: fallen } = this.combat.get(target);
    const marked = {
      feet,
      radius: spec.radius,
      tall: spec.height,
      fallen,
      normal: lies?.normal ?? null,
    };
    this.mark.place(marked, eye, this.combat.time);
  }

  /** The numbers over the frame just drawn; none while the walk is not shown. */
  after(eye: Readonly<Vec3d>, shown: boolean): void {
    this.hud.el.hidden = !shown;
    if (shown) this.drawHud(eye);
  }
}
