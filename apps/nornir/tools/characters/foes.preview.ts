/**
 * The first foes as the proving ground's page draws them (WP-2.161), on Dawn: the page's own
 * hosts (`ProvingFoes`, `ProvingWolves`) over the foes' and the wolves' rules on the proving
 * ground, beside the default människa (1.75 m), under the page's lights. PNGs into
 * `tools/out/foes/`, and what every tile shows on the console.
 *
 * - `kinds`: one picture a kind, 1.5 m beside the människa: at rest, and roused; the rövare one
 *   a people.
 * - `peoples`: the rövare of the six peoples in a row beside the människa, twice, and their
 *   bands at their numbers; `bands`: each other people's band at the människa.
 * - `many`: eight draws in a row, 10 m from the eye, of the kobolds who rob, the draugar by day, the
 *   bärsärkar, the ulvhednar, the galtbärsärkar, the huskarlar, the människor who rob and, 20 m off, the trolls:
 *   what a kind has in common shows.
 * - `lairs`: who lives at the landmarks (WP-3.43): a gast of each people, a vildtroll, vildvättar.
 * - `dozen`: the mixed dozen drawn up round the människa, in two halves, and `spots`: the dozen
 *   at its spots of the patch, a tile a spot; `rageddozen`: the dozen on the människa, its two
 *   bärsärkar in their shape.
 * - `rage`: the bärsärk's roar, its rage and what comes after, from the side and near its face;
 *   `shape`: a whole fight of one that goes into its bear and out of it, 5 m and 30 m from the eye,
 *   the changes step by step; `shapefall`: it is struck down as the bear; `hamnfight`: one of each
 *   of `PEOPLE` (vatte,human,troll) from calm to spent, with the claws of its critical hits
 *   (WP-2.166) as the page has them; `charge`: the whole opening of a galtbärsärk of each of
 *   `PEOPLE` (WP-2.170), the roar, the change, the charge from `FAR` m (15) and the first blow,
 *   `STEP` s (0.05) between two tiles, from beside its way and as the player's camera sees it
 *   (`-chase`) and from close beside it (`-near`), with `ARMS` a player who fights; `stagfight`:
 *   a huskarl of each of `PEOPLE` (WP-2.171), badly hurt, who turns into a stag as it fights on,
 *   at the times of `AT` (s after it bellows), and itself again; `brandish`: the
 *   same of `PEOPLE`, the roar and the weapons thrust up as the shape is taken, at the times of
 *   `AT` (s into the roar), near and as from 5 m; `blows`: three blows in a row of the rage of each
 *   of `PEOPLE`, `STEP` s (0.05) between two tiles; `beside`: a bärsärk, an ulvhedin, a
 *   galtbärsärk and a huskarl of each of `PEOPLE` beside the människa, calm and in their shapes, from 4 m and
 *   from 30 m; `fight`: a whole fight of the player, who holds `ARMS` stands and uses _Strike_
 *   whenever it may (`STRIKE=0` never; WP-2.172), with one of each of `PEOPLE` of `KIND`, a draug
 *   too but not a bjära, which fights no fight, from its first step to a fall, `STEP` s (0.1)
 *   between two tiles, over each the time, what was struck and how far the player is to its next
 *   swing, `STYLES=swing` with the styles going with the swing (WP-2.173) and `STYLE=hamstring`
 *   that one in place of _Strike_; `runner`: three blows of one of each of `PEOPLE` of `KIND` at a
 *   player who runs from it as each begins, seen from beside the foe, and how far off they land
 *   (D-1066); `draug`: dormant, the rise, a blow coming, and the dissolve; `fall`: a rövare falls
 *   and fades; `troll`: the troll that robs winds up; `bjara`: the hare, the ball, the watch,
 *   cornered, and the unraveling; `night`: the ruin by day and under the page's Night.
 *
 * Env: OUT= another folder; SHOTS=kinds,peoples,many,bands,lairs,dozen,rageddozen,spots,rage,shape,
 * shapefall,hamnfight,charge,stagfight,brandish,blows,beside,fight,runner,draug,night,fall,troll,bjara for
 * some (all by default); PEOPLE= whose; KIND=ulvhedin or galtbarsark the shots of a rage of
 * one that goes into the wolf or the boar, and any kind on two legs for `fight` (a bärsärk);
 * ARMS=maul,sword.dagger,… the player's there (sword); W and H a tile's size; SIZE=full the
 * textures of a desk screen (a touch screen's by default); WOLF=blocky the stand-in wolf; DRAFT=1
 * the shapes that `beasts.preview.ts` made last.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import sharp from 'sharp';
import {
  AgXToneMapping,
  Color,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  Matrix4,
  Mesh,
  MeshLambertNodeMaterial,
  PerspectiveCamera,
  Scene,
  Vector3,
} from 'three/webgpu';
import { it } from 'vitest';
import { DEG, Vec3d } from '@nickelm/wanderglobe/core';
import { localFrame } from '@nickelm/wanderglobe/edits';
import { placeCameraRelative } from '@nickelm/wanderglobe/render';
import { CharacterFigure } from '../../src/app/character/figure';
import { sceneSurface } from '../../src/app/character/material';
import { armedWith } from '../../src/app/proving/armory';
import { BlockyWolf } from '../../src/app/proving/blockyWolf';
import { FightTraces } from '../../src/app/proving/fightTraces';
import { FoeFigure } from '../../src/app/proving/foeFigure';
import type { ShapeTwin } from '../../src/app/proving/shapeTwin';
import { GltfWolf, loadWolfModel, WOLF_MODEL_PATH } from '../../src/app/proving/gltfWolf';
import { provingFloor, sharedSurface } from '../../src/app/proving/hero';
import { provingGeometry, waterSurface } from '../../src/app/proving/meshes';
import { dozenAsks, ProvingFoes, spotOf, startFoes } from '../../src/app/proving/provingFoes';
import type { FoeAsk } from '../../src/app/proving/provingFoes';
import { ProvingWolves } from '../../src/app/proving/provingWolves';
import { PROVING_LIGHT } from '../../src/app/proving/scene';
import type { WolfViewFactory } from '../../src/app/proving/wolfView';
import { CharacterController } from '../../src/game/character/controller';
import { CombatDrive, ControllerDrive } from '../../src/game/animation';
import { defaultPlayer } from '../../src/game/character/player';
import { Combat, playerSwing } from '../../src/game/combat';
import type { CombatEvent, StyleId } from '../../src/game/combat';
import { heldColor } from '../../src/app/proving/styleText';
import { foeKind, FOES, isFoeKind } from '../../src/game/foes';
import type { Foe, FoeKindId } from '../../src/game/foes';
import { heldWeapons, setDrawn } from '../../src/game/items';
import {
  PROVING_FOE_SPOTS,
  PROVING_BARSARK,
  PROVING_ROVARE,
  ProvingGround,
  provingObstacles,
  provingSight,
} from '../../src/game/proving';
import type { PoolPiece } from '../../src/game/proving';
import { ANIMAL_ASSETS } from '../models/animals';
import { WOLF_ASSETS } from '../models/wolf';
import { FILES, fileOf } from '../../src/app/proving/animals';
import type { WolfModel } from '../../src/app/proving/gltfWolf';
import { BEAST_IDS } from '../../src/game/wolves';
import type { BeastId } from '../../src/game/wolves';
import { openAssets, openStage } from './figureStage';

const env = process.env;
const OUT = env.OUT ?? join(import.meta.dirname, '../out/foes');
const W = Number(env.W ?? 520);
const H = Number(env.H ?? 520);
/** Who rages: the bärsärk, or with `KIND` the one that goes into the wolf or the boar. */
const RAGES = env.KIND === 'ulvhedin' || env.KIND === 'galtbarsark' ? env.KIND : 'barsark';
/** Where it stands: one that rages at once so near that it does not charge (that is `charge`'s). */
const OFF = RAGES === 'galtbarsark' ? -3 : 5;
/** What the pictures of a rage are called: the bärsärk's as they were. */
const OF = RAGES === 'barsark' ? '' : `${RAGES}-`;
/** When the player's styles strike, and which it uses in `fight`. */
const STYLES = env.STYLES === 'swing' ? 'swing' : 'atOnce';
const STYLE: StyleId = env.STYLE === 'hamstring' ? 'hamstring' : 'strike';
const DT = 1 / 60;
const SEED = 1983;
const PLAYER = 'player';

/** Where the eye is and looks: local meters of the patch (east, north) and meters over its ground. */
interface View {
  eye: readonly [number, number, number];
  at: readonly [number, number, number];
  /** Vertical (degrees). */
  fov?: number;
  /** The shadow map's half width round what is looked at (m). */
  shadow?: number;
}

const vec = (v: Readonly<Vec3d>) => new Vector3(v.x, v.y, v.z);

