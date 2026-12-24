/**
 * The characters' files on a bad day (P-051), without a GPU: a worker that dies, a figure done
 * away with while its files come, and a net that loses, cuts off and swaps files while gear is
 * changed all the time.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkerReply, WorkerRequest } from '../src/app/character/character.worker';
import { Fetches } from '../src/app/character/fetches';
import type { Clock } from '../src/app/character/fetches';
import { CharacterFigure } from '../src/app/character/figure';
import { PlayerFigure, PLAYER_TUNING } from '../src/app/character/player';
import { CharacterStore } from '../src/app/character/store';
import type { Reader } from '../src/app/character/store';
import { CharacterTextures } from '../src/app/character/textures';
import { WorkerLink } from '../src/app/character/workerLink';
import type { WorkerLike } from '../src/app/character/workerLink';
import { defaultPlayer } from '../src/game/character/player';
import { bareSurface, openForChecks, plainReader } from '../tools/characters/checksLoad';
import { peopleOf, wholeOutfits } from '../tools/characters/checksOutfits';
import { readManifest } from '../tools/characters/files';

const manifest = readManifest();
const { appearance, equipment } = defaultPlayer();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => (warn = vi.spyOn(console, 'warn').mockImplementation(() => {})));
afterEach(() => {
  warn.mockRestore();
  vi.useRealTimers();
});

describe('a worker that dies', () => {
  class Fake implements WorkerLike {
    onmessage: WorkerLike['onmessage'] = null;
    onerror: WorkerLike['onerror'] = null;
    got: WorkerRequest[] = [];
    over = false;
    postMessage(m: WorkerRequest) {
      this.got.push(m);
    }
    terminate() {
      this.over = true;
    }
    answer(id: number, get: unknown) {
      this.onmessage?.({ data: { id, get, report: null } as WorkerReply } as MessageEvent);
    }
    die() {
      this.onerror?.({ message: 'out of memory' } as ErrorEvent);
    }
  }
  const opened = async () => {
    const made: Fake[] = [];
    const link = new WorkerLink(
      () => {
        made.push(new Fake());
        return made.at(-1)!;
      },
      { base: 'x/', sizes: { mask: 4, surface: 4 }, meshLimit: 1 },
    );
    const start = link.start();
    made[0].answer(made[0].got[0].id, manifest);
    expect(await start).toBe(manifest);
    return { made, link };
  };

  it('is replaced, and what was asked is asked of the next one', async () => {
    const { made, link } = await opened();
    const done = link.ask('mesh', { file: 'sword', ahead: false });
    const pixels = link.ask('pixels', { set: 'props' });
    made[0].answer(made[0].got[1].id, null);
    expect(await done).toBeNull();
    made[0].die();
    expect(made[0].over).toBe(true);
    expect(made).toHaveLength(2);
    // It is not told to read a manifest that may be another by now.
    expect(made[1].got.map((m) => m.call)).toEqual(['open', 'pixels']);
    expect((made[1].got[0].ask as { manifest: unknown }).manifest).toBe(manifest);
    made[1].answer(-1, manifest);
    made[1].answer(made[1].got[1].id, 'texels');
    expect(await pixels).toBe('texels');
    // A late word of the first one changes nothing.
    made[0].die();
    void link.ask('mesh', { file: 'bow', ahead: false });
    expect(made).toHaveLength(2);
    expect(made[1].over).toBe(false);
  });

  it('twice of the same question, is not asked it a third time', async () => {
    const { made, link } = await opened();
    const mesh = link.ask('mesh', { file: 'sword', ahead: false });
    mesh.catch(() => {});
    made[0].die();
    made[1].die();
    await expect(mesh).rejects.toThrow(/out of memory/);
    expect(made).toHaveLength(2);
    // The next question gets a worker again.
    void link.ask('mesh', { file: 'bow', ahead: false });
    expect(made).toHaveLength(3);
    expect(made[2].got.map((m) => m.call)).toEqual(['open', 'mesh']);
  });

  it('before there is a manifest, is a failure to be told', async () => {
    const made: Fake[] = [];
    const link = new WorkerLink(() => (made.push(new Fake()), made.at(-1)!), {
      base: 'x/',
      sizes: { mask: 4, surface: 4 },
      meshLimit: 1,
    });
    const start = link.start();
    made[0].die();
    await expect(start).rejects.toThrow(/worker/);
    expect(made).toHaveLength(1);
  });
});

describe('a file that is no good', () => {
  it('is seen where a picture is cut off, and asked for past every cache', async () => {
    let cut = true;
    const asked: [string, boolean | undefined][] = [];
    const reader: Reader = {
      ...plainReader,
      async read(path, _ahead, anew) {
        asked.push([path, anew]);
        const file = await plainReader.read(path);
        return cut ? file.slice(0, file.byteLength / 2) : file;
      },
    };
    const store = new CharacterStore(manifest, reader, { mask: 4, surface: 4 });
    const { id, mask } = manifest.textures[0];
    await expect(store.images(id)).rejects.toThrow(/cut off/);
    await expect(store.mesh('body.masculine')).rejects.toThrow(/body\.masculine/);
    cut = false;
    await store.images(id);
    await store.mesh('body.masculine');
    expect(asked.filter(([p]) => p === mask).map(([, anew]) => anew)).toEqual([false, true]);
    expect(asked.at(-1)).toEqual([manifest.files['body.masculine'], true]);
  });

  it('is asked for at once after the network was away, though nobody waited', async () => {
    let up = false;
    const f = new Fetches(() => (up ? Promise.resolve() : Promise.reject(new Error('net'))));
    expect(await f.want('emotes')).toBe(false);
    up = true;
    expect(await f.want('emotes')).toBe(false);
    f.retry();
    expect(await f.want('emotes')).toBe(true);
  });
});

describe('the player’s figure', () => {
  const host = (surface: ReturnType<typeof bareSurface>) => ({
    radius: 1000,
    floorAt: () => 0,
    surface: () => surface,
    add() {},
    place() {},
  });

  it('comes by itself after the first load failed', async () => {
    const { assets } = await openForChecks();
    let tries = 0;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const f = new PlayerFigure(host(bareSurface(assets)), {
      character: { appearance, equipment },
      load: () => (++tries < 3 ? Promise.reject(new Error('net')) : Promise.resolve(assets)),
    });
    const { first } = PLAYER_TUNING.again;
    f.load();
    await vi.advanceTimersByTimeAsync(0);
    expect([tries, f.problem]).toEqual([1, 'net']);
    await vi.advanceTimersByTimeAsync(first * 1000 + 1);
    expect(tries).toBe(2);
    // The second pause is longer.
    await vi.advanceTimersByTimeAsync(first * 1000 + 1);
    expect(tries).toBe(2);
    await vi.advanceTimersByTimeAsync(first * 1000 + 1);
    expect(tries).toBe(3);
    vi.useRealTimers();
    for (let i = 0; i < 4000 && !f.figure; i++) await wait(5);
    expect(f.figure).not.toBeNull();
    expect(f.problem).toBeNull();
    f.dispose();
  });

  it('is done away with while its files come, and leaves nothing on the GPU', async () => {
    const { assets } = await openForChecks({
      ...plainReader,
      read: async (p) => (await wait(p === 'manifest.json' ? 0 : 15), plainReader.read(p)),
    });
    const surface = bareSurface(assets);
    surface.dispose = () => surface.textures.dispose();
    const rows = () => (surface.dyes as unknown as { free: number[] }).free.length;
    const all = rows();
    const f = new PlayerFigure(host(surface), {
      character: { appearance, equipment },
      load: () => Promise.resolve(assets),
    });
    f.load();
    await wait(5);
    expect(rows()).toBe(all - 1);
    f.dispose();
    expect(rows()).toBe(all);
    await wait(150);
    expect(f.figure).toBeNull();
    expect(surface.textures.capacity).toBe(0);
    // Whoever still asks after that gets no arrays either.
    surface.textures.hold([manifest.textures[0].id]).release();
    expect(surface.textures.capacity).toBe(0);
  });
});

it('gear changed all the time over a net that loses, cuts off and swaps files', async () => {
  let seed = 7;
  const r = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  let loss = 0.4;
  let bad = 0;
  const reader: Reader = {
    ...plainReader,
    async read(path) {
      await wait(r() * 12);
      const file = await plainReader.read(path);
      if (path === 'manifest.json' || r() > loss) return file;
      bad++;
      const how = r();
      if (how < 0.3) throw new Error('net');
      if (how < 0.6) return new TextEncoder().encode('<!doctype html>').buffer;
      return file.slice(0, file.byteLength * r());
    },
  };
  // A second lasts 5 ms, so that the pauses after a failure pass.
  const clock: Clock = {
    now: () => performance.now() / 5,
    after(s, f) {
      const t = setTimeout(f, s * 5);
      return () => clearTimeout(t);
    },
  };
  const { assets, files } = await openForChecks(reader, undefined, {
    fetches: (get) => new Fetches(get, clock),
  });
  const surface = bareSurface(assets);
  const outfits = wholeOutfits(16, assets.catalog, assets.available);
  const worn = [0, 1, 2, 3, 4];
  const figures = worn.map((i) => new CharacterFigure(assets, surface, outfits[i]));
  for (let i = 0; i < 70; i++) {
    const k = Math.floor(r() * worn.length);
    worn[k] = Math.floor(r() * outfits.length);
    figures[k].setAppearance(outfits[worn[k]].appearance).catch(() => {});
    figures[k].setEquipment(outfits[worn[k]].equipment).catch(() => {});
    if (r() < 0.5) await wait(r() * 8);
    // One goes while everything is on its way.
    if (i === 50) {
      figures.pop()!.dispose();
      worn.pop();
    }
    for (const f of figures) {
      f.update(1 / 60);
      // Never on the screen before it has clips: it would stand in the rest pose.
      if (f.object.children[0].visible)
        expect(f.animator.clips.get('locomotion.idle')).not.toBeNull();
    }
  }
  expect(bad).toBeGreaterThan(10);
  loss = 0;
  const wanted = (k: number) => {
    const o = outfits[worn[k]];
    return assets.wardrobe.plan(o.appearance, peopleOf(o), o.equipment, files.lacks);
  };
  const shown = (f: CharacterFigure) => (f as unknown as { shown: { key: string } }).shown?.key;
  for (let i = 0; i < 100; i++) {
    files.retry();
    await wait(20);
    if (figures.every((f, k) => shown(f) === wanted(k).mesh.key && !f.waits)) break;
  }
  // Everybody wears what was asked for last, whole.
  figures.forEach((f, k) => {
    expect(wanted(k).lacks).toEqual([]);
    expect(shown(f)).toBe(wanted(k).mesh.key);
  });
  for (const f of figures) f.dispose();
  const { layers } = surface.textures as unknown as { layers: Map<string, { users: number }> };
  expect([...layers.values()].map((l) => l.users)).toEqual([...layers].map(() => 0));
  expect(surface.textures).toBeInstanceOf(CharacterTextures);
}, 60_000);
