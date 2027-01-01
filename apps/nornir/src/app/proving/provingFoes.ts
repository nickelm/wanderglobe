/**
 * The foes on the proving ground's page (WP-2.161): `FoeHost`, and what the panel's buttons and the
 * address ask for. The host of the bärsärk, the ulvhedin, the galtbärsärk, the
 * huskarl, the draug, the rövare of every people and the bjära, beside the wolves'
 * (`ProvingWolves`), whose rules the varg and the jättevarg keep.
 *
 * - **Groups.** A kind's button puts its group at its spot of the proving ground (`PROVING_DOZEN`;
 *   `PROVING_ROVARE` and `PROVING_BARSARK` for the peoples it leaves out, `PROVING_ULVHEDIN`,
 *   `PROVING_GALTBARSARK` and `PROVING_HUSKARL`), in place of that kind's groups and of no
 *   other (`put`); `12` puts the whole dozen, × takes all
 *   away, and the page's reset (R) puts every group back at its home.
 *   `?foes=` names groups in the address (`foesOf`): `barsark,draug:2,rovare.troll,bjara`, a rövare
 *   by its people alone (`alv`), a place as `kind@x,y`, `dozen` for all twelve. A kind whose body
 *   is a wolf's is the wolves' to start (`startFoes`).
 */
import { classNamed } from '../../game/classes';
import type { ClassId } from '../../game/classes';
import type { Combat } from '../../game/combat';
import { foeKind, isFoeKind } from '../../game/foes';
import type { FoeKindId } from '../../game/foes';
import { GROUP } from '../../game/group';
import { PEOPLES } from '../../game/character/peoples';
import {
  PROVING_BARSARK,
  PROVING_DOZEN,
  PROVING_FOE_SPOTS,
  PROVING_GALTBARSARK,
  PROVING_HUSKARL,
  PROVING_ROVARE,
  PROVING_ULVHEDIN,
} from '../../game/proving';
import type { ProvingFoeSpot, ProvingGround } from '../../game/proving';
import { FoeHost } from './foeHost';
import type { FoeHostOptions } from './foeHost';

/** A group as the page is asked for it. */
export interface FoeAsk {
  kind: FoeKindId;
  /** The people of its bodies where it is not the kind's usual one. */
  people?: string;
  /** How many; for a jättevarg, the vargar under it. The kind's usual number where left out. */
  count?: number;
  /** Local meters of the patch (x east, y north); the kind's own spot where left out. */
  at?: { x: number; y: number };
}

/** The proving ground's spot of a kind on a people's bodies. */
export function spotOf(kind: FoeKindId, people?: string): ProvingFoeSpot | undefined {
  const usual = foeKind(kind).peoples?.[0];
  return [
    ...PROVING_DOZEN,
    ...PROVING_ROVARE,
    ...PROVING_BARSARK,
    ...PROVING_ULVHEDIN,
    ...PROVING_GALTBARSARK,
    ...PROVING_HUSKARL,
  ].find((s) => s.kind === kind && (s.people ?? usual) === (people ?? usual));
}

/** The mixed dozen as asks: each kind at its spot, in the dozen's numbers. */
export function dozenAsks(): FoeAsk[] {
  return PROVING_DOZEN.map((s) => ({
    kind: s.kind,
    ...(s.people ? { people: s.people } : {}),
    count: s.pack ?? s.count,
  }));
}

/** The classes `?friend=warrior,healer` names, as many as there may be here. */
export const friendsOf = (text: string | null): ClassId[] =>
  plain(text ?? '')
    .split(',')
    .flatMap((w) => classNamed(w) ?? [])
    .slice(0, GROUP.most - 1);

/** A kind's or a people's name as an address may spell it: capitals and the Swedish letters. */
const plain = (word: string) => word.toLowerCase().replace(/[äå]/g, 'a').replace(/ö/g, 'o');

/** The id of the people an address names by its id or its Swedish name. */
const peopleOf = (word: string) =>
  PEOPLES.find((p) => p.id === word || plain(p.name) === word)?.id ?? word;

/** The most a number may ask for, whatever size a kind's groups have: enough for a whole group to fight. */
const MOST = 10;

const ITEM = /^([a-z]+)(?:\.([a-z]+))?(?::(\d+))?(?:@(-?\d+(?:\.\d+)?))?$/;
const NUMBER = /^-?\d+(?:\.\d+)?$/;

