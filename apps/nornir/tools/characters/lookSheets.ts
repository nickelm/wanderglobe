/** The contact sheets of `look.preview.ts` (P-051): what to look at after an import. */
import { rng } from '@nickelm/wanderglobe/core';
import { randomAppearance } from '../../src/game/character/appearance';
import type { Appearance } from '../../src/game/character/appearance';
import { BODY_FRAMES, PEOPLES } from '../../src/game/character/peoples';
import type { BodyFrame } from '../../src/game/character/peoples';
import {
  ARMOR_WEIGHTS,
  deriveStyle,
  generateItem,
  generateOutfit,
  ITEM_TYPES,
  phonemeNameSource,
  setDrawn,
  equip,
  emptyEquipment,
} from '../../src/game/items';
import type { ArmorWeight, Equipment, WeaponClass } from '../../src/game/items';
import type { Cell, Figure, Look, Sheet } from './lookDraw';

const SEED = 1983;
const CLOTH = ['#5d3f78', '#2f5a57', '#7a2f2a', '#8a6a35'];
const names = phonemeNameSource(SEED, 'look');

/** Someone of a people, the same at every run. */
function someone(people: string, frame: BodyFrame, key = ''): Figure & { appearance: Appearance } {
  const p = PEOPLES.find((q) => q.id === people)!;
  const drawn = randomAppearance(rng(SEED, `look/${people}/${frame}${key}`), p);
  const appearance = { ...drawn, body: { ...drawn.body, frame } };
  return {
    frame,
    appearance,
    build: 0.5 + 0.5 * appearance.proportions.build,
    hair: appearance.hair.style === 'none' ? null : appearance.hair.style,
    beard:
      drawn.body.frame !== frame || appearance.facialHair === 'none' ? null : appearance.facialHair,
    skin: p.skin[Math.min(p.skin.length - 1, appearance.skin.index)],
  };
}

function outfit(
  look: Look,
  key: string,
  weight?: ArmorWeight,
  weapon: WeaponClass | 'none' = 'none',
) {
  const style = deriveStyle(SEED, `look/${key}`);
  const stream = rng(SEED, `look/outfit/${key}`);
  return generateOutfit({ stream, level: 40, style, weight, weapon }, look.catalog(), names)
    .equipment;
}

/** One item of a type in the hand it belongs to. */
function holding(look: Look, type: string, drawn: boolean): Equipment {
  const t = ITEM_TYPES.find((q) => q.id === type)!;
  // Of a few, the one with the most parts: there is more to look at.
  const [item] = [0, 1, 2, 3, 4, 5]
    .flatMap((i) => {
      const stream = rng(SEED, `look/hold/${type}/${i}`);
      const request = { stream, level: 50, style: deriveStyle(SEED, 'look/hold'), type };
      return generateItem(request, look.catalog(), names) ?? [];
    })
    .sort((p, q) => q.parts.length - p.parts.length);
  if (!item) throw new Error(`look: no ${type} can be made`);
  const put = equip(emptyEquipment(), item, { slot: t.slot, catalog: look.catalog() });
  if (!put.ok) throw new Error(`look: ${type}: ${put.reason}`);
  return setDrawn(put.equipment, drawn);
}

const sheet = (columns: number, cells: Cell[], w = 260, h = 420): Sheet => ({
  width: columns * w,
  height: Math.ceil(cells.length / columns) * h,
  columns,
  cells,
});

const HARD = [
  'Walk_Loop',
  'Sprint_Loop',
  'Crouch_Fwd_Loop',
  'Sword_Attack',
  'Sitting_Idle_Loop',
  'Bow_Shot',
  'TwoHanded_Chop',
  'Rest_Ground',
];
const READY: Record<string, string> = {
  oneHanded: 'Sword_Idle',
  twoHanded: 'TwoHanded_Ready',
  bow: 'Bow_Ready',
  staff: 'Staff_Ready',
};

