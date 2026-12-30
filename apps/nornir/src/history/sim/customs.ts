/**
 * What a people is known by for as long as it lasts (WP-3.17): what it raises, what it fears and what
 * it does about the fear, and the feast it keeps. Each comes from the land it began in or from its
 * forebears, and a people that parts from another keeps all but one of its parent's customs. The tales
 * of its towns are told by them, and its ruins show them.
 */
import type { Rng } from '@nickelm/wanderglobe/core';
import type { Customs, Raises } from '../record/types';
import { wayOf } from '../record/kinds';
import type { PeopleKind, Way } from '../record/kinds';
import { draw } from './state';
import type { Sim } from './state';

interface Land {
  sim: Sim;
  home: number;
  way: Way;
}
/** A custom, how likely it is in a land, and the reason the land gives for it. */
interface Custom<T> {
  is: T;
  weight: (x: Land) => number;
  because: string;
}

const s = (x: Land) => x.sim.land.s.regions;
const near = (x: Land, v: number): boolean => x.sim.corruption[x.home] > v;

const RAISES: readonly Custom<Raises>[] = [
  { is: 'towers', weight: (x) => 0.6 + 1.6 * x.sim.land.ruggedness(x.home), because: 'their first home had many valleys and few level fields' },
  { is: 'bridges', weight: (x) => (s(x).river[x.home] > 5 ? 2.2 : 0.2), because: 'the river of their first home drowned whoever tried to wade it' },
  { is: 'walls', weight: (x) => 0.7 + 1.5 * (1 - x.sim.land.ruggedness(x.home)), because: 'their first home lay open on every side' },
  { is: 'standing stones', weight: (x) => (x.way === 'stone' ? 4 : 0.8), because: 'the first of them set up a stone for each year they lived through' },
  { is: 'gardens', weight: (x) => (x.way === 'wood' ? 4 : s(x).moisture[x.home] < 0.35 ? 1.6 : 0.5), because: 'the first thing they made in their new home was shade' },
  { is: 'baths', weight: (x) => (s(x).temperature[x.home] < 6 || ['volcanic arc', 'hotspot'].includes(x.sim.land.province[x.home]) ? 1.8 : 0.5), because: 'warm water came out of the ground near their first home' },
  { is: 'halls', weight: (x) => (x.way === 'hall' ? 5 : 1.2), because: 'they spent their first winters under one roof' },
  { is: 'wells', weight: (x) => (x.sim.land.isDry(x.home) ? 3 : 0.3), because: 'they had found their first home by its one well' },
  { is: 'roads', weight: () => 0.8, because: 'they came a long way through the dark, and marked it so that others could follow' },
  { is: 'lamps', weight: (x) => (x.way === 'bank' ? 4 : 0.7), because: 'they came through the dark by the light of one lamp' },
]; // prettier-ignore

type Fear = Pick<Customs, 'fears' | 'against'>;
const FEARS: readonly Custom<Fear>[] = [
  { is: { fears: 'the dead', against: 'carry their dead out by a door that is walled up behind them' }, weight: () => 1, because: 'the first winter took more of them than they could bury' },
  { is: { fears: 'the sea', against: 'build with their backs to the shore and cut no window in a seaward wall' }, weight: (x) => (s(x).coast[x.home] > 0.3 ? 2.4 : 0), because: 'the sea had taken their first village in one night' },
  { is: { fears: 'fire', against: 'keep every hearth in a house of its own, a few steps from where they sleep' }, weight: (x) => 0.4 + 1.4 * s(x).forest[x.home], because: 'the wood round their first home had burned to the doorsteps' },
  { is: { fears: 'the wood at night', against: 'hang iron on the last tree before the fields' }, weight: (x) => (x.way === 'wood' ? 0 : 2.2 * s(x).forest[x.home]), because: 'children had gone into the wood by their first home and not come out' },
  { is: { fears: 'silence', against: 'keep a bell or a wind harp going by day and night' }, weight: (x) => (x.way === 'hall' ? 2 : 0.6), because: 'it had been quiet for three days before the god broke' },
  { is: { fears: 'thunder', against: 'bury an ax under the ridge of every roof' }, weight: () => 0.7, because: 'lightning had struck the first house they built' },
  { is: { fears: 'still water', against: 'drop a pin into every pool before they drink from it' }, weight: (x) => (x.sim.land.biome[x.home] === 'wetland' ? 3 : 0.6), because: 'people had seen faces in the pools of their first home that were not their own' },
  { is: { fears: 'the dark of the year', against: 'leave a lamp in every window from the first frost to the thaw' }, weight: (x) => (s(x).temperature[x.home] < 8 ? 2 : 0.2), because: 'the sun had stayed away for weeks in their first winter' },
  { is: { fears: 'an empty house', against: 'lay a place at table for whoever built it' }, weight: () => 0.7, because: 'they had found houses in their first home with the doors open and nobody in them' },
  { is: { fears: 'broken stones', against: 'use no stone twice, and leave a fallen wall where it lies' }, weight: (x) => (near(x, 0.05) || x.way === 'stone' ? 2 : 0.4), because: 'pieces of the god had come down among their first fields' },
  { is: { fears: 'to be counted', against: 'answer no question that ends in a number' }, weight: () => 0.6, because: 'the year they first counted themselves, half of them died' },
  { is: { fears: 'the wind', against: 'tie a knotted cord over every door' }, weight: (x) => (x.sim.land.isDry(x.home) || s(x).relief[x.home] > 40 ? 1.8 : 0.2), because: 'the wind had taken the roofs off their first home three times' },
]; // prettier-ignore

