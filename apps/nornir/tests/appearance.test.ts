/**
 * The appearance model (P-051): the peoples' data, the clamp and its validation, random members
 * of each people, the bones' proportions against the height asked for, and the saved record.
 */
import { describe, expect, it } from 'vitest';
import { rng } from '@nickelm/wanderglobe/core';
import {
  APPEARANCE_VERSION,
  appearanceChoices,
  bodyCapsule,
  buildShare,
  clampAppearance,
  DEFAULT_NAME,
  defaultAppearance,
  FACE_SLIDERS,
  faceOf,
  lookParts,
  NAME_LENGTH,
  NONE,
  randomAppearance,
  REFERENCE_MEASURES,
  skinColor,
  STANDARD_PARTS,
  statureOf,
  toBoneProportions,
  upgradeAppearance,
  validateAppearance,
} from '../src/game/character/appearance';
import type { AvailableParts, BodyMeasures } from '../src/game/character/appearance';
import {
  BONE_ROLES,
  peopleById,
  PEOPLES,
  SLIDERS,
  strideFactor,
} from '../src/game/character/peoples';
import type { People } from '../src/game/character/peoples';
import { defaultCharacter, readCharacter, writeCharacter } from '../src/game/character/record';

const people = (id: string): People => {
  const p = peopleById(id);
  if (!p) throw new Error(id);
  return p;
};
const human = people('human');
const troll = people('troll');
const HEX = /^#[0-9a-f]{6}$/;
const json = (x: unknown): unknown => JSON.parse(JSON.stringify(x));

describe('the peoples', () => {
  it('are at least five, each with sound data', () => {
    expect(PEOPLES.length).toBeGreaterThanOrEqual(5);
    expect(new Set(PEOPLES.map((p) => p.id)).size).toBe(PEOPLES.length);
    for (const p of PEOPLES) {
      expect(json(p)).toEqual(p);
      expect(p.height.min).toBeLessThan(p.height.mean);
      expect(p.height.mean).toBeLessThan(p.height.max);
      expect(p.capsule.height).toBe(p.height.mean);
      for (const s of SLIDERS) {
        expect(p.limits[s].min).toBeGreaterThanOrEqual(-1);
        expect(p.limits[s].min).toBeLessThanOrEqual(0);
        expect(p.limits[s].max).toBeGreaterThanOrEqual(0);
        expect(p.limits[s].max).toBeLessThanOrEqual(1);
      }
      for (const c of [...p.skin, ...p.hairColors, ...p.eyeColors]) expect(c).toMatch(HEX);
      // Head, hands and feet keep their shape.
      for (const role of ['head', 'hand', 'foot'] as const) {
        const b = p.proportions[role];
        if (b) expect(b.length).toBe(b.thickness);
      }
      for (const angles of Object.values(p.posture))
        for (const x of angles) expect(Math.abs(x)).toBeLessThan(0.5);
    }
  });

  it('span dark to pale skin in every human-like people', () => {
    const luma = (hex: string) => {
      const n = parseInt(hex.slice(1), 16);
      return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
    };
    for (const p of PEOPLES.filter((q) => q.surface.kind === 'skin')) {
      expect(Math.min(...p.skin.map(luma))).toBeLessThan(0.15);
      expect(Math.max(...p.skin.map(luma))).toBeGreaterThan(0.8);
    }
  });

  it('has a troll: huge, of long strides, long-armed, stooped', () => {
    expect([troll.height.min, troll.height.max]).toEqual([2.6, 3.2]);
    expect(troll.surface.kind).toBe('bark');
    expect(troll.surface.moss).toBeGreaterThan(0);
    // It is as fast as anybody (D-1214).
    for (const p of PEOPLES) expect(p.gait.speed, p.id).toBe(1);
    expect(strideFactor(troll)).toBeGreaterThan(1.3);
    expect(troll.posture.spine![0]).toBeGreaterThan(0);
    // The clips' legs are left alone, so its feet stay where they set them.
    for (const role of ['pelvis', 'thigh', 'calf', 'foot'] as const)
      expect(troll.posture[role]).toBeUndefined();
    // Against a human body of the same stature, its arms are longer and its hands larger.
    const h = (p: People) => toBoneProportions({ ...defaultAppearance(p), height: 2.9 }, p);
    expect(h(troll).lowerArm.length).toBeGreaterThan(1.2 * h(human).lowerArm.length);
    expect(h(troll).hand.length).toBeGreaterThan(1.3 * h(human).hand.length);
  });
});

