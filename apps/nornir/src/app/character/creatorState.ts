/**
 * What the character creator edits (P-051), without the page: the looks, the starting clothes and
 * the way back. Every change goes through the appearance's own rules, so the state is always one
 * a save can hold.
 *
 * A dragged slider is one step of the undo: changes with the same `gesture` join until
 * `endGesture`.
 */
import { rng } from '@nickelm/wanderglobe/core';
import type { Rng, WorldSeed } from '@nickelm/wanderglobe/core';
import {
  appearanceChoices,
  clampAppearance,
  DEFAULT_NAME,
  NONE,
  randomAppearance,
  typicalLook,
} from '../../game/character/appearance';
import type { Appearance, AvailableParts } from '../../game/character/appearance';
import { defaultPlayer } from '../../game/character/player';
import type { PlayerCharacter } from '../../game/character/player';
import { callingsOf, CLASSES, LEVELS, mayBe, peoplesFor } from '../../game/classes';
import type { ClassId } from '../../game/classes';
import { evenly, give } from '../../game/rules';
import type { AttributeId, Given } from '../../game/rules';
import { peopleById, PEOPLES } from '../../game/character/peoples';
import type { BodyFrame, People } from '../../game/character/peoples';
import {
  defaultStart,
  fitEquipment,
  fitStart,
  NOTHING,
  STARTING_DYES,
  startingArms,
  startingChoiceOf,
  startingEquipment,
  startingMaterials,
  startingSets,
} from '../../game/items';
import type { Equipment, PartCatalog, StartingChoice, StartingDye } from '../../game/items';

/** A part of an appearance, down to the single numbers. */
export type Patch<T> = { [K in keyof T]?: T[K] extends readonly unknown[] ? T[K] : Patch<T[K]> };

interface Snapshot {
  look: Appearance;
  /** The starting clothes, or null for gear that came from elsewhere. */
  start: StartingChoice | null;
  gear: Equipment;
  /** The class, null where nobody asks for one. */
  of: ClassId | null;
  /** The points given to the attributes, null where there are none to give. */
  given: Given | null;
}

/** What is known of the hero beside its character. */
export interface Hero {
  level: number;
  /** Its points so far; none where they are not to be changed. */
  given?: Given;
}

/** The points a class is given unless the player gives them otherwise: on what it grows by. */
export const suggested = (id: ClassId): Given => evenly(CLASSES[id].grows);

/** What a new hero of a class carries (`STARTING_ARMS`), unless the player picks something else. */
export const CLASS_ARMS: Readonly<Record<ClassId, string>> = {
  tank: 'shield',
  lightTank: 'dual',
  mage: 'staff',
  summoner: 'staff',
  priest: 'staff',
  shaman: 'staff',
  archer: 'bow',
  assassin: 'sword',
};

/** Whether the class itself is being chosen, and not only its base. */
const choosing = (h: Hero): boolean => h.level === LEVELS.classAt;
/** The class of the same base that a people may take up in place of `of`. */
const callingFor = (people: string, of: ClassId): ClassId | null =>
  callingsOf(people, CLASSES[of].base)[0] ?? null;

/** The most steps back. */
const UNDO_STEPS = 100;
/** The share of the bald heads drawn at random that stay so. */
const BALD_KEPT = 0.25;

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const isPlain = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
function merged(a: unknown, b: unknown): unknown {
  if (b === undefined) return a;
  if (!isPlain(a) || !isPlain(b)) return b;
  const out: Record<string, unknown> = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = merged(a[k], v);
  return out;
}

/** What a people's plain member looks like of its own (`typicalLook`), one key a choice. */
const TYPICAL = ['face', 'hairStyle', 'hairColor', 'facialHair', 'eyes'] as const;
type TypicalKey = (typeof TYPICAL)[number];
const typicalPatch = (key: TypicalKey, people: People, frame: BodyFrame): Patch<Appearance> => {
  const t = typicalLook(people, frame);
  if (key === 'hairStyle') return { hair: { style: t.hair.style } };
  if (key === 'hairColor') return { hair: { color: t.hair.color } };
  return { [key]: t[key] };
};
const touches = (key: TypicalKey, p: Patch<Appearance>): boolean =>
  key === 'hairStyle'
    ? p.hair?.style !== undefined
    : key === 'hairColor'
      ? p.hair?.color !== undefined
      : p[key] !== undefined;

