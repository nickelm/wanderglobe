/**
 * The proving ground's foes as its page hosts them (WP-2.161): what `?foes=` names, the dozen
 * and its spots, the host's groups (put, replaced, reset, cleared), the wolves' part of what
 * is asked for, the hare of yarn, and the figures' cues given the rules' events. Nothing is
 * drawn here; the figures are built from the repository's own character files.
 */
import { Mesh } from 'three/webgpu';
import type { BufferGeometry, SkinnedMesh } from 'three/webgpu';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { EntitySkeleton } from '@nickelm/wanderglobe/render';
import type { CharacterAssets } from '../src/app/character/assets';
import { HELD_SLOTS } from '../src/app/character/plan';
import { BjaraView, BJARA_LOOK } from '../src/app/proving/bjaraView';
import { BlockyWolf } from '../src/app/proving/blockyWolf';
import { FightTraces } from '../src/app/proving/fightTraces';
import { FOE_FIGURE, FoeFigure } from '../src/app/proving/foeFigure';
import { fallenFade } from '../src/app/proving/foeView';
import { provingFloor, sharedSurface } from '../src/app/proving/hero';
import { dozenAsks, foesOf, ProvingFoes, spotOf, startFoes } from '../src/app/proving/provingFoes';
import { ProvingWolves } from '../src/app/proving/provingWolves';
import { asksFresh } from '../src/app/proving/session';
import { SWIRL } from '../src/app/proving/shapeSwirl';
import { Combat, shapeMark } from '../src/game/combat';
import type { CombatEvent } from '../src/game/combat';
import { foeKind, FOES } from '../src/game/foes';
import { DYE_MATERIALS } from '../src/game/items';
import type { Foe } from '../src/game/foes';
import {
  PROVING_DOZEN,
  PROVING_FOE_SPOTS,
  provingFoeCount,
  ProvingGround,
  provingObstacles,
} from '../src/game/proving';
import {
  bareSurface,
  loadForChecks,
  openForChecks,
  plainReader,
} from '../tools/characters/checksLoad';

const DT = 1 / 60;
const PLAYER = 'player';

describe('the proving ground’s foes: what the address names', () => {
  it('reads kinds by their ids, with a people, a number and a place', () => {
    expect(foesOf('rovare')).toEqual([{ kind: 'rovare' }]);
    expect(foesOf('barsark,draug:2')).toEqual([{ kind: 'barsark' }, { kind: 'draug', count: 2 }]);
    expect(foesOf('rovare.troll')).toEqual([{ kind: 'rovare', people: 'troll' }]);
    expect(foesOf('troll')).toEqual([{ kind: 'rovare', people: 'troll' }]);
    // A people by itself is its rövare, by its id or its Swedish name.
    for (const [word, people] of [
      ['dvarg', 'dvarg'],
      ['Dvärg', 'dvarg'],
      ['alv', 'alv'],
      ['Frostalv', 'alv'],
      ['Kobold', 'vatte'],
      ['rovare.kobold', 'vatte'],
    ])
      expect(foesOf(word), word).toEqual([{ kind: 'rovare', people }]);
    expect(foesOf('människa,vatte:5@-10,20')).toEqual([
      { kind: 'rovare' },
      { kind: 'rovare', people: 'vatte', count: 5, at: { x: -10, y: 20 } },
    ]);
    // The kind's usual people needs no naming.
    expect(foesOf('rovare.human:3')).toEqual([{ kind: 'rovare', count: 3 }]);
    // A bärsärk's does: without a name it is of a drawn people.
    expect(foesOf('barsark.troll,barsark.människa:2,Bärsärk.Kobold')).toEqual([
      { kind: 'barsark', people: 'troll' },
      { kind: 'barsark', people: 'human', count: 2 },
      { kind: 'barsark', people: 'vatte' },
    ]);
    expect(foesOf('bjara@-60,-40')).toEqual([{ kind: 'bjara', at: { x: -60, y: -40 } }]);
    expect(foesOf('draug:2@70.5,12,jattevarg:4')).toEqual([
      { kind: 'draug', count: 2, at: { x: 70.5, y: 12 } },
      { kind: 'jattevarg', count: 4 },
    ]);
  });

  it('reads the Swedish letters, capitals and spaces', () => {
    expect(foesOf('Bärsärk, Rövare, Bjära, Jättevarg')).toEqual([
      { kind: 'barsark' },
      { kind: 'rovare' },
      { kind: 'bjara' },
      { kind: 'jattevarg' },
    ]);
  });

  it('keeps a number within one and the largest group, the five kobolds', () => {
    expect(foesOf('rovare:0')).toEqual([{ kind: 'rovare', count: 1 }]);
    expect(foesOf('rovare:40')).toEqual([{ kind: 'rovare', count: 10 }]);
  });

  it('leaves out what names no kind, a people that is not the kind’s, and half a place', () => {
    for (const no of [
      null,
      '',
      'dragon',
      'rovare.jotun',
      'draug.troll',
      'bjara.alv',
      'rovare:x',
      '3',
      'a b',
    ])
      expect(foesOf(no), String(no)).toEqual([]);
    expect(foesOf('bjara@-60')).toEqual([]);
    expect(foesOf('bjara@-60,draug')).toEqual([{ kind: 'draug' }]);
    expect(foesOf('dragon,draug,,troll')).toEqual([
      { kind: 'draug' },
      { kind: 'rovare', people: 'troll' },
    ]);
  });

  it('reads an ulvhedin of any people, of a named one, and a number of them', () => {
    expect(foesOf('ulvhedin')).toEqual([{ kind: 'ulvhedin' }]);
    expect(foesOf('ulvhedin.troll,Ulvhedin.Människa:2,ulvhedin:2')).toEqual([
      { kind: 'ulvhedin', people: 'troll' },
      { kind: 'ulvhedin', people: 'human', count: 2 },
      { kind: 'ulvhedin', count: 2 },
    ]);
  });

  it('reads the dozen: every kind at its spot, twelve in all', () => {
    for (const word of ['dozen', '12']) expect(foesOf(word)).toEqual(dozenAsks());
    const asks = dozenAsks();
    expect(asks.map((a) => a.kind)).toEqual(PROVING_DOZEN.map((s) => s.kind));
    expect(asks.every((a) => a.at === undefined)).toBe(true);
    // The jättevarg's number is the vargar under it.
    expect(asks.find((a) => a.kind === 'jattevarg')!.count).toBe(3);
    const bodies = asks.reduce((n, a) => n + a.count! + (a.kind === 'jattevarg' ? 1 : 0), 0);
    expect(bodies).toBe(provingFoeCount());
    expect(bodies).toBe(12);
  });

  it('gives every kind of the dozen its spot, the troll its own', () => {
    const xy = ({ x, y }: { x: number; y: number }) => ({ x, y });
    expect(spotOf('rovare')).toMatchObject(xy(PROVING_FOE_SPOTS.camp));
    expect(spotOf('rovare', 'human')).toMatchObject(xy(PROVING_FOE_SPOTS.camp));
    expect(spotOf('rovare', 'troll')).toMatchObject(xy(PROVING_FOE_SPOTS.campEdge));
    expect(spotOf('barsark')).toMatchObject(xy(PROVING_FOE_SPOTS.road));
    expect(spotOf('draug')).toMatchObject(xy(PROVING_FOE_SPOTS.ruin));
    expect(spotOf('bjara')).toMatchObject(xy(PROVING_FOE_SPOTS.field));
    expect(spotOf('jattevarg')).toMatchObject(xy(PROVING_FOE_SPOTS.den));
    // The peoples the dozen leaves out have their rövare at spots of their own.
    expect(spotOf('rovare', 'dvarg')).toMatchObject(xy(PROVING_FOE_SPOTS.quarry));
    expect(spotOf('rovare', 'alv')).toMatchObject(xy(PROVING_FOE_SPOTS.grove));
    expect(spotOf('rovare', 'vatte')).toMatchObject(xy(PROVING_FOE_SPOTS.lane));
    // The bärsärkar have a road for each people; one of nobody's asking is on the first.
    expect(spotOf('barsark', 'human')).toBe(spotOf('barsark'));
    expect(spotOf('barsark', 'dvarg')).toMatchObject(xy(PROVING_FOE_SPOTS.northRoad));
    expect(spotOf('barsark', 'troll')).toMatchObject(xy(PROVING_FOE_SPOTS.eastRoad));
    expect(spotOf('barsark', 'alv')).toMatchObject(xy(PROVING_FOE_SPOTS.southRoad));
    expect(spotOf('barsark', 'vatte')).toMatchObject(xy(PROVING_FOE_SPOTS.westRoad));
    expect(spotOf('draug', 'alv')).toBeUndefined();
    // The ulvhednar have five more, none of them the dozen's.
    expect(spotOf('ulvhedin')).toMatchObject(xy(PROVING_FOE_SPOTS.birches));
    expect(spotOf('ulvhedin', 'human')).toBe(spotOf('ulvhedin'));
    expect(spotOf('ulvhedin', 'dvarg')).toMatchObject(xy(PROVING_FOE_SPOTS.moor));
    expect(spotOf('ulvhedin', 'alv')).toMatchObject(xy(PROVING_FOE_SPOTS.clearing));
    expect(spotOf('ulvhedin', 'vatte')).toMatchObject(xy(PROVING_FOE_SPOTS.hollow));
    expect(spotOf('ulvhedin', 'troll')).toMatchObject(xy(PROVING_FOE_SPOTS.ridge));
    expect(spotOf('galtbarsark')).toMatchObject(xy(PROVING_FOE_SPOTS.mire));
    expect(spotOf('galtbarsark', 'troll')).toMatchObject(xy(PROVING_FOE_SPOTS.wallow));
    expect(foesOf('galtbarsark.dvarg:2')).toEqual([
      { kind: 'galtbarsark', people: 'dvarg', count: 2 },
    ]);
  });

  it('begins a new attempt where the address names foes or the night', () => {
    const asks = (address: string) => asksFresh(new URLSearchParams(address));
    expect(asks('dev')).toBe(false);
    for (const address of ['foes=dozen', 'night=1', 'dev&foes=draug', 'night=0'])
      expect(asks(address), address).toBe(true);
  });
});

