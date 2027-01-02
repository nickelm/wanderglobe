/**
 * All that the interface knows of the game (P-084, D-1507): plain figures and words, read and never
 * written. A host fills one each frame, today the proving ground's fight (`proving/gameInterface.ts`); no
 * part of the interface imports the rules. What a player does goes back as a named action of the input
 * layer (`InputManager.ask`).
 */
import type { ConId } from './conSign';
import type { IconId } from './icons';
import type { SlotLook } from './slot';
import type { Said } from './talk';

/** Something that lies on a fighter: its sign, its few words (seconds, points), and whether it harms. */
export interface EffectView {
  readonly id: IconId;
  readonly text: string;
  readonly harms: boolean;
}

export interface UnitView {
  readonly id: string;
  readonly name: string;
  readonly level: number | null;
  /** 0 to 1. */
  readonly health: number;
  /** 0 to 1, null for who has none. */
  readonly mana: number | null;
  readonly fallen: boolean;
  readonly effects: readonly EffectView[];
}

/** What is being cast, and how much of it is done (0 to 1). */
export interface CastView {
  readonly text: string;
  readonly done: number;
  readonly color: string;
}

/** What the player has learned toward its next level, in points; `need` is 0 where there is none yet. */
export interface LearnedView {
  readonly level: number;
  readonly into: number;
  readonly need: number;
}

export interface SelfView extends UnitView {
  /** Null where nothing is learned: on a visit, on the proving ground. */
  readonly learned: LearnedView | null;
  /** In points. */
  readonly points: number;
  readonly full: number;
  readonly endurance: number;
  readonly fighting: boolean;
  /** It swings at its target by itself (D-1665). */
  readonly attacking: boolean;
  readonly cast: CastView | null;
  /** How far it is to the next blow (0 to 1), and whether that blow will go. */
  readonly swing: { readonly done: number; readonly goes: boolean; readonly color: string | null };
}

export interface TargetView extends UnitView {
  /** A word or two over its frame: how far, whom it fights, what keeps a blow from it. */
  readonly line: string;
  /** How it compares with the player; null for a friend. */
  readonly con: ConId | null;
}

export interface MemberView extends UnitView {
  /** The main assist. */
  readonly leads: boolean;
  /** What the player does for it: a guard, a share of its threat, its next blow. */
  readonly cares: string;
}

/** A name over a head. */
export interface PlateView {
  readonly id: string;
  readonly name: string;
  /** Smaller, under the name: a title, a guild. */
  readonly under?: readonly string[];
  readonly side: 'enemy' | 'friend' | 'self';
  /** Larger: one that leads others. */
  readonly chief: boolean;
  /** How an enemy compares with the player; null for a friend. */
  readonly con: ConId | null;
  /** An enemy that would not attack unasked: its diamond is hollow. */
  readonly calm?: boolean;
  readonly health: number;
  /** How far from the player (m). */
  readonly away: number;
  readonly target: boolean;
  /** What holds it, for as long as it does. */
  readonly holds: readonly EffectView[];
  /** Where its head is on the screen (CSS px); null where it is not. */
  readonly at: { readonly x: number; readonly y: number } | null;
}

export interface QuestView {
  readonly name: string;
  readonly line: string;
}

/** What one may look for nearby: a town's middle, its inn, guild hall and temple, and a ruin. */
export type SightId = 'center' | 'inn' | 'guild' | 'temple' | 'ruin';

/** Something on the ribbon or the round map: where it lies, clockwise from north (rad), and how far (m). */
export interface MarkView {
  readonly kind: 'goal' | 'place' | 'enemy' | 'friend' | 'ground' | SightId;
  readonly bearing: number;
  readonly away: number;
  /** One of the two targets, or a ground to go to: on the ribbon too, where the others are on the map alone. */
  readonly target?: boolean;
  /** Its words under the ribbon while one looks its way. */
  readonly label?: string;
  /** A word or two that stand under it all the time, where there is room. */
  readonly tag?: string;
  /** A ground on which somebody lives, as the round map draws it. */
  readonly ground?: GroundMark;
}

export interface GroundMark {
  /** Its radius (m), the lowest level there, and how that compares with one's own. */
  readonly over: number;
  readonly level: number;
  readonly con: ConId;
  /** One has been there; of the others one has heard. */
  readonly found: boolean;
}