export class CreatorState {
  private now: Snapshot;
  private readonly first: Snapshot;
  private readonly back: Snapshot[] = [];
  private readonly ahead: Snapshot[] = [];
  private gesture: string | null = null;
  /** What was last picked where there was a choice: a troll's one body forgets no hair. */
  private picked: Patch<Appearance> = {};
  private pickedSet: string | null = null;
  /** The looks the player has left alone: they follow the people and the body. */
  private readonly untouched = new Set<TypicalKey>();
  private draws = 0;

  /**
   * `parts` and `catalog` once the assets are loaded; until then the people's rules alone. `of` is the
   * class where one may be chosen; `fresh` is a character that is being made, and gets its class's arms.
   */
  constructor(
    from: PlayerCharacter,
    private readonly seed: WorldSeed,
    private parts?: AvailableParts,
    private catalog?: PartCatalog,
    of: ClassId | null = null,
    fresh = false,
    private readonly hero: Hero = { level: 1 },
  ) {
    const people =
      peopleById(from.appearance.people) ?? peopleById(defaultPlayer().appearance.people)!;
    this.now = {
      look: clampAppearance(from.appearance, people, parts),
      start: startingChoiceOf(from.equipment, people),
      gear: from.equipment,
      of,
      given: (of && fresh ? suggested(of) : hero.given) ?? null,
    };
    if (of && fresh) this.now = this.armed(of, null);
    const own = of && choosing(hero) && !mayBe(people.id, of) ? callingFor(people.id, of) : null;
    if (own) this.now = this.armed(own, of);
    this.first = this.now;
    const { look } = this.now;
    for (const key of TYPICAL)
      if (same(merged(look, typicalPatch(key, people, look.body.frame)), look))
        this.untouched.add(key);
    this.note();
  }

  /** Takes the asset table's lists; what is not there gives way to what is. */
  setAssets(parts: AvailableParts, catalog: PartCatalog): void {
    this.parts = parts;
    this.catalog = catalog;
    this.now = {
      ...this.now,
      look: clampAppearance(this.now.look, this.people, parts),
      gear: fitEquipment(this.now.gear, this.people, catalog).equipment,
    };
  }

  get appearance(): Appearance {
    return this.now.look;
  }

  get equipment(): Equipment {
    return this.now.gear;
  }

  get class(): ClassId | null {
    return this.now.of;
  }

  get given(): Given | null {
    return this.now.given;
  }

  /** The peoples one may be of: those of the class, and whatever one is already. */
  get peoples(): readonly People[] {
    const { of } = this.now;
    if (!of) return PEOPLES;
    const may = peoplesFor(of, this.hero.level);
    return PEOPLES.filter((p) => may.includes(p.id) || p.id === this.first.look.people);
  }

  get start(): StartingChoice | null {
    return this.now.start;
  }

  get people(): People {
    return peopleById(this.now.look.people)!;
  }

  get choices(): AvailableParts {
    return appearanceChoices(this.people, this.parts);
  }

  get sets(): ReturnType<typeof startingSets> {
    return startingSets(this.people, this.catalog);
  }

  get arms(): ReturnType<typeof startingArms> {
    return startingArms(this.people, this.catalog);
  }

  /** The dyes the chosen clothes and arms show at all. */
  get dyesUsed(): readonly StartingDye[] {
    const { start } = this.now;
    if (!start) return [];
    return STARTING_DYES.filter((d) => {
      const other = startingMaterials(d).find((m) => m !== start.dyes[d])!;
      const swapped = startingEquipment(
        { ...start, dyes: { ...start.dyes, [d]: other } },
        this.people,
        this.catalog,
      );
      const colors = (e: Equipment) =>
        JSON.stringify(Object.values(e.items).map((i) => i.materials));
      return colors(swapped) !== colors(this.now.gear);
    });
  }

  get character(): PlayerCharacter {
    return { appearance: this.now.look, equipment: this.now.gear };
  }

  // ---- Changes

  /** Changes part of the looks. */
  edit(patch: Patch<Appearance>, gesture: string | null = null): void {
    for (const key of TYPICAL) if (touches(key, patch)) this.untouched.delete(key);
    this.change(patch, gesture);
  }

  private change(patch: Patch<Appearance>, gesture: string | null): void {
    const look = clampAppearance(merged(this.now.look, patch), this.people, this.parts);
    this.take({ ...this.now, look }, gesture);
  }