describe('what is drawn', () => {
  it('is a human-like head and body, or what a people has in their place', () => {
    const a = { ...defaultAppearance(human), facialHair: 'beard' };
    expect(lookParts(a, human).map((l) => l.part)).toEqual([
      'body',
      'eyes',
      'brows',
      'parted',
      'beard',
    ]);
    expect(lookParts(a, human).filter((l) => l.body)).toHaveLength(1);
    const own = lookParts(defaultAppearance(troll), troll);
    expect(own.every((l) => l.part.startsWith('troll.'))).toBe(true);
    expect(own.filter((l) => l.body).map((l) => l.part)).toEqual(['troll.body']);
    // Always decent: the kilt is no choice.
    expect(own.map((l) => l.part)).toContain('troll.kilt');
    const more = lookParts({ ...defaultAppearance(troll), extras: ['troll.beard'] }, troll);
    expect(more.map((l) => l.part)).toContain('troll.beard');
  });

  it('has the build of the people from one end of the slider to the other', () => {
    const at = (build: number) => {
      const a = defaultAppearance(people('dvarg'));
      return buildShare({ proportions: { ...a.proportions, build } }, people('dvarg'));
    };
    expect(at(-1)).toBeCloseTo(people('dvarg').build.min, 12);
    expect(at(1)).toBeCloseTo(people('dvarg').build.max, 12);
  });

  it('has a face of the shape, the people and the sliders', () => {
    const a = defaultAppearance(human);
    const keen = { ...a, face: 'keen' };
    expect(faceOf(keen, human)).not.toEqual(faceOf(a, human));
    expect(faceOf(keen, people('dvarg')).noseWidth).toBeGreaterThan(faceOf(keen, human).noseWidth!);
    const long = { ...keen, features: { ...a.features, nose: 1 } };
    expect(faceOf(long, human).nose).toBeGreaterThan(faceOf(keen, human).nose!);
    // A slider stays within what a face may do.
    const most = { ...a, face: 'hawk', features: { ...a.features, nose: 1 } };
    expect(faceOf(most, human).nose).toBe(1);
    expect(faceOf(a, troll).head).toBe('troll');
    expect(faceOf(a, human).head).toBeUndefined();
  });
});

