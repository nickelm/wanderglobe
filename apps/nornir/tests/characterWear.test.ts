/**
 * How a dressed figure is put together (P-051): the rim its trims follow, what lies under what,
 * where things hang on a cloak or a pack, and the swing of a cloak. On the committed files.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { CharacterAssets } from '../src/app/character/assets';
import { CLOAK_TUNING, CloakSwing, SWING_ENTRIES, swingShare } from '../src/app/character/cloak';
import type { MeshLibrary } from '../src/app/character/library';
import { buildCharacter, shownTriangles } from '../src/app/character/merge';
import { HANGS, HELD_ENTRIES, SWING_ENTRY } from '../src/app/character/plan';
import type { CharacterPlan } from '../src/app/character/plan';
import { EDGE_REACH, RING_LEG, RING_STEP, rimOf } from '../src/app/character/rim';
import { depths, STOW_TUNING, stowed } from '../src/app/character/stow';
import { skinningPalette } from '../src/game/animation';
import type { Rig } from '../src/game/animation';
import { quatMul, rotate } from '../src/game/animation/math';
import { defaultAppearance } from '../src/game/character/appearance';
import type { SocketFrame } from '../src/game/character/manifest';
import { peopleById } from '../src/game/character/peoples';
import { BODY_REGIONS, emptyEquipment } from '../src/game/items';
import type { Equipment, Slot } from '../src/game/items';
import { loadForChecks } from '../tools/characters/checksLoad';
import { plainItem } from '../tools/characters/checksOutfits';

let assets: CharacterAssets;
let library: MeshLibrary;
let rig: Rig;
beforeAll(async () => {
  ({ assets, library } = await loadForChecks());
  rig = assets.frames.masculine.rig;
}, 60_000);

/** The equipment of the plain parts of these ids. */
function wearing(ids: readonly string[]): Equipment {
  const items: Equipment['items'] = {};
  for (const id of ids) {
    const item = plainItem([assets.catalog.get(id)!]);
    items[item.slot as Slot] = item;
  }
  return { ...emptyEquipment(), items };
}
const plan = (...ids: string[]): CharacterPlan => {
  const people = peopleById('human')!;
  const a = defaultAppearance(people, { ...assets.available, bodies: [{ frame: 'masculine' }] });
  return assets.wardrobe.plan(a, people, wearing(ids));
};
const piece = (p: CharacterPlan, id: string) =>
  p.mesh.pieces.find((x) => x.mesh.startsWith(`${id}.`) || x.mesh === id)!;

describe('the rim', () => {
  /** A tube round the trunk: `rows` of 24 points, each row a height and a radius (m). */
  const tube = (
    rows: readonly (readonly [number, number])[],
    pleat = 0,
    /** A sheet of its own begins at this row. */
    apart = -1,
  ) => {
    const n = 24;
    const position = Float32Array.from(
      rows.flatMap(([y, r]) =>
        Array.from({ length: n }, (_, i) => {
          const a = (i * 2 * Math.PI) / n;
          const q = r + (i % 2 ? pleat : 0);
          return [q * Math.sin(a), y, q * Math.cos(a)];
        }).flat(),
      ),
    );
    const index = Uint16Array.from(
      rows.slice(1).flatMap((_, j) =>
        j + 1 === apart
          ? []
          : Array.from({ length: n }, (__, i) => {
              const [a, b] = [j * n + i, j * n + ((i + 1) % n)];
              return [a, b, a + n, b, b + n, a + n];
            }).flat(),
      ),
    );
    const { edge, ring } = rimOf(position, index);
    const at = (row: number) => (edge[row * n] * EDGE_REACH) / 255;
    return { at, ring };
  };

  it('is counted from a hem, along the cloth, whatever its pleats', () => {
    for (const pleat of [0, 0.03]) {
      const t = tube(
        [
          [0.5, 0.3],
          [0.54, 0.3],
          [0.58, 0.3],
          [0.9, 0.3],
          [1.3, 0.3],
        ],
        pleat,
      );
      expect(t.at(0)).toBe(0);
      expect(t.at(1)).toBeCloseTo(0.04, 2);
      expect(t.at(2)).toBeCloseTo(0.08, 2);
      expect(t.at(3)).toBeCloseTo(EDGE_REACH, 3);
    }
  });

  it('lies on the fold where a hem is turned under', () => {
    const t = tube([
      [0.52, 0.29],
      [0.5, 0.295],
      [0.5, 0.3],
      [0.55, 0.3],
      [0.9, 0.3],
    ]);
    expect(t.at(2)).toBeLessThan(0.006);
    expect(t.at(3)).toBeCloseTo(0.05, 1);
  });

  it('is not where a band is sewn to its cloth', () => {
    const rows = [
      [0.4, 0.303],
      [0.5, 0.303],
      [0.501, 0.3],
      [0.55, 0.3],
      [1.1, 0.3],
    ] as const;
    const t = tube(rows, 0, 2);
    expect(t.at(0)).toBe(0);
    for (const row of [1, 2]) expect(t.at(row)).toBeCloseTo(0.1, 1);
    // Further apart they are two hems, one over the other.
    const loose = tube(
      rows.map(([y, r], i) => [y + (i > 1 ? 0.02 : 0), r] as const),
      0,
      2,
    );
    expect([loose.at(1), loose.at(2)]).toEqual([0, 0]);
  });

  it('knows how far round its hem is', () => {
    const { ring } = tube([
      [0.5, 0.3],
      [0.6, 0.3],
    ]);
    expect(ring[0] * RING_STEP).toBeCloseTo(0.3, 1);
    // A boot's top goes round one leg.
    const boot =
      library.get('knight.greaves.masculine', 0) ?? library.get('ranger.boots.masculine', 0);
    if (boot?.ring) expect(Math.max(...boot.ring)).toBeGreaterThan(RING_LEG);
  });
});

