/**
 * The drawn character without a GPU (P-051): the plan, the merged mesh and the figure's life,
 * on the committed files.
 */
import { BufferGeometry } from 'three/webgpu';
import type { EventDispatcher, SkinnedMesh } from 'three/webgpu';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { rng } from '@nickelm/wanderglobe/core';
import type { CharacterAssets } from '../src/app/character/assets';
import { bodyProportions, carriageOf } from '../src/app/character/carriage';
import { DyeTable, linear, ROWS, TEXELS } from '../src/app/character/dyes';
import { CharacterFigure, FIGURE_TUNING } from '../src/app/character/figure';
import { EDGE_REACH, rimOf } from '../src/app/character/rim';
import type { MeshLibrary } from '../src/app/character/library';
import type { CharacterSurface } from '../src/app/character/material';
import { buildCharacter } from '../src/app/character/merge';
import {
  AT_REST_RANK,
  HELD_ENTRIES,
  HELD_RANK,
  HELD_SLOTS,
  LEVELS,
  MAX_PIECES,
} from '../src/app/character/plan';
import type { BuiltLevel, CharacterPlan } from '../src/app/character/plan';
import { CharacterAnimator, createDrive } from '../src/game/animation';
import { randomAppearance } from '../src/game/character/appearance';
import type { Appearance } from '../src/game/character/appearance';
import { BODY_FRAMES, PEOPLES, peopleById } from '../src/game/character/peoples';
import { gearInShape, inShape, shapeBody, SHAPES } from '../src/game/character/shapes';
import {
  BODY_REGIONS,
  coveredRegions,
  deriveStyle,
  emptyEquipment,
  generateOutfit,
  phonemeNameSource,
  setDrawn,
} from '../src/game/items';
import type { ArmorWeight, Equipment, WeaponClass } from '../src/game/items';
import { bareSurface, loadForChecks } from '../tools/characters/checksLoad';

const SEED = 1983;

let assets: CharacterAssets;
let library: MeshLibrary;
let builds = 0;

beforeAll(async () => {
  const open = await loadForChecks();
  library = open.library;
  assets = {
    ...open.assets,
    build(plan) {
      builds++;
      return open.assets.build(plan);
    },
  };
}, 60_000);

function someone(people: string, frame: 'masculine' | 'feminine', key = 'a'): Appearance {
  return randomAppearance(rng(SEED, `test/${people}/${frame}/${key}`), peopleById(people)!, {
    ...assets.available,
    bodies: [{ frame }],
  });
}

function outfit(
  people: string,
  weapon: WeaponClass | 'none' = 'none',
  weight?: ArmorWeight,
  key = 'a',
): Equipment {
  return generateOutfit(
    {
      stream: rng(SEED, `test/outfit/${people}/${key}`),
      level: 30,
      style: deriveStyle(SEED, `test/${key}`),
      weapon,
      ...(weight ? { weight } : {}),
      people: peopleById(people)!,
    },
    assets.catalog,
    phonemeNameSource(SEED, 'test'),
  ).equipment;
}

const plan = (a: Appearance, e: Equipment = emptyEquipment()): CharacterPlan =>
  assets.wardrobe.plan(a, peopleById(a.people)!, e);
const triangles = (l: BuiltLevel) => l.index.length / 3;

