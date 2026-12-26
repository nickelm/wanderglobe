/** The contact sheets of `look.preview.ts` (P-051): what to look at after an import. */
import { rng } from '@nickelm/wanderglobe/core';
import { randomAppearance } from '../../src/game/character/appearance';
import type { Appearance } from '../../src/game/character/appearance';
import { FACE_LANDMARKS, FACE_SHAPES } from '../../src/game/character/face';
import { BODY_FRAMES, PEOPLES } from '../../src/game/character/peoples';
import type { BodyFrame } from '../../src/game/character/peoples';
import { inShape, SHAPES } from '../../src/game/character/shapes';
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
  // A people of one frame has that one, whichever the sheet asks for.
  const own = p.frames.includes(frame) ? frame : p.frames[0];
  const drawn = randomAppearance(rng(SEED, `look/${people}/${frame}${key}`), p);
  const appearance = { ...drawn, body: { frame: own } };
  return {
    frame: own,
    appearance,
    hair: appearance.hair.style === 'none' ? null : appearance.hair.style,
    beard:
      drawn.body.frame !== own || appearance.facialHair === 'none' ? null : appearance.facialHair,
    skin: p.skin[Math.min(p.skin.length - 1, appearance.skin.index)],
  };
}

function outfit(
  look: Look,
  key: string,
  weight?: ArmorWeight,
  weapon: WeaponClass | 'none' = 'none',
  wearer = 'human',
) {
  const style = deriveStyle(SEED, `look/${key}`);
  const stream = rng(SEED, `look/outfit/${key}`);
  const people = PEOPLES.find((p) => p.id === wearer);
  const request = { stream, level: 20, style, weight, weapon, people };
  return generateOutfit(request, look.catalog(), names).equipment;
}