describe('what lies under what', () => {
  it('a garment leaves out what one further out covers, and keeps it alone', () => {
    const alone = piece(plan('peasant.trousers'), 'peasant.trousers');
    const under = piece(plan('peasant.trousers', 'nornir.robe'), 'peasant.trousers');
    const m = library.get(alone.mesh, 0)!;
    const count = (p: typeof alone) => [...shownTriangles(p, m)].length;
    expect(count(alone)).toBe(m.index.length / 3);
    expect(count(under)).toBeLessThan(count(alone) * 0.7);
    const thighs = 1 << BODY_REGIONS.indexOf('thighs');
    expect(alone.hide & thighs).toBe(0);
    expect(under.hide & thighs).toBe(thighs);
  });

  it('hides no sleeve under a glove', () => {
    const tunic = piece(plan('peasant.tunic', 'nornir.mailGloves'), 'peasant.tunic');
    expect(tunic.hide & (1 << BODY_REGIONS.indexOf('hands'))).toBe(0);
  });

  it('a mantle hides the collar beneath its own, and a troll’s arm guards, which have none, nothing', () => {
    const neck = 1 << BODY_REGIONS.indexOf('neck');
    expect(piece(plan('peasant.tunic', 'nornir.mantle'), 'peasant.tunic').hide & neck).toBe(neck);
    const guards = assets.catalog.get('troll.armguards')!;
    const worn = { ...plainItem([guards]), type: 'mantle', armorWeight: 'cloth' as const };
    const troll = peopleById('troll')!;
    const a = defaultAppearance(troll, { ...assets.available, bodies: [{ frame: 'masculine' }] });
    for (const chest of ['troll.smock', 'troll.vest']) {
      const { items, ...rest } = wearing([chest]);
      const p = assets.wardrobe.plan(a, troll, { ...rest, items: { ...items, shoulders: worn } });
      expect(piece(p, 'troll.armguards'), chest).toBeDefined();
      expect(piece(p, chest).hide, chest).toBe(0);
    }
  });

  it('steel lies over a cloak and cloth beneath it', () => {
    const rank = (p: CharacterPlan, id: string) => piece(p, id).rank % HANGS;
    const steel = plan('nornir.pauldrons', 'nornir.cloak');
    expect(rank(steel, 'nornir.pauldrons')).toBeGreaterThan(rank(steel, 'nornir.cloak'));
    const cloth = plan('nornir.mantle', 'nornir.cloak');
    expect(rank(cloth, 'nornir.mantle')).toBeLessThan(rank(cloth, 'nornir.cloak'));
  });
});