describe('the plan', () => {
  it('leaves out of the body what the garments cover', () => {
    const a = someone('human', 'feminine');
    const gear = outfit('human', 'none', 'plate');
    const covered = coveredRegions(gear, assets.catalog);
    expect(covered.size).toBeGreaterThan(0);
    const body = plan(a, gear).mesh.pieces.find((p) => p.mesh.startsWith('body.'))!;
    BODY_REGIONS.forEach((r, i) => expect((body.hide >> i) & 1, r).toBe(covered.has(r) ? 1 : 0));
    expect(plan(a).mesh.pieces.every((p) => p.hide === 0)).toBe(true);
  });

  it('draws no hair under a helm that covers it', () => {
    const a = {
      ...someone('human', 'masculine'),
      hair: { style: assets.available.hair[0], color: '#553311' },
    };
    const hair = (p: CharacterPlan) => p.dyes.filter((d) => d.kind === 'hair').length;
    const gear = outfit('human', 'none', 'plate');
    const helms = assets.catalog.parts.filter((p) => p.covers?.includes('hair'));
    expect(helms.length).toBeGreaterThan(0);
    const helm = { ...gear.items.chest!, parts: [helms[0].id] };
    const worn = { ...gear, items: { ...gear.items, head: helm } };
    const { head: _off, ...others } = gear.items;
    const bald = { ...gear, items: others };
    expect(hair(plan(a, worn))).toBeLessThan(hair(plan(a, bald)));
  });

  it('needs no other mesh for a color, a height or a drawn weapon', () => {
    const a = someone('alv', 'feminine');
    const gear = outfit('alv', 'oneHanded', 'leather');
    const { key } = plan(a, gear).mesh;
    const taller = {
      ...a,
      height: a.height * 1.02,
      eyes: '#00ff00',
      hair: { ...a.hair, color: '#ff0000' },
    };
    expect(plan(taller, gear).mesh.key).toBe(key);
    expect(plan(a, setDrawn(gear, !gear.drawn)).mesh.key).toBe(key);
    expect(plan(a, emptyEquipment()).mesh.key).not.toBe(key);
  });

  it('hangs what is held on entries of its own past the bones', () => {
    const p = plan(someone('human', 'masculine'), outfit('human', 'oneHanded'));
    const bones = assets.frames.masculine.rig.count;
    expect(p.held.map((h) => h.slot)).toContain('mainHand');
    const entries = p.mesh.pieces.filter((x) => x.rank === HELD_RANK).map((x) => x.rigid!.entry);
    expect(entries.length).toBeGreaterThan(0);
    for (const h of p.held) expect(entries).toContain(bones + HELD_SLOTS.indexOf(h.slot));
    for (const e of entries) expect(e).toBeGreaterThanOrEqual(bones);
  });

  it('gives every people a body, with or without its own parts in the files', () => {
    for (const people of PEOPLES)
      for (const frame of BODY_FRAMES) {
        const p = plan(someone(people.id, frame));
        expect(
          p.dyes.some((d) => d.kind === 'skin'),
          `${people.id} ${frame}`,
        ).toBe(true);
        expect(
          p.dyes.some((d) => d.kind === 'eye'),
          `${people.id} ${frame}`,
        ).toBe(true);
      }
  });

  it.each(SHAPES)('draws of someone in a shape the beast and the weapon alone: $id', (shape) => {
    const gear = outfit('human', 'oneHanded', 'plate');
    const seen = (fur: string) =>
      assets.wardrobe.plan(inShape(shape, fur), shapeBody(shape), gearInShape(shape, gear));
    const p = seen(shape.furs[0].id);
    const own = p.mesh.pieces.filter((x) => !x.rigid);
    expect(own.map((x) => x.mesh)).toEqual(shape.parts.map((x) => `${x.id}.masculine`));
    // What it holds is drawn over the fur, and no face is pulled about.
    for (const x of own) expect([x.rank, x.hide]).toEqual([0, 0]);
    expect(p.mesh.face).toEqual({});
    expect(p.held.map((h) => h.slot)).toContain('mainHand');
    // Another coat is other colors on the same mesh.
    const other = seen(shape.furs[1].id);
    expect(other.mesh.key).toBe(p.mesh.key);
    expect(other.dyes[0].channels.map((c) => c.color)).toEqual(
      (['coat', 'pale', 'horn', 'bare'] as const).map((k) => shape.furs[1][k]),
    );
    for (const c of other.dyes[0].channels) expect(c.metalness).toBe(0);
  });

  it('keeps every outfit within the pieces the color table has room for', () => {
    let most = 0;
    for (const people of PEOPLES)
      for (const weight of ['cloth', 'leather', 'mail', 'plate'] as const)
        for (let k = 0; k < 6; k++) {
          const p = plan(
            someone(people.id, BODY_FRAMES[k % 2], `${k}`),
            outfit(people.id, 'oneHanded', weight, `${weight}${k}`),
          );
          most = Math.max(most, p.mesh.pieces.length);
          expect(p.dyes).toHaveLength(p.mesh.pieces.length);
        }
    // At the limit pieces are dropped without a word.
    expect(most).toBeLessThan(MAX_PIECES);
  });
});

