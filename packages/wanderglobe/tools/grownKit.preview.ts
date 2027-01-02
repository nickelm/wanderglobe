/**
 * The settlement kit headless (P-065): the kit's parts on a sheet, and a small town of the
 * grammar's houses on a plain, under the engine's own light, to PNGs.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/grownKit.preview.ts
 *   env: SHOTS (all: sheet,row,close,ground,low,shade,night,vista,smoke), W × H (960 × 544), POST=0,
 *        KIT=0 (boxes only), PARTS=a,b@60 (the sheet's parts, turned by degrees),
 *        SHEET=x,y,up,x,y,up (its eye and what it looks at),
 *        SITE=<dir>/<n> (a recorded site of tools/grownSites.preview.ts: grows it and shoots its main
 *        street in its own kit and its neighbors' (`GUESTS`, grownSites.ts), `street`, `streetnight` in the evening, `streetmidnight`, and `far` in place of the stage town),
 *        PACK=earthen-courts (another pack: one street of all its house types on bare earth, with
 *        people of 1.8 m; SHOTS=street,streetlow,roof,rooflow,above,abovelow,court,courtlow);
 *        PACK=raised-timber (houses on posts on trodden earth in grass, with trees round them;
 *        SHOTS=street2,above,vista,stairs,under,open,guild and each with `low`),
 *        PACK=norse-longhouses (houses of the north under great roofs, and a farmstead; the same),
 *        PACK=celtic-greens (wattle, thatch and ivy; the same),
 *        BESIDE=earthen-courts (another pack's street 195 m south of the town; SHOTS=both,bothlow;
 *        TOWN=0 leaves the town out),
 *        SCARS=1 (a late fire, siege and decline), also `gate`, `breach`, `burnt`, `empty` and `inn`,
 *        the rooms of a site: `guildroom`, `guilddais`, and `guild` or `inn` + `hearth`, `stairs`
 *        or `window`,
 *        `temple`, `templedoor`, `templeroom`, `templebeds`, `templeup`, `templewindow` and
 *        `templetop`, each also with `night`; FAITH=ice/ward (what its people hold to, P-077),
 *        EYES=name:x,y,up,x,y,up;… (more views, named in SHOTS), OUT (tools/out/kit),
 *        SUN=elevation,azimuth and RUN=seconds for every shot in place of its own,
 *        SHADOWS=off or a list (`trees,buildings`; the objects' shadow map),
 *        FLAG=blue, green, red or linen (the settlement's banners; what its people fly),
 *        LIGHT=1 (each shot once more with the light a player carries, `kit-<shot>-light.png`;
 *        CARRIED=ahead,right,up m from the eye, tools/carried.ts), INN=1 (the stage town's inn from
 *        within, `innroom`),
 *        SNOW=1 (the cold: snow on whatever the sky can reach)
 *
 * Each shot prints the layer's draws and triangles, in view and in the shadow pass. On a software
 * adapter only the counts mean anything.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { it } from 'vitest';
import { bannerOf, BANNERS } from '../src/render/world/city/dyes';
import { GROWN_RANGES } from '../src/render/world/city/kitCells';
import { defaultPast, growSettlement } from '../src/world/settlements/grown';
import { believe } from '../src/world/settlements/grown/composeWhole';
import { composeHouse } from '../src/world/settlements/grown/compose';
import { patchHeight } from '../src/world/settlements/grown/groundPatch';
import { buildHouse, PACKS } from '../src/world/settlements/grown/packs';
import type { GrownPlan, Prop, TempleSign } from '../src/world/settlements/grown/types';
import { testGpu } from '../tests/gpu/device';
import { headlessRenderer } from '../tests/gpu/renderer';
import {
  BEHIND,
  KitStage,
  planOfParts,
  planPoint,
  record,
  roll,
  stageStreet,
  stageTown,
} from './grownKit.scene';
import { readKit } from './kitDisk';
import { scarred } from './grownScars';
import { loadSite, sitePack } from './grownSites';
import { carryBefore } from './carried';
import { encodePng } from './png';

const W = Number(process.env.W ?? 960);
const H = Number(process.env.H ?? 544);
const OUT = process.env.OUT ?? join(import.meta.dirname, 'out', 'kit');

interface Shot {
  sun: [number, number];
  from: [number, number, number];
  to: [number, number, number];
  fov?: number;
  /** Seconds to run before the frame, for the smoke. */
  run?: number;
}
const TOWN: Record<string, Shot> = {
  row: { sun: [42, 215], from: [-52, 1.5, 1.7], to: [0, 3, 3.4], fov: 60 },
  close: { sun: [42, 215], from: [-36, 0, 1.7], to: [-28, 9, 2.4], fov: 55 },
  ground: { sun: [42, 215], from: [-36, 0, 3], to: [-35, 0.4, 0], fov: 60 },
  low: { sun: [7, 262], from: [-52, 1.5, 1.7], to: [0, 3, 3.4], fov: 60 },
  shade: { sun: [35, 20], from: [-36, 0, 1.7], to: [-26, 9, 2.6], fov: 60 },
  night: { sun: [-12, 280], from: [-52, 1.5, 1.7], to: [0, 3, 3.4], fov: 60 },
  vista: { sun: [30, 235], from: [-260, -210, 60], to: [0, 0, 4], fov: 45 },
  smoke: { sun: [30, 235], from: [-90, -80, 26], to: [0, 0, 6], fov: 50, run: 14 },
};