export function namedSheets(look: Look): Record<string, Sheet> {
  const own = look.manifest.parts.filter((p) => p.id.startsWith('nornir.'));
  const dye = (i: number) => ({ primary: CLOTH[i % 4], secondary: '#4a3524', metal: '#a8803c' });
  const metal = { primary: '#737b85', secondary: '#4a3524', metal: '#a8803c' };
  return {
    bodies: sheet(
      6,
      BODY_FRAMES.flatMap((frame) =>
        [0, 0.5, 1].flatMap((build) =>
          [0.4, 2.7].map((yaw) => ({ frame, build, yaw, hair: 'parted' })),
        ),
      ),
    ),
    peoples: sheet(
      PEOPLES.length,
      BODY_FRAMES.flatMap((f) =>
        PEOPLES.map((p) => ({
          ...someone(p.id, f),
          clip: 'Idle_Loop',
          size: 3.3,
          center: [0, 1.4, 0] as const,
        })),
      ),
      220,
      440,
    ),
    faces: sheet(
      8,
      BODY_FRAMES.flatMap((frame) =>
        PEOPLES.slice(0, 8).map((p, i) => ({
          ...someone(p.id, frame, '/face'),
          appearance: undefined,
          hair: ['parted', 'long', 'buns', 'buzzed'][i % 4],
          beard: frame === 'masculine' && i % 3 === 0 ? 'beard' : null,
          hairColor: p.hairColors[i % p.hairColors.length],
          yaw: 0.5,
          center: [0, frame === 'masculine' ? 1.66 : 1.6, 0] as const,
          size: 0.42,
        })),
      ),
      240,
      300,
    ),
    outfits: sheet(
      8,
      BODY_FRAMES.flatMap((f) =>
        ARMOR_WEIGHTS.flatMap((w) =>
          [0, 1].map((k) => ({
            ...someone('lowland', f, `/${w}${k}`),
            appearance: undefined,
            build: k,
            equipment: outfit(look, `${w}${k}${f}`, w),
            clip: 'Idle_Loop',
            yaw: k ? 2.6 : 0.5,
          })),
        ),
      ),
    ),
    dressed: sheet(
      PEOPLES.length,
      BODY_FRAMES.flatMap((f) =>
        PEOPLES.map((p, i) => ({
          ...someone(p.id, f),
          equipment: outfit(look, `${p.id}${f}`, ARMOR_WEIGHTS[i % 4]),
          clip: 'Walk_Loop',
          at: 0.2,
          size: 3.3,
          center: [0, 1.4, 0] as const,
        })),
      ),
      220,
      440,
    ),
    garments: sheet(
      own.length,
      BODY_FRAMES.flatMap((frame) =>
        own.map((p, i) => ({
          frame,
          parts: { [p.id]: p.weight === 'plate' || p.weight === 'mail' ? metal : dye(i) },
          yaw: 0.5,
        })),
      ),
      170,
      300,
    ),
    weapons: sheet(
      9,
      [true, false].flatMap((drawn) =>
        ITEM_TYPES.filter((t) => t.weaponClass).map((t) => ({
          ...someone('lowland', drawn ? ('masculine' as const) : ('feminine' as const)),
          appearance: undefined,
          equipment: holding(look, t.id, drawn),
          clip: drawn ? READY[t.weaponClass!] : 'Idle_Loop',
          yaw: drawn ? 0.6 : 2.7,
          size: 2.4,
          center: [0, 1.05, 0] as const,
        })),
      ),
      230,
      400,
    ),
    offHands: sheet(
      6,
      [true, false].flatMap((drawn) =>
        ITEM_TYPES.filter((t) => !t.weaponClass && (t.offHandClass || t.slot === 'back')).map(
          (t) => ({
            ...someone('lowland', 'masculine'),
            appearance: undefined,
            equipment: holding(look, t.id, drawn),
            clip: drawn && t.offHandClass === 'shield' ? 'Idle_Shield_Loop' : 'Idle_Loop',
            yaw: t.slot === 'back' ? 2.7 : drawn ? 0.3 : 2.4,
          }),
        ),
      ),
    ),
    poses: sheet(
      HARD.length,
      ARMOR_WEIGHTS.flatMap((w, i) =>
        HARD.map((clip, k) => {
          const frame = BODY_FRAMES[(i + k) % 2];
          return {
            ...someone('lowland', frame, `/${w}`),
            appearance: undefined,
            build: k % 2,
            equipment: outfit(look, `pose/${w}`, w),
            clip,
            at: 0.4,
            yaw: k % 3 === 2 ? 2.4 : 0.6,
            center: [0, 0.9, 0] as const,
            size: 2.3,
          };
        }),
      ),
      250,
      330,
    ),
    levels: sheet(
      6,
      ARMOR_WEIGHTS.slice(0, 4).flatMap((w) =>
        [0, 1, 2].map((lod) => ({
          ...someone('lowland', 'feminine'),
          appearance: undefined,
          equipment: outfit(look, `lod/${w}`, w),
          lod,
          clip: 'Idle_Loop',
        })),
      ),
    ),
  };
}