  /** The character as a change of the state would leave it; the state stays as it is. */
  tried(change: () => void): PlayerCharacter {
    const { now, gesture, picked, pickedSet } = this;
    const [back, ahead, untouched] = [[...this.back], [...this.ahead], [...this.untouched]];
    this.picked = { ...picked };
    try {
      change();
      return this.character;
    } finally {
      Object.assign(this, { now, gesture, picked, pickedSet });
      this.back.splice(0, Infinity, ...back);
      this.ahead.splice(0, Infinity, ...ahead);
      this.untouched.clear();
      for (const key of untouched) this.untouched.add(key);
    }
  }

  /** The other body, without the beard; it is back on the way back. */
  setFrame(frame: BodyFrame): void {
    this.change(
      this.typical(
        {
          body: { frame },
          facialHair: frame === 'masculine' ? (this.picked.facialHair ?? NONE) : NONE,
        },
        this.people,
        frame,
      ),
      null,
    );
  }

  /** A change with the looks left alone at those of a people and a body. */
  private typical(patch: Patch<Appearance>, people: People, frame: BodyFrame): Patch<Appearance> {
    let out: unknown = patch;
    for (const key of this.untouched) out = merged(out, typicalPatch(key, people, frame));
    return out as Patch<Appearance>;
  }

  /** The same person as one of another people: what both can have stays, the height by its share. */
  setPeople(id: string): void {
    const to = peopleById(id);
    if (!to || id === this.now.look.people) return;
    const { look, start, gear } = this.now;
    const from = this.people.height;
    const share = (look.height - from.min) / (from.max - from.min);
    const skin = Math.round(
      (look.skin.index / (this.people.skin.length - 1)) * (to.skin.length - 1),
    );
    const next = clampAppearance(
      merged(
        {
          ...look,
          height: to.height.min + share * (to.height.max - to.height.min),
          skin: { ...look.skin, index: skin },
        },
        this.typical(this.picked, to, this.picked.body?.frame ?? look.body.frame),
      ),
      to,
      this.parts,
    );
    const set = this.pickedSet;
    const again = start && set && start.set !== NOTHING ? { ...start, set } : start;
    const was = this.now;
    let now = { ...was, look: next, ...this.dress(again, gear, to) };
    // Where the class is being chosen, it gives way to one that the people may take up.
    const { of } = was;
    const other = of && choosing(this.hero) && !mayBe(id, of) ? callingFor(id, of) : null;
    if (other) now = this.armed(other, of, now, to);
    this.take(now, null);
  }

  /** One point more or less on an attribute. */
  give(id: AttributeId, by: 1 | -1): void {
    if (this.now.given) this.take({ ...this.now, given: give(this.now.given, id, by) }, null);
  }

  /** The points as the class would have them, or all free again. */
  setGiven(how: 'suggested' | 'none'): void {
    const { given, of } = this.now;
    if (given && of) this.take({ ...this.now, given: how === 'none' ? {} : suggested(of) }, null);
  }

  /** Changes the starting clothes; over gear from elsewhere it starts from the default ones. */
  setStart(
    patch: Partial<Omit<StartingChoice, 'dyes'>> & { dyes?: Partial<StartingChoice['dyes']> },
  ) {
    const old = this.now.start ?? defaultStart();
    const start = { ...old, ...patch, dyes: { ...old.dyes, ...patch.dyes } };
    this.take({ ...this.now, ...this.dress(start, this.now.gear, this.people) }, null);
  }

  /**
   * Another class: its arms in hand, if what is there was the last one's or the plain start's. Who is of a
   * people that cannot be of it becomes one of the first that can.
   */
  setClass(id: ClassId): void {
    const may = peoplesFor(id, this.hero.level);
    const now = this.armed(id, this.now.of);
    if (may.includes(now.look.people)) return this.take(now, null);
    const before = this.now;
    this.now = now;
    this.setPeople(may[0]);
    // One step back leads to how it was before both.
    this.back[this.back.length - 1] = before;
  }

