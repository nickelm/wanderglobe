/**
 * How the characters' files come (P-051), without a GPU, on the committed files: what a page
 * fetches for whom and in which order, what is drawn while a file is missing, and what is kept.
 * The worker's own code runs here in process, with a reader that counts and can fail.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Box3, Texture, Vector3 } from 'three/webgpu';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { textureKey } from '../src/app/character/plan';
import { CharacterFigure, fetchAhead } from '../src/app/character/figure';
import { Fetches, RETRY } from '../src/app/character/fetches';
import type { Clock } from '../src/app/character/fetches';
import { PlayerFigure } from '../src/app/character/player';
import { CreatorState } from '../src/app/character/creatorState';
import { CharacterStore } from '../src/app/character/store';
import type { Reader } from '../src/app/character/store';
import { CharacterTextures, setBytes, TEXTURE_SIZES } from '../src/app/character/textures';
import { fightRoles } from '../src/game/animation';
import { defaultAppearance } from '../src/game/character/appearance';
import { peopleById } from '../src/game/character/peoples';
import { defaultPlayer } from '../src/game/character/player';
import { BODY_REGIONS, defaultStart, partCatalog, startingEquipment } from '../src/game/items';
import type { Equipment } from '../src/game/items';
import {
  bareSurface,
  CHARACTER_FILES,
  loadForChecks,
  openForChecks,
  plainReader,
} from '../tools/characters/checksLoad';
import type { OpenAssets } from '../tools/characters/checksLoad';
import { peopleOf, wholeOutfits } from '../tools/characters/checksOutfits';
import { readManifest } from '../tools/characters/files';

const KB = 1024;
const DT = 1 / 60;
const manifest = readManifest();
const { appearance, equipment } = defaultPlayer();
/** A few turns of the event loop: files, workers' answers and what hangs on them. */
const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));
/** Waits for what has to come, however slow the machine; the check after it says what did not. */
async function until(there: () => boolean, most = 20_000) {
  for (const t0 = performance.now(); !there() && performance.now() - t0 < most;) await settle(5);
}
/** Waits until nothing is on its way and nothing more is asked for. */
async function quiet(n: Net) {
  let asked = -1;
  for (let still = 0; still < 4; still++) {
    await settle(10);
    if (n.coming > 0 || n.asked.length !== asked) still = -1;
    asked = n.asked.length;
  }
}

/** Time that a test turns by hand. */
class TestClock implements Clock {
  t = 0;
  private timers: { at: number; f: () => void }[] = [];
  now = () => this.t;
  after = (s: number, f: () => void) => {
    const timer = { at: this.t + s, f };
    this.timers.push(timer);
    return () => void (this.timers = this.timers.filter((x) => x !== timer));
  };
  pass(s: number) {
    this.t += s;
    const due = this.timers.filter((x) => x.at <= this.t);
    this.timers = this.timers.filter((x) => x.at > this.t);
    due.forEach((x) => x.f());
  }
}

interface Net extends OpenAssets {
  /** What was read, in order. */
  asked: string[];
  /** Bytes as they go over the net: a static host packs JSON, and ours are packed already. */
  bytes(of?: RegExp): number;
  /** Files that do not come, by their paths. */
  broken: RegExp | null;
  /** How many are on their way or being unpacked. */
  coming: number;
  clock: TestClock;
}

/** The assets as a page opens them, over a reader that counts. */
async function net(broken: RegExp | null = null, sparing = false): Promise<Net> {
  const asked: string[] = [];
  const sizes = new Map<string, number>();
  const clock = new TestClock();
  const reader: Reader = {
    ...plainReader,
    async read(path) {
      asked.push(path);
      if (out.broken?.test(path)) throw new Error('404');
      const file = await plainReader.read(path);
      const packed = path.endsWith('.json') ? gzipSync(new Uint8Array(file)) : file;
      sizes.set(path, packed.byteLength);
      return file;
    },
  };
  const out = {
    asked,
    broken,
    coming: 0,
    clock,
    bytes: (of = /./) =>
      [...sizes].filter(([p]) => of.test(p)).reduce((s, [, bytes]) => s + bytes, 0),
  } as Net;
  const open = await openForChecks(reader, undefined, {
    sparing,
    fetches: (get) =>
      new Fetches((key, ahead) => {
        out.coming++;
        return get(key, ahead).finally(() => out.coming--);
      }, clock),
  });
  return Object.assign(out, open);
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => (warn = vi.spyOn(console, 'warn').mockImplementation(() => {})));
afterEach(() => warn.mockRestore());

