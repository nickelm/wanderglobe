/**
 * Checks a style pack (P-065, stage 4): that every range runs upward, every roof, part and slot
 * it names exists and nothing the grammar divides by is zero. Returns what is wrong as readable
 * lines, none for a sound pack. Tests run it on every pack; the game never needs to.
 */
import { EXPECTED } from './grammarParts';
import type { KitManifest } from './kitManifest';
import type { HouseRule, Range, RoofRule, StylePack } from './stylePack';
import { SLOTS } from './composeTypes';

const TYPES = new Set([
  'cottage',
  'farmhouse',
  'barn',
  'shed',
  'townhouse',
  'workshop',
  'shop',
  'inn',
  'smithy',
  'mill',
  'shrine',
  'hall',
  'guildhall',
  'storehouse',
  'gatehouse',
]);
const EXTRAS = new Set(['counter', 'sign', 'barn door', 'forge', 'wheel', 'ridge lamp']);
const HEX = /^#[0-9A-Fa-f]{6}$/;

/** What is wrong with a pack; with its kit's manifest also which parts the kit lacks. */
export function validatePack(pack: StylePack, kit: KitManifest | null = null): string[] {
  const wrong: string[] = [];
  const say = (where: string, what: string) => wrong.push(`${pack.id ?? '?'}: ${where}: ${what}`);
  const range = (where: string, r: Range | undefined, least: number) => {
    if (!Array.isArray(r) || r.length !== 2 || !r.every(Number.isFinite)) say(where, 'no range');
    else if (r[0] > r[1]) say(where, 'runs downward');
    else if (r[0] < least) say(where, `under ${least}`);
  };
  const number = (where: string, n: number | undefined, lo: number, hi: number) => {
    if (n === undefined || !Number.isFinite(n) || n < lo || n > hi)
      say(where, `${n} is not within ${lo} to ${hi}`);
  };
  const part = (where: string, id: string | undefined) => {
    if (id === undefined) return;
    if (!EXPECTED[id]) say(where, `the grammar knows no part ${id}`);
    else if (kit && !kit.parts[id]) say(where, `the kit has no part ${id}`);
  };

  if (!pack.id || !pack.title) say('pack', 'needs an id and a title');
  if (Object.keys(pack.houses ?? {}).length === 0) say('houses', 'none');
  if (Object.keys(pack.roofs ?? {}).length === 0) say('roofs', 'none');

  const house = (type: string, h: HouseRule) => {
    if (!TYPES.has(type)) say(type, 'no such house type');
    range(`${type}.length`, h.length, 2);
    range(`${type}.width`, h.width, 2);
    range(`${type}.stories`, h.stories, 1);
    range(`${type}.dormers`, h.dormers, 0);
    range(`${type}.chimneys`, h.chimneys, 0);
    number(`${type}.ground`, h.ground, 1.9, 6);
    number(`${type}.upper`, h.upper, 1.9, 6);
    number(`${type}.plinth`, h.plinth, 0, 3);
    number(`${type}.jetty`, h.jetty, 0, 1);
    for (const k of ['wing', 'leanTo'] as const) number(`${type}.${k}`, h[k], 0, 1);
    for (const k of ['hip', 'roundBay', 'windows', 'lit'] as const)
      if (h[k] !== undefined) number(`${type}.${k}`, h[k], 0, 1);
    for (const w of [h.walls, h.upperWalls ?? h.walls])
      if (!w?.length || w.some((q) => !(q.weight > 0))) say(`${type}.walls`, 'no weights');
    if (!h.roof?.length) say(`${type}.roof`, 'none');
    let last = 0;
    for (const [material, upTo] of h.roof ?? []) {
      if (!pack.roofs[material]) say(`${type}.roof`, `no rule for ${material}`);
      if (upTo <= last) say(`${type}.roof`, 'wealth does not rise');
      last = upTo;
    }
    if (last < 1) say(`${type}.roof`, 'ends below wealth 1');
    part(`${type}.door`, h.door);
    part(`${type}.window`, h.window);
    part(`${type}.upperWindow`, h.upperWindow);
    part(`${type}.lowerDoor`, h.lowerDoor);
    part(`${type}.dormer`, h.dormer);
    for (const e of h.extras) if (!EXTRAS.has(e)) say(`${type}.extras`, `no such gear ${e}`);
    if (h.interior && (h.ground < 3.4 || h.length[0] < 14))
      say(`${type}.interior`, 'too small to enter');
  };
  for (const [type, h] of Object.entries(pack.houses ?? {})) if (h) house(type, h);

  const roof = (m: string, q: RoofRule) => {
    number(`${m}.pitch`, q.pitch, 0, 1.2);
    number(`${m}.eaves`, q.eaves, 0, 1.5);
    number(`${m}.gable`, q.gable, 0, 1.5);
    if (q.parts) for (const id of Object.values(q.parts)) part(`${m}.parts`, id);
    if (q.slot && !SLOTS.includes(q.slot)) say(`${m}.slot`, 'no such slot');
    for (const c of q.tints ?? []) if (!HEX.test(c)) say(`${m}.tints`, c);
  };
  for (const [m, q] of Object.entries(pack.roofs ?? {})) if (q) roof(m, q);

  if (!pack.warp) say('warp', 'none');
  else {
    range('warp.sag', pack.warp.sag, 0);
    range('warp.lean', pack.warp.lean, 0);
    number('warp.sagMax', pack.warp.sagMax, 0, 1);
    number('warp.bulge', pack.warp.bulge, 0, 0.3);
    number('warp.wobble', pack.warp.wobble, 0, 0.3);
  }
  for (const [slot, colors] of Object.entries(pack.palette ?? {})) {
    if (!(SLOTS as readonly string[]).includes(slot)) say(`palette.${slot}`, 'no such slot');
    if (!colors?.length) say(`palette.${slot}`, 'no colors');
    for (const c of colors ?? []) if (!HEX.test(c)) say(`palette.${slot}`, c);
  }
  return wrong;
}