const PACK = process.env.PACK ?? 'medieval-north';
const NOON: [number, number] = [42, 215];
const LOW: [number, number] = [11, 255];

/** Views of a pack's one street, and where people stand in it. */
function streetShots(plan: GrownPlan): { shots: typeof TOWN; people: number[] } {
  const manifest = readKit(PACK)?.manifest ?? null;
  const people: number[] = [];
  const shots: typeof TOWN = {};
  const both = (name: string, shot: Omit<Shot, 'sun'>) => {
    shots[name] = { sun: NOON, ...shot };
    shots[`${name}low`] = { sun: LOW, ...shot };
  };
  const spot = (h: GrownPlan['grown']['houses'][number], p: readonly number[]) => {
    const [x, y] = planPoint(h, p[0]!, p[2]!);
    return [x, y, h.floorZ + p[1]!] as [number, number, number];
  };
  /** A view's point: its height over the plain. */
  const over = ([x, y, z]: [number, number, number], up = 0) =>
    [x, y, z + up - roll(x, y)] as [number, number, number];
  // From near by: a wall, a door, a corner, a ladder, and what stands behind the street.
  for (const h of plan.grown.houses) {
    const b = composeHouse(h, PACKS[PACK]!, manifest, plan.grown.past.stone);
    const behind = h.y > BEHIND && h.y < BEHIND + 20 && h.x < 150;
    const near = (name: string, from: readonly number[], to: readonly number[], fov = 50) => {
      if (!shots[name]) both(name, { from: over(spot(h, from)), to: over(spot(h, to)), fov });
    };
    const door = b.doors.find((d) => d.main)!;
    const z = h.halfWidth;
    if (behind && b.fallen) {
      const name = h.state === 'burnt' ? 'burnt' : 'ruin';
      near(name, [-h.halfLength * 0.9, 2.3, z + 4.2], [h.halfLength * 0.15, 0.5, z - 3], 62);
    } else if (behind && b.court) {
      near('open', [door.at[0] - 2.4, 1.6, z + 5], [door.at[0] + 0.5, 0.9, 0], 62);
    } else if (behind) near('row', [-h.halfLength - 2, 1.9, z + 9], [h.halfLength + 3, 2.2, z], 60);
    if (behind || !b.masses.length) continue;
    if (h.type === 'cottage') {
      near('door', [door.at[0] + 0.9, 1.6, z + 2.4], [door.at[0], 1.25, z]);
      near('wall', [h.halfLength - 1.5, 1.6, z + 2], [h.halfLength - 2.3, 1.3, z]);
      near('corner', [h.halfLength + 1.1, 1.7, z + 2], [h.halfLength - 0.5, 1.2, z - 0.4]);
    }
    const up = b.ladders?.[0];
    if (up) {
      const [f, t] = [up.foot, up.terrace];
      const [ox, oz] = [Math.sign(f[0] - t[0]), Math.sign(f[2] - t[2])];
      const across = Math.abs(f[0] - t[0]) > Math.abs(f[2] - t[2]);
      const eye = across
        ? [f[0] + ox * 1.8, f[1] + 1.7, f[2] + 2.4]
        : [f[0] + 2.4, f[1] + 1.7, f[2] + oz * 1.8];
      near(f[1] > 1 ? 'ladder2' : 'ladder', eye, [t[0], (f[1] + t[1]) / 2 + 0.2, t[2]], 62);
    }
  }
  let roofed = false;
  for (const h of plan.grown.houses) {
    const b = composeHouse(h, PACKS[PACK]!, manifest, plan.grown.past.stone);
    if (b.stair && h.type !== 'farmhouse') people.push(...spot(h, b.stair.terrace));
    if (b.stair && h.type === 'townhouse' && !roofed && h.x > -40) {
      roofed = true;
      const [x, , z] = b.stair.terrace;
      const eye = over(spot(h, [x, b.stair.terrace[1], z + 0.3]), 1.7);
      both('roof', { from: eye, to: [eye[0] + 26, h.y > 0 ? -6 : 6, 1.6], fov: 66 });
    }
    if (h.type !== 'farmhouse' || shots.court || !b.court) continue;
    const c = b.court;
    const gate = b.doors.find((d) => d.main)!;
    const mid = [(c.x0 + c.x1) / 2, c.floor, (c.z0 + c.z1) / 2];
    people.push(...spot(h, [mid[0]! - 2.6, c.floor, mid[2]! + 0.4]));
    if (b.stair) people.push(...spot(h, b.stair.terrace));
    const top = Math.max(...b.masses.map((m) => m.top));
    both('court', {
      from: over(spot(h, [gate.at[0] - 5, 0, h.halfWidth + 6.5]), 5.6),
      to: over(spot(h, [mid[0]!, top * 0.26, mid[2]! - 1])),
      fov: 62,
    });
    both('gate', {
      from: over(spot(h, [gate.at[0] - 2.2, -0.3, h.halfWidth + 3.6]), 1.7),
      to: over(spot(h, [gate.at[0] + 0.8, 1.5, c.z0])),
      fov: 62,
    });
    both('inside', {
      from: over(spot(h, [gate.at[0], c.floor, c.z1 - 0.9]), 1.7),
      to: over(spot(h, [mid[0]! - 1, 1.5, c.z0])),
      fov: 72,
    });
  }
  for (const [x, y] of [
    [-58, 0.6],
    [-47, -1.2],
    [-31, 1],
    [-8, -1.4],
    [14, 0.5],
    [40, 1],
  ] as const)
    people.push(x, y, roll(x, y) + 0.02);
  both('stairs', { from: [-45, -1, 1.7], to: [-52, 9, 3], fov: 60 });
  both('under', { from: [-46, 3.2, 1.6], to: [-53, 13, 1.2], fov: 60 });
  both('open', { from: [20, 2, 1.7], to: [28, -9, 4], fov: 60 });
  both('guild', { from: [-24, 1, 1.7], to: [-31, -10, 4.5], fov: 60 });
  both('street2', { from: [-44, -1, 1.7], to: [-20, -0.8, 2.6], fov: 64 });
  both('street1', { from: [-14, -1, 1.7], to: [-40, 1.6, 2.6], fov: 64 });
  both('street', { from: [22, 1, 1.7], to: [0, -0.8, 2.6], fov: 64 });
  both('street3', { from: [24, -1, 1.7], to: [50, 1.4, 2.6], fov: 64 });
  both('street4', { from: [68, 1, 1.7], to: [40, -1, 2.6], fov: 64 });
  both('above', { from: [-62, -50, 34], to: [-14, 2, 0], fov: 58 });
  both('vista', { from: [-190, -170, 60], to: [0, 0, 4], fov: 40 });
  return { shots, people };
}