/** The whole figure, dressed as the default adventurer. */
const figureOn = (n: Net, gear: Equipment = equipment) =>
  new CharacterFigure(n.assets, bareSurface(n.assets), { appearance, equipment: gear });
const files = (n: Net) => new Set(n.asked.map((p) => p.replace(/\.[0-9a-f]{10}\./, '.')));

/** The player on the page: loaded, and everything fetched ahead that is. */
async function playerOn(n: Net) {
  const f = new PlayerFigure(
    {
      radius: 1000,
      floorAt: () => 0,
      surface: () => bareSurface(n.assets),
      add() {},
      place() {},
    },
    { character: { appearance, equipment }, load: () => Promise.resolve(n.assets) },
  );
  f.visible = true;
  f.load();
  await until(() => !!f.figure || !!f.problem);
  expect(f.problem).toBeNull();
  const drawn = { spot: new Vec3d(0, 0, 1), heading: 0, height: 0, radius: 1000 };
  const view = { eye: new Vec3d(0, 0, 1e6), forward: new Vec3d(0, 0, 1), follows: true };
  const still = {
    velocity: { forward: 0, right: 0 },
    heading: 0,
    height: 0,
    onGround: true,
    lastFall: null,
  };
  const step = (n = 1, forward = 0) => {
    for (let i = 0; i < n; i++) {
      // Northward, as the drawn pose goes.
      drawn.spot.y += (forward * DT) / 1000;
      drawn.spot.normalize();
      f.update({ ...still, velocity: { forward, right: 0 } }, drawn, view, DT);
    }
  };
  return { f, step };
}

