/**
 * The character gallery without a GPU (P-051): its yard, its people, its programs played by real
 * animators on the committed files, its address, and the crowd bench's verdict. A state, a role
 * or a change of state added to the animator without a way to show it fails here.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { CharacterAssets } from '../src/app/character/assets';
import { readAddress, START, writeAddress } from '../src/app/character/gallery/address';
import {
  anyone,
  castRow,
  outfitChoices,
  peopleOf,
  shapeChoices,
  shapesOf,
} from '../src/app/character/gallery/cast';
import type { CastWish } from '../src/app/character/gallery/cast';
import { FRAME, judge, Series } from '../src/app/character/gallery/meter';
import type { Run, Spread } from '../src/app/character/gallery/meter';
import { Performer } from '../src/app/character/gallery/performer';
import {
  ACTION_CUES,
  allChanges,
  BASE_CUES,
  findClip,
  NEVER_DIRECT,
  Player,
} from '../src/app/character/gallery/program';
import type { Program } from '../src/app/character/gallery/program';
import { differing, shotCount } from '../src/app/character/gallery/reel';
import { viewGroups, viewOf } from '../src/app/character/gallery/views';
import type { AnimClip } from '../src/game/animation';
import type { Shelf, View } from '../src/app/character/gallery/views';
import {
  floorAt,
  GROUNDS,
  groundOf,
  waterOver,
  YARD,
  yardMesh,
} from '../src/app/character/gallery/yard';
import { playerBody } from '../src/app/character/playerBody';
import {
  ACTION_TRANSITIONS,
  BASE_TRANSITIONS,
  CharacterAnimator,
  CLIP_ROLES,
  createDrive,
} from '../src/game/animation';
import { defaultAppearance } from '../src/game/character/appearance';
import { BODY_FRAMES, PEOPLES } from '../src/game/character/peoples';
import { loadForChecks } from '../tools/characters/checksLoad';

const DT = 1 / 60;

let assets: CharacterAssets;
let shelf: Shelf;
beforeAll(async () => {
  ({ assets } = await loadForChecks());
  const { masculine, feminine } = assets.frames;
  const { clips, peopleClips } = assets.manifest;
  const of = (library: readonly AnimClip[], records: readonly { name: string }[]) =>
    records.map((r) => library.find((c) => c.name === r.name)!);
  shelf = {
    clips: { masculine: of(masculine.library, clips), feminine: of(feminine.library, clips) },
    own: Object.entries(peopleClips).map(([people, { clips }]) => ({
      people,
      clips: of(masculine.library, clips),
      set: masculine.own[people],
    })),
    sets: { masculine: masculine.clips, feminine: feminine.clips },
  };
}, 60_000);

interface Seen {
  states: string[];
  clips: Set<string>;
  /** Changes of a layer's state from one step to the next, `from>to`. */
  changes: Set<string>;
  /** Which beats were cut off by their longest time while they waited for something. */
  waited: string[];
  seconds: number;
  finite: boolean;
}

/** Plays a program once through on a body without a mesh. */
function play(
  program: Program,
  from?: { until(c: string, beat: string): boolean },
  clips = assets.frames.masculine.clips,
): Seen {
  const animator = new CharacterAnimator(clips);
  const drive = createDrive();
  drive.weaponClass = program.weapon ?? 'unarmed';
  drive.offHand = program.offHand ?? 'none';
  drive.drawn = program.drawn ?? false;
  const p = new Performer({ animator, drive }, playerBody(defaultAppearance()));
  p.stand(0, groundOf(program.ground).start, 0);
  const player = new Player(program, p);
  const seen: Seen = {
    states: [],
    clips: new Set(),
    changes: new Set(),
    waited: [],
    seconds: 0,
    finite: true,
  };
  const { state } = animator;
  let [base, action, actionAt] = [state.base as string, state.action as string, 0];
  for (; player.rounds === 0 && seen.seconds < 90; seen.seconds += DT) {
    const beat = player.beat;
    const { time } = player;
    player.step(DT);
    if (player.beat !== beat && beat.until && time >= beat.seconds) seen.waited.push(beat.label);
    p.step(DT);
    animator.update(drive, DT);
    const note = (c: string) => {
      seen.changes.add(c);
      if (from?.until(c, player.beat.label)) seen.states.push(c);
    };
    if (state.base !== base) note(`${base}>${state.base}`);
    if (state.action !== action || (action !== 'none' && state.actionTime < actionAt - 0.03))
      note(`${action}>${state.action}`);
    base = state.base;
    action = state.action;
    actionAt = state.actionTime;
    if (state.baseClip) seen.clips.add(state.baseClip);
    if (state.actionClip) seen.clips.add(state.actionClip);
    const gait = animator.locomotion;
    for (let i = 0; i < gait.count; i++)
      if (gait.entries[i].weight > 0) seen.clips.add(gait.entries[i].clip.name);
    if (!Number.isFinite(animator.model.t[1]) || !Number.isFinite(p.up)) seen.finite = false;
  }
  return seen;
}