/** A page without its pictures: the fight, the foes' host with boxes for figures, the wolves. */
function page(withFigures?: CharacterAssets | (() => Promise<CharacterAssets>)) {
  const ground = new ProvingGround();
  const combat = new Combat({ seed: 1983, attempt: 1 });
  combat.add(combat.playerSpec());
  const obstacles = provingObstacles(ground, () => true);
  const surface = sharedSurface((a) => bareSurface(a));
  const traces = new FightTraces(combat);
  const foes = new ProvingFoes(ground, combat, {
    seed: 1983,
    attempt: 1,
    obstacles,
    trace: traces.actor,
    floorAt: provingFloor(ground, obstacles),
    ...(withFigures
      ? {
          assets:
            typeof withFigures === 'function' ? withFigures : () => Promise.resolve(withFigures),
          surface,
        }
      : {}),
  });
  const wolves = new ProvingWolves(
    ground,
    combat,
    { seed: 1983, attempt: 1, obstacles },
    () => new BlockyWolf(),
  );
  traces.drawn.push(foes.feetOf);
  const eye = new Vec3d();
  const p = {
    ground,
    combat,
    traces,
    foes,
    wolves,
    surface,
    events: [] as CombatEvent[],
    /** Stands the player at local (x, y), facing north. */
    stand(x: number, y: number) {
      combat.pose(PLAYER, ground.point(x, y, 0), 0);
      ground.point(x, y - 6, 2, eye);
    },
    tick(extra: readonly CombatEvent[] = []) {
      const me = combat.get(PLAYER);
      me.health = me.spec.health;
      combat.step(DT);
      p.events = [...extra, ...combat.drain()];
      traces.frame(DT, p.events);
      wolves.frame(DT, p.events);
      foes.frame(DT, p.events);
      wolves.place(eye);
      foes.place(eye);
      traces.place(eye);
    },
    run(seconds: number) {
      for (let i = 0; i < Math.round(seconds / DT); i++) p.tick();
    },
    until(what: string, done: () => boolean, most = 30) {
      for (let i = 0; i < Math.round(most / DT) && !done(); i++) p.tick();
      expect(done(), what).toBe(true);
    },
    /** A blow of the player's on a foe, as the fight would report it. */
    strike(f: Foe, amount: number) {
      combat.hurt(f.id, amount, PLAYER);
      p.tick([
        {
          type: 'hit',
          time: combat.time,
          id: PLAYER,
          target: f.id,
          ability: 'auto',
          amount,
          health: f.fighter.health,
        } as CombatEvent,
      ]);
    },
    view(f: Foe) {
      return foes.entries.get(f.id)!.view;
    },
  };
  p.stand(0, -14);
  return p;
}