export interface MapView {
  /** The ground from above, north up, `across` m from edge to edge. */
  readonly picture: CanvasImageSource;
  readonly across: number;
  /** How much of it the round map shows at its zoom 0, 120 m unless it says so. */
  readonly shows?: number;
  /** Where the player is on it, 0 to 1 from the west and from the north. */
  readonly x: number;
  readonly y: number;
}

/** What moves on every frame, between two whole views (`Interface.show`, `Interface.move`). */
export interface Motion {
  readonly heading: number;
  readonly facing: number;
  readonly cast: CastView | null;
  /** How far it is to the next blow, 0 to 1. */
  readonly swing: number;
  /** Where the head of one that has a plate is on the screen now, null where it is not. */
  readonly head: (id: string) => { readonly x: number; readonly y: number } | null;
}

/** The hour and the weather where the player stands. */
export interface SkyView {
  /** 0 to 24, by the sun there. */
  readonly hour: number;
  readonly date: string;
  /** The sun is down. */
  readonly night: boolean;
  readonly air: 'clear' | 'clouds' | 'overcast' | 'fog' | 'rain' | 'snow' | 'storm' | 'dust';
  readonly words: string;
  /** °C. */
  readonly warmth: number;
  /** Which way it blows, clockwise from north (rad), null for a calm; `told` has its figures. */
  readonly wind: { readonly to: number | null; readonly words: string; readonly told: string };
}

export interface GameView {
  readonly self: SelfView;
  /** The two targets stand apart: choosing one never lets the other go. */
  readonly friend: TargetView | null;
  readonly enemy: TargetView | null;
  /** Up to eight, oneself among them. */
  readonly group: readonly MemberView[];
  readonly plates: readonly PlateView[];
  /** Where the camera looks, and where the character does, clockwise from north (rad). */
  readonly heading: number;
  readonly facing: number;
  readonly zone: string;
  /** A few words under it: the smaller place in it, and its levels. */
  readonly place: string;
  readonly marks: readonly MarkView[];
  readonly quests: readonly QuestView[];
  /** Whether the quests stand for some that the game has not yet. */
  readonly sample: boolean;
  /** What was said lately, the newest last, and what the clock says now that it was said by (s). */
  readonly messages: readonly Said[];
  readonly time: number;
  readonly map: MapView | null;
  /** Null where there is no weather, or none yet. */
  readonly sky: SkyView | null;
}

/** One thing on a page of the main window (WP-2.264): a style, an item, an attribute, a friend. */
export interface CardView extends SlotLook {
  readonly id: string;
  readonly name: string;
  /** The gray line under its name, and the word at its right. */
  readonly line: string;
  readonly side: string;
  /** What goes into a slot with it; null for what no slot can hold. */
  readonly button: string | null;
  /** The keys of the slots it stands in; empty for none. */
  readonly keys?: string;
  /** A share (0 to 1) drawn under the line: ranks, health. */
  readonly share?: number;
  /** What that is a share of, for its color; the accent's where it is left out. */
  readonly of?: 'health' | 'endurance' | 'mana';
  /** One does not have it yet. */
  readonly later?: boolean;
}

export interface SectionView {
  readonly name: string;
  /** A few words beside its name. */
  readonly note?: string;
  /** Made up for now, and marked so. */
  readonly sample?: boolean;
  /** Lines of a name and its keys, in place of cards. */
  readonly keys?: readonly { readonly name: string; readonly keys: string }[];
  /** It opens and closes by its heading, and is open or closed at first; left out, it is always open. */
  readonly folds?: 'open' | 'closed';
  readonly cards: readonly CardView[];
}

/** A number taken apart: what it is made of, one row for each, and what they come to. */
export interface AccountView {
  readonly name: string;
  readonly total?: string;
  readonly rows: readonly { readonly name: string; readonly value: string }[];
}

/** What stands beside the cards on the one that was chosen. */
export interface MoreView {
  readonly lead: string;
  readonly facts: readonly string[];
  /** Where its numbers come from. */
  readonly sums?: readonly AccountView[];
  /** What can be done with it besides putting it into a slot. */
  readonly acts: readonly { readonly id: string; readonly name: string; readonly on?: boolean }[];
}