describe('the yard', () => {
  it('has a floor that is what is drawn', () => {
    const mesh = yardMesh();
    let worst = 0;
    // The middle of each triangle lies on the floor, but for the stairs' upright faces.
    for (let i = 0; i < mesh.length; i += 9) {
      const mid = [0, 1, 2].map((k) => (mesh[i + k] + mesh[i + 3 + k] + mesh[i + 6 + k]) / 3);
      const [e, up, n] = mid;
      if (n > YARD.stairs.from - 0.6 && n < YARD.stairs.to + 0.6) continue;
      worst = Math.max(worst, Math.abs(floorAt(e, n) - up));
    }
    expect(worst).toBeLessThan(1e-4);
  });

  it('is steep, stepped and wet where it says so', () => {
    const slope = (id: string) => {
      const { start } = groundOf(id);
      return (
        (Math.atan(Math.abs(floorAt(0, start + 1.5) - floorAt(0, start + 0.5))) * 180) / Math.PI
      );
    };
    expect(slope('up')).toBeCloseTo(35, 0);
    expect(slope('down')).toBeCloseTo(35, 0);
    expect(slope('level')).toBeLessThan(0.5);
    expect(waterOver(0, groundOf('deep').start)).toBeGreaterThan(1.2);
    expect(waterOver(0, 0)).toBeLessThanOrEqual(0);
    const heights = new Set<string>();
    for (let n = YARD.stairs.from; n < YARD.stairs.to; n += 0.05)
      heights.add(floorAt(0, n).toFixed(3));
    expect(heights.size).toBeGreaterThan(10);
  });
});

describe('the people', () => {
  const wish: CastWish = {
    people: peopleOf(null),
    frame: 'both',
    builds: [0],
    outfit: 'random.2',
    weapon: 'oneHanded',
    drawn: true,
  };

  it('are the same for the same words, in every outfit', () => {
    for (const { id } of outfitChoices()) {
      const row = castRow({ ...wish, outfit: id }, assets);
      expect(row).toEqual(castRow({ ...wish, outfit: id }, assets));
      expect(row.length).toBe(PEOPLES.reduce((n, p) => n + p.frames.length, 0));
    }
    expect(anyone(3, assets)).toEqual(anyone(3, assets));
    expect(anyone(3, assets).equipment).not.toEqual(anyone(8, assets).equipment);
  });

  it('carry beside a one-handed weapon what is asked for', () => {
    const off = (offHand?: 'none' | 'shield' | 'focus') =>
      castRow({ ...wish, ...(offHand ? { offHand } : {}) }, assets).map(
        (m) => m.equipment.items.offHand?.type ?? null,
      );
    expect(off('none').every((t) => t === null)).toBe(true);
    expect(off('shield').some((t) => t !== null)).toBe(true);
    expect(off('focus').some((t) => t !== null)).toBe(true);
    expect(new Set(off()).size).toBeGreaterThan(1);
  });
});