describe('the proving ground’s foes: the host', () => {
  it('puts a kind at its spot, a figure and a ring’s anchor for each', () => {
    const p = page();
    expect(p.foes.summary).toBeUndefined();
    expect(p.foes.put({ kind: 'rovare', count: 2 })).toBe(true);
    expect(p.foes.rules.all).toHaveLength(2);
    expect(p.foes.entries.size).toBe(2);
    expect(p.foes.summary).toBe('2: 2 rest');
    const camp = PROVING_FOE_SPOTS.camp;
    for (const f of p.foes.rules.all) {
      const at = p.ground.local(f.controller.spot);
      expect(Math.hypot(at.x - camp.x, at.y - camp.y)).toBeLessThan(8);
      expect(p.foes.rootOf(f.id)).toBeDefined();
      expect(p.combat.fighters.has(f.id)).toBe(true);
      expect(p.view(f)).toBeInstanceOf(FoeFigure);
    }
    expect(p.foes.rootOf('foe-none')).toBeUndefined();
    // Boxes stand in where the page has no characters' files: 12 triangles each.
    expect(p.foes.triangles).toBe(24);
    expect(p.foes.assets).toBeNull();
  });

  it('leaves the wolves’ kinds and a kind without a spot to others', () => {
    const p = page();
    expect(p.foes.put({ kind: 'jattevarg' })).toBe(false);
    expect(p.foes.put({ kind: 'varg' })).toBe(false);
    expect(p.foes.put({ kind: 'draug', people: 'alv' })).toBe(false);
    expect(p.foes.rules.all).toHaveLength(0);
  });

  it('puts the rövare of each people at its spot, a people’s group in place of its own only', () => {
    const p = page();
    for (const people of foeKind('rovare').peoples!) {
      const spot = spotOf('rovare', people)!;
      expect(p.foes.put({ kind: 'rovare', people, count: spot.count }), people).toBe(true);
    }
    const by = () => p.foes.rules.groups.map((g) => [g.people!.id, g.size]);
    expect(by()).toEqual([
      ['human', 2],
      ['dvarg', 2],
      ['alv', 2],
      ['vatte', 2],
      ['firbolg', 1],
      ['troll', 1],
    ]);
    expect(p.foes.entries.size).toBe(10);
    p.foes.put({ kind: 'rovare', people: 'vatte', count: 4 });
    expect(by()).toEqual([
      ['human', 2],
      ['dvarg', 2],
      ['alv', 2],
      ['firbolg', 1],
      ['troll', 1],
      ['vatte', 4],
    ]);
  });

  it('starts foes of the level the place has by then, and leaves those that stand', () => {
    const p = page();
    p.foes.put({ kind: 'huskarl', people: 'vatte', count: 1 });
    p.foes.level = 7;
    p.foes.put({ kind: 'rovare', people: 'troll', count: 1 });
    p.foes.put({ kind: 'draug', count: 1 });
    const levels = () => p.foes.rules.all.map((f) => f.fighter.spec.level);
    expect(levels()).toEqual([30, 7, 7]);
    // The page's reset keeps each group's own.
    p.foes.reset();
    expect(levels()).toEqual([30, 7, 7]);
  });

  it('replaces only the kind that is put again; the others keep their fight', () => {
    const p = page();
    p.foes.put({ kind: 'barsark', people: 'human', count: 2 });
    p.foes.put({ kind: 'rovare', count: 2 });
    p.foes.put({ kind: 'rovare', people: 'troll', count: 1 });
    const berserk = p.foes.rules.all.filter((f) => f.kind.id === 'barsark');
    const troll = p.foes.rules.all.find((f) => f.people?.id === 'troll')!;
    p.strike(berserk[0], 5);
    const health = berserk[0].fighter.health;
    const before = p.foes.rules.all
      .filter((f) => f.kind.id === 'rovare' && f !== troll)
      .map((f) => f.id);

    p.foes.put({ kind: 'rovare', count: 3 });
    const now = p.foes.rules.all.filter((f) => !f.removed);
    const robbers = now.filter((f) => f.kind.id === 'rovare' && f.people?.id !== 'troll');
    expect(robbers).toHaveLength(3);
    for (const f of robbers) expect(before).not.toContain(f.id);
    // The bärsärkar and the troll are the same bodies, as they were.
    expect(now).toContain(berserk[0]);
    expect(now).toContain(berserk[1]);
    expect(now).toContain(troll);
    expect(berserk[0].fighter.health).toBe(health);
    expect(p.foes.entries.size).toBe(6);
    for (const f of now) expect(p.foes.entries.has(f.id)).toBe(true);
    for (const id of before) expect(p.combat.fighters.has(id)).toBe(false);
  });

  it('puts a bärsärk of a drawn people in place of whoever is at the road, a named one of its own people’s', () => {
    const p = page();
    for (const people of foeKind('barsark').peoples!) p.foes.put({ kind: 'barsark', people });
    const by = () => p.foes.rules.groups.map((g) => g.people!.id);
    expect(by()).toEqual(['human', 'dvarg', 'alv', 'vatte', 'troll']);
    p.foes.put({ kind: 'barsark', people: 'alv' });
    expect(by()).toEqual(['human', 'dvarg', 'vatte', 'troll', 'alv']);
    p.foes.put({ kind: 'barsark' });
    const now = by();
    // The människa was at the road.
    expect(now.slice(0, 4)).toEqual(['dvarg', 'vatte', 'troll', 'alv']);
    expect(now).toHaveLength(5);
    p.foes.put({ kind: 'barsark' });
    expect(by()).toHaveLength(5);
    // The reset has it back as it was drawn.
    const drawn = by();
    p.foes.reset();
    expect(by()).toEqual(drawn);
  });

  it('never puts two groups of bärsärkar on one spot, and leaves twelve of the dozen', () => {
    const p = page();
    const road = p.ground.direction(PROVING_FOE_SPOTS.road.x, PROVING_FOE_SPOTS.road.y);
    const atRoad = () =>
      p.foes.rules.groups.filter((g) => g.home.distanceTo(road) * p.ground.radius < 1);
    const people = () => atRoad()[0].people!.id;
    // Until one is drawn that is no människa.
    for (let i = 0; i < 40 && (i === 0 || people() === 'human'); i++)
      p.foes.put({ kind: 'barsark' });
    expect(people()).not.toBe('human');
    startFoes(dozenAsks(), p.foes, p.wolves);
    expect(atRoad()).toHaveLength(1);
    expect(people()).toBe('human');
    expect(p.foes.rules.all.filter((f) => !f.removed)).toHaveLength(8);
    expect(p.wolves.rules.all).toHaveLength(4);
    // Nor does the reset bring back the one that had to go.
    p.foes.reset();
    expect(p.foes.rules.all.filter((f) => !f.removed)).toHaveLength(8);
  });

  it('starts every bärsärk an address names, in whichever order', () => {
    const groups = (address: string) => {
      const p = page();
      startFoes(foesOf(address), p.foes, p.wolves);
      return p.foes.rules.groups.filter((g) => g.kind.id === 'barsark');
    };
    for (const address of ['barsark.troll,barsark', 'barsark,barsark.troll']) {
      const now = groups(address);
      expect(
        now.some((g) => g.people!.id === 'troll'),
        address,
      ).toBe(true);
      expect(now.length, address).toBe(2);
    }
    expect(groups('barsark@10,10,barsark@20,20')).toHaveLength(2);
    expect(groups('dozen,barsark')).toHaveLength(1);
  });

  it('puts a group where the ask says, and a draug’s ruin with it', () => {
    const p = page();
    p.foes.put({ kind: 'draug', count: 1, at: { x: 10, y: -40 } });
    const f = p.foes.rules.all[0];
    const at = p.ground.local(f.controller.spot);
    expect(Math.hypot(at.x - 10, at.y + 40)).toBeLessThan(PROVING_FOE_SPOTS.ruin.radius);
    expect(f.state).toBe('dormant');
    expect(f.group.ruin).toBe(PROVING_FOE_SPOTS.ruin.radius);
  });

  it('resets every group to its home, the fallen ones too, and clears them all', () => {
    const p = page();
    p.foes.put({ kind: 'rovare', count: 2 });
    p.foes.put({ kind: 'bjara' });
    const [a] = p.foes.rules.all;
    p.strike(a, 999);
    expect(a.alive).toBe(false);
    p.run(a.n.gone + 0.5);
    expect(p.foes.entries.has(a.id)).toBe(false);
    expect(p.foes.entries.size).toBe(2);

    p.foes.reset();
    const now = p.foes.rules.all.filter((f) => !f.removed);
    expect(now).toHaveLength(3);
    expect(now.every((f) => f.alive && (f.state === 'rest' || f.state === 'dormant'))).toBe(true);
    expect(p.foes.entries.size).toBe(3);
    for (const f of now) expect(p.foes.entries.has(f.id)).toBe(true);
    expect(p.foes.group.children.length).toBeGreaterThanOrEqual(3);

    p.foes.clear();
    expect(p.foes.entries.size).toBe(0);
    expect(p.foes.summary).toBeUndefined();
    expect(p.foes.group.children).toHaveLength(0);
    expect([...p.combat.fighters.keys()]).toEqual([PLAYER]);
  });

  it('gives the pick a shape for every living foe', () => {
    const p = page();
    p.foes.put({ kind: 'rovare', count: 2 });
    p.foes.put({ kind: 'bjara' });
    p.tick();
    const project = (v: Readonly<Vec3d>) => ({ x: v.x, y: v.y, depth: 1 });
    const shapes = p.foes.shapes(project as never);
    expect(shapes.map((s) => s.id).sort()).toEqual(p.foes.rules.all.map((f) => f.id).sort());
    // A fallen foe can be picked while it is there to see.
    const fallen = p.foes.rules.all[0];
    p.strike(fallen, 999);
    expect(p.foes.shapes(project as never)).toHaveLength(3);
    p.run(fallen.n.gone + 0.2);
    expect(p.foes.shapes(project as never)).toHaveLength(2);
  });

  it('puts ulvhednar beside bärsärkar, neither in place of the other', () => {
    const p = page();
    startFoes(foesOf('barsark.troll,ulvhedin.troll,ulvhedin:2'), p.foes, p.wolves);
    const by = () => p.foes.rules.groups.map((g) => `${g.kind.id} ${g.foes.length}`);
    expect(by()).toEqual(['barsark 1', 'ulvhedin 1', 'ulvhedin 2']);
    startFoes(foesOf('dozen'), p.foes, p.wolves);
    expect(by().filter((g) => g.startsWith('ulvhedin'))).toHaveLength(2);
  });

  it('says that an ulvhedin howls, where a bärsärk roars', () => {
    const p = page();
    const { x, y } = PROVING_FOE_SPOTS.birches;
    p.stand(x, y - 10);
    p.foes.put({ kind: 'ulvhedin', people: 'human', count: 1 });
    const f = p.foes.rules.all[0];
    p.until('the chase', () => f.state === 'chase', 8);
    p.strike(f, Math.ceil(f.fighter.health - 0.55 * f.fighter.spec.health));
    p.until('the howl', () => f.mood === 'rouse', 6);
    expect(p.foes.moodOf(f.id)).toBe('howls');
    expect(p.foes.entries.get(f.id)!.ring.visible).toBe(true);
    p.until('the rage', () => f.mood === 'rage', 3);
    expect(p.foes.moodOf(f.id)).toBe('raging');
    p.until('spent', () => f.mood === 'spent', 32);
    expect(p.foes.moodOf(f.id)).toBe('spent');
  });

  it('says the bärsärk’s mood beside its health, and nothing of a calm foe', () => {
    const p = page();
    const road = PROVING_FOE_SPOTS.road;
    p.stand(road.x, road.y - 10);
    p.foes.put({ kind: 'barsark', people: 'human', count: 1 });
    const f = p.foes.rules.all[0];
    expect(p.foes.moodOf(f.id)).toBeNull();
    expect(p.foes.moodOf('nobody')).toBeNull();
    p.until('the chase', () => f.state === 'chase', 8);
    p.strike(f, Math.ceil(f.fighter.health - 0.55 * f.fighter.spec.health));
    p.until('the roar', () => f.mood === 'rouse', 6);
    expect(p.foes.moodOf(f.id)).toBe('roars');
    expect(p.foes.summary).toBe('1: 1 rouse');
    // The ring of something coming is up through the roar.
    const ring = p.foes.entries.get(f.id)!.ring;
    p.run(0.5);
    expect(ring.visible).toBe(true);
    p.until('the rage', () => f.mood === 'rage', 3);
    expect(p.foes.moodOf(f.id)).toBe('raging');
    p.until('spent', () => f.mood === 'spent', 32);
    expect(p.foes.moodOf(f.id)).toBe('spent');
    p.strike(f, 999);
    expect(p.foes.moodOf(f.id)).toBeNull();
  });

  it('is the night’s switch of its rules', () => {
    const p = page();
    expect(p.foes.night).toBe(false);
    p.foes.night = true;
    expect(p.foes.rules.night).toBe(true);
  });
});