  /** `now` of a class: its arms and its points, where the player left those of the last one. */
  private armed(
    id: ClassId,
    was: ClassId | null,
    from: Snapshot = this.now,
    people: People = peopleById(from.look.people)!,
  ): Snapshot {
    const left = was !== null && same(from.given, suggested(was));
    const now = { ...from, of: id, ...(left ? { given: suggested(id) } : {}) };
    const plain = [defaultStart().arms, ...(was ? [CLASS_ARMS[was]] : [])];
    if (!now.start || !plain.includes(now.start.arms)) return now;
    const start = { ...now.start, arms: CLASS_ARMS[id] };
    return { ...now, ...this.dress(start, now.gear, people) };
  }

  /** Somebody else of the same people, with other clothes. A name typed by hand stays. */
  randomize(): void {
    const r = rng(this.seed, 'nornir-creator').fork(`draw/${++this.draws}`);
    const { people } = this;
    this.untouched.clear();
    const look = randomAppearance(r.fork('looks'), people, this.choices);
    // A bald head stays a rare draw.
    const styles = this.choices.hair.filter((h) => h !== NONE);
    const again = r.fork('hair');
    if (look.hair.style === NONE && styles.length > 0 && !again.chance(BALD_KEPT))
      look.hair.style = again.pick(styles);
    if (this.named) look.name = this.now.look.name;
    else this.drawnName = look.name;
    const start = this.randomStart(r.fork('clothes'));
    this.take({ ...this.now, look, ...this.dress(start, this.now.gear, people) }, null);
  }

  /** The way it came in. */
  reset(): void {
    if (this.now !== this.first) this.take(this.first, null);
  }

  // ---- Undo

  /** Whether the step under way goes on: the end of a slider's drag closes it. */
  endGesture(): void {
    this.gesture = null;
  }

  get canUndo(): boolean {
    return this.back.length > 0;
  }

  get canRedo(): boolean {
    return this.ahead.length > 0;
  }

  undo(): void {
    this.step(this.back, this.ahead);
  }

  redo(): void {
    this.step(this.ahead, this.back);
  }

  private step(from: Snapshot[], to: Snapshot[]): void {
    const s = from.pop();
    if (!s) return;
    to.push(this.now);
    this.now = s;
    this.gesture = null;
    this.note();
  }

  private take(s: Snapshot, gesture: string | null): void {
    if (same(s, this.now)) return;
    if (gesture === null || gesture !== this.gesture) {
      this.back.push(this.now);
      if (this.back.length > UNDO_STEPS) this.back.shift();
    }
    this.ahead.length = 0;
    this.gesture = gesture;
    this.now = s;
    this.note();
  }

  // ---- The rest

  private drawnName: string | null = null;
  /** Whether the name is the player's own. */
  private get named(): boolean {
    const { name } = this.now.look;
    return name !== DEFAULT_NAME && name !== this.drawnName;
  }

  private note(): void {
    const { look } = this.now;
    const c = this.choices;
    const p = this.picked;
    if (c.bodies.length > 1) p.body = { ...look.body };
    if (c.hair.length > 1) p.hair = { ...p.hair, style: look.hair.style };
    if (c.facialHair.length > 1 && look.body.frame === 'masculine') p.facialHair = look.facialHair;
    const { start } = this.now;
    if (!start) return;
    // What stands in where the picked clothes are not cut for a people is no choice.
    const ids = this.sets.map((s) => s.id);
    const standsIn =
      start.set === ids[0] && this.pickedSet && ![...ids, NOTHING].includes(this.pickedSet);
    if (ids.length > 1 && !standsIn) this.pickedSet = start.set;
  }

  private dress(
    start: StartingChoice | null,
    gear: Equipment,
    people: People,
  ): Pick<Snapshot, 'start' | 'gear'> {
    if (!start) return { start, gear: fitEquipment(gear, people, this.catalog).equipment };
    const fit = fitStart(start, people, this.catalog);
    return { start: fit, gear: startingEquipment(fit, people, this.catalog) };
  }

  private randomStart(r: Rng): StartingChoice | null {
    if (!this.now.start) return null;
    const { sets, arms } = this;
    const set = sets.length > 0 ? r.pick(sets).id : NOTHING;
    const drawn = arms.length > 0 ? r.pick(arms).id : NOTHING;
    return {
      set,
      // Of a class: what it carries; the draw is made all the same, so that the dyes stay.
      arms: this.now.of ? CLASS_ARMS[this.now.of] : drawn,
      dyes: {
        main: r.pick(startingMaterials('main')),
        second: r.pick(startingMaterials('second')),
        leather: r.pick(startingMaterials('leather')),
      },
    };
  }
}