describe('the merged mesh', () => {
  it('is well formed at every level, for every people', () => {
    for (const people of PEOPLES)
      for (const frame of BODY_FRAMES) {
        const p = plan(someone(people.id, frame), outfit(people.id, 'oneHanded', 'mail'));
        const entries = assets.frames[frame].rig.count + HELD_ENTRIES;
        const { levels } = buildCharacter(p.mesh, library);
        expect(levels).toHaveLength(LEVELS);
        for (const l of levels) {
          const n = l.position.length / 3;
          expect(Math.max(...sample(l.index))).toBeLessThan(n);
          expect(l.position.every(Number.isFinite)).toBe(true);
          let sums = 0;
          let rows = 0;
          let joints = 0;
          let short = 0;
          for (let v = 0; v < n; v++) {
            const o = v * 4;
            if (l.weights[o] + l.weights[o + 1] + l.weights[o + 2] + l.weights[o + 3] !== 255)
              sums++;
            if (l.piece[o] >= p.mesh.pieces.length) rows++;
            for (let k = o; k < o + 4; k++) if (l.joints[k] >= entries) joints++;
            if (Math.abs(Math.hypot(l.normal[o], l.normal[o + 1], l.normal[o + 2]) - 127) > 2)
              short++;
          }
          expect([sums, rows, joints, short]).toEqual([0, 0, 0, 0]);
          // No triangle joins two pieces, and none of the pieces is lost.
          const drawn = new Set<number>();
          let torn = 0;
          for (let i = 0; i < l.index.length; i += 3) {
            const [r, s, t] = [0, 1, 2].map((k) => l.piece[l.index[i + k] * 4]);
            if (r !== s || r !== t) torn++;
            drawn.add(r);
          }
          expect(torn).toBe(0);
          expect(drawn.size).toBeGreaterThan(p.mesh.pieces.length - 3);
        }
        const [a, b, c] = levels.map(triangles);
        expect(b).toBeLessThan(0.6 * a);
        expect(c).toBeLessThan(0.6 * b);
      }
  });

  it('has fewer triangles where the body is covered', () => {
    const a = someone('human', 'masculine');
    const { mesh } = plan(a, outfit('human', 'none', 'plate'));
    const whole = { ...mesh, pieces: mesh.pieces.map((p) => ({ ...p, hide: 0 })) };
    const count = (m: typeof mesh) => triangles(buildCharacter(m, library).levels[0]);
    expect(count(mesh)).toBeLessThan(count(whole) - 500);
  });

  it('knows how far a vertex is from an open edge, across a seam', () => {
    // A strip of 3 cells of 2 cm; the middle column of vertices is there twice.
    const x = [0, 0.02, 0.02, 0.04, 0.06];
    const position = Float32Array.from([0, 1].flatMap((y) => x.flatMap((v) => [v, y, 0])));
    const quad = (a: number, b: number) => [a, b, a + 5, b, b + 5, a + 5];
    const index = Uint16Array.from([...quad(0, 1), ...quad(2, 3), ...quad(3, 4)]);
    // Every vertex of the strip is on its rim.
    expect([...rimOf(position, index).edge]).toEqual(new Array(10).fill(0));
    // A closed tetrahedron has no rim.
    const solid = Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]);
    const faces = Uint16Array.from([0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3]);
    expect([...rimOf(solid, faces).edge]).toEqual([255, 255, 255, 255]);
    // A fan's hub is as far in as its spokes are long.
    const r = EDGE_REACH / 2;
    const fan = Float32Array.from([0, 0, 0, r, 0, 0, 0, r, 0, -r, 0, 0, 0, -r, 0]);
    const spokes = Uint16Array.from([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1]);
    expect(rimOf(fan, spokes).edge[0]).toBeCloseTo(127.5, -0.5);
  });
});

/** Some of a long list: `Math.max` takes only so many. */
const sample = (a: ArrayLike<number>): number[] => [
  Array.from(a).reduce((m, v) => Math.max(m, v), 0),
];