describe('the proving ground’s foes: characters’ files that do not load', () => {
  afterEach(() => vi.restoreAllMocks());

  it('asks once for a group and not again by the frame; the next group asks again', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let calls = 0;
    const p = page(() => (calls++, Promise.reject(new Error('offline'))));
    /** Frames with the rejections between them, as a browser runs them. */
    const frames = async (n: number) => {
      for (let i = 0; i < n; i++) {
        p.tick();
        await Promise.resolve();
      }
    };
    // The hare is no character: nothing is asked for.
    p.foes.put({ kind: 'bjara' });
    await frames(5);
    expect(calls).toBe(0);
    p.foes.put({ kind: 'rovare', count: 2 });
    await frames(60);
    expect(calls).toBe(1);
    expect(warn).toHaveBeenCalledTimes(1);
    p.foes.put({ kind: 'draug', count: 1 });
    await frames(60);
    expect(calls).toBe(2);
    expect(warn).toHaveBeenCalledTimes(2);
    // The boxes stand in.
    for (const f of p.foes.rules.all)
      if (f.people) expect((p.view(f) as FoeFigure).standIn.visible).toBe(true);
  });
});

describe('the proving ground’s foes: the wolves’ part', () => {
  it('starts a jättevarg as a pack of the wolves’, three under it unless a number says otherwise', () => {
    const p = page();
    startFoes(foesOf('jattevarg'), p.foes, p.wolves);
    expect(p.wolves.rules.all).toHaveLength(4);
    expect(p.wolves.rules.all.filter((w) => w.leader)).toHaveLength(1);
    expect(p.foes.rules.all).toHaveLength(0);
    // Asked again, the pack is replaced, not doubled.
    startFoes(foesOf('jattevarg:2'), p.foes, p.wolves);
    expect(p.wolves.rules.all).toHaveLength(3);
    expect(p.wolves.rules.all.filter((w) => w.leader)).toHaveLength(1);
  });

  it('starts the dozen: eight of the foes’, four of the wolves’', () => {
    const p = page();
    startFoes(dozenAsks(), p.foes, p.wolves);
    expect(p.foes.rules.all).toHaveLength(8);
    expect(p.wolves.rules.all).toHaveLength(4);
    expect(p.foes.summary).toBe('8: 6 rest, 2 dormant');
    // And again: still twelve.
    startFoes(dozenAsks(), p.foes, p.wolves);
    expect(p.foes.rules.all.filter((f) => !f.removed)).toHaveLength(8);
    expect(p.foes.entries.size).toBe(8);
    expect(p.wolves.rules.all).toHaveLength(4);
  });

  it('puts a pack where the ask says', () => {
    const calls: unknown[] = [];
    const wolves = {
      spawn: (n: number, o?: object) => calls.push(['den', n, o]),
      spawnAt: (x: number, y: number, n: number, o?: object) => calls.push([x, y, n, o]),
    };
    startFoes(foesOf('jattevarg@5,6,varg:9'), page().foes, wolves);
    expect(calls).toEqual([
      [5, 6, 3, { leader: true }],
      ['den', 4, { leader: false }],
    ]);
  });
});

describe('the proving ground’s foes: the hare of yarn', () => {
  const triangles = (view: BjaraView) => {
    let n = 0;
    view.root.traverse((o) => {
      // The strands it falls into are made at once and shown at its death.
      if (!(o instanceof Mesh) || !o.visible) return;
      const g = o.geometry as BufferGeometry;
      n += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    });
    return n;
  };

  it('is under 800 triangles, and counts them itself', () => {
    const p = page();
    p.foes.put({ kind: 'bjara' });
    const view = p.view(p.foes.rules.all[0]) as BjaraView;
    expect(view).toBeInstanceOf(BjaraView);
    expect(view.triangles).toBe(triangles(view));
    expect(view.triangles).toBeLessThan(800);
    expect(view.triangles).toBeGreaterThan(300);
    console.log(`bjära: ${view.triangles} triangles`);
  });

  it('unravels at its death and is gone in under the rules’ time; no body stays', () => {
    const p = page();
    const field = PROVING_FOE_SPOTS.field;
    p.stand(field.x + 40, field.y);
    p.foes.put({ kind: 'bjara' });
    const f = p.foes.rules.all[0];
    const view = p.view(f) as BjaraView;
    p.run(0.5);
    expect(view.done).toBe(false);
    p.strike(f, 999);
    p.run(BJARA_LOOK.gone - 0.1);
    expect(view.done).toBe(false);
    expect(p.foes.entries.has(f.id)).toBe(true);
    p.run(0.2);
    // Its picture is gone before the rules let go of it.
    expect(BJARA_LOOK.gone).toBeLessThan(f.n.gone);
    expect(p.foes.entries.has(f.id)).toBe(false);
    expect(p.foes.group.children).toHaveLength(0);
  });
});