describe('the clamp and the validation', () => {
  it('finds every default valid, and returns it as it is', () => {
    for (const p of PEOPLES) {
      const a = defaultAppearance(p);
      expect(validateAppearance(a, p, STANDARD_PARTS)).toEqual([]);
      expect(clampAppearance(a, p, STANDARD_PARTS)).toEqual(a);
    }
  });

  it('names each broken field and brings it within the limits', () => {
    const a = {
      ...defaultAppearance(troll),
      name: '  \u0007' + 'x'.repeat(60),
      body: { frame: 'feminine' },
      height: 9,
      proportions: { ...defaultAppearance(troll).proportions, arms: -1, legs: NaN },
      skin: { index: 99, light: -3, warm: 0 },
      hair: { style: 'buns', color: '#ff00ff' },
      facialHair: 'braids',
      eyes: 'green',
      features: { ...defaultAppearance(troll).features, nose: 4 },
      extras: ['troll.tusks', 'wings'],
    };
    expect(validateAppearance(a, troll, STANDARD_PARTS).sort()).toEqual(
      [
        'body.frame',
        'extras',
        'eyes',
        'facialHair',
        'features.nose',
        'hair.color',
        'hair.style',
        'height',
        'name',
        'proportions.arms',
        'proportions.legs',
        'skin.index',
        'skin.light',
      ].sort(),
    );
    const c = clampAppearance(a, troll, STANDARD_PARTS);
    expect(validateAppearance(c, troll, STANDARD_PARTS)).toEqual([]);
    expect(c.name).toBe('x'.repeat(NAME_LENGTH));
    // The troll's body is modeled once.
    expect(c.body).toEqual({ frame: 'masculine' });
    expect(c.features.nose).toBe(1);
    expect(c.height).toBe(3.2);
    expect(c.proportions.arms).toBe(-0.3);
    expect(c.proportions.legs).toBe(0);
    expect(c.skin).toEqual({ index: troll.skin.length - 1, light: -1, warm: 0 });
    expect(c.hair.style).toBe(NONE);
    expect(troll.hairColors).toContain(c.hair.color);
    expect(c.facialHair).toBe('none');
    expect(c.extras).toEqual(['troll.tusks']);
  });

  it('cleans a name in one pass, so the clamped name is valid', () => {
    for (const [raw, name] of [
      ['Al \u200b dan', 'Al dan'],
      ['Al\u200b \u0007 \u200bdan', 'Al dan'],
      ['Al\tdan\n', 'Al dan'],
      ['\u200b \u200b', DEFAULT_NAME],
      ['x'.repeat(NAME_LENGTH - 1) + ' y', 'x'.repeat(NAME_LENGTH - 1)],
    ]) {
      const c = clampAppearance({ name: raw }, human);
      expect(c.name).toBe(name);
      expect(validateAppearance(c, human)).toEqual([]);
    }
  });

  it('holds to the parts there are, and keeps unknown ids when no list is given', () => {
    const few: AvailableParts = {
      bodies: [{ frame: 'feminine' }],
      hair: ['curls'],
      facialHair: [],
      faces: ['only'],
    };
    const a = { ...defaultAppearance(human), hair: { style: 'topknot', color: '#17120f' } };
    expect(clampAppearance(a, human).hair.style).toBe('topknot');
    expect(clampAppearance(a, human, few)).toMatchObject({
      body: { frame: 'feminine' },
      hair: { style: 'curls' },
      facialHair: 'none',
      face: 'only',
    });
    // The people's rules hold with or without the list.
    expect(clampAppearance(a, troll).hair.style).toBe(NONE);
    expect(clampAppearance({ facialHair: 'braids' }, troll).facialHair).toBe('none');
    // Parts that share no body with the people still give one that can be drawn.
    expect(appearanceChoices(troll, few).bodies).toEqual([{ frame: 'masculine' }]);
  });

  it('takes a character over from the peoples’ placeholder names, without a word', () => {
    for (const [before, now, name, plural] of [
      ['lowland', 'human', 'Människa', 'Människor'],
      ['hill', 'dvarg', 'Dvärg', 'Dvärgar'],
      ['forest', 'alv', 'Frostalv', 'Frostalver'],
      ['river', 'vatte', 'Kobold', 'Kobolds'],
    ] as const) {
      const p = people(now);
      expect(p).toMatchObject({ name, plural });
      expect(peopleById(before)).toBe(p);
      const a = randomAppearance(rng(1983, `appearance/former/${now}`), p);
      const kept = writeCharacter(a, null);
      const notes: string[] = [];
      const old = { ...kept, appearance: { ...kept.appearance, people: before } };
      expect(readCharacter(old, notes)?.appearance).toEqual(a);
      expect(notes).toEqual([]);
    }
  });

  it('takes a record of version 1 over, with its hair, colors and height', () => {
    const now = { ...defaultAppearance(human), height: 1.83, face: 'hawk', name: 'Old' };
    const { features: _none, ...rest } = now;
    const old = { ...rest, version: 1, body: { base: 'superhero', frame: 'feminine' } };
    const up = upgradeAppearance(old);
    expect(clampAppearance(up, human)).toEqual({ ...now, body: { frame: 'feminine' } });
    expect(validateAppearance(up, human)).toEqual([]);
    expect(upgradeAppearance(now)).toBe(now);
    expect(upgradeAppearance(null)).toBeNull();
    // And through the saved record, without a word to the player.
    const notes: string[] = [];
    const read = readCharacter({ ...defaultCharacter(), appearance: old }, notes);
    expect(read?.appearance.version).toBe(APPEARANCE_VERSION);
    expect(read?.appearance.height).toBe(1.83);
    expect(notes).toEqual([]);
  });

  it('takes anything without throwing', () => {
    for (const x of [null, undefined, 7, 'a', [], { body: 3, extras: 'tail', hair: [] }]) {
      const c = clampAppearance(x, human, STANDARD_PARTS);
      expect(validateAppearance(c, human, STANDARD_PARTS)).toEqual([]);
      expect(c.name).toBe(DEFAULT_NAME);
      expect(validateAppearance(x, human).length).toBeGreaterThan(0);
    }
  });
});