const FEASTS: readonly Custom<string>[] = [
  { is: 'the Feast of Lamps', weight: (x) => (s(x).temperature[x.home] < 10 ? 1.4 : 0.5), because: 'one lamp had brought them through the dark' },
  { is: 'the Counting of Names', weight: () => 0.8, because: 'they promised those who died on the way that they would be named' },
  { is: 'the First Bread', weight: (x) => (x.way === 'field' ? 1.6 : 0.4), because: 'they ate the first loaf of their own grain together' },
  { is: 'the Night of Open Doors', weight: () => 0.8, because: 'strangers had taken them in, the first winter' },
  { is: 'the Boat Burning', weight: (x) => (s(x).coast[x.home] > 0.3 ? 2 : 0), because: 'they burned the boats they came in, so that nobody could turn back' },
  { is: 'the Quiet Day', weight: () => 0.7, because: 'nobody spoke on the day the god broke' },
  { is: 'the Lifting of Stones', weight: (x) => (x.way === 'stone' || x.way === 'hall' ? 2.4 : 0.5), because: 'their first leader was whoever could carry the hearthstone' },
  { is: 'the Masks', weight: (x) => 0.5 + s(x).forest[x.home], because: 'they had hidden their faces from what hunted them on the way' },
  { is: 'the Washing of Hands', weight: (x) => (s(x).river[x.home] > 5 ? 1.5 : 0.5), because: 'there had been a killing among them on the way, and they agreed to let it lie' },
  { is: 'the Long Table', weight: () => 0.8, because: 'they had shared one table until there were too many of them' },
]; // prettier-ignore

function pick<T>(r: Rng, x: Land, from: readonly Custom<T>[]): Custom<T> {
  const at = draw(r, from.map((c) => c.weight(x))); // prettier-ignore
  return from[Math.max(0, at)];
}

/** The customs of a people that begins; `parent` are those of the people it parts from. */
export function customsOf(
  sim: Sim,
  r: Rng,
  home: number,
  people: PeopleKind,
  parent?: Customs,
): Customs {
  const x: Land = { sim, home, way: wayOf(people) };
  const raises = pick(r, x, RAISES);
  const fear = pick(r, x, FEARS);
  const feast = pick(r, x, FEASTS);
  const own: Customs = {
    raises: raises.is,
    raisesBecause: raises.because,
    ...fear.is,
    fearsBecause: fear.because,
    feast: feast.is,
    feastBecause: feast.because,
  };
  if (!parent) return own;
  // One thing is their own; the rest is how their forebears did it.
  const { raises: a, raisesBecause, fears, against, fearsBecause, feast: b, feastBecause } = own;
  switch (r.int(3)) {
    case 0:
      return { ...parent, raises: a, raisesBecause };
    case 1:
      return { ...parent, fears, against, fearsBecause };
    default:
      return { ...parent, feast: b, feastBecause };
  }
}