describe('things that hang', () => {
  const type = (id: string, slot: Slot) => ({
    ...plainItem([assets.catalog.parts[0]]),
    type: id,
    slot,
  });
  const back: SocketFrame = { bone: 'spine_03', position: [0, 0, 0], rotation: [0, 0, 0, 1] };
  const moved = (s: SocketFrame) => Math.hypot(...s.position);

  it('stay where they are on someone without a cloak, a pack or a skirt', () => {
    const shield = type('shield', 'offHand');
    expect(stowed(rig, back, 'back', shield, { offHand: shield }, () => 0.2)).toBe(back);
    expect(stowed(rig, back, 'hip_l', shield, {}, () => 0.2)).toBe(back);
  });

  it('give way to a cloak, and a shield to the depth of a pack', () => {
    const shield = type('shield', 'offHand');
    const cloak = type('cloak', 'cloak');
    const pack = type('pack', 'back');
    const over = (depth: number, worn: Equipment['items']) =>
      moved(stowed(rig, back, 'back', shield, { offHand: shield, ...worn }, () => depth));
    const { out, lean } = STOW_TUNING.cloak;
    const long = type('greatsword', 'mainHand');
    const on = stowed(rig, back, 'back', long, { mainHand: long, cloak }, () => 0);
    expect(2 * Math.acos(on.rotation[3])).toBeCloseTo(lean, 3);
    // A shield is hollow: it leans less, or it would hang in the air behind the back.
    const disc = stowed(rig, back, 'back', shield, { offHand: shield, cloak }, () => 0);
    expect(2 * Math.acos(disc.rotation[3])).toBeCloseTo(STOW_TUNING.shieldOnCloak.lean, 3);
    expect(STOW_TUNING.shieldOnCloak.lean).toBeLessThan(lean);
    // Leaning about the shoulders moves it less than what it stands off by.
    expect(moved(on)).toBeGreaterThan(0.7 * out);
    expect(Math.min(out, lean)).toBeGreaterThan(0.01);
    expect(over(0.3, { back: pack })).toBeGreaterThan(over(0.2, { back: pack }) + 0.09);
  });

  it('lean out at the hip over a robe, to their own side', () => {
    const robe = type('robe', 'chest');
    const sword = type('sword', 'mainHand');
    const at = (x: number): SocketFrame => {
      const i = rig.role.pelvis;
      const q = rig.restModelR.subarray(i * 4, i * 4 + 4);
      // The socket that lies at x, a little under the waist, in the model.
      const d = [x, 0, 0];
      const [a, b, c, w] = [-q[0], -q[1], -q[2], q[3]];
      const t = [b * d[2] - c * d[1], c * d[0] - a * d[2], a * d[1] - b * d[0]].map((v) => 2 * v);
      const position = [
        d[0] + w * t[0] + b * t[2] - c * t[1],
        d[1] + w * t[1] + c * t[0] - a * t[2],
        d[2] + w * t[2] + a * t[1] - b * t[0],
      ] as [number, number, number];
      return { bone: rig.names[i], position, rotation: [0, 0, 0, 1] };
    };
    for (const x of [0.17, -0.17]) {
      const s = stowed(rig, at(x), x > 0 ? 'hip_l' : 'hip_r', sword, { chest: robe }, () => 0);
      expect(s.rotation[3]).toBeLessThan(0.9999);
      const from = at(x).position;
      const way = Math.hypot(...s.position.map((v, k) => v - from[k]));
      expect(way).toBeGreaterThan(0.01);
      expect(way).toBeLessThan(0.1);
      // Its lower end goes away from the leg.
      const bone = rig.restModelR.slice(rig.role.pelvis * 4, rig.role.pelvis * 4 + 4);
      const turn = [0, 0, 0, 1];
      quatMul(turn, 0, bone, 0, s.rotation, 0);
      quatMul(turn, 0, turn, 0, [-bone[0], -bone[1], -bone[2], bone[3]], 0);
      const low = [0, 0, 0];
      rotate(low, 0, turn, 0, 0, -1, 0);
      expect(low[0] * Math.sign(x)).toBeCloseTo(Math.sin(STOW_TUNING.skirts.robe), 2);
    }
  });

  it('are as deep as their part', () => {
    const pack = assets.wardrobe.manifest.rigid.find((r) => r.part.includes('pack'));
    if (pack) expect(depths([pack])(pack.part)).toBe(pack.max[2]);
    expect(depths([])('nothing')).toBe(0);
  });
});

