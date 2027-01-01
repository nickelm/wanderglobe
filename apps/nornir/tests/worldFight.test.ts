/** The fight in the walk (WP-3.22b): its groups on the world's ground, its light, and the walk's play over it. */
import { BoxGeometry, Color, Group, Mesh, MeshLambertNodeMaterial } from 'three/webgpu';
import { latLonToDirection, Vec3d } from '@nickelm/wanderglobe/core';
import { offsetPoint } from '@nickelm/wanderglobe/edits';
import { PlanetLighting } from '@nickelm/wanderglobe/render';
import { describe, expect, it } from 'vitest';
import { ChallengePlay } from '../src/app/challenge/play';
import { BlockyWolf } from '../src/app/proving/blockyWolf';
import { PLAYER } from '../src/app/proving/fight';
import { FoeHost } from '../src/app/proving/foeHost';
import { WolfHost } from '../src/app/proving/wolfHost';
import { WorldGroups } from '../src/app/world/worldGroups';
import type { WorldGroup } from '../src/app/world/worldGroups';
import { worldLit } from '../src/app/world/worldLit';
import { Combat } from '../src/game/combat';
import type { CampGround, Haunt } from '../src/game/director';

const R = 500_000;
const LAND = 100;
const HERE = latLonToDirection(0.4, -0.8);
const DT = 1 / 20;
/** So far ahead of where the player stands, looking north, and so far to the right (m). */
const at = (ahead: number, right = 0) => offsetPoint(HERE, 0, ahead, right, R);

/** A wide plain on a globe, with the walk's two hosts on it; `known` says where its tiles are in. */
function plain(known = { in: true }) {
  const combat = new Combat({ seed: 7, attempt: 1, styles: 'lines' });
  combat.add(combat.playerSpec());
  combat.pose(PLAYER, HERE.clone().scale(R + LAND), 0);
  const ground = {
    radius: R,
    height: () => LAND,
    layers: () => ({ floor: LAND, ceiling: Infinity }),
    above: () => null,
    waterLevel: () => null,
  };
  const wolves = new WolfHost(ground, combat, { seed: 7, attempt: 1 }, () => new BlockyWolf());
  const foes = new FoeHost(ground, combat, { seed: 7, attempt: 1, floorAt: () => LAND });
  let firsts = 0;
  const query = {
    request: () => undefined,
    surface: (d: Vec3d) => ({ level: 99, water: p.wet(d) || null, road: null }),
    slope: () => ({ slope: 0 }),
    walkable: () => ({ ok: true }),
  } as unknown as CampGround;
  const groups = new WorldGroups(wolves, foes, {
    query: () => (known.in ? query : null),
    ready: () => known.in,
    firstWolf: () => firsts++,
  });
  const p = {
    wet: (_: Vec3d): boolean => false,
    combat,
    wolves,
    foes,
    groups,
    get firsts() {
      return firsts;
    },
    run(seconds: number, each = () => {}) {
      for (let t = 0; t < seconds; t += DT) {
        each();
        combat.step(DT);
        const events = combat.drain();
        for (const h of [wolves, foes]) {
          h.frame(DT, events);
          h.place(HERE.clone().scale(R + LAND + 2));
        }
      }
    },
  };
  return p;
}

const haunt = (id: string, kind: Haunt['kind'], d: Vec3d, count = 2, level = 30) => ({
  id,
  kind,
  count,
  level,
  dir: [d.x, d.y, d.z] as const as Haunt['dir'],
});
const made = (g: WorldGroup | string): WorldGroup => {
  if (typeof g === 'string') throw new Error(g);
  return g;
};