describe('what is fetched', () => {
  it('for the default character: its body, its clothes and the base clips, 1.6 MB', async () => {
    const n = await net();
    expect(n.asked).toEqual(['manifest.json']);
    const f = figureOn(n);
    await f.ready;
    // The weapon's clips are asked for after everything it stands in.
    expect(n.asked.at(-1)).toMatch(/^clips\/(oneHanded|cast)\./);
    await quiet(n);
    const all = n.asked.splice(0);
    const later = n.assets
      .clipKeys('masculine', fightRoles('oneHanded'))
      .filter((k) => !k.startsWith('clips.base'));
    n.asked.push(...all.slice(0, all.length - later.length));
    const first = files(n);
    const own = n.assets.wardrobe.plan(appearance, peopleOf({ appearance } as never), equipment);
    const wanted = own.needs.filter((k) => !k.startsWith('texture/')).length;
    expect([...first].filter((p) => p.startsWith('clips/'))).toEqual(['clips/base.glbz']);
    expect([...first].filter((p) => /^(skins|rigid)\//.test(p))).toHaveLength(wanted);
    expect(n.asked).toHaveLength(1 + wanted + 2 * own.sets.length + 1);
    expect(n.asked.length).toBeLessThan(26);
    expect(n.bytes(/^(?!clips\/(oneHanded|cast))/)).toBeLessThan(1650 * KB);
    expect(all.join()).toContain('clips/oneHanded.');
    f.dispose();
  });

  it('for a fight with the wolves on the proving ground: 1.7 MB with what comes ahead', async () => {
    const n = await net();
    const { f } = await playerOn(n);
    // The page has to be idle for a moment.
    await until(() => n.assets.files.has('clips.life/masculine'));
    await quiet(n);
    const roles = fightRoles('oneHanded');
    for (const key of n.assets.clipKeys('masculine', roles))
      expect(n.assets.files.has(key), key).toBe(true);
    expect([...files(n)].filter((p) => p.startsWith('clips/')).sort()).toEqual([
      'clips/base.glbz',
      'clips/cast.glbz',
      'clips/life.glbz',
      'clips/oneHanded.glbz',
    ]);
    expect(n.bytes()).toBeLessThan(1800 * KB);
    f.dispose();
  });

  it('less ahead for a touch screen or a counted link', async () => {
    const n = await net(null, true);
    const { f } = await playerOn(n);
    // As long as the page would be idle before it fetched more.
    await settle(1700);
    await quiet(n);
    expect([...files(n)].filter((p) => p.startsWith('clips/')).sort()).toEqual([
      'clips/base.glbz',
      'clips/cast.glbz',
      'clips/oneHanded.glbz',
    ]);
    f.dispose();
  });

  it('of a people’s own clips for those of that people alone', async () => {
    const dressed = async (n: Net, people: string) => {
      const p = peopleById(people)!;
      const look = defaultAppearance(p, n.assets.available);
      const f = new CharacterFigure(n.assets, bareSurface(n.assets), {
        appearance: look,
        equipment,
      });
      await f.ready;
      await quiet(n);
      f.dispose();
      return [...files(n)].filter((x) => x.startsWith('clips/')).sort();
    };
    expect(await dressed(await net(), 'dvarg')).toEqual([
      'clips/base.glbz',
      'clips/cast.glbz',
      'clips/oneHanded.glbz',
    ]);
    const own = await dressed(await net(), 'troll');
    expect(own).toContain('clips/troll.oneHanded.glbz');
    expect(own.join()).not.toMatch(/troll\.(staff|twoHanded|bow)/);
  });

  it('of a foe’s own clips for that foe alone', async () => {
    const n = await net();
    const f = new CharacterFigure(n.assets, bareSurface(n.assets), {
      appearance,
      equipment: { v: 1, items: {}, drawn: false },
      moves: 'draug',
    });
    await f.ready;
    // Everyone's too before it is shown: it falls and is struck as anybody.
    expect(n.assets.files.has('clips.base/masculine')).toBe(true);
    expect(n.assets.files.has('clips.draug/masculine')).toBe(true);
    await quiet(n);
    expect([...files(n)].filter((x) => x.startsWith('clips/')).sort()).toEqual([
      'clips/base.glbz',
      'clips/cast.glbz',
      'clips/draug.glbz',
    ]);
    expect(f.animator.state).toBeDefined();
    f.dispose();
    // What a foe's figure asks for beside what it wears: one file each.
    const roles = ['locomotion.idle', 'locomotion.brisk.forward', 'lying.up'] as const;
    expect(n.assets.clipKeys('masculine', roles, 'draug')).toEqual(['clips.draug/masculine']);
    expect(n.assets.clipKeys('feminine', ['frenzy.roar'], 'human')).toEqual([
      'clips.frenzy/feminine',
    ]);
    // Neither comes with a fight, a people or what is fetched ahead.
    expect(n.assets.clipKeys('masculine', fightRoles('oneHanded', 'shield')).join()).not.toMatch(
      /frenzy|draug/,
    );
    // Nor do two weapons' with one's, nor one's with two.
    expect(n.assets.clipKeys('masculine', fightRoles('oneHanded')).join()).not.toMatch(/dual/);
    expect(n.assets.clipKeys('masculine', fightRoles('oneHanded', 'dual')).sort()).toEqual([
      'clips.cast/masculine',
      'clips.dual/masculine',
    ]);
    // Whatever it is, one who casts with it put away does so with the empty hand.
    for (const [weapon, other] of [
      ['oneHanded', 'dual'],
      ['oneHanded', 'shield'],
      ['twoHanded', 'none'],
      ['staff', 'none'],
      ['bow', 'none'],
    ] as const)
      expect(fightRoles(weapon, other), `${weapon}, ${other}`).toContain('cast.release');
  });

  it.each([
    ['bear', ['skins/bear.masculine.glbz', 'skins/beast.masculine.glbz'], 'beast'],
    ['wolf', ['skins/wolf.masculine.glbz'], 'wolf'],
    ['boar', ['skins/boar.masculine.glbz'], 'boar'],
    ['stag', ['skins/stag.masculine.glbz'], 'stag'],
  ])('of a shape for who goes into one, and for nobody else: a %s', async (id, skins, set) => {
    const n = await net();
    const f = figureOn(n);
    await f.ready;
    await quiet(n);
    const beasts = () => [...files(n)].filter((x) => /bear|beast|wolf|boar|stag/.test(x)).sort();
    expect(beasts()).toEqual([]);
    // Ahead of the fight, and then nothing is left to be waited for.
    fetchAhead(n.assets, appearance, equipment, { id });
    await quiet(n);
    expect(beasts()).toEqual([
      ...skins,
      `textures/${set}.mask.webp`,
      `textures/${set}.surface.webp`,
    ]);
    const { length } = n.asked;
    await f.setShape({ id, fur: 'black' });
    expect(n.asked).toHaveLength(length);
    f.dispose();
    // What it plays there it plays on the beast's rig, whoever goes into it.
    const she = new CharacterFigure(n.assets, bareSurface(n.assets), {
      appearance: { ...appearance, body: { ...appearance.body, frame: 'feminine' } },
      equipment,
    });
    expect(she.clipKeys(['emote.wave'])).toEqual(['clips.emotes/feminine']);
    void she.setShape({ id });
    expect(she.clipKeys(['emote.wave'])).toEqual(['clips.emotes/masculine']);
    await she.ready;
    she.dispose();
  });

  it('of what a troll wears for each piece, and of no texture set but its own and ours', async () => {
    const n = await net();
    const troll = peopleById('troll')!;
    const f = new CharacterFigure(n.assets, bareSurface(n.assets), {
      appearance: defaultAppearance(troll, n.assets.available),
      equipment: startingEquipment({ ...defaultStart(), set: 'wraps' }, troll, n.assets.catalog),
    });
    await f.ready;
    await quiet(n);
    const of = (folder: string) => [...files(n)].filter((x) => x.startsWith(folder)).sort();
    expect(of('skins/')).toEqual(
      ['troll.bracers', 'troll.footwraps', 'troll.legwraps', 'troll', 'troll.vest'].map(
        (x) => `skins/${x}.masculine.glbz`,
      ),
    );
    expect(new Set(of('textures/').map((x) => x.split('.')[0]))).toEqual(
      new Set(['textures/head', 'textures/nornir', 'textures/troll']),
    );
    f.dispose();
  });

  it('once, however many wear it', async () => {
    const n = await net();
    const all = Array.from({ length: 6 }, () => figureOn(n));
    await Promise.all(all.map((f) => f.ready));
    await quiet(n);
    expect(new Set(n.asked).size).toBe(n.asked.length);
    const before = n.asked.length;
    const again = figureOn(n);
    await again.ready;
    expect(n.asked).toHaveLength(before);
    for (const f of [...all, again]) f.dispose();
  });

  it('of a choice in the creator while it is pointed at, which changes nothing', async () => {
    const n = await net();
    const f = figureOn(n);
    await f.ready;
    const state = new CreatorState(
      { appearance, equipment },
      'test',
      n.assets.available,
      n.assets.catalog,
    );
    const other = state.sets.find((s) => s.id !== state.start!.set)!;
    const was = JSON.stringify(state.character);
    const tried = state.tried(() => state.setStart({ set: other.id }));
    expect(JSON.stringify(state.character)).toBe(was);
    expect(state.canUndo).toBe(false);
    expect(JSON.stringify(tried)).not.toBe(was);
    await quiet(n);
    const before = n.asked.length;
    fetchAhead(n.assets, tried.appearance, tried.equipment);
    await quiet(n);
    const there = n.asked.length;
    expect(there).toBeGreaterThan(before);
    state.setStart({ set: other.id });
    expect(state.character).toEqual(tried);
    await f.setEquipment(state.equipment);
    expect(n.asked).toHaveLength(there);
    f.dispose();
  });
});

describe('a file that does not come', () => {
  const partOf = (slot: keyof Equipment['items'], gear = equipment) => gear.items[slot]!.parts[0];
  /** A set with a hat that hides the hair and with gloves. */
  const covered = () => {
    const catalog = partCatalog(manifest.parts);
    const outfits = wholeOutfits(200, catalog, {
      bodies: [{ frame: 'masculine' }],
      hair: [appearance.hair.style],
      facialHair: ['none'],
      faces: [appearance.face],
    });
    const covers = (o: (typeof outfits)[number], slot: 'head' | 'hands', region: string) =>
      o.equipment.items[slot]?.parts.some((id) =>
        catalog.get(id)?.covers?.includes(region as never),
      );
    return outfits.find(
      (o) =>
        o.appearance.people === appearance.people &&
        covers(o, 'head', 'hair') &&
        covers(o, 'hands', 'hands'),
    )!.equipment;
  };

  it('leaves the hair where the hat is missing, and the hand where the glove is', async () => {
    const gear = covered();
    const [hat, glove] = [partOf('head', gear), partOf('hands', gear)];
    const n = await net();
    const people = peopleOf({ appearance } as never);
    const whole = n.assets.wardrobe.plan(appearance, people, gear);
    const hair = manifest.skinned.find(
      (m) => m.part === appearance.hair.style && m.frame === 'masculine',
    )!;
    const hands = 1 << BODY_REGIONS.indexOf('hands');
    const bodyOf = (p: typeof whole) => p.mesh.pieces.find((x) => x.mesh === 'body.masculine')!;
    expect(whole.mesh.pieces.some((p) => p.mesh === hair.id)).toBe(false);
    expect(bodyOf(whole).hide & hands).toBe(hands);

    n.broken = new RegExp(`^skins/(${hat}|${glove})\\.`);
    const f = figureOn(n, gear);
    await f.ready;
    f.update(DT);
    const { lacks } = n.assets.files;
    expect([...lacks].sort()).toEqual([`${hat}.masculine`, `${glove}.masculine`].sort());
    const less = n.assets.wardrobe.plan(appearance, people, gear, lacks);
    expect(less.mesh.pieces.some((p) => p.mesh === hair.id)).toBe(true);
    expect(bodyOf(less).hide & hands).toBe(0);
    expect(less.mesh.pieces.some((p) => p.mesh.startsWith(hat))).toBe(false);
    const { triangles } = f.stats;

    // Asked for again by itself after the pause, not before, and then put on.
    const asked = n.asked.length;
    n.broken = null;
    n.clock.pass(RETRY.first / 2);
    await settle();
    expect(n.asked).toHaveLength(asked);
    n.clock.pass(RETRY.first);
    await until(() => {
      f.update(DT);
      return lacks.size === 0 && f.stats.triangles !== triangles;
    });
    expect(n.asked.length).toBeGreaterThan(asked);
    expect(lacks.size).toBe(0);
    expect(f.stats.triangles).not.toBe(triangles);
    f.dispose();
  });

  it('leaves out a garment whose texture is missing', async () => {
    const chest = manifest.skinned.find(
      (m) => m.part === partOf('chest') && m.frame === 'masculine',
    )!;
    const set = manifest.textures.find((t) => t.id === chest.texture)!;
    const n = await net();
    n.broken = new RegExp(`^${set.mask.replaceAll('.', '\\.')}$`);
    const f = figureOn(n);
    await f.ready;
    expect(n.assets.files.lacks.has(textureKey(set.id))).toBe(true);
    const plan = n.assets.wardrobe.plan(
      appearance,
      peopleOf({ appearance } as never),
      equipment,
      n.assets.files.lacks,
    );
    expect(plan.sets).not.toContain(set.id);
    const torso = 1 << BODY_REGIONS.indexOf('torso');
    const bare = (p: typeof plan) =>
      (p.mesh.pieces.find((x) => x.mesh === 'body.masculine')!.hide & torso) === 0;
    expect(bare(plan)).toBe(true);
    expect(
      bare(n.assets.wardrobe.plan(appearance, peopleOf({ appearance } as never), equipment)),
    ).toBe(false);
    f.dispose();
  });

  it('is no figure where it is the body, until it comes', async () => {
    const n = await net(/^skins\/body\./);
    const f = figureOn(n);
    await expect(f.ready).rejects.toThrow(/body\.masculine/);
    for (let i = 0; i < 5; i++) f.update(DT);
    expect(f.stats.level).toBe(-1);
    n.broken = null;
    n.clock.pass(RETRY.first + 1);
    await until(() => {
      f.update(DT);
      return f.stats.level === 0;
    });
    expect(f.stats.level).toBe(0);
    f.dispose();
  });

  it('leaves the person where it is half a shape: no beast without its head', async () => {
    const n = await net(/^skins\/bear\./);
    const f = figureOn(n);
    await f.ready;
    f.update(DT);
    const { triangles } = f.stats;
    await expect(f.setShape({ id: 'bear' })).rejects.toThrow(/bear/);
    f.update(DT);
    expect(f.stats.triangles).toBe(triangles);
    expect(f.bounds.height).toBe(appearance.height);
    await f.setShape(null);
    expect(f.waits).toBe(false);
    f.dispose();
  });

  it('leaves the old look where it is a people’s own body: no troll on a person’s', async () => {
    const n = await net(/^skins\/troll\./);
    const f = figureOn(n);
    await f.ready;
    f.update(DT);
    const { triangles } = f.stats;
    const troll = defaultAppearance(peopleById('troll')!, n.assets.available);
    await expect(f.setAppearance(troll)).rejects.toThrow(/troll/);
    f.update(DT);
    expect(f.waits).toBe(true);
    expect(f.stats.triangles).toBe(triangles);
    n.broken = null;
    n.clock.pass(RETRY.first + 1);
    await until(() => {
      f.update(DT);
      return !f.waits;
    });
    expect(f.waits).toBe(false);
    expect(f.stats.triangles).not.toBe(triangles);
    f.dispose();
  });

  it('is stood in for where it is the weapon’s clips: a blow is still struck', async () => {
    const n = await net(/^clips\/(oneHanded|cast)\./);
    const f = figureOn(n);
    await f.ready;
    await quiet(n);
    const { animator, drive } = f;
    expect(animator.clips.report.missing).toEqual([]);
    drive.stance = 'combat';
    drive.drawn = true;
    for (let i = 0; i < 60; i++) f.update(DT);
    const hand = animator.rig.role.handR * 3;
    for (const variant of [1, 2, 3] as const) {
      const from = [...animator.model.t.subarray(hand, hand + 3)];
      drive.events.push({ type: 'attack', windup: 0.4, variant });
      let far = 0;
      let landed = false;
      for (let i = 0; i < 70; i++) {
        f.update(DT);
        landed ||= animator.impact;
        const [x, y, z] = animator.model.t.subarray(hand, hand + 3);
        far = Math.max(far, Math.hypot(x - from[0], y - from[1], z - from[2]));
      }
      expect(landed, `${variant}`).toBe(true);
      expect(far, `${variant}`).toBeGreaterThan(0.25);
    }
    f.dispose();
  });

  it('is asked for again after a longer pause each time, and at once with the network', async () => {
    const clock = new TestClock();
    let up = false;
    let asked = 0;
    const f = new Fetches(
      () => (asked++, up ? Promise.resolve() : Promise.reject(new Error())),
      clock,
    );
    const pass = async (s: number) => {
      clock.pass(s);
      await settle(0);
    };
    expect(await f.want('hat')).toBe(false);
    // Nobody waits: it is left alone, and one who asks a moment later is told no.
    await pass(1000);
    expect(asked).toBe(1);
    expect(await f.want('hat')).toBe(false);
    expect(asked).toBe(2);
    expect(await f.want('hat')).toBe(false);
    expect(asked).toBe(2);
    let came = 0;
    f.whenHere('hat', () => came++);
    await pass(RETRY.first + 1);
    expect(asked).toBe(2);
    await pass(RETRY.first);
    expect(asked).toBe(3);
    await pass(3 * RETRY.first);
    expect(asked).toBe(3);
    await pass(RETRY.first + 1);
    expect(asked).toBe(4);
    up = true;
    f.retry();
    await settle(0);
    expect([asked, came, f.has('hat'), f.lacks.size]).toEqual([5, 1, true, 0]);
    expect(await f.want('hat')).toBe(true);
    expect(asked).toBe(5);
  });

  it('is not kept where it is another file than it should be', async () => {
    // A server that answers a missing file with a page of its own.
    let page = true;
    const reader: Reader = {
      ...plainReader,
      read: (path) =>
        page ? Promise.resolve(new TextEncoder().encode('<html>').buffer) : plainReader.read(path),
    };
    const store = new CharacterStore(manifest, reader, { mask: 4, surface: 4 });
    const { id } = manifest.textures[0];
    await expect(store.mesh('body.masculine')).rejects.toThrow(/body\.masculine/);
    await expect(store.images(id)).rejects.toThrow(/WebP/);
    await expect(store.clips('clips.base', 'masculine')).rejects.toThrow(/base/);
    page = false;
    await store.mesh('body.masculine');
    await store.images(id);
    expect((await store.clips('clips.base', 'masculine')).length).toBeGreaterThan(20);
  });
});

describe('clips that come later', () => {
  it('take over without a jump of the body', async () => {
    const n = await net();
    const f = figureOn(n);
    await f.ready;
    const { animator, drive } = f;
    const { model, rig } = animator;
    drive.stance = 'combat';
    drive.drawn = true;
    expect(n.assets.files.has('clips.oneHanded/masculine')).toBe(false);
    let last: Float32Array | null = null;
    let jump = 0;
    let base = false;
    let hands: number[] = [];
    for (let i = 0; i < 240; i++) {
      if (i === 90) await quiet(n);
      f.update(DT);
      // The rest pose stands with the hands far from the body.
      if (last && i > 1)
        for (let k = 0; k < rig.count * 3; k++)
          jump = Math.max(jump, Math.abs(model.t[k] - last[k]));
      last = Float32Array.from(model.t);
      if (i === 89) hands = [...model.t.subarray(rig.role.handR * 3, rig.role.handR * 3 + 3)];
      if (i === 89)
        base = animator.clips.get('ready.oneHanded') === animator.clips.get('locomotion.alert');
    }
    expect(base).toBe(true);
    expect(n.assets.files.has('clips.oneHanded/masculine')).toBe(true);
    expect(animator.clips.get('ready.oneHanded')).not.toBe(animator.clips.get('locomotion.alert'));
    // The hands are where the stance has them, not at the sides.
    const at = rig.role.handR * 3;
    expect(Math.hypot(...[0, 1, 2].map((k) => model.t[at + k] - hands[k]))).toBeGreaterThan(0.15);
    // Of a point of the body, in a frame (m).
    expect(jump).toBeLessThan(0.06);
    f.dispose();
  });

  it('start the act that waits for them, unless the body walks off', async () => {
    const n = await net(null, true);
    const { f, step } = await playerOn(n);
    const told: boolean[] = [];
    const then = (whole: boolean) => told.push(whole);
    step(10);
    expect(f.act('gather', { then })).toBe(true);
    expect(f.acting).toBe('gather');
    step(1);
    expect(f.figure!.animator.state.action).toBe('none');
    await until(() => n.assets.files.has('clips.life/masculine'));
    await quiet(n);
    step(2);
    expect(f.figure!.animator.state.action).toBe('life');
    f.stopAct();
    step(200);
    await settle();
    told.length = 0;

    expect(n.assets.files.has('clips.emotes/masculine')).toBe(false);
    expect(f.act('dance', { then })).toBe(true);
    step(20, 2.5);
    expect(f.acting).toBeNull();
    expect(told).toEqual([false]);
    await until(() => n.assets.files.has('clips.emotes/masculine'));
    await quiet(n);
    step(5);
    expect(f.acting).toBeNull();
    expect(told).toEqual([false]);
    f.dispose();
  });
});

describe('what is kept', () => {
  const MB = 1e6;
  const books = (size: 'full' | 'touch', pixels = () => Promise.resolve({} as never)) =>
    new CharacterTextures({ manifest, sizes: TEXTURE_SIZES[size], pixels }, null);
  let open: OpenAssets;
  beforeAll(async () => {
    open = await loadForChecks();
  }, 60_000);

  it('of textures: a layer for each set in use, 56 MB for one and 101 for 31', () => {
    const { wardrobe, catalog, available } = open.assets;
    const setsOf = (o: Parameters<typeof peopleOf>[0]) =>
      wardrobe.plan(o.appearance, peopleOf(o), o.equipment).sets;
    const own = setsOf({ appearance, equipment } as never);
    // Five sets for one and nine for all, the firbolg's among them; eyes, brows and hair lie on one. A
    // desktop's set is 11.2 MB with its surface at the mask's size, 7.0 at half of it.
    for (const [size, one, many] of [
      ['full', 56 * MB, 101 * MB],
      ['touch', 14 * MB, 26 * MB],
    ] as const) {
      const t = books(size);
      t.hold(own);
      expect(t.capacity).toBe(own.length);
      expect(t.bytes).toBeLessThan(one);
      for (const o of wholeOutfits(30, catalog, available)) t.hold(setsOf(o));
      expect(t.bytes).toBeLessThan(many);
      // One more only with someone who goes into a shape, and one with each other kind of beast.
      for (const set of ['beast', 'wolf', 'boar', 'stag']) {
        const { capacity } = t;
        t.hold([set]);
        expect(t.capacity).toBe(capacity + 1);
      }
      expect(t.capacity).toBe(manifest.textures.length);
    }
    expect(setBytes(TEXTURE_SIZES.full)).toBeCloseTo(11.185 * MB, -4);
    expect(setBytes(TEXTURE_SIZES.touch)).toBeCloseTo(2.796 * MB, -4);
  });

  it('of textures: one set for the eyes, brows, hair and beard of everybody', () => {
    const { wardrobe, catalog, available } = open.assets;
    const all = [{ appearance, equipment } as never, ...wholeOutfits(30, catalog, available)];
    const sets = all.map((o) => wardrobe.plan(o.appearance, peopleOf(o), o.equipment).sets);
    for (const own of sets) {
      expect(own).toContain('head');
      expect(own.filter((s) => s === 'eyes' || s.startsWith('hair.'))).toEqual([]);
    }
    // A body, the head, and the four that clothes and things held are painted on; a firbolg's head
    // is on one of its own, and the great beard on the troll's.
    const common = sets.map((own) => own.filter((s) => s !== 'firbolg' && s !== 'troll').length);
    expect(Math.max(...common)).toBe(6);
  });

  it('of textures: the place of a set nobody wears goes to the next one', async () => {
    let read = 0;
    const t = books('touch', () => (read++, Promise.resolve({} as never)));
    const [a, b, c, d] = manifest.textures.map((x) => x.id);
    const first = t.hold([a, b]);
    const second = t.hold([b]);
    await first.ready;
    expect(read).toBe(2);
    expect([t.layerOf(a), t.layerOf(b)]).toEqual([0, 1]);
    first.release();
    first.release();
    // Still there for whoever puts it on again.
    t.hold([a]).release();
    expect(read).toBe(2);
    const third = t.hold([c]);
    expect(t.capacity).toBe(2);
    expect([t.layerOf(b), t.layerOf(c)]).toEqual([1, 0]);
    t.hold([d]);
    expect(t.capacity).toBe(4);
    expect(t.layerOf(d)).toBe(2);
    second.release();
    third.release();
  });

  it('of textures: larger arrays take over every layer and every mipmap', async () => {
    type Copy = [from: Texture, to: Texture, box: number[], at: number, level: number, to: number];
    const copies: Copy[] = [];
    const renderer = {
      initTexture() {},
      copyTextureToTexture(
        from: Texture,
        to: Texture,
        { min, max }: Box3,
        at: Vector3,
        ...levels: [number, number]
      ) {
        copies.push([from, to, [...min.toArray(), ...max.toArray()], at.z, ...levels]);
      },
    };
    const sizes = { mask: 8, surface: 4 };
    const pixels = () =>
      Promise.resolve({ mask: new Uint8Array(256), surface: new Uint8Array(64) });
    const t = new CharacterTextures({ manifest, sizes, pixels }, renderer as never);
    const [a, b, c] = manifest.textures.map((x) => x.id);
    await t.hold([a, b]).ready;
    // Two sets, each with four levels of the mask and three of the surface.
    expect(copies).toHaveLength(14);
    const old = t.mask.value;
    copies.length = 0;
    const held = t.hold([c]);
    const grown = t.mask.value;
    expect(grown).not.toBe(old);
    expect(grown.version).not.toBe(old.version);
    expect((grown.image as { depth: number }).depth).toBe(4);
    const masks = copies.filter(([from]) => from === old);
    expect(masks.map(([, to, box, at, ...levels]) => [to === grown, box, at, levels])).toEqual([
      [true, [0, 0, 0, 8, 8, 2], 0, [0, 0]],
      [true, [0, 0, 0, 4, 4, 2], 0, [1, 1]],
      [true, [0, 0, 0, 2, 2, 2], 0, [2, 2]],
      [true, [0, 0, 0, 1, 1, 2], 0, [3, 3]],
    ]);
    copies.length = 0;
    await held.ready;
    expect(copies.map((x) => x[3])).toEqual([2, 2, 2, 2, 2, 2, 2]);
    expect(copies.every(([, to]) => to === t.mask.value || to === t.surface.value)).toBe(true);
  });

  it('of textures: a set that does not decode is asked for again', async () => {
    let bad = true;
    const t = books('touch', () =>
      bad ? Promise.reject(new Error('torn')) : Promise.resolve({} as never),
    );
    const [a] = manifest.textures.map((x) => x.id);
    await expect(t.hold([a]).ready).rejects.toThrow('torn');
    bad = false;
    await t.hold([a]).ready;
  });

  it('of meshes: the files used last, under the limit, and never one in use', async () => {
    const limit = 3 * MB;
    const store = new CharacterStore(manifest, plainReader, { mask: 4, surface: 4 }, limit);
    const { wardrobe, catalog, available } = open.assets;
    const outfits = wholeOutfits(12, catalog, available);
    for (const o of outfits) {
      const { mesh } = wardrobe.plan(o.appearance, peopleOf(o), o.equipment);
      const built = await store.build(mesh);
      expect(built.levels[0].index.length).toBeGreaterThan(0);
      const own = mesh.pieces.reduce(
        (s, p) => s + Number(store.library.get(p.mesh, 0) !== undefined),
        0,
      );
      expect(own).toBe(mesh.pieces.length);
    }
    // More than the limit only where one character needs it.
    expect(store.library.bytes).toBeLessThan(1.4 * limit);
    expect(open.library.bytes).toBeGreaterThan(3 * limit);
    let sum = 0;
    for (const m of store.library.meshes.values()) sum += m.position.byteLength;
    expect(sum).toBeLessThan(store.library.bytes);
    // With no room at all it still has what it builds from.
    const bare = new CharacterStore(manifest, plainReader, { mask: 4, surface: 4 }, 0);
    const own = wardrobe.plan(appearance, peopleOf({ appearance } as never), equipment).mesh;
    expect((await bare.build(own)).levels[0].index.length).toBeGreaterThan(0);
    expect(bare.library.bytes).toBeGreaterThan(0);
    // What went comes again without the network.
    const before = store.report.files;
    const { mesh } = wardrobe.plan(
      outfits[0].appearance,
      peopleOf(outfits[0]),
      outfits[0].equipment,
    );
    await store.build(mesh);
    expect(store.report.files).toBe(before);
  });
});

it('the manifest is small on the net', () => {
  const text = readFileSync(join(CHARACTER_FILES, 'manifest.json'));
  expect(gzipSync(text).length).toBeLessThan(21 * KB);
});