it('draws the first foes', async () => {
  mkdirSync(OUT, { recursive: true });
  const stage = await openStage(W, H);
  if (!stage) throw new Error('no GPU adapter');
  const assets = await openAssets(env.SIZE === 'full' ? 'full' : 'touch');
  const ground = new ProvingGround();

  // The page's scene (`scene.ts`), without its labels and its sky dome.
  const scene = new Scene();
  scene.background = new Color('#c9d8e3');
  scene.fog = new Fog(new Color('#c9d8e3'), 80, 600);
  const { east, north } = localFrame(ground.origin);
  const sun = new DirectionalLight(0xfff1dc, 2.6);
  const hemi = new HemisphereLight(0xc9d8e3, 0x7fa34a, 1.1);
  hemi.position.set(ground.origin.x, ground.origin.y, ground.origin.z);
  scene.add(sun, sun.target, hemi);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.02;
  stage.renderer.shadowMap.enabled = true;
  stage.renderer.toneMapping = AgXToneMapping;
  const world = new Group();
  const solid = new Mesh(
    provingGeometry(ground),
    new MeshLambertNodeMaterial({ vertexColors: true }),
  );
  solid.castShadow = solid.receiveShadow = true;
  world.add(solid);
  for (const p of ground.layout.pieces.filter((q): q is PoolPiece => q.kind === 'pool')) {
    const water = new Mesh(
      waterSurface(ground, p),
      new MeshLambertNodeMaterial({ vertexColors: true, transparent: true, opacity: 0.6 }),
    );
    water.renderOrder = 1;
    world.add(water);
  }
  scene.add(world);
  // The page's sun: from the south-west, 50° up.
  const sunDir = new Vec3d()
    .addScaled(ground.origin, Math.sin(50 * DEG))
    .addScaled(north, Math.cos(50 * DEG) * Math.cos(220 * DEG))
    .addScaled(east, Math.cos(50 * DEG) * Math.sin(220 * DEG));
  const camera = new PerspectiveCamera(38, W / H, 0.1, 1500);
  const surface = sharedSurface((a) => sceneSurface(a, sun, stage.renderer));

  // Quaternius's wolf, read from the repository, or the blocky stand-in.
  let wolf: WolfViewFactory = () => new BlockyWolf();
  const beasts = new Map<BeastId, WolfModel>();
  if (env.WOLF !== 'blocky') {
    const file = Uint8Array.from(readFileSync(join(WOLF_ASSETS, basename(WOLF_MODEL_PATH))));
    const real = globalThis.fetch;
    globalThis.fetch = () => Promise.resolve(new Response(Uint8Array.from(file)));
    try {
      const model = await loadWolfModel('wolf');
      for (const id of BEAST_IDS) {
        const bytes = Uint8Array.from(readFileSync(join(ANIMAL_ASSETS, basename(FILES[id].file))));
        globalThis.fetch = () => Promise.resolve(new Response(Uint8Array.from(bytes)));
        beasts.set(id, await loadWolfModel(id, fileOf(id)));
      }
      wolf = (w) => new GltfWolf((w.pack.beast && beasts.get(w.pack.beast)) ?? model);
    } catch (e) {
      console.warn('The wolf could not be read; the blocky one stands in.', e);
    } finally {
      globalThis.fetch = real;
    }
  }

  /** A page of its own for a shot: the fight, the hosts and the människa, who fights with `arms`. */
  const open = async (x: number, y: number, facing: number, arms?: string) => {
    const combat = new Combat({ seed: SEED, attempt: 1, styles: STYLES });
    const obstacles = provingObstacles(ground, () => true);
    combat.sight = provingSight(ground, obstacles);
    combat.add(combat.playerSpec());
    const wolves = new ProvingWolves(ground, combat, { seed: SEED, attempt: 1, obstacles }, wolf);
    const traces = new FightTraces(combat);
    const foes = new ProvingFoes(ground, combat, {
      seed: SEED,
      attempt: 1,
      obstacles,
      floorAt: provingFloor(ground, obstacles),
      assets: () => Promise.resolve(assets),
      surface,
      trace: traces.actor,
    });
    traces.drawn.push(foes.feetOf, wolves.feetOf);
    scene.add(wolves.group, foes.group, traces.traces.group);
    const armed = arms ? armedWith(defaultPlayer(), arms, assets.catalog) : defaultPlayer();
    if (!armed) throw new Error(`nobody holds ${arms}`);
    const me = arms ? { ...armed, equipment: setDrawn(armed.equipment, true) } : armed;
    if (arms) combat.wield(PLAYER, playerSwing(heldWeapons(me.equipment), me.appearance.people));
    const hero = new CharacterFigure(assets, surface(assets), me);
    await hero.ready;
    scene.add(hero.object);
    const pc = new CharacterController(ground.radius, ground);
    // One that fights is drawn at it, as the page's is; its blows come from before it.
    const acts = arms ? new CombatDrive({ id: PLAYER }) : null;
    if (acts) {
      hero.drive.stance = 'combat';
      hero.drive.drawn = true;
      traces.actor(PLAYER).attach(hero);
    }
    const legs = new ControllerDrive();
    const feet = new Vec3d();
    const basis = new Matrix4();
    const player = combat.get(PLAYER);
    let clock = 0;
    const page = {
      combat,
      wolves,
      foes,
      player,
      /** The combat events of the last step. */
      events: [] as CombatEvent[],
      get time() {
        return clock;
      },
      /** Whom the människa runs straight away from (m/s by its tuning), or null: it stands. */
      runsFrom: null as Foe | null,
      /** Puts the människa at local (x, y) facing `deg`. */
      place(px: number, py: number, deg: number) {
        pc.place(ground.direction(px, py), deg * DEG);
        pc.body.settle();
        page.stands();
      },
      /** Takes the människa's body and figure to where its controller stands. */
      stands() {
        feet.copy(pc.spot).scale(ground.radius + pc.height);
        combat.pose(PLAYER, feet, pc.heading);
        const f = localFrame(pc.spot);
        const ahead = new Vec3d()
          .addScaled(f.north, Math.cos(pc.heading))
          .addScaled(f.east, Math.sin(pc.heading));
        const up = vec(pc.spot);
        const side = new Vector3().crossVectors(up, vec(ahead));
        hero.object.quaternion.setFromRotationMatrix(basis.makeBasis(side, up, vec(ahead)));
      },
      /** One step of the page: the rules, the wolves, the foes, the figures. */
      tick(extra: readonly CombatEvent[] = []) {
        clock += DT;
        // The människa is the picture's measure: it stands through every blow.
        if (!acts) player.health = player.spec.health;
        if (acts) {
          const from = page.runsFrom && ground.local(page.runsFrom.controller.spot);
          const own = ground.local(pc.spot);
          if (from) pc.heading = Math.atan2(own.x - from.x, own.y - from.y);
          pc.input.forward = from ? 1 : 0;
          pc.input.run = true;
          pc.step(DT);
          page.stands();
          legs.update(pc, hero.drive, DT);
        }
        combat.pose(PLAYER, feet, pc.heading);
        combat.step(DT);
        const ev = [...extra, ...combat.drain()];
        page.events = ev;
        traces.frame(DT, ev);
        wolves.frame(DT, ev);
        foes.frame(DT, ev);
        for (const e of ev) acts?.take(e, hero.drive, combat.time);
        if (acts) traces.actor(PLAYER).stand(feet, hero.object.quaternion);
        hero.update(DT, { distance: 0, visible: true });
        // What is in the air is laid at every frame, drawn or not.
        traces.place(feet);
      },
      run(seconds: number) {
        for (let k = 0; k < Math.round(seconds / DT); k++) page.tick();
      },
      /** Steps until `done` holds; throws after `most` s. */
      until(what: string, done: () => boolean, most = 30) {
        for (let k = 0; k < Math.round(most / DT); k++) {
          if (done()) return;
          page.tick();
        }
        if (!done()) throw new Error(`never: ${what}`);
      },
      /** A blow from the player on a foe, outside the rules' own: it wakes, flinches, falls. */
      strike(f: Foe, amount: number) {
        combat.hurt(f.id, amount, PLAYER);
        page.tick([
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
      /** Waits for the figures of the foes on two legs. */
      async dressed() {
        for (let i = 0; i < 6000; i++) {
          const waits = [...foes.entries.values()].some(
            (e) => e.view instanceof FoeFigure && !e.view.figure && !e.view.problem,
          );
          if (!waits) return;
          await new Promise((r) => setTimeout(r, 5));
        }
        throw new Error('the foes were not dressed in 30 s');
      },
      /** Waits for the beast a foe goes into. */
      async shaped(f: Foe) {
        const view = foes.entries.get(f.id)!.view as FoeFigure;
        for (let i = 0; i < 6000 && !view.twin?.ready; i++)
          await new Promise((r) => setTimeout(r, 5));
        if (!view.twin?.ready) throw new Error('no beast in 30 s');
        return view.twin;
      },
      /** Turns a foe where it stands. */
      turn(f: Foe, deg: number) {
        f.controller.place(f.controller.spot, deg * DEG);
        f.controller.body.settle();
      },
      /** Where a foe stands, in local meters. */
      at(f: Foe) {
        return ground.local(f.controller.spot);
      },
      /** Draws the frame; the picture's bytes. */
      async shoot(v: View): Promise<Buffer> {
        const eye = ground.point(...v.eye);
        const at = ground.point(...v.at);
        placeCameraRelative(world, ground.anchor, eye);
        placeCameraRelative(hero.object, feet, eye);
        wolves.place(eye);
        foes.place(eye);
        traces.place(eye);
        camera.fov = v.fov ?? 38;
        camera.updateProjectionMatrix();
        camera.position.set(0, 0, 0);
        camera.up.copy(vec(ground.origin));
        const look = at.clone().sub(eye);
        camera.lookAt(vec(look));
        const half = v.shadow ?? 9;
        Object.assign(sun.shadow.camera, {
          left: -half,
          right: half,
          top: half,
          bottom: -half,
          near: 1,
          far: 200,
        });
        sun.shadow.camera.updateProjectionMatrix();
        sun.target.position.copy(vec(look));
        sun.position.copy(vec(sunDir)).multiplyScalar(80).add(sun.target.position);
        sun.target.updateMatrixWorld();
        stage.renderer.render(scene, camera);
        await stage.finish();
        const file = join(OUT, `.frame-${process.pid}.png`);
        await stage.save(file);
        return sharp(file).toBuffer();
      },
      close() {
        foes.clear();
        wolves.clear();
        scene.remove(wolves.group, foes.group);
        traces.traces.dispose();
        hero.dispose();
      },
    };
    page.place(x, y, facing);
    return page;
  };
  type Page = Awaited<ReturnType<typeof open>>;

  /** Lays tiles out in a row (or rows of `wide`) and writes them. */
  const write = async (name: string, tiles: Buffer[], notes: string[], wide = tiles.length) => {
    const rows = Math.ceil(tiles.length / wide);
    await sharp({ create: { width: wide * W, height: rows * H, channels: 3, background: '#000' } })
      .composite(
        tiles.map((input, i) => ({ input, left: (i % wide) * W, top: Math.floor(i / wide) * H })),
      )
      .png()
      .toFile(join(OUT, `${name}.png`));
    console.log(`${name}.png\n${notes.map((n, i) => `  ${i + 1}. ${n}`).join('\n')}`);
  };

  /** What a foe's figure is doing, for the console: its states and where its hips are. */
  const says = (p: Page, f: Foe): string => {
    const view = p.foes.entries.get(f.id)?.view;
    const where = `${f.state}${f.mood === 'calm' ? '' : `/${f.mood}`}`;
    if (!(view instanceof FoeFigure)) return where;
    if (!view.figure) return `${where}, a box (${view.problem ?? 'not dressed'})`;
    const a = view.figure.animator;
    const hips = a.model.t[a.rig.role.pelvis * 3 + 1];
    const over = f.controller.height - ground.elevation;
    return `${where}, ${a.state.base}/${a.state.action}, hips ${hips.toFixed(2)} m, feet ${over.toFixed(2)} m over the patch, ${view.figure.stats.triangles} triangles`;
  };

  /** A view from the south onto two standing side by side round local (x, y). */
  const front = (x: number, y: number, tall: number, far = 5.2): View => ({
    eye: [x + 0.9, y - far, 0.9 * tall + 0.35],
    at: [x, y, 0.5 * tall],
    fov: 32,
  });
  /** A view from the south-east onto a fight between (x, y) and a foe north of it. */
  const side = (x: number, y: number, far = 6.5, high = 1.9, ahead = 0.9): View => ({
    eye: [x + far * 0.82, y - far * 0.35, high],
    at: [x, y + ahead, 0.9],
    fov: 34,
  });

  /** Has a foe roar: once it is close by and hurt, or as its fight begins where that is its way. */
  const provoke = (p: Page, f: Foe) => {
    if (f.n.atOnce) return;
    p.until('the chase', () => f.state === 'chase', 6);
    p.until('close by', () => p.at(f).y < -3, 9);
    p.strike(f, Math.ceil(f.fighter.health - 0.55 * f.fighter.spec.health));
  };

  /** A fight of one that goes into its shape and out of it, `near` or `far` from the eye. */
  const shapes = async (name: string) => {
    const p = await open(-78, -7, 0);
    p.foes.spawnAt(RAGES, -78, OFF, { count: 1, people: 'human' });
    await p.dressed();
    const f = p.foes.rules.all[0];
    const view = p.foes.entries.get(f.id)!.view as FoeFigure;
    await p.shaped(f);
    const tiles: Buffer[] = [];
    const notes: string[] = [];
    const snap = async (what: string) => {
      const y = (p.at(f).y - 7) / 2;
      const from: View =
        name === 'near'
          ? { eye: [-73, y - 1.2, 1.7], at: [-78, y, 1.15], fov: 44 }
          : { eye: [-50, y - 12, 2.4], at: [-78, y, 1.3], fov: 14 };
      tiles.push(await p.shoot(from));
      const t = view.twin!;
      const beast = `${f.hamn!.id} ${(100 * t.blend).toFixed(0)}%, ${t.figure.animator.state.actionClip ?? '-'}`;
      notes.push(`${what}: ${says(p, f)}; ${beast}, reach from ${f.capsule.radius} m`);
    };
    const windup = () =>
      p.until('a wind-up', () => p.events.some((e) => e.type === 'windup' && e.id === f.id));
    if (!f.n.atOnce) {
      p.until('the chase', () => f.state === 'chase', 6);
      windup();
      p.run(0.45);
      await snap('calm, a blow landing');
      p.strike(f, Math.ceil(f.fighter.health - 0.55 * f.fighter.spec.health));
    }
    p.until('the roar', () => f.mood === 'rouse', 6);
    p.run(0.3);
    await snap('the roar, 0.3 s in');
    for (const at of [0.55, 0.75, 0.85, 0.95, 1.05, 1.2, 1.35, 1.5]) {
      p.until(`${at} s in`, () => p.foes.rules.time - f.moodSince >= at - 1e-6, 3);
      await snap(`the roar, ${at} s in`);
    }
    p.until('the rage', () => f.mood === 'rage', 3);
    windup();
    p.run(0.25);
    await snap('a blow coming in the rage');
    p.run(0.25);
    await snap('and landing');
    windup();
    p.run(0.45);
    await snap('the next one');
    windup();
    p.run(0.45);
    await snap('and the next');
    p.until('spent', () => f.mood === 'spent', FOES.rage.shape.lasts + 2);
    for (const at of [0.2, 0.45, 0.55, 0.65, 0.8, 1.2]) {
      p.until(`${at} s in`, () => p.foes.rules.time - f.moodSince >= at - 1e-6, 3);
      await snap(`spent, ${at} s in`);
    }
    await write(`${OF}shape-${name}`, tiles, notes, 6);
    p.close();
  };

  const shots: Record<string, () => Promise<void>> = {
    async kinds() {
      const kinds: readonly [string, FoeAsk][] = [
        ['rovare', { kind: 'rovare', count: 1 }],
        ['dvarg', { kind: 'rovare', people: 'dvarg', count: 1 }],
        ['alv', { kind: 'rovare', people: 'alv', count: 1 }],
        ['vatte', { kind: 'rovare', people: 'vatte', count: 1 }],
        ['troll', { kind: 'rovare', people: 'troll', count: 1 }],
        ['barsark', { kind: 'barsark', people: 'human', count: 1 }],
        ['ulvhedin', { kind: 'ulvhedin', people: 'human', count: 1 }],
        ['galtbarsark', { kind: 'galtbarsark', people: 'human', count: 1 }],
        ['huskarl', { kind: 'huskarl', people: 'human', count: 1 }],
        ['draug', { kind: 'draug', count: 1 }],
        ['bjara', { kind: 'bjara', count: 1 }],
        ['jattevarg', { kind: 'jattevarg', count: 2 }],
      ];
      for (const [name, ask] of kinds) {
        const s = spotOf(ask.kind, ask.people)!;
        // The människa 1.5 m east of the foe, both facing south, toward the eye.
        const p = await open(s.x + 1.5, s.y, 180);
        p.foes.rules.quiet(1e6);
        p.wolves.rules.quiet(1e6);
        startFoes([{ ...ask, at: { x: s.x, y: s.y } }], p.foes, p.wolves);
        await p.dressed();
        const foe = p.foes.rules.all[0] as Foe | undefined;
        const lead = p.wolves.rules.all.find((w) => w.leader);
        if (foe) p.turn(foe, ask.kind === 'bjara' ? 115 : 180);
        if (lead) {
          lead.controller.place(ground.direction(s.x, s.y), 180 * DEG);
          lead.controller.body.settle();
        }
        const tall = Math.max(1.85, foe?.capsule.height ?? 1.7);
        const view =
          ask.kind === 'bjara'
            ? { eye: [s.x + 1.2, s.y - 4.6, 1.3], at: [s.x + 0.75, s.y, 0.85], fov: 30 }
            : front(s.x + 0.75, s.y, tall, 3.2 + 1.5 * tall);
        const tiles: Buffer[] = [];
        const notes: string[] = [];
        p.run(1.5);
        tiles.push(await p.shoot(view as View));
        notes.push(`at rest beside the människa: ${foe ? says(p, foe) : (lead?.state ?? '')}`);
        // Roused: the quiet ends, and it sees the människa beside it.
        p.foes.rules.quiet(0);
        p.wolves.rules.quiet(0);
        if (foe?.kind.id === 'draug') p.strike(foe, 1);
        p.run(foe?.kind.id === 'draug' ? 3.2 : foe?.kind.id === 'bjara' ? 0.5 : 2.4);
        // Both in the picture, wherever the foe has gone to.
        const to = foe ? p.at(foe) : lead ? ground.local(lead.controller.spot) : s;
        const mid = [(to.x + s.x + 1.5) / 2, (to.y + s.y) / 2] as const;
        const apart = Math.hypot(to.x - s.x - 1.5, to.y - s.y);
        const roused =
          ask.kind === 'bjara'
            ? { eye: [to.x + 1.2, to.y - 2.4, 0.8], at: [to.x, to.y, 0.2], fov: 34 }
            : front(mid[0], mid[1], tall, 3.2 + 1.5 * tall + 1.2 * apart);
        tiles.push(await p.shoot(roused as View));
        notes.push(`roused: ${foe ? says(p, foe) : (lead?.state ?? '')}`);
        await write(`kind-${name}`, tiles, notes);
        p.close();
      }
    },

    async peoples() {
      // On the open field, facing the eye: the människa of the page, then a rövare a people.
      const [x0, y0] = [-70, -66];
      const peoples = foeKind('rovare').peoples!;
      const p = await open(x0 - 4.4, y0, 180);
      p.foes.rules.quiet(1e6);
      const tiles: Buffer[] = [];
      const notes: string[] = [];
      const wide: View = {
        eye: [x0 + 0.4, y0 - 11, 2],
        at: [x0 + 0.4, y0, 1.25],
        // All six across, whatever the tile's shape, and the troll's head in it.
        fov: Math.max(20, 2 * Math.atan((5.7 / 11) * (H / W)) * (180 / Math.PI)),
        shadow: 9,
      };
      // Two draws of each: what a people's rövare have in common shows.
      for (const draw of [1, 2]) {
        p.foes.clear();
        peoples.forEach((people, i) => {
          p.foes.spawnAt('rovare', x0 - 2.8 + i * 1.75, y0, { count: 1, people });
        });
        await p.dressed();
        for (const f of p.foes.rules.all) p.turn(f, 180);
        p.run(1.5);
        tiles.push(await p.shoot(wide));
        notes.push(
          `the page's människa, then a rövare a people, draw ${draw}: ` +
            p.foes.rules.all
              .map((f) => `${f.people!.name} ${f.capsule.height.toFixed(2)} m`)
              .join(', '),
        );
      }
      await write('peoples', tiles, notes, 1);
      p.close();
    },

    async many() {
      // Eight draws of a kind in a row, 10 m from the eye, beside the människa.
      const [x0, y0] = [-70, -66];
      for (const [name, ask] of [
        ['vatte', { kind: 'rovare', people: 'vatte' }],
        ['draug', { kind: 'draug' }],
        ['barsark', { kind: 'barsark' }],
        ['ulvhedin', { kind: 'ulvhedin' }],
        ['galtbarsark', { kind: 'galtbarsark' }],
        ['huskarl', { kind: 'huskarl' }],
        ['rovare', { kind: 'rovare' }],
        ['troll', { kind: 'rovare', people: 'troll' }],
      ] as const) {
        // The trolls stand twice as far apart, and the eye twice as far off.
        const k = name === 'troll' ? 2 : 1;
        const p = await open(x0 - 4.6 * k, y0, 180);
        p.foes.rules.quiet(1e6);
        for (let i = 0; i < 8; i++)
          p.foes.spawnAt(ask.kind, x0 + (i * 1.15 - 3.4) * k, y0, {
            count: 1,
            ...('people' in ask ? { people: ask.people } : {}),
          });
        await p.dressed();
        p.run(1);
        // The draugar on their feet: struck, they rise, and are put back in the row.
        if (ask.kind === 'draug') {
          for (const f of p.foes.rules.all) p.strike(f, 1);
          p.run(FOES.draug.rise + 0.4);
        }
        p.foes.rules.all.forEach((f, i) => {
          f.controller.place(ground.direction(x0 + (i * 1.15 - 3.4) * k, y0), 180 * DEG);
          f.controller.body.settle();
        });
        p.run(0.1);
        const view: View = {
          eye: [x0, y0 - 10 * k, 1.8],
          at: [x0, y0, 0.9 * k],
          shadow: 9 * k,
          fov: Math.max(16, 2 * Math.atan((5.4 / 10) * (H / W)) * (180 / Math.PI)),
        };
        await write(`many-${name}`, [await p.shoot(view)], [`eight: ${p.foes.summary ?? ''}`]);
        p.close();
      }
    },

    async lairs() {
      // Who lives at the landmarks (WP-3.43): a gast of each people, a vildtroll and two vildvättar.
      const [x0, y0] = [-70, -66];
      const row: readonly [FoeKindId, string][] = [
        ...foeKind('gast').peoples!.map((id) => ['gast', id] as [FoeKindId, string]),
        ['vildtroll', 'troll'],
        ['vildvatte', 'vatte'],
        ['vildvatte', 'vatte'],
      ];
      const p = await open(x0 - 7.4, y0, 180);
      p.foes.rules.quiet(1e6);
      const at = (i: number): number => x0 + (i - (row.length - 1) / 2) * 1.5;
      row.forEach(([kind, people], i) => p.foes.spawnAt(kind, at(i), y0, { count: 1, people }));
      await p.dressed();
      p.run(1);
      p.foes.rules.all.forEach((f, i) => {
        f.controller.place(ground.direction(at(i), y0), 180 * DEG);
        f.controller.body.settle();
      });
      p.run(0.1);
      const fov = 2 * Math.atan((8.2 / 13) * (H / W)) * (180 / Math.PI);
      const view: View = { eye: [x0, y0 - 13, 1.9], at: [x0, y0, 1.1], shadow: 12, fov };
      await write('lairs', [await p.shoot(view)], [p.foes.summary ?? '']);
      p.close();
    },

    async bands() {
      // Each people's band at its spot: at rest, and round the människa it has come to.
      for (const s of PROVING_ROVARE) {
        const p = await open(s.x, s.y - 13, 0);
        p.foes.rules.quiet(1e6);
        p.foes.spawnAt('rovare', s.x, s.y, { count: s.count, people: s.people });
        await p.dressed();
        const f = p.foes.rules.all[0];
        const tiles: Buffer[] = [];
        const notes: string[] = [];
        const all = () => p.foes.rules.all.map((o) => says(p, o)).join('; ');
        p.run(1.5);
        tiles.push(await p.shoot({ eye: [s.x + 2.5, s.y - 8, 2.2], at: [s.x, s.y, 0.7], fov: 34 }));
        notes.push(`${s.count} at rest: ${all()}`);
        p.foes.rules.quiet(0);
        const round = { ...side(s.x + 0.9, s.y - 13, 8, 2.8, 0.6), shadow: 7 };
        p.until('a wind-up', () => p.events.some((e) => e.type === 'windup' && e.id === f.id), 14);
        p.run(f.n.swing.windup * 0.7);
        tiles.push(await p.shoot(round));
        notes.push(`a blow coming: ${all()}`);
        p.run(1.5);
        tiles.push(await p.shoot(round));
        notes.push(`1.5 s later: ${all()}`);
        // Badly hurt: it runs or stands, by its people's row.
        p.strike(f, Math.ceil(f.fighter.health * 0.8));
        p.run(0.7);
        tiles.push(await p.shoot({ ...side(s.x, s.y - 11, 11, 3.2, 1), shadow: 10 }));
        notes.push(`0.7 s after the first is badly hurt: ${all()}`);
        await write(`band-${s.people}`, tiles, notes);
        p.close();
      }
    },

    async dozen() {
      // Drawn up round the människa on the open field, and quiet.
      const [x0, y0] = [-70, -66];
      const p = await open(x0, y0, 180);
      p.foes.rules.quiet(1e6);
      p.wolves.rules.quiet(1e6);
      const round = [
        [7, 3],
        [-8, 1],
        [3.5, 4],
        [-3.5, 2.5],
        [-12.5, 3],
        [0, -4],
      ];
      startFoes(
        dozenAsks().map((a, i) => ({ ...a, at: { x: x0 + round[i][0], y: y0 + round[i][1] } })),
        p.foes,
        p.wolves,
      );
      await p.dressed();
      for (const f of p.foes.rules.all) if (f.kind.body === 'humanoid') p.turn(f, 180);
      p.run(2);
      const count = p.foes.rules.all.length + p.wolves.rules.all.length;
      const half = (x: number): View => ({
        eye: [x0 + x, y0 - 19, 4.5],
        at: [x0 + x, y0 + 2, 0.9],
        fov: 34,
        shadow: 24,
      });
      await write(
        'dozen',
        [await p.shoot(half(-8.2)), await p.shoot(half(3.6))],
        [
          `${count} drawn up round the människa, the left half: ${p.foes.summary ?? ''}; ` +
            `rules ${p.foes.ms.toFixed(3)} ms, figures ${p.foes.viewMs.toFixed(2)} ms a frame, ` +
            `${p.foes.triangles} triangles of foes`,
          'the right half',
        ],
      );
      p.close();
    },

    async rageddozen() {
      // The dozen in the open, all of them on the människa, and the two bärsärkar roused.
      const [x0, y0] = [-70, -66];
      const p = await open(x0, y0, 0);
      const round = [
        [-7, 7],
        [0.5, 7],
        [5, 6],
        [-3.5, 6],
        [8, 8],
        [3, 9],
      ];
      startFoes(
        dozenAsks().map((a, i) => ({ ...a, at: { x: x0 + round[i][0], y: y0 + round[i][1] } })),
        p.foes,
        p.wolves,
      );
      await p.dressed();
      const both = p.foes.rules.all.filter((f) => f.kind.id === 'barsark');
      const twins: ShapeTwin[] = [];
      for (const f of both) twins.push(await p.shaped(f));
      const view: View = {
        eye: [x0 - 1, y0 - 9.5, 4.2],
        at: [x0, y0 + 2.5, 1],
        fov: 44,
        shadow: 16,
      };
      const tiles: Buffer[] = [];
      const notes: string[] = [];
      const snap = async (what: string) => {
        tiles.push(await p.shoot(view));
        const bears = twins.map((t) => `${(100 * t.blend).toFixed(0)}%`).join(' and ');
        notes.push(
          `${what}: ${p.foes.summary ?? ''}; bears ${bears}; rules ${p.foes.ms.toFixed(2)} ms, ` +
            `figures ${p.foes.viewMs.toFixed(2)} ms, ${p.foes.triangles} triangles of foes`,
        );
      };
      p.run(0.2);
      await snap('placed');
      for (const f of both) p.strike(f, Math.ceil(f.fighter.health - 0.55 * f.fighter.spec.health));
      p.until('a roar', () => both.some((f) => f.mood === 'rouse'), 8);
      p.run(FOES.rage.turn + 0.1);
      await snap('a roar, just after the turn');
      p.until('both raging', () => both.every((f) => f.mood === 'rage'), 12);
      p.run(0.6);
      await snap('both raging');
      p.run(2);
      await snap('2 s later');
      await write('dozen-raging', tiles, notes, 2);
      p.close();
    },

    async spots() {
      // The dozen where the page puts it: a tile a spot, from 16 m to its south.
      const s = ground.layout.spawn;
      const p = await open(s.x, s.y, 0);
      p.foes.rules.quiet(1e6);
      p.wolves.rules.quiet(1e6);
      startFoes(dozenAsks(), p.foes, p.wolves);
      await p.dressed();
      p.run(2);
      const tiles: Buffer[] = [];
      const notes: string[] = [];
      for (const [name, at] of Object.entries(PROVING_FOE_SPOTS)) {
        // The dozen's own spots; those of the other peoples' bands are `bands`, and
        // a bärsärk of each people is in `VIEWS=bear.sizes` of the figure preview.
        if (name === 'campEdge') continue;
        if ([...PROVING_ROVARE, ...PROVING_BARSARK].some((q) => q.x === at.x && q.y === at.y))
          continue;
        // The camp's picture takes in the troll at its edge.
        const camp = name === 'camp';
        const x = camp ? at.x - 7 : at.x;
        const y = camp ? at.y + 4 : at.y;
        const far = camp ? 27 : 17;
        tiles.push(
          await p.shoot({
            eye: [x + 5, y - far, 0.35 * far],
            at: [x, y, 0.8],
            fov: 34,
            shadow: far,
          }),
        );
        const here = p.foes.rules.groups
          .filter((g) => {
            const h = ground.local(g.home);
            return Math.hypot(h.x - x, h.y - y) < far - 3;
          })
          .map((g) => `${g.size} ${g.kind.id}${g.people?.id === 'troll' ? ' (troll)' : ''}`);
        if (name === 'den') here.push(`${p.wolves.rules.all.length} of the jättevarg's pack`);
        notes.push(`${name} (${at.x}, ${at.y}): ${here.join(', ')}`);
      }
      await write('dozen-spots', tiles, notes);
      p.close();
    },

    async animals() {
      // Each animal beside the människa: as it grazes, and as it attacks who struck it (WP-3.22c).
      const s = ground.layout.spawn;
      const calm: Buffer[] = [];
      const angry: Buffer[] = [];
      const notes: string[] = [];
      for (const beast of BEAST_IDS) {
        const p = await open(s.x, s.y, 0);
        const pack = p.wolves.rules.spawn(ground.direction(s.x + 2.2, s.y + 2.5), 1, {
          beast,
          range: 1,
        });
        const w = pack.wolves[0]!;
        await p.dressed();
        w.controller.heading = 1.2;
        p.run(1.2);
        const view: View = {
          eye: [s.x + 1, s.y - 7.5, 1.7],
          at: [s.x + 1.2, s.y + 1, 0.9],
          fov: 36,
        };
        calm.push(await p.shoot(view));
        p.combat.pose(PLAYER, p.player.feet, 0);
        p.tick([{ type: 'hit', time: p.combat.time, id: PLAYER, target: w.id } as CombatEvent]);
        p.until('an attack', () => p.events.some((e) => e.type === 'hit' && e.id === w.id), 12);
        angry.push(await p.shoot(view));
        notes.push(`${w.fighter.spec.name}: ${w.n.size} of a wolf's size`);
        p.close();
      }
      await write('animals', [...calm, ...angry], notes, BEAST_IDS.length);
    },

    async shape() {
      // One fight, seen twice: a figure is posed and drawn for the eye that last saw it.
      for (const name of ['near', 'far']) await shapes(name);
    },

    async shapefall() {
      // Struck down in its rage: out of the shape as it falls.
      const p = await open(-78, -7, 0);
      p.foes.spawnAt(RAGES, -78, OFF, { count: 1, people: 'human' });
      await p.dressed();
      const f = p.foes.rules.all[0];
      const view = p.foes.entries.get(f.id)!.view as FoeFigure;
      await p.shaped(f);
      p.until('the chase', () => f.n.atOnce === true || f.state === 'chase', 6);
      if (!f.n.atOnce) p.strike(f, Math.ceil(f.fighter.health - 0.55 * f.fighter.spec.health));
      p.until('the rage', () => f.mood === 'rage', 9);
      p.run(1.2);
      const y = (p.at(f).y - 7) / 2;
      const tiles: Buffer[] = [];
      const notes: string[] = [];
      const snap = async (what: string) => {
        tiles.push(await p.shoot({ eye: [-73, y - 1.2, 1.7], at: [-78, y, 1.0], fov: 44 }));
        notes.push(`${what}: ${says(p, f)}`);
      };
      await snap('raging');
      p.strike(f, 999);
      for (const at of [0.15, 0.35, 0.5, 0.65, 0.8, 1.1, 1.6, 2, 2.4, 2.8, 3.2]) {
        p.until(`${at} s after`, () => p.foes.rules.time - f.diedAt >= at - 1e-6 || view.done, 5);
        await snap(`${at} s after the blow`);
      }
      await write(`${OF}shape-fall`, tiles, notes, 6);
      p.close();
    },

    async hamnfight() {
      for (const people of (env.PEOPLE ?? 'vatte,human,troll').split(',')) {
        const p = await open(-78, -7, 0);
        p.foes.spawnAt(RAGES, -78, OFF, { count: 1, people });
        await p.dressed();
        const f = p.foes.rules.all[0];
        const view = p.foes.entries.get(f.id)!.view as FoeFigure;
        const twin = await p.shaped(f);
        const tiles: Buffer[] = [];
        const notes: string[] = [];
        // The two of them from the side, whoever is the taller.
        const snap = async (what: string) => {
          const tall = Math.max(1.9, 1.15 * f.appearance!.height);
          const y = (p.at(f).y - 7) / 2;
          const far = 2.1 + 2 * tall;
          tiles.push(
            await p.shoot({
              eye: [-78 + far, y - 0.25 * far, 0.75 * tall + 0.4],
              at: [-78, y + 0.12 * tall, 0.52 * tall],
              fov: 36,
            }),
          );
          notes.push(`${what}: ${says(p, f)}, ${twin.figure.animator.state.actionClip ?? '-'}`);
        };
        const mine = (type: CombatEvent['type']) => () =>
          p.events.some((e) => e.type === type && 'id' in e && e.id === f.id);
        const into = async (from: number, at: number, what: string) => {
          p.until(what, () => p.foes.rules.time - from >= at - 1e-6, 40);
          await snap(what);
        };
        if (f.n.atOnce) {
          p.run(0.5);
          await snap('calm');
        } else {
          p.until('the chase', () => f.state === 'chase', 6);
          p.until('close by', () => p.at(f).y < -3, 9);
          await snap('calm, coming');
          p.until('a hit', mine('hit'));
          p.run(0.05);
          await snap('a plain blow has landed, calm');
          p.strike(f, Math.ceil(f.fighter.health - 0.55 * f.fighter.spec.health));
        }
        p.until('the roar', () => f.mood === 'rouse', 6);
        const roar = f.moodSince;
        for (const at of [0.4, 0.8, 1.05, 1.25, 1.5]) await into(roar, at, `the roar, ${at} s in`);
        p.until('the rage', () => f.mood === 'rage', 3);
        for (const strikes of ['one', 'both']) {
          p.until(`a hit with ${strikes}`, () => {
            const both = twin.figure.animator.blow?.markers.strikes === 'both';
            return mine('hit')() && both === (strikes === 'both');
          });
          const hit = p.events.find((e) => e.type === 'hit' && e.id === f.id);
          const told = hit?.type === 'hit' ? `${hit.critical ? 'critical ' : ''}${hit.amount}` : '';
          const what = `${told}, ${strikes}`;
          const since = p.foes.rules.time;
          for (const at of strikes === 'one' ? [0.05, 0.12] : [0.05, 0.12, 0.22])
            await into(since, at, `${what}, ${at} s after`);
        }
        p.until('spent', () => f.mood === 'spent', FOES.rage.shape.lasts + 4);
        await into(f.moodSince, 0.5, 'spent, 0.5 s in');
        p.run(0.8);
        await snap('spent, itself again');
        if (view.twin!.beast) throw new Error('it is a beast still');
        await write(`${OF}hamnfight-${people}`, tiles, notes, 7);
        p.close();
      }
    },

    async brandish() {
      for (const people of (env.PEOPLE ?? 'vatte,human,troll').split(',')) {
        const p = await open(-78, -7, 0);
        p.foes.spawnAt(RAGES, -78, OFF, { count: 1, people });
        await p.dressed();
        const f = p.foes.rules.all[0];
        const twin = await p.shaped(f);
        const tall = f.appearance!.height;
        const near: Buffer[] = [];
        const far: Buffer[] = [];
        const notes: string[] = [];
        // From before it and beside the människa, whole with its weapons up; and as from 5 m.
        const snap = async (what: string) => {
          const { x, y } = p.at(f);
          const from = (d: number, fov: number): View => ({
            eye: [x + 0.62 * d, y - 0.78 * d, 0.5 * tall + 0.45],
            at: [x, y, 0.72 * tall],
            fov,
          });
          near.push(await p.shoot(from(1 + 2.1 * tall, 40)));
          far.push(await p.shoot(from(Math.max(5, 2.6 * tall), 60)));
          const { actionClip, actionTime } = twin.figure.animator.state;
          const beast = `${f.hamn!.id} ${(100 * twin.blend).toFixed(0)}%, ${actionClip ?? '-'}`;
          notes.push(`${what}: ${says(p, f)}; ${beast} at ${actionTime.toFixed(2)} s`);
        };
        provoke(p, f);
        p.until('the roar', () => f.mood === 'rouse', 6);
        const roar = f.moodSince;
        const at = (env.AT ?? '0.3,0.55,0.7,0.8,0.9,1,1.1,1.2,1.3,1.4,1.5,1.6,1.7,1.8,1.9,2')
          .split(',')
          .map(Number);
        for (const t of at) {
          p.until(`${t} s in`, () => p.foes.rules.time - roar >= t - 1e-6, 4);
          await snap(`${t} s into the roar`);
        }
        const wide = Number(env.WIDE ?? 8);
        await write(`${OF}brandish-${people}`, near, notes, wide);
        await write(`${OF}brandish-${people}-5m`, far, notes, wide);
        p.close();
      }
    },

    async blows() {
      // Three blows in a row of its rage, a twentieth of a second at a time.
      for (const people of (env.PEOPLE ?? 'vatte,human,troll').split(',')) {
        const p = await open(-78, -7, 0);
        p.foes.spawnAt(RAGES, -78, OFF, { count: 1, people });
        await p.dressed();
        const f = p.foes.rules.all[0];
        const twin = await p.shaped(f);
        const tiles: Buffer[] = [];
        const notes: string[] = [];
        provoke(p, f);
        p.until('the rage', () => f.mood === 'rage', 9);
        p.run(1.5);
        const winds = () => p.events.some((e) => e.type === 'windup' && e.id === f.id);
        p.until('a wind-up', winds);
        const tall = Math.max(1.9, 1.15 * f.appearance!.height);
        const y = (p.at(f).y - 7) / 2;
        const far = 2.1 + 2 * tall;
        const from = p.foes.rules.time;
        const step = Number(env.STEP ?? 0.05);
        let begun = 0;
        for (let k = 0; ; k++) {
          const what: string[] = [];
          while (p.foes.rules.time - from < k * step - 1e-6) {
            p.tick();
            for (const e of p.events)
              if ('id' in e && e.id === f.id && (e.type === 'hit' || e.type === 'windup')) {
                what.push(e.type);
                if (e.type === 'windup') begun++;
              }
          }
          // Until the fourth begins.
          if (begun >= 3 || k > 70) break;
          tiles.push(
            await p.shoot({
              eye: [-78 + far, y - 0.25 * far, 0.75 * tall + 0.4],
              at: [-78, y + 0.12 * tall, 0.52 * tall],
              fov: 36,
            }),
          );
          const { actionClip, actionTime } = twin.figure.animator.state;
          notes.push(
            `${(k * step).toFixed(2)} s: ${actionClip ?? '-'} ${actionTime.toFixed(2)} ${what.join(', ')}`,
          );
        }
        await write(`${OF}blows-${people}`, tiles, notes, Number(env.WIDE ?? 9));
        p.close();
      }
    },

    async charge() {
      // The whole opening of one of each of `PEOPLE` that charges (WP-2.170): the roar, the change,
      // the charge and its first blow, from beside its way, and as the player's own camera has it.
      const step = Number(env.STEP ?? 0.05);
      const off = Number(env.FAR ?? 15);
      for (const people of (env.PEOPLE ?? 'vatte,human,troll').split(',')) {
        const p = await open(-78, 5 - off, 0, env.ARMS);
        p.foes.spawnAt('galtbarsark', -78, 5, { count: 1, people });
        await p.dressed();
        const f = p.foes.rules.all[0];
        await p.shaped(f);
        const tall = Math.max(1.9, f.appearance!.height);
        const sides: Buffer[] = [];
        const chases: Buffer[] = [];
        const nears: Buffer[] = [];
        const notes: string[] = [];
        const snap = async (what: string) => {
          const words = `<svg width="${W}" height="${H}"><text x="6" y="24" font-family="sans-serif" font-size="16" font-weight="bold">${what}</text></svg>`;
          const label = [{ input: Buffer.from(words) }];
          const mid = 5 - off / 2;
          const far = Math.max(9, (0.62 * off * H) / W / Math.tan(19 * DEG));
          const here = p.at(f).y;
          const by = 1.6 + 2.2 * tall;
          for (const [to, view] of [
            [
              sides,
              { eye: [-78 + far, mid - 1, 2.6], at: [-78, mid, 0.55 * tall], shadow: off } as View,
            ],
            [
              chases,
              {
                eye: [-78.6, 5 - off - 4.5, 2.85],
                at: [-78, 5 - off + 2.5, 1.45],
                fov: 50,
                shadow: off,
              } as View,
            ],
            [
              nears,
              {
                eye: [-78 + 0.8 * by, here - 0.75 * by, 0.75 * tall],
                at: [-78, here, 0.5 * tall],
              } as View,
            ],
          ] as const)
            to.push(
              await sharp(await p.shoot(view))
                .composite(label)
                .png()
                .toBuffer(),
            );
          const { x, y } = p.at(f);
          notes.push(`${what}: ${says(p, f)}, at ${x.toFixed(1)}, ${y.toFixed(1)}`);
        };
        const told = (type: CombatEvent['type']) => () =>
          p.events.some((e) => e.type === type && 'id' in e && e.id === f.id);
        // From further than it sees, a scratch has it know.
        if (off > 17) p.strike(f, 1);
        p.until('the roar', () => f.mood === 'rouse', 9);
        const roar = f.moodSince;
        for (const at of [0.3, 0.7, 0.9, 1.2, 1.5]) {
          p.until(`${at} s`, () => p.foes.rules.time - roar >= at - 1e-6, 3);
          await snap(`roar ${at} s`);
        }
        p.until('the charge', told('charge'), 6);
        const from = p.combat.time;
        let there = Infinity;
        let hit = Infinity;
        for (let k = 0; k * step < Math.min(there + 1.2, hit + 0.35); k++) {
          while (p.combat.time - from < k * step - 1e-6) {
            p.tick();
            if (told('chargeEnd')()) there = p.combat.time - from;
            if (told('hit')()) hit = Math.min(hit, p.combat.time - from);
          }
          const t = k * step;
          await snap(`${t.toFixed(2)} s${t >= hit ? ' hit' : t >= there ? ' there' : ''}`);
        }
        await write(`charge-${people}`, sides, notes, Number(env.WIDE ?? 5));
        await write(`charge-${people}-chase`, chases, notes, Number(env.WIDE ?? 5));
        await write(`charge-${people}-near`, nears, notes, Number(env.WIDE ?? 5));
        p.close();
      }
    },

    async fight() {
      const arms = env.ARMS ?? 'sword';
      const kind = env.KIND && isFoeKind(env.KIND) ? env.KIND : 'barsark';
      const step = Number(env.STEP ?? 0.1);
      for (const people of (env.PEOPLE ?? 'human').split(',')) {
        const p = await open(-78, -7, 0, arms);
        p.foes.spawnAt(kind, -78, 5, { count: 1, people });
        await p.dressed();
        const f = p.foes.rules.all[0];
        if (!f.appearance) throw new Error(`fight: a ${kind} has no body on two legs`);
        if (f.hamn) await p.shaped(f);
        // By day it lies where it is until it is come near to, or struck.
        if (kind === 'draug') p.strike(f, 1);
        const tall = Math.max(1.9, 1.15 * f.appearance.height);
        const far = 2.1 + 2 * tall;
        const tiles: Buffer[] = [];
        const notes: string[] = [];
        p.combat.select(PLAYER, f.id);
        p.until('a blow', () => p.events.some((e) => e.type === 'windup'), 20);
        const from = p.combat.time;
        let after = 0;
        for (let k = 0; k < 400 && after < 8; k++) {
          const told: string[] = [];
          while (p.combat.time - from < k * step - 1e-6) {
            // Held already, the same again would let it go.
            const free = p.player.held === null && p.combat.check(PLAYER, STYLE) === null;
            if (env.STRIKE !== '0' && free) p.combat.use(PLAYER, STYLE);
            p.tick();
            for (const e of p.events)
              if (e.type === 'hit') {
                const who = e.id === PLAYER ? 'player' : 'foe';
                const style = e.ability === 'auto' ? '' : ` ${e.ability}`;
                const part = e.style ? ` (${e.style})` : '';
                told.push(`${who}${style} ${e.amount}${part}${e.critical ? ' critical' : ''}`);
              }
          }
          // To a fall, or until one of them has run.
          if (p.player.dead || f.fighter.dead || f.state === 'flee') after++;
          const y = (Math.min(-3, p.at(f).y) - 7) / 2;
          const picture = await p.shoot({
            eye: [-78 + far, y - 0.25 * far, 0.75 * tall + 0.4],
            at: [-78, y + 0.12 * tall, 0.52 * tall],
            fov: 36,
          });
          const share = p.combat.swingShare(PLAYER);
          const words = `${(k * step).toFixed(1)} s ${told.join(', ')}`;
          const { held } = p.player;
          const line = held ? heldColor(held) : '#ffb347';
          const over = `<svg width="${W}" height="${H}"><rect width="${share * W}" height="5" fill="${line}"/>
            <text x="6" y="24" font-family="sans-serif" font-size="16" font-weight="bold">${words}</text></svg>`;
          tiles.push(
            await sharp(picture)
              .composite([{ input: Buffer.from(over) }])
              .png()
              .toBuffer(),
          );
          if (told.length > 0)
            notes.push(`${words}: player ${p.player.health}, foe ${f.fighter.health}`);
        }
        await write(
          `fight-${arms}-${kind}${f.people ? `-${people}` : ''}${STYLES === 'swing' ? `-swing-${STYLE}` : ''}`,
          tiles,
          notes,
          Number(env.WIDE ?? 12),
        );
        p.close();
      }
    },

    async runner() {
      const arms = env.ARMS ?? 'sword';
      const kind = env.KIND && isFoeKind(env.KIND) ? env.KIND : 'rovare';
      const step = Number(env.STEP ?? 0.05);
      for (const people of (env.PEOPLE ?? 'human').split(',')) {
        const p = await open(-78, -7, 0, arms);
        p.foes.spawnAt(kind, -78, 5, { count: 1, people });
        await p.dressed();
        const f = p.foes.rules.all[0];
        if (!f.appearance) throw new Error(`runner: a ${kind} has no body on two legs`);
        if (f.hamn) await p.shaped(f);
        if (kind === 'draug') p.strike(f, 1);
        const tall = Math.max(1.9, 1.15 * f.appearance.height);
        const tiles: Buffer[] = [];
        const notes: string[] = [];
        const said = (type: 'windup' | 'hit') =>
          p.events.some((e) => e.type === type && e.id === f.id);
        for (let blow = 1; blow <= Number(env.BLOWS ?? 3); blow++) {
          p.until('a blow', () => said('windup'), 20);
          const from = p.combat.time;
          p.runsFrom = f;
          let landed = Infinity;
          // Until a quarter of a second after it has landed.
          for (let k = 0; k * step < landed + 0.25; k++) {
            while (p.combat.time - from < k * step - 1e-6) {
              p.tick();
              if (!said('hit')) continue;
              landed = p.combat.time - from;
              p.player.health = p.player.spec.health;
              const off = p.combat.distance(f.fighter, p.player);
              notes.push(`blow ${blow}: lands ${landed.toFixed(2)} s on, ${off.toFixed(2)} m off`);
            }
            const [a, b] = [p.at(f), ground.local(p.player.feet)];
            const [x, y] = [(a.x + b.x) / 2, (a.y + b.y) / 2];
            // Both in the picture, however far the player has got.
            const apart = Math.hypot(a.x - b.x, a.y - b.y);
            const picture = await p.shoot({
              eye: [x + Math.max(2.6 * tall + 2, 1.3 * apart + 3), y, 0.6 * tall + 0.4],
              at: [x, y, 0.45 * tall],
              fov: 44,
            });
            const words = `${(k * step).toFixed(2)} s${k * step >= landed ? ' landed' : ''}`;
            const over = `<svg width="${W}" height="${H}"><text x="6" y="24" font-family="sans-serif" font-size="16" font-weight="bold">${words}</text></svg>`;
            const label = [{ input: Buffer.from(over) }];
            tiles.push(await sharp(picture).composite(label).png().toBuffer());
          }
          p.runsFrom = null;
        }
        const who = `${kind}${f.people ? `-${people}` : ''}`;
        await write(
          `runner-${who}`,
          tiles,
          notes,
          Number(env.WIDE ?? Math.round(tiles.length / 3)),
        );
        p.close();
      }
    },

    async stagfight() {
      // A huskarl of each of `PEOPLE`, badly hurt, who turns into a stag as it fights on.
      for (const people of (env.PEOPLE ?? 'vatte,human,troll').split(',')) {
        const p = await open(-78, -7, 0);
        p.foes.spawnAt('huskarl', -78, OFF, { count: 1, people });
        await p.dressed();
        const f = p.foes.rules.all[0];
        const twin = await p.shaped(f);
        const tiles: Buffer[] = [];
        const notes: string[] = [];
        const tall = Math.max(1.9, 1.15 * f.appearance!.height);
        const tick = () => {
          p.tick();
          p.player.health = p.player.spec.health;
        };
        const snap = async (what: string) => {
          const y = (p.at(f).y - 7) / 2;
          const far = 2.1 + 2 * tall;
          tiles.push(
            await p.shoot({
              eye: [-78 + far, y - 0.25 * far, 0.75 * tall + 0.4],
              at: [-78, y + 0.12 * tall, 0.52 * tall],
              fov: 36,
            }),
          );
          const health = `${f.fighter.health.toFixed(0)} of ${f.fighter.full.toFixed(0)}`;
          const clip = twin.figure.animator.state.actionClip ?? '-';
          const beast = `stag ${(100 * twin.blend).toFixed(0)}%`;
          notes.push(`${what}: ${says(p, f)}, ${health} health; ${beast}, ${clip}`);
        };
        p.until('the chase', () => f.state === 'chase', 6);
        p.until('close by', () => p.at(f).y < -3, 9);
        await snap('coming');
        p.until('a hit', () => p.events.some((e) => e.type === 'hit' && e.id === f.id));
        await snap('its blow has landed');
        const left = FOES.huskarl.below * f.fighter.spec.health;
        p.strike(f, Math.ceil(f.fighter.health - left));
        p.until('the bellow', () => f.mood === 'rouse', 6);
        const from = p.foes.rules.time;
        const at = (env.AT ?? '0.2,0.45,0.6,0.7,0.8,0.95,1.1,1.3,1.5,1.8,2.2,2.6,3,3.4,3.8,4.2')
          .split(',')
          .map(Number);
        for (const t of at) {
          while (p.foes.rules.time - from < t - 1e-6) tick();
          await snap(`${t} s after`);
        }
        while (f.shape) tick();
        for (let i = 0; i < 60; i++) tick();
        await snap('itself again');
        await write(`stagfight-${people}`, tiles, notes, Number(env.WIDE ?? 7));
        p.close();
      }
    },

    async beside() {
      // One of each of the four who go into a shape, of each of `PEOPLE`, beside the människa.
      const [x0, y0] = [-70, -66];
      const peoples = (env.PEOPLE ?? 'vatte,human,troll').split(',');
      /** As a screen of 1080 lines shows it with the page’s lens of 50 degrees. */
      const lens = 2 * Math.atan((H / 1080) * Math.tan(25 * DEG)) * (180 / Math.PI);
      const pair = async (name: string, who: readonly string[], shaped: boolean) => {
        const gaps = who.map((q) => (q === 'troll' ? 2 : q === 'vatte' ? 0.85 : 1.2));
        const wide = 1.2 + gaps.reduce((a, b) => a + 4 * b, 0);
        let x = x0 - wide / 2;
        const p = await open(x, y0, 180);
        x += 1.2;
        p.foes.rules.quiet(1e6);
        const at: number[] = [];
        who.forEach((people, i) => {
          for (const kind of ['barsark', 'ulvhedin', 'galtbarsark', 'huskarl']) {
            p.foes.spawnAt(kind as FoeAsk['kind'], x, y0, { count: 1, people });
            at.push(x);
            x += gaps[i];
          }
        });
        await p.dressed();
        const { all } = p.foes.rules;
        for (const f of all) await p.shaped(f);
        if (shaped) for (const f of all) p.foes.rules.setShape(f, f.hamn);
        p.run(1.6);
        const tall = Math.max(...all.map((f) => f.appearance!.height), 1.8);
        const tiles: Buffer[] = [];
        const notes: string[] = [];
        const face = async (deg: number, far: number, fov: number, what: string) => {
          all.forEach((f, i) => {
            f.controller.place(ground.direction(at[i], y0), deg * DEG);
            f.controller.body.settle();
          });
          p.run(0.1);
          const mid = x0 - 0.3;
          tiles.push(
            await p.shoot({
              eye: [mid, y0 - far, 1.75],
              at: [mid, y0, 0.5 * tall],
              fov,
              shadow: 9,
            }),
          );
          notes.push(`${what}: ${all.map((f) => `${f.variant} ${f.hamn!.fur}`).join(', ')}`);
        };
        const near = 4;
        const fit = (2 * Math.atan(Math.max((wide / 2 / near) * (H / W), tall / 1.7 / near))) / DEG;
        await face(180, near, Math.min(75, fit), `${near} m, from before`);
        await face(115, near, Math.min(75, fit), `${near} m, from the side`);
        await face(180, 30, lens, '30 m, as on a screen of 1080 lines');
        await face(115, 30, lens, '30 m, from the side');
        await write(`beside-${name}`, tiles, notes, 2);
        p.close();
      };
      for (const q of peoples) {
        await pair(`calm-${q}`, [q], false);
        await pair(`shapes-${q}`, [q], true);
      }
    },

    async rage() {
      const p = await open(-78, -7, 0);
      p.foes.spawnAt(RAGES, -78, OFF, { count: 1, people: 'human' });
      await p.dressed();
      const f = p.foes.rules.all[0];
      await p.shaped(f);
      const view = side(-78, -7, 7.4, 2, 1.6);
      const tiles: Buffer[] = [];
      const near: Buffer[] = [];
      const notes: string[] = [];
      // From the side, and near its face from before it, past the weapons.
      const snap = async (what: string) => {
        tiles.push(await p.shoot(view));
        const { x, y } = p.at(f);
        const k = f.capsule.height / 1.75;
        const eye = [x - 1.5 * k, y - 1.7 * k, 1.6 * k] as const;
        near.push(await p.shoot({ eye, at: [x, y - 0.2, 1.3 * k], fov: 32 }));
        notes.push(`${what}: ${says(p, f)}`);
      };
      p.until('the chase', () => f.state === 'chase', 6);
      p.until('a wind-up', () => p.events.some((e) => e.type === 'windup' && e.id === f.id), 12);
      p.run(0.3);
      await snap('a blow coming, calm (the ring fills)');
      // Under 60% of its health it roars.
      p.strike(f, Math.ceil(f.fighter.health - 0.55 * f.fighter.spec.health));
      p.until('the roar', () => f.mood === 'rouse', 6);
      p.run(0.3);
      await snap('the roar, 0.3 s in: its breath');
      p.run(0.5);
      await snap('the roar, 0.8 s in');
      p.run(0.7);
      await snap('the roar, 1.5 s in');
      p.until('the rage', () => f.mood === 'rage', 3);
      p.run(0.1);
      await snap('the rage, 0.1 s in');
      p.run(0.75);
      await snap('the rage, 0.85 s in');
      p.until('a wind-up in the rage', () =>
        p.events.some((e) => e.type === 'windup' && e.id === f.id),
      );
      p.run(0.3);
      await snap('a blow coming in the rage');
      p.until('spent', () => f.mood === 'spent', FOES.rage.shape.lasts + 2);
      p.run(1);
      await snap('spent');
      await write(`${RAGES}-rage`, tiles, notes, 4);
      await write(`${RAGES}-rage-near`, near, notes, 4);
      p.close();
    },

    async draug() {
      const r = spotOf('draug')!;
      // 6 m from the ruin's middle: inside the 8 m at which it wakes by day.
      const p = await open(r.x, r.y - 6, 0);
      p.foes.rules.quiet(1e6);
      p.foes.spawnAt('draug', r.x, r.y, { count: 1 });
      await p.dressed();
      const f = p.foes.rules.all[0];
      const view: View = { eye: [r.x + 11, r.y - 8.5, 3], at: [r.x, r.y - 3, 0.9], fov: 36 };
      const tiles: Buffer[] = [];
      const notes: string[] = [];
      const snap = async (what: string) => {
        tiles.push(await p.shoot(view));
        notes.push(`${what}: ${says(p, f)}`);
      };
      p.run(1);
      await snap('dormant in its ruin, by day');
      p.foes.rules.quiet(0);
      p.until('the rise', () => f.state === 'rise', 3);
      p.run(0.4);
      await snap('the rise, 0.4 s in (the ring)');
      p.run(0.7);
      await snap('the rise, 1.1 s in');
      p.until('the chase', () => f.state === 'chase', 3);
      p.run(0.8);
      await snap('afoot, 0.8 s after the rise');
      p.until('a wind-up', () => p.events.some((e) => e.type === 'windup' && e.id === f.id), 12);
      p.run(0.7);
      await snap('its blow coming, 0.7 s of 1 s');
      p.run(1.2);
      p.strike(f, 999);
      p.run(0.3);
      await snap(`fallen, 0.3 s of ${FOES.draug.dissolve} s`);
      p.run(0.6);
      await snap('0.9 s');
      p.run(0.6);
      await snap('1.5 s');
      await write('draug', tiles, notes, 4);
      p.close();
    },

    async night() {
      // The page's Night: the draugar are afoot in their ruin without anybody near.
      const r = spotOf('draug')!;
      const p = await open(r.x + 3, r.y - 16, 0);
      p.foes.spawnAt('draug', r.x, r.y, { count: 2 });
      await p.dressed();
      const view: View = { eye: [r.x + 9, r.y - 22, 3.2], at: [r.x, r.y - 4, 0.9], fov: 36 };
      const tiles: Buffer[] = [];
      const notes: string[] = [];
      const tell = () => p.foes.rules.all.map((f) => says(p, f)).join('; ');
      p.run(1.5);
      tiles.push(await p.shoot(view));
      notes.push(`by day, the människa 16 m off: ${tell()}`);
      const { night, day } = PROVING_LIGHT;
      p.foes.night = true;
      sun.color.set(night.color);
      sun.intensity = night.light;
      stage.renderer.toneMappingExposure = night.exposure;
      p.run(3.5);
      tiles.push(await p.shoot(view));
      notes.push(`by night, 3.5 s on: ${tell()}`);
      sun.color.set(day.color);
      sun.intensity = day.light;
      stage.renderer.toneMappingExposure = day.exposure;
      await write('night', tiles, notes);
      p.close();
    },

    async fall() {
      const c = spotOf('rovare')!;
      const p = await open(c.x, c.y - 12, 0);
      p.foes.spawnAt('rovare', c.x, c.y, { count: 2 });
      await p.dressed();
      const [f, other] = p.foes.rules.all;
      const view = side(c.x, c.y - 12, 7.5, 2.1);
      const tiles: Buffer[] = [];
      const notes: string[] = [];
      const snap = async (what: string) => {
        tiles.push(await p.shoot(view));
        notes.push(`${what}: ${says(p, f)}; the other ${says(p, other)}`);
      };
      p.until('the shout', () => f.state === 'alert' || other.state === 'alert', 8);
      p.run(0.4);
      tiles.push(await p.shoot({ eye: [c.x + 7, c.y - 6, 2.4], at: [c.x, c.y, 0.9], fov: 34 }));
      notes.push(`the shout at the camp: ${says(p, f)}; the other ${says(p, other)}`);
      p.until('a wind-up', () => p.events.some((e) => e.type === 'windup' && e.id === f.id), 14);
      p.run(0.35);
      await snap('two rövare at the människa, a blow coming');
      p.run(0.4);
      p.strike(f, 999);
      for (const t of [0.3, 0.9, 1.8, 2.4, 2.8]) {
        p.until(`${t} s after the fall`, () => p.foes.rules.time - f.diedAt >= t - 1e-6, 4);
        await snap(`fallen ${t} s of ${f.n.gone} s`);
      }
      p.run(0.4);
      await snap('after it has left the fight');
      await write('rovare-fall', tiles, notes, 4);
      p.close();
    },

    async troll() {
      const c = spotOf('rovare', 'troll')!;
      const p = await open(c.x, c.y - 12, 0);
      p.foes.spawnAt('rovare', c.x, c.y, { count: 1, people: 'troll' });
      await p.dressed();
      const f = p.foes.rules.all[0];
      const view = side(c.x, c.y - 12, 10.5, 2.8);
      const tiles: Buffer[] = [];
      const notes: string[] = [];
      const snap = async (what: string) => {
        tiles.push(await p.shoot({ ...view, at: [c.x, c.y - 9.9, 1.4] }));
        notes.push(`${what}: ${says(p, f)}`);
      };
      p.until('a wind-up', () => p.events.some((e) => e.type === 'windup' && e.id === f.id), 16);
      p.run(0.25);
      await snap('its blow coming, 0.25 s of 0.8 s');
      p.run(0.4);
      await snap('0.65 s of 0.8 s');
      p.run(0.3);
      await snap('the blow, 0.15 s after it landed');
      p.strike(f, 999);
      p.run(1);
      await snap('fallen 1 s');
      await write('troll', tiles, notes);
      p.close();
    },

    async bjara() {
      const c = spotOf('bjara')!;
      const p = await open(c.x + 14, c.y, 270);
      p.foes.rules.quiet(1e6);
      p.foes.spawnAt('bjara', c.x, c.y);
      const f = p.foes.rules.all[0];
      const tiles: Buffer[] = [];
      const notes: string[] = [];
      const snap = async (what: string, far = 1.9) => {
        const at = p.at(f);
        const over = f.controller.height - ground.elevation;
        tiles.push(
          await p.shoot({
            eye: [at.x + 0.75 * far, at.y - far, over + 0.55 * far],
            at: [at.x, at.y, over + 0.17],
            fov: 30,
            shadow: 4,
          }),
        );
        notes.push(`${what}: ${f.state}, ${f.speed.toFixed(1)} m/s`);
      };
      p.until('a hop', () => f.speed > 0.8, 30);
      p.run(0.12);
      await snap('roaming its field, a hop');
      // The människa within 10 m, in sight: it runs.
      const at = p.at(f);
      p.place(at.x + 6, at.y, 270);
      p.foes.rules.quiet(0);
      p.until('the flight', () => f.state === 'flee', 3);
      p.run(0.12);
      await snap('the flight begins: it curls up');
      p.run(0.6);
      await snap('the ball of yarn, rolling');
      p.until('the watch', () => f.state === 'watch', 10);
      p.run(0.8);
      await snap('it stops to watch');
      // A blow that leaves it standing corners it.
      p.place(p.at(f).x + 1.2, p.at(f).y, 270);
      p.strike(f, 5);
      p.until('cornered', () => f.state === 'cornered', 2);
      p.until(
        'its bite coming',
        () => p.events.some((e) => e.type === 'windup' && e.id === f.id),
        4,
      );
      p.run(0.3);
      await snap('cornered, its bite coming', 2.6);
      p.strike(f, 999);
      for (const t of [0.15, 0.5, 1.0]) {
        p.until(`${t} s after the blow`, () => p.foes.rules.time - f.diedAt >= t - 1e-6, 3);
        await snap(`unraveling, ${t} s`, 2.2);
      }
      await write('bjara', tiles, notes, 4);
      p.close();
    },
  };

  const only = env.SHOTS?.split(',') ?? Object.keys(shots);
  for (const name of only) {
    const shot = shots[name];
    if (!shot) throw new Error(`no shot "${name}": ${Object.keys(shots).join(', ')}`);
    await shot();
  }
  if (stage.errors.length > 0) throw new Error(`GPU errors:\n${stage.errors.join('\n')}`);
});