describe('the proving ground’s foes: the figures’ cues', () => {
  it('fades a fallen figure over the last part of its time', () => {
    expect(fallenFade(0, 3)).toBe(0);
    expect(fallenFade(1.6, 3)).toBe(0);
    expect(fallenFade(2.25, 3)).toBeCloseTo(0.5, 5);
    expect(fallenFade(2.85, 3)).toBeCloseTo(1, 9);
    expect(fallenFade(9, 3)).toBe(1);
  });

  it('a stand-in: it roars as its rage is told, and the fall fades it', () => {
    const p = page();
    const road = PROVING_FOE_SPOTS.road;
    p.stand(road.x, road.y - 10);
    p.foes.put({ kind: 'barsark', people: 'human', count: 1 });
    const f = p.foes.rules.all[0];
    const view = p.view(f) as FoeFigure;
    expect(view.figure).toBeNull();
    expect(view.standIn.visible).toBe(true);

    view.tell({ type: 'telegraph', id: f.id, what: 'rouse', duration: 1.6 } as never);
    const cues = () => view.actor.events.splice(0);
    expect(cues()).toEqual([{ type: 'frenzy', phase: 'roar' }]);
    // Once: the rage after it brings none along.
    view.tell({ type: 'mood', id: f.id, mood: 'rage', from: 'rouse' } as never);
    expect(cues()).toEqual([]);
    view.tell({ type: 'mood', id: f.id, mood: 'spent', from: 'rage' } as never);
    expect(cues()).toEqual([]);
    // Roused, it bears its weapon; fallen, the box topples, fades and is gone with the rules.
    p.until('the chase', () => f.state === 'chase', 8);
    expect(view.actor.stance).toBe('combat');
    expect(view.actor.drawn).toBe(true);
    p.strike(f, 999);
    p.run(FOE_FIGURE.topple + 0.1);
    const box = view.standIn.children[0] as Mesh;
    expect(box.rotation.z).toBeCloseTo(Math.PI / 2, 3);
    expect(view.done).toBe(false);
    p.run(f.n.gone);
    expect(view.done).toBe(true);
    expect(p.foes.entries.has(f.id)).toBe(false);
  });

  describe('with the characters’ files', () => {
    let assets: CharacterAssets;
    beforeAll(async () => {
      ({ assets } = await loadForChecks());
    }, 60_000);

    /** Waits for the figures of a page's foes. */
    const dressed = async (p: ReturnType<typeof page>) => {
      for (let i = 0; i < 4000; i++) {
        const waits = [...p.foes.entries.values()].some(
          (e) => e.view instanceof FoeFigure && !e.view.figure && !e.view.problem,
        );
        if (!waits) return;
        await new Promise((r) => setTimeout(r, 5));
      }
      throw new Error('the foes were not dressed');
    };

    it('dresses each kind on the one shared surface, in its kind’s outfit', async () => {
      const p = page(assets);
      expect(p.surface.made).toBeNull();
      startFoes(foesOf('rovare:2,troll,dvarg:1,alv:1,vatte:1,barsark:1,draug:1'), p.foes, p.wolves);
      await dressed(p);
      expect(p.surface.made).not.toBeNull();
      expect(p.foes.assets).toBe(assets);
      for (const f of p.foes.rules.all) {
        const view = p.view(f) as FoeFigure;
        expect(view.problem, f.id).toBeNull();
        expect(view.figure, f.id).not.toBeNull();
        expect(view.standIn.visible).toBe(false);
        expect(view.figure!.stats.triangles).toBeGreaterThan(1000);
        // Armed, the weapon away while it rests.
        expect(view.actor.weaponClass, f.id).not.toBe('unarmed');
        expect(view.actor.drawn, f.id).toBe(false);
      }
      const berserk = p.foes.rules.all.find((f) => f.kind.id === 'barsark')!;
      expect((p.view(berserk) as FoeFigure).figure!.drive.offHand).toBe('dual');
      console.log(
        `figures: ${p.foes.rules.all.map((f) => `${f.variant} ${p.view(f).triangles}`).join(', ')} triangles`,
      );
      // Clearing the foes leaves the shared surface to the page.
      p.foes.clear();
      expect(p.surface.made).not.toBeNull();
    }, 60_000);

    it('draws a troll’s ulvhedin in a gray or a black kilt, and its bärsärk in the brown one', async () => {
      const p = page(assets);
      const plan = vi.spyOn(assets.wardrobe, 'plan');
      const kilts = async (kind: 'barsark' | 'ulvhedin') => {
        plan.mockClear();
        p.foes.put({ kind, people: 'troll', count: 1 });
        await dressed(p);
        const own = plan.mock.results
          .map((r) => r.value as ReturnType<typeof assets.wardrobe.plan>)
          .flatMap(({ mesh, dyes }) =>
            dyes.filter((_, i) => mesh.pieces[i].mesh.startsWith('troll.kilt')),
          )
          .map((d) => d.channels[0].color);
        const f = p.foes.rules.all[p.foes.rules.all.length - 1];
        return { own: [...new Set(own)], fur: f.hamn!.fur };
      };
      const wolf = await kilts('ulvhedin');
      const hide = wolf.fur === 'gray' ? 'leather.grey' : 'leather.black';
      expect(wolf.own).toEqual([DYE_MATERIALS[hide].color]);
      const { partColors } = assets.manifest.textures.find((t) => t.id === 'troll')!;
      expect((await kilts('barsark')).own).toEqual([partColors!.kilt.primary]);
      plan.mockRestore();
      p.foes.clear();
    }, 60_000);

    it('lays the dormant draug down, and stands it up at its rise', async () => {
      const p = page(assets);
      const ruin = PROVING_FOE_SPOTS.ruin;
      p.stand(ruin.x, ruin.y - 30);
      p.foes.put({ kind: 'draug', count: 1 });
      await dressed(p);
      const f = p.foes.rules.all[0];
      const a = (p.view(f) as FoeFigure).figure!.animator;
      const hips = () => a.model.t[a.rig.role.pelvis * 3 + 1];
      p.run(0.5);
      expect(f.state).toBe('dormant');
      expect(a.state.base).toBe('sit');
      expect(hips()).toBeLessThan(0.3);
      // In its own way, not everyone's; the blade on its back is not drawn until it stands.
      const figure = (p.view(f) as FoeFigure).figure!;
      expect(a.clips).toBe(assets.frames[f.appearance!.body.frame].own.draug);
      const { skeleton } = figure.object.children[0] as SkinnedMesh;
      /** How large the blade is drawn: the length of its matrix's first column. */
      const blade = () => {
        const at = (a.rig.count + HELD_SLOTS.indexOf('mainHand')) * 16;
        return Math.hypot(...(skeleton as EntitySkeleton).palette.subarray(at, at + 3));
      };
      expect(blade()).toBe(0);
      // Woken by a blow, it is on its feet when the rise is over.
      p.stand(ruin.x, ruin.y - 6);
      p.strike(f, 1);
      p.until('the rise', () => f.state === 'rise', 2);
      expect(p.foes.entries.get(f.id)!.ring.visible).toBe(true);
      let bare = 0;
      p.until('afoot', () => {
        if (f.state === 'chase') return true;
        bare = Math.max(bare, blade());
        return false;
      });
      expect(bare).toBe(0);
      expect(blade()).toBeGreaterThan(0.5);
      // The rise is over as the rules' is: it stands when the chase begins.
      p.run(0.1);
      expect(a.state.base).toBe('locomotion');
      p.run(1);
      expect(a.state.base).toBe('locomotion');
      expect(hips()).toBeGreaterThan(0.6);
      expect((p.view(f) as FoeFigure).actor.drawn).toBe(true);
    }, 60_000);

    /** Who goes into a shape: the bärsärk into the bear, the ulvhedin into the wolf. */
    type Rager = 'barsark' | 'ulvhedin';
    const RAGERS = ['barsark', 'ulvhedin'] as const;
    /** One of them in the chase, dressed, and its beast; the characters' files as they are. */
    const berserk = async (people = 'human', kind: Rager = 'barsark') => {
      const p = page(assets);
      const road = spotOf(kind, people)!;
      p.stand(road.x, road.y - 10);
      p.foes.put({ kind, people, count: 1 });
      await dressed(p);
      const f = p.foes.rules.all[0];
      const view = p.view(f) as FoeFigure;
      await shaped(view);
      return { p, f, view, twin: view.twin! };
    };
    /** Waits for the beast of one of them. */
    const shaped = async (view: FoeFigure) => {
      for (let i = 0; i < 4000 && !view.twin?.ready; i++)
        await new Promise((r) => setTimeout(r, 5));
      expect(view.twin?.ready).toBe(true);
    };

    it.each(RAGERS)(
      'has the beast made as it is placed, warmed unseen, and out of the way until it roars: %s',
      async (kind) => {
        const { p, f, view, twin } = await berserk('human', kind);
        const bear = twin.figure;
        expect(bear.inShape?.id).toBe(kind === 'barsark' ? 'bear' : 'wolf');
        expect(bear.object.parent).toBe(view.figure!.object.parent);
        p.tick();
        // Drawn with nothing of it to be seen, for its first frames only.
        expect(bear.dissolve).toBe(1);
        // In the shadow pass too.
        expect(bear.castShadows).toBe(true);
        p.run(0.2);
        expect(bear.object.visible).toBe(false);
        expect(bear.castShadows).toBe(false);
        expect(twin.swirl.object.visible).toBe(false);
        expect(view.figure!.object.visible).toBe(true);
        expect(view.triangles).toBe(view.figure!.stats.triangles);
        // The same weapons as the person's, whatever else it wears.
        expect(bear.drive.offHand).toBe('dual');
        expect(bear.drive.weaponClass).toBe(view.figure!.drive.weaponClass);
        const made = bear.stats.buildMs;
        const mesh = bear.object.children[0];

        p.until('the chase', () => f.state === 'chase', 8);
        p.strike(f, Math.ceil(f.fighter.health - 0.55 * f.fighter.spec.health));
        p.until('the roar', () => f.mood === 'rouse', 6);
        const seen: string[] = [];
        const note = () => {
          const s = `${view.figure!.object.visible ? 'person' : ''}${bear.object.visible ? 'bear' : ''}`;
          if (seen.at(-1) !== s) seen.push(s);
          // One of the two is always there, and whole.
          const person = view.figure!;
          const whole = [person, bear].some((x) => x.object.visible && x.dissolve === 0);
          expect(whole).toBe(true);
          if (twin.blend > 0 && twin.blend < 1) expect(twin.swirl.object.visible).toBe(true);
          // The two weapons are there once, and whole: they stand out of the dust.
          const held = [person, bear].map((x) =>
            x.object.visible ? 1 - (x.heldDissolve ?? x.dissolve) : 0,
          );
          expect(held.sort(), `the weapons at ${twin.blend}`).toEqual([0, 1]);
        };
        for (let i = 0; i < 45 / DT && f.mood !== 'calm'; i++) {
          p.tick();
          note();
          if (f.mood === 'rage') {
            expect(view.triangles).toBe(bear.stats.triangles);
            expect(bear.flash).toBe(0);
            expect(bear.animator.state.base).toBe(view.figure!.animator.state.base);
            expect(bear.animator.state.actionClip).toBe(view.figure!.animator.state.actionClip);
          }
        }
        expect(seen).toEqual(['person', 'personbear', 'bear', 'personbear', 'person']);
        expect(twin.swirl.object.visible).toBe(false);
        // Nothing was built for either change.
        expect(bear.stats.buildMs).toBe(made);
        expect(bear.object.children[0]).toBe(mesh);
        p.foes.clear();
        expect(bear.object.parent).toBeNull();
      },
      60_000,
    );

    it.each(RAGERS.flatMap((kind) => ['vatte', 'human', 'troll'].map((p) => [kind, p] as const)))(
      'strikes at the same moments with the brandish as without it: %s, %s',
      async (kind, people) => {
        /** The fight from the roar on: the rules' blows, and those the eye sees, frame by frame. */
        const fought = async (brandishes: boolean) => {
          const { p, f, view, twin } = await berserk(people, kind);
          if (!brandishes) {
            const tell = view.tell.bind(view);
            view.tell = (e) => {
              if (e.type !== 'telegraph') tell(e);
            };
          }
          p.until('a blow', () => p.events.some((e) => e.type === 'hit' && e.id === f.id), 12);
          // Roused so late that its next swing is due as the roar ends, with the weapons still up.
          const { interval, windup } = f.fighter.spec.swing!;
          const wait = interval - windup - FOES.rage.rouse;
          for (let k = 0; k < Math.round(wait / DT); k++) p.tick();
          p.strike(f, Math.ceil(f.fighter.health - 0.55 * f.fighter.spec.health));
          p.until('the roar', () => f.mood === 'rouse', 6);
          const { person, beast } = { person: view.figure!, beast: twin.figure };
          const rules: string[] = [];
          const seen: string[] = [];
          let up = 0;
          let broken = -1;
          for (let k = 0; k < 20 / DT; k++) {
            const { action, actionTime } = beast.animator.state;
            p.tick();
            for (const e of p.events)
              if ((e.type === 'windup' || e.type === 'hit') && e.id === f.id)
                rules.push(`${k} ${e.type}${e.type === 'hit' ? ` ${e.amount}` : ''}`);
            for (const [who, x] of Object.entries({ person, beast }))
              for (const e of x.events) if (e.type === 'impact') seen.push(`${k} ${who} ${e.hand}`);
            // Of the arms up, and of a blow that took over from them.
            const now = beast.animator.state;
            const { t } = beast.animator.model;
            if (now.action === 'frenzy')
              up = Math.max(up, t[beast.animator.rig.role.handR * 3 + 1] / beast.bounds.height);
            if (action === 'frenzy' && now.action === 'attack') broken = actionTime;
          }
          return { rules, seen, up, broken };
        };
        const [plain, brandished] = [await fought(false), await fought(true)];
        expect(plain.rules.length).toBeGreaterThan(8);
        expect(brandished.rules).toEqual(plain.rules);
        expect(brandished.seen).toEqual(plain.seen);
        expect(plain.up).toBe(0);
        expect(brandished.up).toBeGreaterThan(0.95);
        console.log(
          `${kind}, ${people}: hands at ${brandished.up.toFixed(2)}, a blow at ${brandished.broken.toFixed(2)} s`,
        );
        // Two of them have the player in reach as the roar ends: that blow finds the weapons up.
        if (people !== 'troll') expect(brandished.broken).toBeGreaterThan(1.5);
      },
      60_000,
    );

    it.each(RAGERS)(
      'widens its ring with the beast, and falls as the person it was: %s',
      async (kind) => {
        const { p, f, view, twin } = await berserk('human', kind);
        const anchor = p.foes.rootOf(f.id)!;
        p.until('the chase', () => f.state === 'chase', 8);
        const narrow = anchor.scale.x;
        p.strike(f, Math.ceil(f.fighter.health - 0.55 * f.fighter.spec.health));
        p.until('the rage', () => f.mood === 'rage', 6);
        p.run(0.5);
        expect(anchor.scale.x / narrow).toBeCloseTo(f.capsule.radius / f.person.radius, 1);
        expect(view.figure!.object.visible).toBe(false);
        // Struck, it pales, and its coat is still seen.
        p.strike(f, 1);
        p.tick();
        expect(twin.figure.flash).toBeGreaterThan(0.1);
        expect(twin.figure.flash).toBeLessThan(0.35);
        p.strike(f, 999);
        p.run(1);
        expect(f.state).toBe('dead');
        expect(twin.blend).toBe(0);
        expect(view.figure!.object.visible).toBe(true);
        expect(view.figure!.animator.state.base).toBe('dead');
        p.run(f.n.gone);
        expect(p.foes.entries.has(f.id)).toBe(false);
      },
      60_000,
    );

    it('has a bear that roars, whichever frame the person has, with files that come as asked', async () => {
      for (const frame of ['feminine', 'masculine'] as const) {
        const own = await openForChecks();
        const p = page(own.assets);
        // Another one in its place until it has that frame, before its files are asked for.
        const one = () => p.foes.rules.all.find((x) => !x.removed)!;
        for (let i = 0; i < 40 && one()?.appearance!.body.frame !== frame; i++)
          p.foes.put({ kind: 'barsark', count: 1 });
        const f = one();
        expect(f.appearance!.body.frame).toBe(frame);
        await dressed(p);
        const view = p.view(f) as FoeFigure;
        await shaped(view);
        for (const { animator } of [view.figure!, view.twin!.figure])
          expect(animator.clips.get('frenzy.roar')?.name, frame).toBe('Rage_Roar');
        // The person's clips stay on the person's own rig.
        expect(own.files.has('clips.frenzy/feminine')).toBe(frame === 'feminine');
        p.foes.clear();
      }
    }, 60_000);

    it.each([
      ['barsark', 'the roar', 'frenzy'],
      ['barsark', 'a blow', 'attack'],
      ['ulvhedin', 'the howl', 'frenzy'],
      ['ulvhedin', 'a blow', 'attack'],
    ] as const)(
      'has the beast of a %s, made late, go on in the middle of %s',
      async (kind, _, action) => {
        // The person is built first. The beast stays away until it is let go.
        let builds = 0;
        let come = () => {};
        const late = new Promise<void>((r) => (come = r));
        const p = page({
          ...assets,
          build: async (plan) => {
            if (builds++ > 0) await late;
            return assets.build(plan);
          },
        });
        const road = spotOf(kind, 'human')!;
        p.stand(road.x, road.y - 10);
        p.foes.put({ kind, people: 'human', count: 1 });
        await dressed(p);
        const f = p.foes.rules.all[0];
        const view = p.view(f) as FoeFigure;
        const person = view.figure!.animator;
        p.until('the chase', () => f.state === 'chase', 8);
        if (action === 'frenzy')
          p.strike(f, Math.ceil(f.fighter.health - 0.55 * f.fighter.spec.health));
        p.until('it', () => person.state.action === action, 8);
        p.run(action === 'frenzy' ? 0.4 : 0.1);
        expect(view.twin!.ready).toBe(false);
        come();
        await shaped(view);
        const beast = view.twin!.figure;
        p.tick();
        expect(person.state.action).toBe(action);
        expect(beast.animator.state).toMatchObject({
          action,
          actionClip: person.state.actionClip,
          actionTime: person.state.actionTime,
        });
        if (action === 'attack') return;
        p.until('the change', () => view.twin!.blend > 0.5, 3);
        expect(beast.animator.state.action).toBe('frenzy');
        const { model, rig } = beast.animator;
        expect(model.t[rig.role.handR * 3 + 1] / beast.bounds.height).toBeGreaterThan(0.9);
      },
      60_000,
    );

    it.each(RAGERS)(
      'lets the swirl settle where the change it was stirred for never comes: %s',
      async (kind) => {
        const { p, f, view, twin } = await berserk('human', kind);
        p.until('the chase', () => f.state === 'chase', 8);
        p.strike(f, Math.ceil(f.fighter.health - 0.55 * f.fighter.spec.health));
        p.until('the swirl', () => twin.swirl.running, 6);
        p.run(0.2);
        expect(twin.blend).toBe(0);
        p.strike(f, 999);
        p.run(SWIRL.calms + 0.05);
        expect(twin.swirl.running).toBe(false);
        expect(twin.swirl.object.visible).toBe(false);
        expect(twin.blend).toBe(0);
        expect(view.figure!.object.visible).toBe(true);
      },
      60_000,
    );

    it.each(RAGERS)(
      'gathers the dust again where it falls soon after the change, and none of it vanishes: %s',
      async (kind) => {
        const { p, f, twin } = await berserk('human', kind);
        p.until('the chase', () => f.state === 'chase', 8);
        p.strike(f, Math.ceil(f.fighter.health - 0.55 * f.fighter.spec.health));
        p.until('the beast', () => twin.blend === 1, 8);
        p.run(0.25);
        const { swirl } = twin;
        expect(swirl.time).toBeGreaterThan(SWIRL.thin);
        p.strike(f, 999);
        for (let i = 0, last = swirl.time; i < 2 / DT && swirl.running; i++) {
          p.tick();
          expect(Math.abs(swirl.time - last)).toBeLessThan(1.01 * SWIRL.back * DT);
          last = swirl.time;
          if (twin.blend > 0 && twin.blend < 1) expect(swirl.time).toBeLessThan(SWIRL.thin + 0.02);
        }
        expect(twin.blend).toBe(0);
        expect(swirl.running).toBe(false);
      },
      60_000,
    );

    it.each(RAGERS.flatMap((kind) => ['vatte', 'troll'].map((people) => [kind, people] as const)))(
      'is reset in the middle of its shape to the person at its home, who can rage again: %s, %s',
      async (kind, people) => {
        const { p, f, twin } = await berserk(people, kind);
        const group = twin.figure.object.parent!;
        const things = group.children.length;
        const rage = (x: Foe) => {
          p.until('the chase', () => x.state === 'chase', 8);
          p.strike(x, Math.ceil(x.fighter.health - 0.55 * x.fighter.spec.health));
          p.until('the rage', () => x.mood === 'rage', 8);
          p.run(1);
        };
        rage(f);
        expect(f.shape).toEqual(f.hamn);
        expect(twin.beast && !twin.person).toBe(true);
        p.foes.reset();
        // Nothing of the beast stays, nor of its swirl.
        expect(twin.figure.object.parent).toBeNull();
        expect(twin.swirl.object.parent).toBeNull();
        const [again, ...more] = p.foes.rules.all.filter((x) => !x.removed);
        expect(more).toEqual([]);
        expect(again).not.toBe(f);
        expect([again.kind.id, again.people!.id, again.mood]).toEqual([kind, people, 'calm']);
        expect(again.shape).toBeNull();
        expect(again.fighter.health).toBe(again.fighter.spec.health);
        // Its gift is off: it strikes as a calm one.
        expect([again.fighter.haste, again.fighter.swift]).toEqual([0, 0]);
        expect(again.capsule.radius).toBe(again.person.radius);
        await dressed(p);
        const view = p.view(again) as FoeFigure;
        await shaped(view);
        expect(group.children.length).toBe(things);
        p.tick();
        expect(view.figure!.object.visible).toBe(true);
        rage(again);
        expect(view.twin!.figure.object.visible).toBe(true);
        expect(view.figure!.object.visible).toBe(false);
      },
      60_000,
    );

    it.each([
      ['vatte', 0.95, 1.2],
      ['human', 1.6, 1.95],
      ['troll', 2.5, 3.2],
    ])(
      'lands critical hits alone as a bear, each with claws of its size from every hand that struck: %s',
      async (people, least, most) => {
        const { p, f, view, twin } = await berserk(people);
        const strands = p.traces.traces.strands;
        p.until('the chase', () => f.state === 'chase', 8);
        let calm = 0;
        for (let i = 0; i < 8 / DT && calm < 2; i++) {
          p.tick();
          for (const e of p.events)
            if (e.type === 'hit' && e.id === f.id) {
              calm++;
              expect(e.critical).toBeUndefined();
            }
          // A plain blow leaves nothing in the air (D-1030).
          expect(p.traces.traces.triangles).toBe(0);
        }
        expect(calm).toBeGreaterThan(0);
        p.strike(f, Math.ceil(f.fighter.health - 0.55 * f.fighter.spec.health));
        p.until('the rage', () => f.mood === 'rage', 8);
        expect(twin.figure.bounds.height / 1.8).toBeCloseTo(view.figure!.bounds.height / 1.8, 1);
        const landed = { one: 0, both: 0 };
        for (let i = 0; i < 30 / DT && f.mood === 'rage'; i++) {
          p.tick();
          const hit = p.events.find((e) => e.type === 'hit' && e.id === f.id);
          if (hit?.type !== 'hit') continue;
          expect(hit.critical).toBe(true);
          const both = twin.figure.animator.blow?.markers.strikes === 'both';
          // Until the other hand is down as well.
          p.run(0.15);
          const clawed = strands.filter((s) => s.live && s.claws);
          expect(clawed).toHaveLength(both ? 2 : 1);
          for (const s of clawed) {
            expect(s.edge).toBeNull();
            expect(s.size * 1.8).toBeGreaterThan(least - 0.1);
            expect(s.size * 1.8).toBeLessThan(most + 0.1);
          }
          expect(p.traces.traces.triangles).toBeGreaterThan(40 * clawed.length);
          landed[both ? 'both' : 'one']++;
        }
        expect(landed.one).toBeGreaterThan(1);
        expect(landed.both).toBeGreaterThan(0);
        p.foes.clear();
        p.run(1);
        expect(p.traces.traces.triangles).toBe(0);
      },
      60_000,
    );

    it('rages as the person, faintly lit, while there is no bear to be had', async () => {
      const { p, f, view, twin } = await berserk();
      twin.ready = false;
      p.until('the chase', () => f.state === 'chase', 8);
      p.strike(f, Math.ceil(f.fighter.health - 0.55 * f.fighter.spec.health));
      p.until('the rage', () => f.mood === 'rage', 6);
      let glow = 0;
      let landed = 0;
      for (let i = 0; i < 12 / DT; i++) {
        p.tick();
        // Its hits are critical ones all the same, and have their claws.
        if (p.events.some((e) => e.type === 'hit' && e.id === f.id && e.critical)) {
          landed++;
          p.tick();
          expect(p.traces.traces.strands.some((s) => s.live && s.claws)).toBe(true);
        }
        glow = Math.max(glow, view.figure!.flash);
        expect(view.figure!.object.visible).toBe(true);
      }
      expect(landed).toBeGreaterThan(1);
      expect(glow).toBeGreaterThan(0.08);
      expect(glow).toBeLessThanOrEqual(FOE_FIGURE.glow.to);
    }, 60_000);

    it('has an ulvhedin rage as the wolf, its blows critical, with the wolf’s mark', async () => {
      const p = page(assets);
      const { x, y } = spotOf('ulvhedin', 'alv')!;
      p.stand(x, y - 10);
      p.foes.put({ kind: 'ulvhedin', people: 'alv', count: 1 });
      await dressed(p);
      const f = p.foes.rules.all[0];
      const view = p.view(f) as FoeFigure;
      const person = view.figure!;
      await shaped(view);
      const beast = view.twin!.figure;
      expect(person.drive.offHand).toBe('dual');
      p.until('the chase', () => f.state === 'chase', 8);
      let calm = 0;
      const marks = () => p.traces.traces.strands.filter((s) => s.live && s.claws);
      const own = () => p.events.filter((e) => e.type === 'hit' && e.id === f.id);
      p.until('two plain blows', () => {
        expect(marks()).toEqual([]);
        return (calm += own().length) >= 2;
      });
      p.strike(f, Math.ceil(f.fighter.health - 0.55 * f.fighter.spec.health));
      p.until('the howl', () => f.mood === 'rouse', 6);
      p.until('the rage', () => f.mood === 'rage', 3);
      expect(beast.animator.clips.get('frenzy.roar')?.name).toBe('Rage_Roar');
      let landed = 0;
      for (let i = 0; i < 15 / DT; i++) {
        p.tick();
        if (own().length === 0) continue;
        landed++;
        expect(own().every((e) => e.type === 'hit' && e.critical === true)).toBe(true);
        expect(marks().length).toBeGreaterThan(0);
        expect(marks().every((s) => s.strokes === shapeMark('wolf')!.strokes)).toBe(true);
      }
      // One every 1.9 s with a sword and a dagger.
      expect(landed).toBeGreaterThanOrEqual(7);
      expect(person.object.visible).toBe(false);
      expect(beast.inShape).toEqual(f.hamn);
      expect(beast.object.visible).toBe(true);
      p.until('spent', () => f.mood === 'spent', 32);
      p.run(1.5);
      expect(person.object.visible).toBe(true);
      expect(beast.object.visible).toBe(false);
      p.until('a blow', () => own().length > 0, 12);
      expect(marks()).toEqual([]);
    }, 60_000);

    it('has a galtbärsärk charge as the boar: brow down, dust along its way, and tusks where it hits', async () => {
      const p = page(assets);
      const { x, y } = spotOf('galtbarsark', 'human')!;
      // From the west: in the south is the pool, and nobody charges into water.
      p.stand(x - 14, y);
      p.foes.put({ kind: 'galtbarsark', people: 'human', count: 1 });
      await dressed(p);
      const f = p.foes.rules.all[0];
      const view = p.view(f) as FoeFigure;
      await shaped(view);
      const beast = view.twin!.figure;
      const dust = view.dust!;
      expect(dust.running).toBe(false);
      const told = (type: string) =>
        p.events.some((e) => e.type === type && 'id' in e && e.id === f.id);
      const { traces } = p.traces;
      p.until('the roar', () => f.mood === 'rouse', 9);
      expect(p.foes.moodOf(f.id)).toBe('roars');
      // How upright it is: the head's height over the hips, of the way between them.
      const { model, rig } = beast.animator;
      const lean = () => {
        const [head, hips] = [3 * rig.role.head, 3 * rig.role.pelvis];
        const d = [0, 1, 2].map((k) => model.t[head + k] - model.t[hips + k]);
        return d[1] / Math.hypot(...d);
      };
      p.until('the charge', () => told('charge'), 6);
      const upright = lean();
      const from = p.foes.feetOf(f.id)!.clone();
      let low = upright;
      let most = 0;
      let [streak, ticks] = [false, 0];
      while (!told('chargeEnd') && ticks++ < 200) {
        p.tick();
        // Nothing is left of the roar, whose arms are over its head.
        if (ticks > 1) expect(beast.animator.state.action).not.toBe('frenzy');
        low = Math.min(low, lean());
        most = Math.max(most, dust.count);
        streak ||= traces.charges.busy;
        expect(p.foes.moodOf(f.id)).toBe('charges');
      }
      expect(p.foes.feetOf(f.id)!.distanceTo(from)).toBeGreaterThan(8);
      expect(streak).toBe(true);
      expect(most).toBeGreaterThan(20);
      // From upright to its brow no higher over its hips than half the way to it.
      expect(low).toBeLessThan(0.5);
      expect(upright).toBeGreaterThan(0.8);
      // It stands up again for its first blow, which has the boar's mark, and the dust is gone.
      p.until('a hit', () => told('hit'), 6);
      p.tick();
      expect(traces.tusks.count).toBe(1);
      expect(lean()).toBeGreaterThan(0.6);
      p.run(1.2);
      expect(dust.running).toBe(false);
      expect(traces.charges.busy).toBe(false);
      expect(p.foes.moodOf(f.id)).toBe('raging');
      p.until('spent', () => f.mood === 'spent', 34);
      expect(p.foes.moodOf(f.id)).toBe('spent');
    }, 60_000);

    it('fetches a beast’s files only where one that goes into it is placed', async () => {
      for (const [kind, other] of [
        ['barsark', 'wolf'],
        ['ulvhedin', 'bear'],
        ['rovare', 'wolf'],
        ['rovare', 'bear'],
        ['barsark', 'boar'],
        ['ulvhedin', 'boar'],
        ['rovare', 'boar'],
        ['galtbarsark', 'bear'],
        ['galtbarsark', 'wolf'],
      ] as const) {
        const read: string[] = [];
        const own = await openForChecks({
          ...plainReader,
          read: (path) => {
            read.push(path);
            return plainReader.read(path);
          },
        });
        const p = page(own.assets);
        p.foes.put({ kind, people: 'human', count: 1 });
        await dressed(p);
        const view = p.view(p.foes.rules.all[0]) as FoeFigure;
        if (view.twin) await shaped(view);
        const of = (beast: string) => read.filter((f) => f.includes(`/${beast}.`));
        expect(of(other), kind).toEqual([]);
        if (kind === 'barsark') expect(of('bear').length).toBeGreaterThan(0);
        if (kind === 'ulvhedin') expect(of('wolf').length).toBeGreaterThan(0);
        if (kind === 'galtbarsark') expect(of('boar').length).toBeGreaterThan(0);
        p.foes.clear();
      }
    }, 60_000);

    it('acts the roar and the rage, and dissolves the draug faster than the others fade', async () => {
      const p = page(assets);
      const road = PROVING_FOE_SPOTS.road;
      p.stand(road.x, road.y - 10);
      p.foes.put({ kind: 'barsark', people: 'human', count: 1 });
      await dressed(p);
      const f = p.foes.rules.all[0];
      const view = p.view(f) as FoeFigure;
      await shaped(view);
      const a = view.figure!.animator;
      p.until('the chase', () => f.state === 'chase', 8);
      p.strike(f, Math.ceil(f.fighter.health - 0.55 * f.fighter.spec.health));
      p.until('the roar', () => f.mood === 'rouse', 6);
      const seen = new Set<string>();
      const struck = new Set<string>();
      const twin = view.twin!;
      let roared = 0;
      for (let i = 0; i < 9 / DT && f.mood !== 'spent'; i++) {
        p.tick();
        seen.add(`${f.mood}:${a.state.action}`);
        if (f.mood === 'rouse' && a.state.actionClip === 'Rage_Roar') roared += DT;
        for (const e of twin.figure.events) if (e.type === 'impact') struck.add(e.hand);
      }
      // It roars by its own clip for as long as it is told, then strikes with both its hands, as
      // the bear.
      expect(roared).toBeGreaterThan(FOES.rage.rouse - 0.1);
      expect([...struck].sort()).toEqual(['left', 'right']);
      console.log(`bärsärk, mood:action seen: ${[...seen].sort().join(' ')}`);
      // Fallen: the death is played, the figure fades late and is gone with the rules.
      p.strike(f, 999);
      p.run(1);
      expect(a.state.base).toBe('dead');
      expect(view.figure!.dissolve).toBe(0);
      p.run(f.n.gone - 1 + 0.2);
      expect(p.foes.entries.has(f.id)).toBe(false);

      const ruin = PROVING_FOE_SPOTS.ruin;
      p.stand(ruin.x, ruin.y - 6);
      p.foes.put({ kind: 'draug', count: 1 });
      await dressed(p);
      const d = p.foes.rules.all.find((x) => x.kind.id === 'draug')!;
      const dv = p.view(d) as FoeFigure;
      p.until('afoot', () => d.state === 'chase', 6);
      p.strike(d, 999);
      p.run(FOES.draug.dissolve / 2);
      expect(dv.figure!.dissolve).toBeGreaterThan(0.4);
      expect(dv.figure!.dissolve).toBeLessThan(0.6);
      p.run(FOES.draug.dissolve / 2 + 0.1);
      expect(dv.done).toBe(true);
      expect(p.foes.entries.has(d.id)).toBe(false);
    }, 60_000);
  });
});