/**
 * The groups `?foes=` names, in its order: kinds by their ids, a people after a dot
 * (`rovare.troll`, or `troll` alone: a people by itself is its rövare), a number after a colon
 * (`draug:2`), a place after an at sign (`bjara@-60,-40`), and `dozen` (or `12`) for the mixed
 * dozen. What names no kind, or a people that is not the kind's, is left out. A bärsärk, an
 * ulvhedin, a galtbärsärk or a huskarl without a people is of a drawn one, and stands in place of whoever of
 * its kind was named for the same spot before.
 */
export function foesOf(text: string | null): FoeAsk[] {
  const out: FoeAsk[] = [];
  const words = plain(text ?? '')
    .split(',')
    .map((w) => w.trim());
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (word === 'dozen' || word === '12') {
      out.push(...dozenAsks());
      continue;
    }
    const m = ITEM.exec(word);
    if (!m) continue;
    let [, kind, people] = m as unknown as [string, string, string | undefined];
    if (people !== undefined) people = peopleOf(people);
    else if (foeKind('rovare').peoples!.includes(peopleOf(kind)))
      [kind, people] = ['rovare', peopleOf(kind)];
    if (!isFoeKind(kind)) continue;
    const { peoples: of, mixed } = foeKind(kind);
    if (people !== undefined && !of?.includes(people)) continue;
    const ask: FoeAsk = { kind };
    // A kind that is of any people keeps the usual one's name too: without it, one is drawn.
    if (people !== undefined && (mixed || people !== of?.[0])) ask.people = people;
    if (m[3] !== undefined) ask.count = Math.max(1, Math.min(MOST, Number(m[3])));
    if (m[4] !== undefined) {
      // The place's second number is the next word.
      const y = words[i + 1];
      if (y === undefined || !NUMBER.test(y)) continue;
      ask.at = { x: Number(m[4]), y: Number(y) };
      i++;
    }
    out.push(ask);
  }
  return out;
}

/** The wolves' part of what is asked for: the page's host of the packs. */
export interface PackStarter {
  put(n: number, opts?: { leader?: boolean }): void;
  spawnAt(x: number, y: number, n: number, opts?: { leader?: boolean }): void;
}

/**
 * Starts what was asked for: a varg or a jättevarg as a pack of the wolves' (three under a
 * jättevarg unless a number says otherwise; at the den, in place of the packs there, unless a
 * place is named), every other kind as a group of the foes'.
 */
export function startFoes(asks: readonly FoeAsk[], foes: ProvingFoes, wolves: PackStarter): void {
  for (const a of asks) {
    if (foeKind(a.kind).body !== 'wolf') {
      foes.put(a);
      continue;
    }
    const leader = a.kind === 'jattevarg';
    const n = Math.max(2, Math.min(4, a.count ?? 3));
    if (a.at) wolves.spawnAt(a.at.x, a.at.y, n, { leader });
    else wolves.put(n, { leader });
  }
}

export class ProvingFoes extends FoeHost {
  constructor(
    override readonly ground: ProvingGround,
    combat: Combat,
    opts: FoeHostOptions,
  ) {
    super(ground, combat, opts);
  }

  /**
   * Puts a kind's group at its spot of the proving ground, or where the ask says, in place of
   * that kind's groups on those bodies; the others stay as they are. One of a kind that may be of
   * any people also takes the place of whoever of its kind has that spot, and one of a drawn
   * people of nobody else. False for a kind that is the wolves' to start, or that has no spot.
   */
  put(ask: FoeAsk): boolean {
    const kind = foeKind(ask.kind);
    const spot = spotOf(ask.kind, ask.people);
    const { spread = 1 } = this.ground.layout;
    const at = ask.at ?? (spot && { x: spot.x * spread, y: spot.y * spread });
    if (kind.body === 'wolf' || !at) return false;
    if (kind.mixed) this.rules.dismissAt(ask.kind, this.ground.direction(at.x, at.y));
    if (!kind.mixed || ask.people !== undefined) this.rules.dismiss(ask.kind, ask.people);
    this.spawnAt(ask.kind, at.x, at.y, { count: ask.count, people: ask.people });
    return true;
  }

  /** A group of `kind` resting at local (x, y) of the proving ground, beside any others. */
  spawnAt(
    kind: FoeKindId,
    x: number,
    y: number,
    opts: { count?: number; people?: string } = {},
  ): void {
    // A draug's ruin is as wide as the proving ground's, wherever it is put.
    const ruin = kind === 'draug' ? PROVING_FOE_SPOTS.ruin.radius : undefined;
    const how = { ...opts, most: opts.count && MOST, ruin };
    this.spawn(kind, this.ground.direction(x, y), how);
  }
}
