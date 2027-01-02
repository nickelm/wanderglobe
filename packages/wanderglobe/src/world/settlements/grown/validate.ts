/**
 * Checks a style pack (P-065, stage 4): that every range runs upward, every roof, part and slot
 * it names exists and nothing the grammar divides by is zero. Returns what is wrong as readable
 * lines, none for a sound pack. Tests run it on every pack; the game never needs to.
 */
import { expectedOf } from './grammarParts';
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
  'temple',
  'storehouse',
  'gatehouse',
]);
const EXTRAS = new Set([
  'counter',
  'sign',
  'barn door',
  'forge',
  'wheel',
  'ridge lamp',
  'shop front',
  'awning',
  'bench',
  'lamp',
  'guild',
  'bowl',
  'raking posts',
  'byre door',
  'ivy',
]);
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
    if (!expectedOf(id)) say(where, `the grammar knows no part ${id}`);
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
    // Low walls want a door that breaks the eaves, or one in the gable.
    const low = h.entry !== undefined || h.ridge === 'across';
    number(`${type}.ground`, h.ground, low ? 1 : 1.9, 6);
    if (h.vents) range(`${type}.vents`, h.vents, 0);
    part(`${type}.entry`, h.entry);
    number(`${type}.upper`, h.upper, 1.9, 6);
    number(`${type}.plinth`, h.plinth, 0, 3);
    number(`${type}.jetty`, h.jetty, 0, 1);
    for (const k of ['wing', 'leanTo'] as const) number(`${type}.${k}`, h[k], 0, 1);
    for (const k of ['hip', 'roundBay', 'oval', 'windows', 'lit'] as const)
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
    const massive = (kind: string) => kind === 'mud' || kind === 'brick';
    for (const w of [...(h.walls ?? []), ...(h.upperWalls ?? [])])
      if (massive(w.part) !== !!pack.massive) say(`${type}.walls`, `${w.part} in such a pack`);
    for (const k of ['stair', 'ladder', 'beams'] as const)
      if (h[k] !== undefined) number(`${type}.${k}`, h[k], 0, 1);
    if (h.setback) {
      number(`${type}.setback.chance`, h.setback.chance, 0, 1);
      range(`${type}.setback.share`, h.setback.share, 0.1);
    }
    if (h.domes) {
      number(`${type}.domes.chance`, h.domes.chance, 0, 1);
      range(`${type}.domes.size`, h.domes.size, 1);
    }
    if (h.court) {
      const c = h.court;
      for (const k of ['chance', 'apart', 'shade'] as const)
        number(`${type}.court.${k}`, c[k], 0, 1);
      for (const k of ['arcade', 'open', 'low'] as const)
        number(`${type}.court.${k}`, c[k] ?? 0, 0, 1);
      for (const k of ['back', 'side'] as const) range(`${type}.court.${k}`, c[k], 2);
      range(`${type}.court.sides`, c.sides, 0);
      part(`${type}.court.gate`, c.gate);
      for (const id of c.gear) part(`${type}.court.gear`, id);
    }
    const light = (kind: string) => ['mat', 'split', 'plank', 'panel'].includes(kind);
    for (const w of h.walls ?? [])
      if (!h.whole && light(w.part) !== !!h.raised)
        say(`${type}.walls`, `${w.part} on such a foot`);
    if (h.raised) {
      const q = h.raised;
      for (const k of ['sides', 'back', 'hip', 'pen'] as const)
        number(`${type}.raised.${k}`, q[k], 0, 1);
      range(`${type}.raised.front`, q.front, 1);
      range(`${type}.raised.side`, q.side, 1);
      range(`${type}.raised.many`, q.many, 0);
      number(`${type}.plinth`, h.plinth, 0.4, 3);
      if (h.stories[1] > 1) say(`${type}.stories`, 'one floor on posts');
      for (const id of [q.post, q.rail, ...q.under, ...q.on, ...q.yard]) part(`${type}.raised`, id);
      for (const [m] of h.roof ?? [])
        if (!pack.roofs[m]?.parts || !pack.roofs[m].skirt)
          say(`${type}.roof`, `${m} has no strips or no skirt`);
    }
    const flat = (h.roof ?? []).every(([m]) => pack.roofs[m]?.terrace);
    if ((h.court || h.setback || h.stair || h.domes) && !(flat && pack.massive))
      say(`${type}.roof`, 'courts, terraces and domes need massive walls under flat roofs');
    if (h.short) {
      const least = pack.houses[h.short]?.length[0] ?? Infinity;
      if (!(least < h.length[0])) say(`${type}.short`, `${h.short} is no shorter`);
    }
    if (h.longFire) {
      range(`${type}.longFire`, h.longFire, 2);
      if (!h.interior || !h.vents) say(`${type}.longFire`, 'wants a room, and vents over it');
    }
    if (h.whole) {
      const { part: shell, inside, before, room, open } = h.whole;
      for (const id of [shell, inside]) part(`${type}.whole`, id);
      number(`${type}.whole.before`, before, 0, 8);
      number(`${type}.whole.room`, Math.min(room.x, room.z, room.top), 2, 20);
      number(`${type}.whole.open`, Math.max(open.x - room.x, open.z - room.z), -20, 0);
      if (h.length[0] !== h.length[1] || h.width[0] !== h.width[1])
        say(`${type}.whole`, 'has one size');
    }
    if (h.interior && (h.ground < 3.4 || h.length[0] < 14))
      say(`${type}.interior`, 'too small to enter');
  };
  for (const [type, h] of Object.entries(pack.houses ?? {})) if (h) house(type, h);

  const roof = (m: string, q: RoofRule) => {
    number(`${m}.pitch`, q.pitch, 0, 1.2);
    number(`${m}.eaves`, q.eaves, 0, 1.5);
    number(`${m}.gable`, q.gable, 0, 1.5);
    if (q.terrace) {
      part(`${m}.terrace`, q.terrace.parapet);
      part(`${m}.terrace`, q.terrace.corner);
      number(`${m}.terrace.height`, q.terrace.height, 0.3, 1.6);
      if (q.pitch > 0) say(`${m}.pitch`, 'a terrace is flat');
    }
    if (q.skirt !== undefined) number(`${m}.skirt`, q.skirt, 0.1, 0.8);
    if (q.parts) for (const id of Object.values(q.parts)) part(`${m}.parts`, id);
    if (q.barge) for (const id of Object.values(q.barge)) part(`${m}.barge`, id);
    if (q.slot && !SLOTS.includes(q.slot)) say(`${m}.slot`, 'no such slot');
    for (const c of q.tints ?? []) if (!HEX.test(c)) say(`${m}.tints`, c);
  };
  for (const [m, q] of Object.entries(pack.roofs ?? {})) if (q) roof(m, q);

  for (const set of pack.dyes ?? []) {
    if (set.length !== 3) say('dyes', 'three to a set');
    for (const c of set) if (!HEX.test(c)) say('dyes', c);
  }

  if (pack.layout?.millRoom !== undefined) number('layout.millRoom', pack.layout.millRoom, 0, 60);
  const lie = pack.layout?.farmsteads;
  if (lie) {
    number('farmsteads.household', lie.household, 1, 40);
    number('farmsteads.turn', lie.turn, 0, 0.8);
    number('farmsteads.wait', lie.wait, 0, 1000);
    range('farmsteads.apart', lie.apart, 0);
    range('farmsteads.sheds', lie.sheds, 0);
    for (const k of ['frontage', 'depth', 'setback', 'gap'] as const)
      range(`farmsteads.close.${k}`, lie.close[k], k === 'frontage' || k === 'depth' ? 4 : 0);
  }

  for (const id of Object.values(pack.props ?? {})) if (!id.includes(':')) part('props', id);
  if (pack.greens) {
    const { ring, stones, ...parts } = pack.greens;
    number('greens.ring', ring, 0, 1);
    if (!stones.length) say('greens.stones', 'none');
    for (const id of [...stones, ...Object.values(parts)])
      if (kit && !kit.parts[id]) say('greens', `the kit has no part ${id}`);
  }

  if (pack.guardian) {
    const { part: id, foot, crown, tilt } = pack.guardian;
    part('guardian', id);
    number('guardian.foot', foot, 0.5, 6);
    number('guardian.crown', crown, foot, 8);
    number('guardian.tilt', tilt, 0.6, 2.2);
  }

  if (pack.festoon) {
    const { colors, posts, trees, lights } = pack.festoon;
    if (!colors.length) say('festoon.colors', 'none');
    for (const c of colors) for (const v of c) number('festoon.colors', v, 0, 1);
    number('festoon.posts', posts, 0, 1);
    number('festoon.trees', trees, 0, 1);
    number('festoon.lights', lights, 1, 400);
  }

  if (!pack.warp) say('warp', 'none');
  else {
    range('warp.sag', pack.warp.sag, 0);
    range('warp.lean', pack.warp.lean, 0);
    number('warp.sagMax', pack.warp.sagMax, 0, 1);
    number('warp.bulge', pack.warp.bulge, 0, 0.3);
    number('warp.wobble', pack.warp.wobble, 0, 0.3);
    if (pack.warp.bow) number('warp.bow', pack.warp.bow[1], pack.warp.bow[0], 0.7);
    if (pack.warp.rise) number('warp.rise', pack.warp.rise[1], pack.warp.rise[0], 1);
  }
  for (const [slot, colors] of Object.entries(pack.palette ?? {})) {
    if (!(SLOTS as readonly string[]).includes(slot)) say(`palette.${slot}`, 'no such slot');
    if (!colors?.length) say(`palette.${slot}`, 'no colors');
    for (const c of colors ?? []) if (!HEX.test(c)) say(`palette.${slot}`, c);
  }
  return wrong;
}
