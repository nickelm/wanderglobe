/**
 * A world's name from its seed (D-1706): an invented word in the manner of high fantasy, of a beginning,
 * sometimes a middle, and an ending that a land may have. It is the world's own, older than its peoples
 * and of none of their languages. Nothing else is drawn from it, so its rules may change; a seed then
 * has another name.
 */
import { rng } from '@nickelm/wanderglobe/core';
import type { WorldSeed } from '@nickelm/wanderglobe/core';
import { wordRefusal, withinOneEdit } from './filter';

const words = (s: string): readonly string[] => s.trim().split(/\s+/);

/** Beginnings end in consonants, middles and endings begin with vowels: what comes of them can be said. */
const BEGIN = words(`
  Ael Aer Ald Aldr Arv Aur Bel Bren Cael Cal Cor Dor Drav Eld Elv Er Fal Fen Gal Gwyn Hal Har
  Il Ir Is Kal Kel Khal Kor Lor Lun Mael Mar Mir Mor Mythr Nar Nev Nyr Ol Or Oss Pel Quel Rhav
  Rhov Sael Ser Sil Sol Sor Syl Tal Tar Thal Thar Tor Ul Ur Vael Val Var Vel Ver Vor Xan Yl Ys Zar Zeph`);
const MIDDLE = words(`
  ad aen al an and ar ath av el en er eth ev id il in ir ith ol on or oth ul um un ur yr`);
const END = words(`
  a aia ael ain ana andor ar ara aris aroth ath avar eia ein ena enna eon era eros eth ia iel
  ion ior ira is ora oria oros oth une ur wen yr ys`);

/** Worlds that others have made: no name of ours is one of them, or a letter away. */
const TAKEN = words(`
  aeterna aeternum aerth albion alera amber andor aman arda argoth arnor arrakis arton athas azeroth
  beleriand britannia calradia cyrodiil draenor earthsea eberron elantris emeria eorzea eos essos
  eternia exandria faerun ferelden gaia glorantha golarion gondor greyhawk hibernia hyrule ivalice
  kalimdor krynn lordaeron lordran lodoss lucis malazan midgard midkemia mordor mystara narnia
  nehwon nirn norrath numenor oerth orlais outland pern prydain roshar runeterra sanctuary scadrial
  shannara skyrim sosaria tamriel telara terra thedas theros thra toril tyria valinor valisthea
  valyria westeros ysgard zendikar zamonia`);

const TRIES = 60;
/** The share of the names without a middle. */
const SHORT = 0.6;

/** The name of the world of a seed, always the same. */
export function worldName(seed: WorldSeed): string {
  const r = rng(String(seed), 'nornir-world-name');
  let name = '';
  for (let i = 0; i < TRIES; i++) {
    name = r.pick(BEGIN) + (r.chance(SHORT) ? '' : r.pick(MIDDLE)) + r.pick(END);
    if (sounds(name.toLowerCase())) return name;
  }
  return name;
}

function sounds(word: string): boolean {
  if (word.length < 5 || word.length > 9) return false;
  // One syllable said twice (`ararar`), or a run of vowels that nobody knows how to read.
  if (/(.{2,3})\1/.test(word) || /[aeiouy]{3}[^a]|[aeiouy]{4}/.test(word)) return false;
  return !TAKEN.some((t) => withinOneEdit(t, word)) && wordRefusal(word) === null;
}