describe('random appearances and the bones', () => {
  /** A rig of other proportions than the reference: the height must hold on any. */
  const other: BodyMeasures = {
    foot: 0.11,
    calf: 0.39,
    thigh: 0.47,
    pelvis: 0.05,
    spine: 0.51,
    neck: 0.12,
    head: 0.25,
  };

  it('are valid, survive JSON and stand at their height to a millimeter, 2000 per people', () => {
    for (const p of PEOPLES) {
      const r = rng(1983, `appearance-${p.id}`);
      let invalid = 0;
      let outside = 0;
      let changed = 0;
      let worst = 0;
      let least = Infinity;
      const seen = { skin: new Set<number>(), extras: new Set<string>(), names: new Set<string>() };
      for (let i = 0; i < 2000; i++) {
        const a = randomAppearance(r, p);
        if (validateAppearance(a, p, STANDARD_PARTS).length > 0) invalid++;
        // Against the people's own data, apart from the clamp that validation rests on.
        const inside =
          a.height >= p.height.min &&
          a.height <= p.height.max &&
          SLIDERS.every(
            (s) => a.proportions[s] >= p.limits[s].min && a.proportions[s] <= p.limits[s].max,
          ) &&
          p.frames.includes(a.body.frame) &&
          FACE_SLIDERS.every((f) => Math.abs(a.features[f]) <= 1) &&
          p.skin[a.skin.index] !== undefined &&
          Math.max(Math.abs(a.skin.light), Math.abs(a.skin.warm)) <= 1 &&
          p.hairColors.includes(a.hair.color) &&
          p.eyeColors.includes(a.eyes) &&
          (a.hair.style === NONE || (p.hair ?? STANDARD_PARTS.hair).includes(a.hair.style)) &&
          (a.facialHair === NONE ||
            (p.facialHair ?? STANDARD_PARTS.facialHair).includes(a.facialHair)) &&
          STANDARD_PARTS.faces.includes(a.face) &&
          a.extras.every((id) => p.extras.some((e) => e.id === id && e.optional));
        if (!inside) outside++;
        if (JSON.stringify(clampAppearance(json(a), p, STANDARD_PARTS)) !== JSON.stringify(a))
          changed++;
        for (const base of [REFERENCE_MEASURES, other]) {
          const bones = toBoneProportions(a, p, base);
          worst = Math.max(worst, Math.abs(statureOf(bones, base) - a.height));
          for (const role of BONE_ROLES)
            least = Math.min(least, bones[role].length, bones[role].thickness);
        }
        seen.skin.add(a.skin.index);
        seen.names.add(a.name);
        for (const e of a.extras) seen.extras.add(e);
      }
      expect(invalid).toBe(0);
      expect(outside).toBe(0);
      expect(changed).toBe(0);
      expect(worst).toBeLessThan(1e-3);
      expect(least).toBeGreaterThan(0.3);
      expect(seen.skin.size).toBe(p.skin.length);
      expect(seen.names.size).toBeGreaterThan(300);
      expect(seen.extras.size).toBe(p.extras.filter((e) => e.optional).length);
    }
  });

  it('are the same from the same stream', () => {
    const draw = () => randomAppearance(rng(7, 'looks'), troll);
    expect(draw()).toEqual(draw());
  });

  it('sums by hand to the height, for a mean human body', () => {
    const a = { ...defaultAppearance(human), height: 1.8 };
    const sum = Object.values(REFERENCE_MEASURES).reduce((x, y) => x + y, 0);
    expect(sum).toBeCloseTo(1.8, 12);
    for (const role of BONE_ROLES) {
      expect(toBoneProportions(a, human)[role].length).toBeCloseTo(1, 12);
      expect(toBoneProportions(a, human)[role].thickness).toBeCloseTo(1, 12);
    }
  });

  it('moves the proportion a slider names, the height unchanged', () => {
    const plain = defaultAppearance(human);
    const at = (s: Partial<typeof plain.proportions>) =>
      toBoneProportions({ ...plain, proportions: { ...plain.proportions, ...s } }, human);
    const mean = at({});
    expect(at({ build: 1 }).spine.thickness).toBeGreaterThan(mean.spine.thickness);
    expect(at({ shoulders: 1 }).clavicle.length).toBeGreaterThan(mean.clavicle.length);
    expect(at({ hips: 1 }).pelvis.thickness).toBeGreaterThan(mean.pelvis.thickness);
    expect(at({ arms: 1 }).lowerArm.length).toBeGreaterThan(mean.lowerArm.length);
    expect(at({ hands: -1 }).hand.length).toBeLessThan(mean.hand.length);
    // Longer legs shorten the torso, a larger head the rest.
    const legs = at({ legs: 1 });
    expect(legs.thigh.length).toBeGreaterThan(mean.thigh.length);
    expect(legs.spine.length).toBeLessThan(mean.spine.length);
    expect(statureOf(at({ head: 1 }))).toBeCloseTo(plain.height, 12);
  });

  it('reports the capsule at the stature, and the skin color with its shift', () => {
    const a = { ...defaultAppearance(troll), height: 3.2 };
    expect(bodyCapsule(a, troll).height).toBe(3.2);
    expect(bodyCapsule(a, troll).radius).toBeCloseTo((0.7 * 3.2) / 2.9, 12);
    expect(skinColor(a, troll)).toBe(troll.skin[a.skin.index]);
    expect(skinColor({ ...a, skin: { index: 0, light: 1, warm: 1 } }, troll)).toMatch(HEX);
    expect(skinColor({ ...a, skin: { index: 0, light: 1, warm: 1 } }, troll)).not.toBe(
      troll.skin[0],
    );
  });
});