/** A settlement grown on a recorded site, on ground a little under the site's own. */
function grownSite(path: string) {
  const s = loadSite(Number(basename(path)), dirname(path));
  const past = defaultPast(s.input, s.patch, s.seed);
  const plan = growSettlement(s.input, s.patch, s.seed, sitePack(s.input), {
    past: process.env.SCARS ? scarred(past) : past,
  });
  const [aspect, stance] = (process.env.FAITH ?? '').split('/');
  if (stance) believe(plan, { aspect, stance } as TempleSign);
  return { plan, ground: (x: number, y: number) => patchHeight(s.patch, x, y) - 0.3 };
}

/** Views down a plan's longest main street from a third of its way, and from outside. */
function siteShots(plan: GrownPlan, ground: (x: number, y: number) => number): typeof TOWN {
  const long = (k: number) => {
    const p = plan.streets[k]!.points;
    let l = 0;
    for (let i = 2; i < p.length; i += 2) l += Math.hypot(p[i]! - p[i - 2]!, p[i + 1]! - p[i - 1]!);
    return plan.grown.streets[k]!.role === 'main' ? l : l * 0.3;
  };
  const best = plan.streets.map((_, k) => k).sort((a, b) => long(b) - long(a))[0]!;
  const p = plan.streets[best]!.points;
  const z = plan.grown.streets[best]!.z;
  const k = Math.floor(p.length / 6);
  const n = Math.min(p.length / 2 - 1, k + 4);
  const at = (i: number, up: number): [number, number, number] => [
    p[i * 2]!,
    p[i * 2 + 1]!,
    z[i]! + up - ground(p[i * 2]!, p[i * 2 + 1]!),
  ];
  const view = { from: at(k, 1.7), to: at(n, 2.5), fov: 60 };
  /** From outside a point of the wall, looking in at it. */
  const before = (q: { x: number; y: number }, far: number, up: number, high = 3) => {
    const d = Math.hypot(q.x, q.y) || 1;
    const [ux, uy] = [q.x / d, q.y / d];
    const from = [q.x + far * (ux - 0.35 * uy), q.y + far * (uy + 0.35 * ux), up];
    return { sun: [42, 215], from, to: [q.x, q.y, high], fov: 60 } as Shot;
  };
  // From the street before a house, along the row.
  const along = (h: { x: number; y: number; angle: number; halfWidth: number }, back: number) => {
    const [c, s] = [Math.cos(h.angle), Math.sin(h.angle)];
    const f = h.halfWidth + 5;
    const from = [h.x + s * f - back * c, h.y - c * f - back * s, 1.9];
    return { sun: [42, 215], from, to: [h.x + 4 * c, h.y + 4 * s, 2.4], fov: 60 } as Shot;
  };
  const hurt = plan.grown.houses.find((h) => h.state === 'burnt');
  const empty = plan.grown.houses.find((h) => h.state === 'abandoned');
  const inn = plan.grown.houses.find((h) => h.type === 'inn');
  const more: typeof TOWN = {};
  const gate = plan.wall?.gates.find((g) => g.road) ?? plan.wall?.gates[0];
  if (gate) more.gate = before(gate, 26, 1.7);
  const guardian = plan.grown.guardians?.[0];
  if (guardian) more.guardian = before(guardian, 15, 1.7);
  const breach = plan.grown.wallMarks?.[0];
  if (breach) more.breach = before(breach, 26, 2.5);
  if (hurt) more.burnt = along(hurt, 16);
  if (empty) more.empty = along(empty, 14);
  // The guild hall from the street and from within, and a smithy at its forge.
  const guild = plan.grown.houses.find((h) => h.type === 'guildhall');
  const smithy = plan.grown.houses.find((h) => h.type === 'smithy' && h.state === 'sound');
  const spot = (
    h: GrownPlan['grown']['houses'][number],
    x: number,
    z: number,
  ): [number, number] => {
    const [c, s] = [Math.cos(h.angle), Math.sin(h.angle)];
    return [h.x + c * x + s * z, h.y + s * x - c * z];
  };
  /** Before a house, where no other stands in the way. */
  const clearOf = (h: GrownPlan['grown']['houses'][number]): [number, number] => {
    for (const out of [15, 12, 10, 8])
      for (const side of [9, -9, 14, -14, 5, -5, 0]) {
        const [x, y] = spot(h, side, h.halfWidth + out);
        const [ex, ey] = spot(h, 0, h.halfWidth);
        const shut = plan.grown.houses.some((q) => {
          if (q === h) return false;
          for (let t = 0; t <= 1; t += 0.05) {
            const [dx, dy] = [x + (ex - x) * t - q.x, y + (ey - y) * t - q.y];
            const [c, s] = [Math.cos(q.angle), Math.sin(q.angle)];
            if (
              Math.abs(c * dx + s * dy) < q.halfLength + 1 &&
              Math.abs(c * dy - s * dx) < q.halfWidth + 1
            )
              return true;
          }
          return false;
        });
        if (!shut) return [x, y];
      }
    return spot(h, 0, h.halfWidth + 8);
  };
  // A place from behind whoever comes to it.
  for (const [name, kind] of [
    ['yard', 'practice yard'],
    ['board', 'notice board'],
    ['stall', 'stall'],
  ] as const) {
    const back = kind === 'practice yard' ? 6.5 : 4.5;
    const eyes = plan.grown.places
      .filter((p) => p.kind === kind && !p.inside)
      .flatMap((q) =>
        [0.5, -0.5, 0, 0.9, -0.9].map((turn) => {
          const a = q.facing + turn;
          return { q, from: [q.x - back * Math.cos(a), q.y - back * Math.sin(a)] as const };
        }),
      );
    // Not from inside a house.
    const eye = eyes.find(
      ({ from: [x, y] }) =>
        !plan.grown.houses.some((h) => {
          const [c, s] = [Math.cos(h.angle), Math.sin(h.angle)];
          const [dx, dy] = [x - h.x, y - h.y];
          return (
            Math.abs(c * dx + s * dy) < h.halfLength + 1 &&
            Math.abs(c * dy - s * dx) < h.halfWidth + 1
          );
        }),
    );
    if (!eye) continue;
    const { q, from } = eye;
    const to = [q.x + 1.6 * Math.cos(q.facing), q.y + 1.6 * Math.sin(q.facing)] as const;
    more[name] = { sun: [42, 215], from: [...from, 2.6], to: [...to, 1.1], fov: 58 };
  }
  const temple = plan.grown.houses.find((h) => h.type === 'temple');
  if (temple) {
    const build = buildHouse(temple, PACKS[plan.grown.pack]!, plan.grown.past.stone);
    const room = build.interior!.rooms[0]!.max;
    const up = temple.floorZ - ground(...spot(temple, 0, 0));
    const see = (x: number, y: number, z: number): [number, number, number] => [
      ...spot(temple, x, z),
      up + y,
    ];
    const front = temple.halfWidth;
    const views: [string, Shot['from'], Shot['to'], number][] = [
      ['temple', [...clearOf(temple), 2], see(0, 3.6, 0), 74],
      ['templedoor', see(0.3, 1.1, front + 6), see(0, 1.9, 0), 62],
      ['templeroom', see(0.5, 1.75, room[2] - 1.1), see(0, 1.3, -1), 74],
      ['templebeds', see(-1.2, 1.75, -2.9), see(room[0], 0.9, -room[2] * 0.75), 74],
      ['templeup', see(0, 1.7, room[2] * 0.6), see(0, 8, -1.5), 80],
      ['templewindow', see(-1.6, 1.75, 1.5), see(room[0], 2.1, -1), 60],
      ['templetop', see(-34, 30, front + 20), see(0, 2, 0), 55],
    ];
    for (const [name, from, to, fov] of views) {
      more[name] = { sun: [42, 215], from, to, fov };
      more[`${name}night`] = { sun: [-14, 280], from, to, fov };
    }
  }
  if (guild) {
    // The room's own spots, on whichever side the hearth lies.
    const spots = buildHouse(guild, PACKS[plan.grown.pack]!, plan.grown.past.stone).interior?.spots;
    const of = (what: string) => spots?.find((q) => q.what === what)?.at ?? [0, 0, 0];
    const up = guild.floorZ - ground(...spot(guild, 0, 0));
    const entry = of('entry');
    const seat = of('high seat');
    const racks = of('racks');
    const way = Math.sign(racks[0]! - seat[0]!);
    Object.assign(more, {
      guild: {
        sun: [42, 215],
        from: [...clearOf(guild), 2.2],
        to: [...spot(guild, 0, 0), 3.6],
        fov: 66,
      },
      guildroom: {
        sun: [42, 215],
        from: [...spot(guild, entry[0]! + way * 0.6, entry[2]! - 0.3), up + 1.8],
        to: [...spot(guild, seat[0]!, seat[2]! - 0.5), up + 1.2],
        fov: 68,
      },
      guilddais: {
        sun: [42, 215],
        from: [...spot(guild, seat[0]! + way * 1.6, seat[2]! + 1.6), up + 2.1],
        to: [...spot(guild, racks[0]!, racks[2]!), up + 1.1],
        fov: 68,
      },
    });
  }
  // Either room at its hearth, under its stair and at a window: `guildhearth`, `innstairs`, …
  for (const [name, h] of [
    ['guild', guild],
    ['inn', inn],
  ] as const) {
    const b = h && buildHouse(h, PACKS[plan.grown.pack]!, plan.grown.past.stone);
    const box = b?.interior?.rooms[0];
    const fire = b?.interior?.lights.find((l) => l.kind === 'hearth')?.at;
    const steps = b?.interior?.solids.filter((q) => q.what === 'stair');
    if (!h || !b?.interior || !box || !fire || !steps?.length) continue;
    const up = h.floorZ - ground(...spot(h, 0, 0));
    const out = Math.sign((box.min[0] + box.max[0]) / 2 - fire[0]);
    const see = (from: readonly number[], to: readonly number[], fov: number): Shot => ({
      sun: [42, 215],
      from: [...spot(h, from[0]!, from[2]!), up + from[1]!],
      to: [...spot(h, to[0]!, to[2]!), up + to[1]!],
      fov,
    });
    const last = steps[steps.length - 1]!;
    more[`${name}hearth`] = see(
      [fire[0] + out * 2.4, fire[1] + 0.9, fire[2] - 1.5],
      [fire[0], fire[1] + 0.1, fire[2]],
      60,
    );
    more[`${name}stairs`] = see([last.x + out * 3, 1.7, last.z + 2.2], [last.x, 1.3, last.z], 65);
    // Each lantern and what it hangs from: `innlantern0`, …
    b.interior.boxes
      .filter((q) => q.what === 'lantern')
      .forEach(({ at: [x, y, z] }, k) => {
        more[`${name}lantern${k}`] = see([x - out * 2.2, 1.7, z + (k ? -2 : 1.6)], [x, y, z], 62);
      });
    const pane = b.interior.faces.find((f) => f.slot === 'pane' && f.points[2]! > 4)?.points;
    if (pane) {
      const x = (pane[0]! + pane[3]!) / 2;
      const y = (pane[1]! + pane[7]!) / 2;
      more[`${name}window`] = see([x + out * 0.8, y + 0.1, pane[2]! - 2.6], [x, y, pane[2]!], 60);
    }
  }
  if (smithy)
    more.smithy = {
      sun: [42, 215],
      from: [...spot(smithy, 1.5, smithy.halfWidth + 8), 1.8],
      to: [...spot(smithy, 0, smithy.halfWidth - 1), 1.7],
      fov: 60,
    };
  if (inn) {
    const [c, s] = [Math.cos(inn.angle), Math.sin(inn.angle)];
    const f = inn.halfWidth + 15;
    more.inn = {
      sun: [42, 215],
      from: [inn.x + s * f - 9 * c, inn.y - c * f - 9 * s, 2],
      to: [inn.x, inn.y, 4],
      fov: 60,
    };
  }
  const r = 260 + Math.max(...plan.grown.houses.map((h) => Math.hypot(h.x, h.y))) * 0.8;
  return {
    ...more,
    street: { sun: [42, 215], ...view },
    streetnight: { sun: [-12, 280], ...view },
    streetmidnight: { sun: [-25, 0], ...view },
    far: { sun: [30, 235], from: [-r * 0.77, -r * 0.63, 60 + r * 0.12], to: [0, 0, 4], fov: 45 },
  };
}