describe('the color table', () => {
  it('gives a row to each and takes it back', () => {
    const t = new DyeTable();
    const rows = Array.from({ length: ROWS }, () => t.take());
    expect(new Set(rows).size).toBe(ROWS);
    expect(() => t.take()).toThrow(/characters/);
    t.release(rows[7]);
    expect(t.take()).toBe(rows[7]);
  });

  it('writes one row and leaves its neighbors alone', () => {
    const t = new DyeTable();
    const { dyes } = plan(someone('dvarg', 'masculine'));
    t.write(3, dyes, () => 0);
    const data = t.texture.image.data as Uint16Array;
    const row = MAX_PIECES * TEXELS * 4;
    expect(data.subarray(0, 3 * row).every((v) => v === 0)).toBe(true);
    expect(data.subarray(3 * row, 4 * row).some((v) => v !== 0)).toBe(true);
    expect(data.subarray(4 * row).every((v) => v === 0)).toBe(true);
    expect(linear('#ffffff')).toEqual([1, 1, 1]);
    expect(linear('#808080')[0]).toBeCloseTo(0.216, 2);
  });
});

describe('the figure', () => {
  const surface = () => bareSurface(assets);
  const meshOf = (f: CharacterFigure) => f.object.children[0] as SkinnedMesh;
  const spare = (s: CharacterSurface) => {
    const row = s.dyes.take();
    s.dyes.release(row);
    return row;
  };

  it('is as tall as its appearance says, whatever its people', () => {
    for (const people of PEOPLES)
      for (const frame of BODY_FRAMES) {
        const a = someone(people.id, frame);
        const { rig, measures } = assets.frames[frame];
        const p = bodyProportions(rig, a, people, measures);
        const f = new CharacterFigure(assets, surface(), { appearance: a });
        // Without the stoop, the head's joint of the rest pose, and the head's own height on it.
        const still = f.animator;
        still.carriage = null;
        still.update(f.drive, 0);
        expect(p.scale, people.id).toBeGreaterThan(0.5);
        expect(f.bounds.height).toBe(a.height);
        const head = still.model.t[rig.role.head * 3 + 1];
        expect(head / a.height, `${people.id} ${frame}`).toBeGreaterThan(0.78);
        expect(head / a.height, `${people.id} ${frame}`).toBeLessThan(0.92);
      }
  });

  it('shows nothing until it is built, then one mesh, and gives its row back', async () => {
    const s = surface();
    const first = spare(s);
    const f = new CharacterFigure(assets, s, {
      appearance: someone('human', 'feminine'),
      equipment: outfit('human', 'oneHanded', 'mail'),
    });
    expect(meshOf(f).visible).toBe(false);
    await f.ready;
    expect(meshOf(f).visible).toBe(true);
    expect(f.object.children).toHaveLength(1);
    f.update(1 / 60);
    expect(f.stats.level).toBe(0);
    expect(f.stats.triangles).toBeGreaterThan(5000);
    let freed = 0;
    meshOf(f).geometry.addEventListener('dispose', () => freed++);
    f.dispose();
    f.dispose();
    expect(freed).toBe(1);
    expect(spare(s)).toBe(first);
  });

  it('builds a mesh only for what changes one, and shows the newest of several wishes', async () => {
    const a = someone('alv', 'masculine');
    const f = new CharacterFigure(assets, surface(), {
      appearance: a,
      equipment: outfit('alv', 'bow'),
    });
    await f.ready;
    builds = 0;
    const before = meshOf(f).geometry;
    await f.setAppearance({ ...a, height: a.height * 1.03, eyes: '#334455' });
    await f.setEquipment(setDrawn(f.equipment, true));
    expect(builds).toBe(0);
    expect(meshOf(f).geometry).toBe(before);
    const wishes = ['1', '2', '3', '4'].map((k) => outfit('alv', 'oneHanded', 'leather', k));
    await Promise.all(wishes.map((e) => f.setEquipment(e)));
    expect(builds).toBeLessThan(wishes.length);
    const want = buildCharacter(plan(f.appearance, wishes[3]).mesh, library).levels[0];
    expect(meshOf(f).geometry).not.toBe(before);
    expect(f.stats.triangles).toBe(triangles(want));
    f.dispose();
  });

  it('takes the other body for a change of frame', async () => {
    const f = new CharacterFigure(assets, surface(), { appearance: someone('dvarg', 'masculine') });
    await f.ready;
    const old = f.animator;
    await f.setAppearance(someone('dvarg', 'feminine'));
    expect(f.animator).not.toBe(old);
    expect(f.animator.rig).toBe(assets.frames.feminine.rig);
    f.update(1 / 60);
    f.dispose();
  });

  it('goes into a shape and out of it with what it holds, in the middle of a step', async () => {
    const man = someone('human', 'masculine');
    const gear = setDrawn(outfit('human', 'oneHanded', 'mail'), true);
    const f = new CharacterFigure(assets, surface(), { appearance: man, equipment: gear });
    await f.ready;
    f.drive.stance = 'combat';
    f.drive.velocity.forward = 6;
    for (let i = 0; i < 40; i++) f.update(1 / 60);
    const { animator } = f;
    const { phase } = animator.locomotion;
    const [own, height] = [f.stats.triangles, f.bounds.height];
    await f.setShape({ id: 'bear', fur: 'gray' });
    f.update(1 / 60);
    // The same animator goes on where it was, in a body as tall as its own.
    expect(f.animator).toBe(animator);
    expect(f.animator.locomotion.phase).not.toBe(0);
    expect(Math.abs(f.animator.locomotion.phase - phase)).toBeLessThan(0.1);
    expect(f.bounds.height).toBe(height);
    expect(f.stats.triangles).not.toBe(own);
    expect(f.inShape).toEqual({ id: 'bear', fur: 'gray' });
    // It is still itself, and wears what it wore.
    expect([f.appearance, f.equipment]).toEqual([man, gear]);
    await f.setShape(null);
    f.update(1 / 60);
    expect(f.animator).toBe(animator);
    expect([f.stats.triangles, f.bounds.height]).toEqual([own, height]);
    f.dispose();
  });

  it('lands a blow when it would have, in whichever body it began', async () => {
    // A feminine body's frame is not the beast's, a troll has clips of its own, and with a long
    // blade the beast plays the troll's: each time another animator goes on.
    const all = [
      ['human', 'masculine', 'oneHanded'],
      ['human', 'masculine', 'twoHanded'],
      ['alv', 'feminine', 'oneHanded'],
      ['vatte', 'feminine', 'twoHanded'],
      ['troll', 'masculine', 'oneHanded'],
      ['troll', 'masculine', 'twoHanded'],
    ] as const;
    for (const [people, frame, weapon] of all) {
      const equipment = setDrawn(outfit(people, weapon), true);
      const make = async () => {
        const f = new CharacterFigure(assets, surface(), {
          appearance: someone(people, frame),
          equipment,
        });
        await f.ready;
        f.drive.stance = 'combat';
        f.drive.velocity.forward = 2.5;
        for (let i = 0; i < 40; i++) f.update(1 / 60);
        f.drive.events.push({ type: 'attack', variant: 1, windup: 0.5 });
        return f;
      };
      // The change falls before the blow lands, or after it, or it goes in and out again.
      for (const changes of [[], [12], [36], [6, 20]]) {
        const what = `${people}, ${weapon}, changed at ${changes.join(' and ')}`;
        const f = await make();
        const impacts: number[] = [];
        for (let i = 0; i < 50; i++) {
          const k = changes.indexOf(i);
          if (k >= 0) {
            const { phase } = f.animator.locomotion;
            await f.setShape(k === 0 ? { id: 'bear' } : null);
            expect(f.animator.state.action, what).toBe('attack');
            expect(f.animator.weaponInHand, what).toBe(true);
            expect(f.animator.locomotion.phase, what).toBe(phase);
          }
          f.update(1 / 60);
          for (const e of f.events) if (e.type === 'impact') impacts.push(i);
        }
        expect(impacts, what).toEqual([30]);
        f.dispose();
      }
    }
  }, 30_000);

  it.each(SHAPES)('swings a long haft in a shape as the troll does: $id', async ({ id }) => {
    const f = new CharacterFigure(assets, surface(), {
      appearance: someone('human', 'masculine'),
      equipment: outfit('human', 'twoHanded'),
    });
    await f.ready;
    const { clips, own } = assets.frames.masculine;
    expect(f.animator.clips).toBe(clips);
    await f.setShape({ id });
    f.update(1 / 60);
    expect(f.animator.clips).toBe(own.troll);
    // One in the paw is swung as anybody swings it.
    await f.setEquipment(outfit('human', 'oneHanded'));
    f.update(1 / 60);
    expect(f.animator.clips).toBe(clips);
    f.dispose();
  });

  it('takes the shape’s body for any people and frame, and gets its own back', async () => {
    for (const [people, frame] of [
      ['alv', 'feminine'],
      ['dvarg', 'masculine'],
      ['troll', 'masculine'],
    ] as const) {
      const f = new CharacterFigure(assets, surface(), {
        appearance: someone(people, frame),
        shape: { id: SHAPES[0].id },
      });
      await f.ready;
      f.update(1 / 60);
      const seen = [f.stats.triangles];
      expect(f.bounds.height).toBe(f.appearance.height);
      // From one shape into the next, and out of the last.
      for (const next of [...SHAPES.slice(1).map((s) => ({ id: s.id })), null]) {
        await f.setShape(next);
        f.update(1 / 60);
        expect(f.bounds.height).toBe(f.appearance.height);
        seen.push(f.stats.triangles);
      }
      expect(new Set(seen).size).toBe(SHAPES.length + 1);
      f.dispose();
    }
  });

  it('rejects and keeps the page alive when a mesh cannot be built', async () => {
    const broken = { ...assets, build: () => Promise.reject(new Error('no such mesh')) };
    const f = new CharacterFigure(broken, surface(), { appearance: someone('dvarg', 'masculine') });
    await expect(f.ready).rejects.toThrow('no such mesh');
    f.update(1 / 60);
    expect(meshOf(f).visible).toBe(false);
    f.dispose();
  });

  it('tells the renderer that its mesh is gone, since the material lives on', async () => {
    // Three keeps what it made for a mesh until the mesh or its material says it is disposed of.
    const f = new CharacterFigure(assets, surface(), { appearance: someone('dvarg', 'masculine') });
    await f.ready;
    let told = 0;
    (meshOf(f) as EventDispatcher<{ dispose: object }>).addEventListener('dispose', () => told++);
    f.dispose();
    f.dispose();
    expect(told).toBe(1);
  });

  it('leaves nothing behind after a hundred changes of gear, nor after as many characters', async () => {
    const freed = vi.spyOn(BufferGeometry.prototype, 'dispose');
    try {
      const s = surface();
      builds = 0;
      const f = new CharacterFigure(assets, s, { appearance: someone('dvarg', 'masculine') });
      const gear = Array.from({ length: 8 }, (_, k) =>
        outfit('dvarg', 'oneHanded', 'mail', `${k}`),
      );
      for (let k = 0; k < 120; k++) {
        await f.setEquipment(gear[k % gear.length]);
        f.update(1 / 60);
      }
      expect(builds).toBeGreaterThan(100);
      // Only what it shows is still there.
      expect(new Set(freed.mock.contexts).size).toBe((builds - 1) * LEVELS);
      f.dispose();
      expect(new Set(freed.mock.contexts).size).toBe(builds * LEVELS);
      // More than the color table has rows, one after the other; some go before they are built.
      for (let k = 0; k < ROWS + 20; k++) {
        const g = new CharacterFigure(assets, s, { appearance: someone('dvarg', 'masculine') });
        if (k % 8 === 0) await g.ready;
        g.dispose();
        await g.ready;
      }
      expect(spare(s)).toBe(0);
    } finally {
      freed.mockRestore();
    }
  }, 60_000);

  it('loses no wish made in the moment another one is done', async () => {
    const f = new CharacterFigure(assets, surface(), {
      appearance: someone('alv', 'masculine'),
      equipment: outfit('alv', 'none', 'cloth', '1'),
    });
    await f.ready;
    const [second, third] = ['2', '3'].map((k) => outfit('alv', 'none', 'leather', k));
    const before = meshOf(f).geometry;
    void f.setEquipment(second);
    while (meshOf(f).geometry === before) await null;
    await f.setEquipment(third);
    const want = buildCharacter(plan(f.appearance, third).mesh, library).levels[0];
    expect(triangles(want)).not.toBe(
      triangles(buildCharacter(plan(f.appearance, second).mesh, library).levels[0]),
    );
    expect(f.stats.triangles).toBe(triangles(want));
    f.dispose();
  });

  it('still shows the newest wish where the one before it cannot be built', async () => {
    let fail = false;
    const shaky = {
      ...assets,
      build: (p: CharacterPlan['mesh']) =>
        fail ? Promise.reject(new Error('no such mesh')) : assets.build(p),
    };
    const f = new CharacterFigure(shaky, surface(), { appearance: someone('dvarg', 'masculine') });
    await f.ready;
    fail = true;
    const first = f.setEquipment(outfit('dvarg', 'none', 'leather'));
    const gear = outfit('dvarg', 'none', 'plate');
    const newest = f.setEquipment(gear);
    fail = false;
    await Promise.all([first, newest]);
    const want = buildCharacter(plan(f.appearance, gear).mesh, library).levels[0];
    expect(f.stats.triangles).toBe(triangles(want));
    f.dispose();
  });

  it('hangs new gear at once, on a figure whose pose is held', async () => {
    const f = new CharacterFigure(assets, surface(), {
      appearance: someone('human', 'masculine'),
      equipment: outfit('human', 'none'),
    });
    await f.ready;
    f.update(1 / 60, { visible: false });
    f.update(1 / 60, { visible: false });
    const { palette } = (f as unknown as { skeleton: { palette: Float32Array } }).skeleton;
    const at = f.animator.rig.count * 16 + 12;
    expect(palette[at + 1]).toBe(0);
    await f.setEquipment(outfit('human', 'oneHanded'));
    f.update(1 / 60, { visible: false });
    expect(palette[at + 1]).toBeGreaterThan(0.3);
    f.dispose();
  });

  it('changes level by distance without flickering at a border', async () => {
    const f = new CharacterFigure(assets, surface(), {
      appearance: someone('human', 'masculine'),
    });
    await f.ready;
    const at = (heights: number) => {
      f.update(1 / 60, { distance: heights * f.bounds.height });
      return f.stats.level;
    };
    const [one, two] = FIGURE_TUNING.levels;
    expect([at(1), at(one * 1.02), at(one * 0.98), at(one * 0.85)]).toEqual([0, 1, 1, 0]);
    expect([at(two * 1.02), at(two * 0.95), at(two * 0.85)]).toEqual([2, 2, 1]);
    f.dispose();
  });

  it('tells of each footstep once, one foot after the other', async () => {
    const f = new CharacterFigure(assets, surface(), { appearance: someone('troll', 'masculine') });
    await f.ready;
    f.drive.velocity.forward = 1.4;
    let sides = '';
    for (let i = 0; i < 300; i++) {
      f.update(1 / 60);
      for (const e of f.events) if (e.type === 'footstep') sides += e.side;
    }
    expect(sides.length).toBeGreaterThan(4);
    expect(sides).not.toMatch(/LL|RR/);
    f.dispose();
  });

  it('moves the weapon from its rest into the hand when it is drawn', async () => {
    const f = new CharacterFigure(assets, surface(), {
      appearance: someone('human', 'masculine'),
      equipment: outfit('human', 'oneHanded'),
    });
    await f.ready;
    const drawn = meshOf(f).userData.character as { hold: number };
    const { rig, model } = f.animator;
    const palette = () => {
      const s = (f as unknown as { skeleton: { palette: Float32Array } }).skeleton;
      const o = rig.count * 16 + 12;
      const h = rig.role.handR * 3;
      return Math.hypot(...[0, 1, 2].map((k) => s.palette[o + k] - model.t[h + k]));
    };
    for (let i = 0; i < 60; i++) f.update(1 / 60);
    expect(palette()).toBeGreaterThan(0.2);
    expect(drawn.hold).toBe(AT_REST_RANK);
    await f.setEquipment(setDrawn(f.equipment, true));
    for (let i = 0; i < 120; i++) f.update(1 / 60);
    expect(palette()).toBeLessThan(0.15);
    expect(drawn.hold).not.toBe(AT_REST_RANK);
    f.dispose();
  });
});