describe('the character record', () => {
  it('reads back what it wrote, through JSON, for every people', () => {
    for (const p of PEOPLES) {
      const rec = writeCharacter(randomAppearance(rng(4, p.id), p), { v: 1, worn: { hands: 'x' } });
      const notes: string[] = [];
      expect(readCharacter(json(rec), notes)).toEqual(rec);
      expect(notes).toEqual([]);
    }
  });

  it('hands the equipment to its reader, and notes one that fails', () => {
    const rec = { ...defaultCharacter(), equipment: { v: 1, worn: ['a', 'b'] } };
    const notes: string[] = [];
    const read = readCharacter(rec, notes, {
      equipment: (raw, n) => {
        n.push('one item left out');
        return { ...(raw as object), worn: ['a'] };
      },
    });
    expect(read?.equipment).toEqual({ v: 1, worn: ['a'] });
    expect(notes).toEqual(['one item left out']);
    const failing = [
      () => undefined,
      () => {
        throw new Error('no');
      },
    ];
    for (const equipment of failing) {
      const n: string[] = [];
      const r = readCharacter(rec, n, { equipment });
      expect(r?.equipment).toBeNull();
      expect(r?.appearance).toEqual(rec.appearance);
      expect(n).toEqual(["its character's equipment was unreadable and was left out"]);
    }
  });

  it('notes a people it does not know, on writing as on reading', () => {
    const notes: string[] = [];
    const rec = writeCharacter({ ...defaultAppearance(), people: 'gone' }, null, notes);
    expect(rec.appearance.people).toBe('human');
    expect(notes).toEqual(["its character's people is not known; it is one of the Människor now"]);
  });

  it('writes a valid record of looks that are none, or of a lookup that throws', () => {
    for (const bad of [null, undefined, 3]) {
      const notes: string[] = [];
      expect(writeCharacter(bad as never, { v: 1 }, notes)).toEqual({
        ...defaultCharacter(),
        equipment: { v: 1 },
      });
      expect(notes).toHaveLength(1);
    }
    const notes: string[] = [];
    const lookup = () => {
      throw new Error('no');
    };
    expect(writeCharacter(defaultAppearance(), null, notes, lookup)).toEqual(defaultCharacter());
    expect(notes).toHaveLength(1);
    // Reading keeps the equipment too.
    const read = readCharacter({ ...defaultCharacter(), equipment: { v: 1 } }, [], {
      people: lookup,
    });
    expect(read?.equipment).toEqual({ v: 1 });
  });

  it('never throws, on writing or reading', () => {
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    const notes: string[] = [];
    expect(writeCharacter(defaultAppearance(), loop, notes).equipment).toBeNull();
    expect(notes).toHaveLength(1);
    for (const raw of [null, 3, [], {}, { v: 1 }, { v: 1, appearance: loop, equipment: loop }]) {
      const n: string[] = [];
      expect(() => readCharacter(raw, n)).not.toThrow();
      expect(n.length).toBeGreaterThan(0);
    }
  });
});