/** The banners' color, or what a settlement of the people that names that pack flies. */
const flagOf = (people?: string): string =>
  process.env.FLAG ? BANNERS[process.env.FLAG as keyof typeof BANNERS] : bannerOf(people);

/** The stage town's inn from just inside its door, toward the hearth, at night. */
function innRoom(h: GrownPlan['grown']['houses'][number]): Shot | null {
  const inside = buildHouse(h, PACKS['medieval-north']!, 0).interior;
  const entry = inside?.spots.find((q) => q.what === 'entry')?.at;
  const fire = inside?.lights.find((l) => l.kind === 'hearth')?.at;
  if (!entry || !fire) return null;
  const see = (x: number, y: number, z: number): [number, number, number] => {
    const [px, py] = planPoint(h, x, z);
    return [px, py, h.floorZ + y - roll(px, py)];
  };
  return {
    sun: [-25, 0],
    from: see(entry[0], 1.75, entry[2]),
    to: see(fire[0], 1.2, fire[2]),
    fov: 66,
  };
}

it('renders the kit', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  mkdirSync(OUT, { recursive: true });
  const head = await headlessRenderer(gpu.device, W, H, 4);
  const site = process.env.SITE ? grownSite(process.env.SITE) : null;
  const own = PACK !== 'medieval-north' && !site;
  const stage = new KitStage(
    head.renderer,
    process.env.POST !== '0',
    site?.ground,
    own && (PACKS[PACK]!.damp || PACKS[PACK]!.kit === 'medieval-north')
      ? 'damp'
      : own || (site && site.plan.grown.pack === 'earthen-courts')
        ? 'earth'
        : 'leaf',
    Number(process.env.EARTH ?? 512),
  );
  stage.camera.aspect = W / H;
  const found = process.env.KIT === '0' ? null : readKit(site?.plan.grown.pack ?? PACK);
  if (found) stage.layer.setKit(found.kit, found.manifest);
  // The neighbors' houses of a border settlement come from their own kit (WP-2.211).
  const second = found && site?.plan.grown.houses.find((h) => h.pack)?.pack;
  const beside = second ? readKit(second) : null;
  if (beside) stage.layer.setKit(beside.kit, beside.manifest);
  // The boats of every kit's harbors are the northern one's.
  const boats = found && found.manifest.kit !== 'medieval-north' ? readKit('medieval-north') : null;
  if (boats) stage.layer.setKit(boats.kit, boats.manifest);
  console.log(found ? `kit: ${found.kit.size} parts` : 'no kit: boxes');
  const street = own ? stageStreet(PACK) : null;
  if (process.env.BESIDE)
    Object.assign(TOWN, {
      both: { sun: [42, 215], from: [-215, -140, 22], to: [0, -138, 0], fov: 36 },
      bothlow: { sun: [9, 200], from: [-215, -140, 22], to: [0, -138, 0], fov: 36 },
    } satisfies Record<string, Shot>);
  const views = street ? streetShots(street) : null;
  const shots = views?.shots ?? (site ? siteShots(site.plan, site.ground) : TOWN);
  if (views) stage.addPeople(views.people);
  // `EYES=square:x,y,up,x,y,up;quay:…`: views of one's own, heights over the ground.
  for (const e of (process.env.EYES || '').split(';').filter(Boolean)) {
    const [name, at] = e.split(':');
    const n = at!.split(',').map(Number);
    const [a, b, c, d, f, g] = n as [number, number, number, number, number, number];
    shots[name!] = { sun: [42, 215], from: [a, b, c], to: [d, f, g], fov: 60 };
  }
  const names = (process.env.SHOTS ?? ['sheet', ...Object.keys(shots)].join(',')).split(',');
  const sun = process.env.SUN?.split(',').map(Number) as [number, number] | undefined;
  if (process.env.SNOW) stage.land.temperatureOffset.value = -40;
  const shoot = async (name: string, shot: Shot) => {
    stage.setSun(...(sun ?? shot.sun));
    stage.look(shot.from, shot.to, shot.fov);
    const t0 = performance.now();
    const frames = stage.settle();
    const ms = performance.now() - t0;
    for (let t = 0; t < Number(process.env.RUN ?? shot.run ?? 0); t += 0.1) stage.step(0.1);
    stage.draw();
    stage.draw();
    await gpu.finish();
    // `TIME=n`: the draw's time over n frames, the GPU's work with it.
    const times: number[] = [];
    for (let i = 0; i < Number(process.env.TIME ?? 0); i++) {
      const t1 = performance.now();
      stage.draw();
      await gpu.finish();
      times.push(performance.now() - t1);
    }
    if (times.length) {
      times.sort((a, b) => a - b);
      console.log(`${name}: a frame takes ${times[times.length >> 1]!.toFixed(1)} ms (median)`);
    }
    const file = join(OUT, `kit-${name}.png`);
    writeFileSync(file, encodePng(W, H, await head.readRgb()));
    if (process.env.LIGHT === '1') {
      carryBefore(stage.carried, stage.eye, stage.forward);
      stage.draw();
      await gpu.finish();
      writeFileSync(join(OUT, `kit-${name}-light.png`), encodePng(W, H, await head.readRgb()));
      stage.carried.level = 0;
    }
    const s = stage.layer.stats;
    console.log(
      `${name}: built in ${ms.toFixed(0)} ms (${frames} updates); view ${s.draws} draws, ` +
        `${s.triangles} triangles; shadow ${s.shadowDraws} draws, ${s.shadowTriangles} triangles; ` +
        `by level ${s.byLevel.join('/')}; rendered in all ${stage.counted.draws} draws, ` +
        `${stage.counted.triangles} triangles, of them shadow ${stage.counted.shadowDraws} and ` +
        `${stage.counted.shadowTriangles}; ${s.instances} instances, ${s.cells} cells, ${s.smokes} smokes → ${file}`,
    );
    const mb = (bytes: number) => (bytes / 1e6).toFixed(1);
    const { memory } = head.renderer.info as unknown as { memory: Record<string, number> };
    console.log(
      `${name}: kits ${stage.layer.loadedKits.join(', ') || 'none'}; GPU memory ` +
        `${mb(memory.total!)} MB, of it textures ${mb(memory.texturesSize!)} MB`,
    );
    if (gpu.errors.length) throw new Error(gpu.errors.join('\n'));
  };

  if (names.includes('sheet') && found) {
    const wanted = process.env.PARTS?.split(',') ?? [...found.kit.keys()].sort();
    const props: Prop[] = [];
    let x = 0;
    let y = 0;
    let tall = 0;
    for (const want of wanted) {
      const [id = '', turned = 0] = want.split('@');
      const part = found.kit.get(id);
      if (!part) continue;
      const b = part.bounds;
      const w = b[3]! - b[0]!;
      if (x + w > 17) {
        x = 0;
        y += tall + 2.4;
        tall = 0;
      }
      tall = Math.max(tall, b[5]! - b[2]!);
      props.push({
        part: id,
        x: x - b[0]!,
        y: y + b[5]!,
        z: roll(x, y) + 0.05 - Math.min(0, b[1]!),
        angle: (Number(turned) * Math.PI) / 180,
        stretch: 1,
        scale: 1,
        grade: 0,
        seed: props.length + 1,
        solid: false,
      });
      x += w + 1;
    }
    stage.layer.setRanges({ near: 200 });
    stage.layer.setPlan(0, stage.frame, planOfParts({ houses: [], props }, PACK), roll);
    const see = (process.env.SHEET ?? '').split(',').map(Number);
    await shoot('sheet', {
      sun: [42, 215],
      from: see.length === 6 ? [see[0]!, see[1]!, see[2]!] : [8.5, -10 - y * 0.4, 6 + y * 0.6],
      to: see.length === 6 ? [see[3]!, see[4]!, see[5]!] : [8.5, y * 0.45, 0.8],
      fov: 55,
    });
    stage.layer.setRanges({ near: GROWN_RANGES.near });
  }
  const town = site?.plan ?? street ?? stageTown();
  // The type a town has once each stand in the middle row.
  for (const [k, type] of (site || street ? [] : (['inn', 'smithy', 'hall'] as const)).entries()) {
    const h = town.grown.houses[k * 5 + 80];
    if (h) Object.assign(h, { ...record(k * 5 + 80, type, h.x, h.y, h.angle) });
    const room = h && type === 'inn' && process.env.INN === '1' && innRoom(h);
    if (room) shots.innroom = room;
  }
  if (process.env.TOWN !== '0')
    stage.layer.setPlan(
      0,
      stage.frame,
      town,
      site ? undefined : roll,
      undefined,
      flagOf(site ? site.plan.grown.people : PACK),
    );
  if (process.env.BESIDE) {
    const other = readKit(process.env.BESIDE);
    if (other) stage.layer.setKit(other.kit, other.manifest);
    stage.layer.setPlan(1, stage.beside(), stageStreet(process.env.BESIDE), roll);
  }
  console.log(`town: ${town.grown.houses.length} houses, ${town.grown.props.length} props`);
  for (const [name, shot] of Object.entries(shots))
    if (names.includes(name)) await shoot(name, shot);
  stage.dispose();
  head.dispose();
}, 3_600_000);