describe('how a people carries itself', () => {
  const troll = peopleById('troll')!;
  const body = (a: Appearance, carried: boolean) => {
    const { rig, clips, measures } = assets.frames.masculine;
    const people = peopleById(a.people)!;
    const carriage = carried ? carriageOf(rig, people) : null;
    return new CharacterAnimator(clips, {
      proportions: bodyProportions(rig, a, people, measures),
      ...(carriage ? { carriage } : {}),
    });
  };
  const run = (a: CharacterAnimator, forward: number, seconds: number, each?: () => void) => {
    const drive = createDrive();
    drive.velocity.forward = forward;
    for (let t = 0; t < seconds; t += 1 / 60) {
      a.update(drive, 1 / 60);
      each?.();
    }
  };
  /** How far the lower ankle is off where it stands (m). */
  const lower = (a: CharacterAnimator) => {
    const { footL, footR } = a.rig.role;
    const { ankle } = a.proportions;
    return Math.min(a.model.t[footL * 3 + 1] - ankle.L, a.model.t[footR * 3 + 1] - ankle.R);
  };

  it('stoops and bends its knees with its feet still on the ground', () => {
    const look = someone('troll', 'masculine');
    const [plain, own] = [body(look, false), body(look, true)];
    run(plain, 0, 2);
    run(own, 0, 2);
    const height = (a: CharacterAnimator) => a.model.t[a.rig.role.head * 3 + 1];
    expect(height(own)).toBeLessThan(height(plain) - 0.01);
    expect(Math.abs(lower(own))).toBeLessThan(0.01);
    const lows: number[] = [];
    run(own, 1.2, 1);
    run(own, 1.2, 3, () => lows.push(lower(own)));
    expect(Math.min(...lows)).toBeGreaterThan(-0.01);
    expect(Math.max(...lows)).toBeLessThan(0.04 * look.height);
  });

  it('looks ahead and not at the ground, standing, walking and in a fight', () => {
    for (const [speed, stance] of [
      [0, 'relaxed'],
      [1.6, 'relaxed'],
      [0, 'combat'],
    ] as const) {
      const a = body(someone('human', 'masculine'), true);
      const drive = createDrive();
      drive.velocity.forward = speed;
      drive.stance = stance;
      let sum = 0;
      for (let i = 0; i < 240; i++) {
        a.update(drive, 1 / 60);
        // The clip's own look and what is laid on it: how far up the head looks (rad).
        if (i >= 120) sum += a.look.bowed(a.model) + a.look.pitch.value;
      }
      expect(sum / 120, `${stance} at ${speed} m/s`).toBeGreaterThan(-0.12);
      expect(sum / 120, `${stance} at ${speed} m/s`).toBeLessThan(0.1);
    }
  });

  it('does not sink with each stride where the legs are short', () => {
    for (const { id } of PEOPLES) {
      const a = body(someone(id, 'masculine'), true);
      const pelvis: number[] = [];
      run(a, 1.5, 1.5);
      run(a, 1.5, 2, () => pelvis.push(a.model.t[a.rig.role.pelvis * 3 + 1]));
      const [lo, hi] = [Math.min(...pelvis), Math.max(...pelvis)];
      expect((hi - lo) / hi, id).toBeLessThan(0.13);
    }
  });

  it('leaves the arms to a blow and to a haft', () => {
    const { rig } = assets.frames.masculine;
    const shares: number[] = [];
    const a = body(someone('troll', 'masculine'), false);
    const real = carriageOf(rig, troll)!;
    a.carriage = {
      lay: (pose, trunk, arms) => {
        shares.push(arms);
        real.lay(pose, trunk, arms);
      },
    };
    run(a, 0, 1);
    expect(shares.at(-1)).toBeGreaterThan(0.99);
    const drive = createDrive();
    drive.weaponClass = 'twoHanded';
    drive.stance = 'combat';
    drive.drawn = true;
    for (let i = 0; i < 90; i++) a.update(drive, 1 / 60);
    expect(shares.at(-1)).toBeLessThan(0.01);
    drive.weaponClass = 'unarmed';
    drive.stance = 'relaxed';
    drive.events.push({ type: 'attack', windup: 0.3 });
    for (let i = 0; i < 15; i++) a.update(drive, 1 / 60);
    expect(shares.at(-1)).toBeLessThan(0.2);
  });

  it('is nothing for a people that stands as the clips do', () => {
    const still = { ...troll, posture: {} };
    expect(carriageOf(assets.frames.masculine.rig, still)).toBeNull();
  });

  it('takes other proportions as a new body would have them', () => {
    const [from, to] = [someone('dvarg', 'masculine'), someone('alv', 'masculine')];
    const { rig, measures } = assets.frames.masculine;
    const changed = body(from, false);
    run(changed, 0, 1);
    changed.setProportions(bodyProportions(rig, to, peopleById('alv')!, measures));
    const fresh = body(to, false);
    run(fresh, 0, 1);
    run(changed, 0, 1);
    changed.snap();
    fresh.snap();
    for (const b of [rig.role.head, rig.role.handL, rig.role.footR]) {
      const y = [changed, fresh].map((x) => x.model.t[b * 3 + 1]);
      // The idles are at other moments of a breath.
      expect(Math.abs(y[0] - y[1])).toBeLessThan(0.03);
    }
  });
});