describe('the programs', () => {
  it('have a cue for every state', () => {
    const without = [
      ...Object.keys(BASE_TRANSITIONS).filter((s) => !(s in BASE_CUES)),
      ...Object.keys(ACTION_TRANSITIONS).filter((s) => !(s in ACTION_CUES)),
    ];
    expect(without).toEqual([]);
  });

  it('make every change of state the machine allows, in the pictures', () => {
    const not: string[] = [];
    for (const { from, to } of allChanges()) {
      const id = `${from}>${to}`;
      const { states, finite } = play(viewOf(`change:${id}`, shelf)!.program('masculine'), {
        until: (c, beat) => c === id && beat.includes(from),
      });
      expect(finite).toBe(true);
      if (states.length === 0) not.push(id);
    }
    expect(not.sort()).toEqual(Object.keys(NEVER_DIRECT).sort());
  });

  it('play every clip of the library, on both frames', () => {
    const names = shelf.clips.masculine.map((c) => c.name);
    expect(shelf.clips.feminine.map((c) => c.name)).toEqual(names);
    for (const name of names) {
      const view = viewOf(`clip:${name}`, shelf)!;
      expect(view.id).toBe(`clip:${name}`);
      for (const f of BODY_FRAMES) expect(shotCount(view.program(f))).toBeGreaterThan(0);
    }
  });

  it('show what a people or a foe has of its own on one of its kind', () => {
    expect(shelf.own.map((o) => o.people)).toEqual(['troll', 'draug']);
    for (const { people, clips: own, set } of shelf.own)
      for (const { name } of own) {
        const view = viewOf(`clip:${name}`, shelf)!;
        // A foe that is no people is a person who moves like it.
        expect(view.cast.people).toEqual([people === 'draug' ? 'human' : people]);
        expect(view.moves).toBe(people);
        const { clips } = play(view.program('masculine'), undefined, set);
        if (!/_Ready$/.test(name)) expect([...clips]).toContain(name);
      }
  });

  it('show each role by its own clip', () => {
    // Locomotion, swimming and stances are blends, and a flinch lies over the pose.
    const blends = /^(locomotion|swim|ready|hit)\./;
    const not: string[] = [];
    for (const { role } of CLIP_ROLES) {
      const clip = shelf.sets.masculine.get(role);
      const view = viewOf(`role:${role}`, shelf);
      if (!clip) continue;
      const { clips, waited } = play(view!.program('masculine'));
      if (!blends.test(role) && !clips.has(clip.name)) not.push(`${role}: ${[...clips]}`);
      if (waited.length) not.push(`${role} waited in vain at ${waited}`);
    }
    expect(not).toEqual([]);
  });

  it('come back to rest, so that a view goes round', () => {
    const late: string[] = [];
    for (const g of viewGroups(shelf))
      for (const id of g.views) {
        if (g.id === 'body' || g.id === 'actions') continue;
        const { seconds, waited } = play(viewOf(id, shelf)!.program('feminine'));
        if (seconds > 60 || waited.length) late.push(`${id}: ${seconds.toFixed(0)} s, ${waited}`);
      }
    expect(late).toEqual([]);
  }, 60_000);

  it('have an id each, that finds them again', () => {
    const ids = viewGroups(shelf).flatMap((g) => g.views);
    expect(new Set(ids).size).toBe(ids.length);
    const lost = ids.filter((id) => (viewOf(id, shelf) as View | null)?.id !== id);
    expect(lost).toEqual([]);
    expect(viewOf('clip:nothing of the kind', shelf)).toBeNull();
    expect(viewOf('clip:walk', shelf)!.id).toBe('clip:Walk_Loop');
    expect(
      findClip(
        'walk',
        shelf.clips.masculine.map((c) => c.name),
      ),
    ).toBe('Walk_Loop');
  });

  it('take their pictures before a beat is over', () => {
    const late = viewGroups(shelf)
      .flatMap((g) => g.views)
      .filter((id) =>
        viewOf(id, shelf)!
          .program('masculine')
          .beats.some((b) => b.pictures?.some((t) => t > b.seconds - 0.02)),
      );
    expect(late).toEqual([]);
  });

  it('stand on grounds there are', () => {
    const known = GROUNDS.map((g) => g.id);
    for (const g of viewGroups(shelf))
      for (const id of g.views)
        expect(known).toContain(viewOf(id, shelf)!.program('masculine').ground);
  });
});