describe('a cloak', () => {
  const swing = () => {
    const palette = new Float32Array((rig.count + HELD_ENTRIES) * 16);
    skinningPalette(rig, rest(), palette.subarray(0, rig.count * 16));
    return palette;
  };
  /** The bones as they stand in the bind pose. */
  const rest = () => {
    const m = new Float32Array(rig.count * 16);
    for (let b = 0; b < rig.count; b++) {
      const [x, y, z, w] = [0, 1, 2, 3].map((k) => rig.restModelR[b * 4 + k]);
      m.set(
        [
          1 - 2 * (y * y + z * z),
          2 * (x * y + w * z),
          2 * (x * z - w * y),
          0,
          2 * (x * y - w * z),
          1 - 2 * (x * x + z * z),
          2 * (y * z + w * x),
          0,
          2 * (x * z + w * y),
          2 * (y * z - w * x),
          1 - 2 * (x * x + y * y),
          0,
          ...rig.restModelT.subarray(b * 3, b * 3 + 3),
          1,
        ],
        b * 16,
      );
    }
    return m;
  };
  const FIRST = () => rig.count + SWING_ENTRY;
  /** Where an entry has a point of the bind pose. */
  const at = (palette: Float32Array, entry: number, p: readonly number[]) =>
    [0, 1, 2].map((r) =>
      [0, 1, 2].reduce(
        (s, c) => s + palette[entry * 16 + c * 4 + r] * p[c],
        palette[entry * 16 + 12 + r],
      ),
    );
  const HEM = [0, 0.3, -0.38];

  it('goes over from the body to its entries and is whole everywhere', () => {
    const out: number[] = [];
    for (const [x, y] of [
      [0, 1.4],
      [0.1, 1.1],
      [-0.3, 0.7],
      [0.15, 0.2],
    ]) {
      const all = swingShare(x, y, out);
      expect(out).toHaveLength(SWING_ENTRIES);
      expect(out.reduce((s, v) => s + v, 0)).toBeCloseTo(all, 6);
    }
    expect(swingShare(0, 1.3, out)).toBe(0);
    expect(swingShare(0, 0.3, out)).toBe(1);
    const p = plan('nornir.cloak');
    const { joints, weights } = buildCharacter(p.mesh, library).levels[0];
    let on = 0;
    for (let v = 0; v < weights.length; v += 4) {
      expect(weights[v] + weights[v + 1] + weights[v + 2] + weights[v + 3]).toBe(255);
      for (let k = v; k < v + 4; k++) if (weights[k] && joints[k] >= FIRST()) on++;
    }
    expect(on).toBeGreaterThan(200);
  });

  it('blows back at a run, comes to rest, and never lies in front', () => {
    const cloak = new CloakSwing();
    const palette = swing();
    const body = { rig, matrices: rest() };
    const hem = (forward: number, seconds: number) => {
      for (let t = 0; t < seconds; t += 1 / 60)
        cloak.update(body, 1 / 60, forward, 0, palette, FIRST());
      return at(palette, FIRST() + 4, HEM);
    };
    const still = hem(0, 3);
    const running = hem(9, 3);
    expect(running[2]).toBeLessThan(still[2] - 0.15);
    expect(running[1]).toBeGreaterThan(still[1]);
    const again = hem(0, 4);
    again.forEach((v, k) => expect(v).toBeCloseTo(still[k], 2));
    expect(hem(-9, 3)[2]).toBeLessThan(still[2] + 0.12);
    expect(palette.every((v) => Number.isFinite(v))).toBe(true);
  });

  it('is pushed out by a leg that goes back', () => {
    const palette = swing();
    const body = { rig, matrices: rest() };
    const pose = (robed = false) => {
      const c = new CloakSwing();
      c.settle(robed);
      c.update(body, 1 / 60, 0, 0, palette, FIRST());
      return [0, 1, 2].map((i) => at(palette, FIRST() + 3 + i, [0.2 * (1 - i), 0.3, -0.38])[2]);
    };
    const before = pose();
    for (const b of [rig.role.calfL, rig.role.footL, rig.role.ballL])
      body.matrices[b * 16 + 14] -= 0.45;
    const after = pose();
    expect(after[0]).toBeLessThan(before[0] - 0.05);
    // Over a robe it keeps further off.
    expect(pose(true)[0]).toBeLessThan(after[0] - 0.04);
    // The other side hardly minds.
    expect(before[2] - after[2]).toBeLessThan(before[0] - after[0]);
    expect(CLOAK_TUNING.most).toBeGreaterThan(0);
  });
});