/** One item of a type in the hand it belongs to. */
function holding(look: Look, type: string, drawn: boolean): Equipment {
  const t = ITEM_TYPES.find((q) => q.id === type)!;
  // Of a few, the one with the most parts: there is more to look at.
  const [item] = [0, 1, 2, 3, 4, 5]
    .flatMap((i) => {
      const stream = rng(SEED, `look/hold/${type}/${i}`);
      const request = { stream, level: 25, style: deriveStyle(SEED, 'look/hold'), type };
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

/** What the troll wears as a whole, by weight. */
const TROLL_OUTFITS = {
  cloth: ['smock', 'legwraps', 'footwraps', 'bracers', 'armguards', 'cap'],
  leather: ['vest', 'legwraps', 'footwraps', 'bracers', 'armguards'],
  plate: ['harness', 'greaves', 'sabatons', 'vambraces', 'armplates', 'pot'],
};
/** Dyes for one of the troll's garments: iron, sackcloth or hide. */
function trollDyes(look: Look, id: string) {
  const { types } = look.manifest.parts.find((p) => p.id === id)!;
  const weight = ITEM_TYPES.find((t) => t.id === types[0])!.armorWeight;
  if (weight === 'mail' || weight === 'plate')
    return { primary: '#6c6d6f', secondary: '#523b2c', metal: '#a8803c' };
  return ['troll.smock', 'troll.legwraps', 'troll.cap'].includes(id)
    ? { primary: '#a08c66', secondary: '#5d4630', accent: '#7a2f2a' }
    : { primary: '#6f432c', secondary: '#a08c66', accent: '#7a2f2a' };
}

const HARD = [
  'Walk_Loop',
  'Sprint_Loop',
  'Crouch_Fwd_Loop',
  'Sword_Cut',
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
      280,
      440,
    ),
    // Every face shape from three sides, a row a side.
    ...Object.fromEntries(
      BODY_FRAMES.map((frame) => [
        `faces.${frame}`,
        sheet(
          FACE_SHAPES.length,
          [0, 0.75, 1.57].flatMap((yaw) =>
            FACE_SHAPES.map((f, i) => ({
              frame,
              face: f.face,
              skin: PEOPLES[0].skin[(i * 5 + 3) % PEOPLES[0].skin.length],
              hair: ['buzzed', 'parted', 'buns'][i % 3],
              hairColor: PEOPLES[0].hairColors[i % PEOPLES[0].hairColors.length],
              yaw,
              center: [
                0,
                FACE_LANDMARKS[frame].noseTip[1] + 0.01,
                FACE_LANDMARKS[frame].skull[2] + 0.01,
              ] as const,
              size: 0.4,
            })),
          ),
          200,
          240,
        ),
      ]),
    ),
    // The peoples' own heads, two of each.
    heads: sheet(
      PEOPLES.length,
      [0, 1, 2].flatMap((k) =>
        PEOPLES.map((p) => {
          const who = someone(p.id, BODY_FRAMES[k % 2], `/head${k}`);
          return {
            ...who,
            bone: 'Head',
            center: [0, 0.07 * (p.head ? 0 : 1), p.head ? 0.3 : 0.03] as const,
            size: p.head ? 1.25 : 0.42 * (who.appearance.height / 1.75) ** 0.5,
            yaw: k === 1 ? 0.1 : 0.6,
          };
        }),
      ),
      260,
      300,
    ),
    troll: sheet(
      4,
      [
        ...[0, 0.7, 1.57, 3.14].map((yaw) => ({ yaw, clip: 'Idle_Loop' })),
        { yaw: 0.6, clip: 'Walk_Loop', at: 0.25 },
        { yaw: 0.6, clip: 'Sitting_Idle_Loop', at: 0 },
        { yaw: 0.5, clip: 'Sword_Cut', at: 0.4 },
        { yaw: 2.5, clip: 'Walk_Loop', at: 0.7 },
        ...[0.1, 0.8, 2.5].map((yaw, i) => ({
          yaw,
          clip: ['Idle_Loop', 'TwoHanded_Ready', 'Walk_Loop'][i],
          equipment: setDrawn(
            outfit(
              look,
              `troll${i}`,
              'leather',
              (['oneHanded', 'twoHanded', 'oneHanded'] as const)[i],
              'troll',
            ),
            i < 2,
          ),
        })),
        {
          yaw: 1.2,
          clip: 'Sword_Cut',
          at: 0.35,
          equipment: setDrawn(outfit(look, 'troll0', 'leather', 'oneHanded', 'troll'), true),
        },
      ].map((c, i) => ({
        ...someone('troll', 'masculine', `/troll${i < 8 ? 0 : i}`),
        size: 3.7,
        center: [0, 1.45, 0] as const,
        ...c,
      })),
      420,
      440,
    ),
    // A shape a sheet: from all sides, its head, and in the poses that bend it the most.
    ...Object.fromEntries(
      SHAPES.flatMap((s) => {
        const beast = { frame: s.frame, appearance: inShape(s) };
        // The stag's antlers stand over it, a third of its height.
        const over = s.id === 'stag' ? 1.3 : 1;
        const whole = {
          size: 1.25 * over * s.made,
          center: [0, 0.5 * over * s.made, 0] as const,
        };
        const turns = [0, 0.7, 1.57, 2.4, 3.14];
        const cells: Partial<Cell>[] = [
          ...turns.map((yaw) => ({ yaw, clip: 'Idle_Loop' })),
          { yaw: 0.6, clip: 'Walk_Loop', at: 0.25 },
          { yaw: 0.9, clip: 'Sprint_Loop', at: 0.3 },
          { yaw: 0.5, clip: 'Sword_Cut', at: 0.4 },
          { yaw: -0.6, clip: 'Sword_Cut', at: 0.7 },
          { yaw: 0.6, clip: 'Crouch_Idle_Loop' },
        ];
        // The boar's snout is half as long again.
        const long = s.id === 'boar' ? 1.3 : over;
        const head = { size: 0.62 * long * (s.made / 2.3), bone: 'Head' };
        return [
          [
            s.id,
            sheet(
              5,
              cells.map((c) => ({ ...beast, ...whole, ...c })),
              400,
              440,
            ),
          ],
          [
            `${s.id}.shape`,
            sheet(
              5,
              cells.map((c) => ({ ...beast, ...whole, plain: true, ...c })),
              400,
              440,
            ),
          ],
          [
            `${s.id}.near`,
            sheet(
              3,
              [
                { yaw: 0.5, clip: 'Idle_Loop' },
                { yaw: 0.5, clip: 'Sword_Cut', at: 0.4 },
                { yaw: 2.7, clip: 'Idle_Loop' },
              ].map((c) => ({ ...beast, ...whole, size: 1.12 * over * s.made, ...c })),
              660,
              760,
            ),
          ],
          [
            `${s.id}.head`,
            sheet(
              4,
              [0, 0.6, 1.57, 2.6].map((yaw) => ({
                ...beast,
                ...head,
                yaw,
                center: [0, 0.04 / long, 0.1 * long] as const,
                clip: 'Idle_Loop',
              })),
              460,
              500,
            ),
          ],
        ];
      }),
    ),
    trollwear: sheet(
      5,
      look.manifest.parts
        .filter((p) => p.id.startsWith('troll.') && p.peoples)
        .flatMap(({ id }) =>
          (
            [
              [0.5, 'Idle_Loop', 0],
              [2.6, 'Idle_Loop', 0],
              [0.8, 'Sprint_Loop', 0.3],
              [1.6, 'Crouch_Idle_Loop', 0],
              [-0.6, 'Sword_Cut', 0.3],
            ] as const
          ).map(([yaw, clip, at]) => ({
            ...someone('troll', 'masculine', '/troll0'),
            parts: { [id]: trollDyes(look, id) },
            ...{ size: 3.5, center: [0, 1.4, 0] as const, yaw, clip, at },
          })),
        ),
      384,
      384,
    ),
    trolloutfits: sheet(
      4,
      Object.values(TROLL_OUTFITS).flatMap((worn) =>
        (
          [
            [0.5, 'Idle_Loop', 0],
            [2.6, 'Idle_Loop', 0],
            [0.6, 'Sprint_Loop', 0.3],
            [2.4, 'Sprint_Loop', 0.05],
          ] as const
        ).map(([yaw, clip, at]) => ({
          ...someone('troll', 'masculine', '/troll0'),
          parts: Object.fromEntries(
            worn.map((x) => [`troll.${x}`, trollDyes(look, `troll.${x}`)] as const),
          ),
          ...{ size: 3.4, center: [0, 1.4, 0] as const, yaw, clip, at },
        })),
      ),
      480,
      480,
    ),
    outfits: sheet(
      8,
      BODY_FRAMES.flatMap((f) =>
        ARMOR_WEIGHTS.flatMap((w) =>
          [0, 1].map((k) => ({
            ...someone('human', f, `/${w}${k}`),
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
          equipment: outfit(look, `${p.id}${f}`, ARMOR_WEIGHTS[i % 4], 'none', p.id),
          clip: 'Walk_Loop',
          at: 0.2,
          size: 3.3,
          center: [0, 1.4, 0] as const,
        })),
      ),
      280,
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
          ...someone('human', drawn ? ('masculine' as const) : ('feminine' as const)),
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
            ...someone('human', 'masculine'),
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
            ...someone('human', frame, `/${w}`),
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
          ...someone('human', 'feminine'),
          appearance: undefined,
          equipment: outfit(look, `lod/${w}`, w),
          lod,
          clip: 'Idle_Loop',
        })),
      ),
    ),
  };
}