describe('the groups of the walk', () => {
  it('wait for the ground, and then live side by side where they were asked for', () => {
    const known = { in: false };
    const p = plain(known);
    const den = haunt('den', 'varg', at(200), 3);
    expect(p.groups.spawn(den)).toBe('wait');
    known.in = true;
    const pack = made(p.groups.spawn(den));
    const camp = made(p.groups.spawn(haunt('camp', 'rovare', at(-200))));
    const led = made(p.groups.spawn(haunt('hill', 'jattevarg', at(0, 300), 2)));
    expect([pack, camp, led].map((g) => p.groups.living(g))).toEqual([3, 2, 3]);
    expect(p.firsts).toBe(1);
    expect(p.wolves.entries.size).toBe(6);
    expect(p.foes.entries.size).toBe(2);
    p.groups.dismiss(pack);
    expect(p.wolves.entries.size).toBe(3);
    expect([p.groups.living(camp), p.groups.living(led)]).toEqual([2, 3]);
  });

  it('are the same people at every visit', () => {
    const names = () => {
      const p = plain();
      // Somebody else was met before.
      p.groups.spawn(haunt('other', 'rovare', at(-300)));
      const g = made(p.groups.spawn(haunt('camp', 'rovare', at(200))));
      return 'foes' in g ? g.foes.foes.map((f) => f.fighter.name) : [];
    };
    const q = plain();
    const g = made(q.groups.spawn(haunt('camp', 'rovare', at(200))));
    expect('foes' in g && g.foes.foes.map((f) => f.fighter.name)).toEqual(names());
  });

  it('fight whoever comes near, and say so', () => {
    const p = plain();
    const g = made(p.groups.spawn(haunt('den', 'varg', at(15))));
    expect(p.groups.fighting(g)).toBe(false);
    p.run(8, () => p.combat.mend(PLAYER));
    expect(p.groups.fighting(g)).toBe(true);
    for (const w of p.wolves.rules.all) p.combat.hurt(w.id, 1e6, PLAYER);
    p.run(DT);
    expect(p.groups.living(g)).toBe(0);
    expect(p.groups.fighting(g)).toBe(false);
  });

  it('may be asked for ahead of a walk, one after the other', () => {
    const p = plain();
    p.groups.ahead([{ kind: 'rovare' }, { kind: 'varg', count: 3 }], HERE, 0, 12);
    p.groups.step();
    p.groups.step();
    p.groups.step();
    const [robbers, wolves] = [p.foes.rules.all, p.wolves.rules.all];
    expect([robbers.length, wolves.length]).toEqual([2, 3]);
    expect(robbers[0].fighter.spec.level).toBe(12);
    // Another walk has its own, and no longer these.
    p.groups.ahead([{ kind: 'rovare' }], at(900), 0, 12);
    p.groups.step();
    expect([p.foes.entries.size, p.wolves.entries.size]).toEqual([2, 0]);
    const away = (f: { fighter: { feet: Vec3d } }) =>
      f.fighter.feet.distanceTo(at(0).scale(R + LAND));
    expect(away(robbers[0])).toBeGreaterThan(35);
    expect(away(wolves[0])).toBeGreaterThan(95);
  });

  it('come farther on where the nearest ground is a lake', () => {
    const p = plain();
    p.wet = (d) => d.distanceTo(at(0)) * R < 200;
    p.groups.ahead([{ kind: 'rovare' }], HERE, 0, 12);
    for (let i = 0; i < 8; i++) p.groups.step();
    const [robber] = p.foes.rules.all;
    expect(robber.fighter.feet.distanceTo(at(0).scale(R + LAND))).toBeGreaterThan(190);
  });
});

describe('the walk’s play over a fight', () => {
  it('keeps the one body, steps it, and makes it whole when the player rises', () => {
    const { combat } = plain();
    let [steps, fresh, puts] = [0, 0, 0];
    const body = {
      combat,
      killer: null,
      step: (dt: number) => (steps++, combat.step(dt)),
      fresh: () => {
        fresh++;
        if (combat.get(PLAYER).dead) combat.revive(PLAYER);
        combat.mend(PLAYER);
      },
    };
    const play = new ChallengePlay({ put: () => void puts++, save: () => undefined }, R, 1, body);
    const who = { spot: HERE, feet: LAND, eye: 1.6 };
    play.walk(HERE, 0);
    expect(play.combat).toBe(combat);
    play.step(0.1, 0, who);
    expect(steps).toBe(1);
    combat.hurt(PLAYER, 1e6);
    for (let t = 0; t < 3; t += 0.1) play.step(0.1, t, who);
    expect(play.card).toBe('fallen');
    // A card holds the fight too.
    const held = steps;
    play.step(0.1, 3, who);
    expect(steps).toBe(held);
    play.proceed();
    const me = combat.get(PLAYER);
    expect([me.dead, me.health, puts, play.card]).toEqual([false, me.full, 1, null]);
    expect(fresh).toBe(3);
  });

  it('gives a save’s health back up to what the class has', () => {
    const { combat } = plain();
    combat.endow(PLAYER, 2500);
    const body = { combat, killer: null, step: () => undefined, fresh: () => combat.mend(PLAYER) };
    const play = new ChallengePlay({ put: () => undefined, save: () => undefined }, R, 1, body);
    play.walk(HERE, 0, { v: 1, health: 1800, vigor: 40 });
    expect([play.player.health, play.player.vigor]).toEqual([1800, 40]);
  });
});

describe('the world’s light on plain figures', () => {
  it('shares one material among them, and leaves what is no plain figure alone', () => {
    const lit = worldLit(new PlanetLighting(R));
    const root = new Group();
    const part = (color: number) => {
      const m = new MeshLambertNodeMaterial({ color: new Color(color) });
      const mesh = new Mesh(new BoxGeometry(), m);
      root.add(mesh);
      return { mesh, m };
    };
    const [a, b] = [part(0xff0000), part(0x00ff00)];
    lit(root);
    expect(a.mesh.material).not.toBe(a.m);
    expect(a.mesh.material).toBe(b.mesh.material);
    expect(a.mesh.userData.madeWith).toBe(a.m);
    const was = a.mesh.material;
    lit(root);
    expect(a.mesh.material).toBe(was);
  });
});