describe('the address', () => {
  it('comes back as it went', () => {
    const a = {
      ...START,
      view: 'change:sit>sitUp',
      people: 'dvarg,troll',
      frame: 'both' as const,
      shape: 'none,bear.black',
      builds: [-1, 0.5],
      outfit: 'random.2',
      weapon: 'bow',
      drawn: true,
      ground: 'stairs',
      t: 1.25,
      pause: true,
      speed: 0.25,
      level: 1,
      bones: true,
      sockets: true,
      cam: [30, -5, 0.5] as const,
      cycle: true,
      bench: 31,
    };
    expect(readAddress(`?${writeAddress(a)}`)).toEqual(a);
    expect(readAddress(`?${writeAddress({ ...START, level: 0, drawn: false })}`)).toMatchObject({
      level: 0,
      drawn: false,
    });
    expect(writeAddress(START)).toBe('');
    expect(readAddress('')).toEqual(START);
  });

  it('takes nonsense for nothing', () => {
    const a = readAddress('?t=x&speed=-3&level=9&build=5,z&ground=moon&frame=a&bench=100000&cam=1');
    expect(a).toMatchObject({ t: 0, speed: 0.05, level: 2, builds: [1, 0], ground: null });
    expect(a.frame).toBeNull();
    expect(a.bench).toBeLessThanOrEqual(120);
    expect(a.cam).toEqual([1, 0, 1]);
  });
});

describe('the shapes in the address', () => {
  it('go along the row, with a coat or none, and leave the others as they are', () => {
    expect(shapesOf('none,bear,bear.pale')).toEqual([
      null,
      { id: 'bear', fur: undefined },
      { id: 'bear', fur: 'pale' },
    ]);
    expect(shapesOf('wolf.black')).toEqual([{ id: 'wolf', fur: 'black' }]);
    expect(shapesOf(null)).toEqual([null]);
    expect(shapesOf('dragon')).toEqual([null]);
    for (const c of shapeChoices()) expect(shapesOf(c.id)).not.toContain(null);
  });
});

describe('the crowd bench', () => {
  const flat = (v: number, p95 = v): Spread => ({ mean: v, median: v, p95, worst: p95 * 2 });
  const run = (r: Partial<Run>): Run => ({
    frame: flat(FRAME),
    frames: 1200,
    cpu: flat(5),
    gpu: flat(8),
    software: false,
    hidden: false,
    ...r,
  });

  it('counts its frames', () => {
    const s = new Series(200);
    expect(s.spread()).toBeNull();
    for (let i = 100; i > 0; i--) s.add(i);
    expect(s.spread()).toEqual({ mean: 50.5, median: 51, p95: 96, worst: 100 });
  });

  it('passes what holds 60 a second and nothing else', () => {
    expect(judge(run({})).outcome).toBe('pass');
    expect(judge(run({ frame: flat(8.3) })).outcome).toBe('pass');
    expect(judge(run({ frame: flat(FRAME, 33.4) })).outcome).toBe('fail');
    expect(judge(run({ frame: flat(24), gpu: flat(23) })).words).toContain('graphics card takes');
    expect(judge(run({ frame: flat(24), cpu: flat(21) })).words).toContain('page takes');
  });

  it('says so where it cannot tell', () => {
    expect(judge(run({ hidden: true })).outcome).toBe('unclear');
    expect(judge(run({ software: true, frame: flat(400), frames: 45 })).outcome).toBe('unclear');
    // Held to 30 by the browser, with time to spare.
    expect(judge(run({ frame: flat(33.3) })).outcome).toBe('unclear');
    expect(judge(run({ frame: flat(33.3), gpu: flat(30) })).outcome).toBe('fail');
    // Without the card's own clock that cannot be known.
    expect(judge(run({ frame: flat(33.3), gpu: null })).outcome).toBe('fail');
  });

  it('finds out an empty picture', () => {
    const [w, h] = [20, 10];
    const bare = new Uint8ClampedArray(w * h * 4).fill(120);
    const full = bare.slice();
    for (let y = 2; y < 8; y++) for (let x = 4; x < 8; x++) full[(y * w + x) * 4] = 255;
    const box = { x: 6, top: 2, bottom: 8, half: 2 };
    expect(differing(full, bare, w, h, box)).toBe(1);
    expect(differing(bare, bare, w, h, box)).toBe(0);
    expect(differing(full, bare, w, h, { ...box, x: 90 })).toBe(0);
  });
});
