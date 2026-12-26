/**
 * The traces of the styles in the air (WP-2.166), on Dawn: a fighter on the proving ground's grass
 * under the page's lights uses each ability on a människa before it, through the real rules
 * (`Combat`), the animator and the page's own host of the traces (`FightTraces`). Five stills a
 * row, one row a set of arms; a picture for each style, people and light. PNGs into
 * `tools/out/traces/`.
 *
 * Env: OUT= another folder; STYLES=strike,hamstring,secondWind,critical,
 * criticalStrike,auto,swift,swiftStrike,tusk,tuskStrike,tine,tineStrike (critical is a plain blow in
 * the bear's shape, swift one in the wolf's, tusk one in the boar's, tine one in the stag's); RULE=swing the styles go with the swing
 * (WP-2.173); PEOPLE=manniska,…; ARMS=sword,mace.axe,greatsword,staff,bow,none; LIGHT=day,night;
 * CAM=side,chase (behind the fighter, as the page has it); FPS=60 the page's frames; W and H a
 * tile's size; SIZE=full the textures of a desk screen; AT=0.05,0.2 other moments (s after the blow
 * lands, or the use); COST=1 the bands' time a frame on the main thread, for one fighter and for a
 * dozen, no pictures.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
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
import { drawnCapsule } from '../../src/app/character/playerBody';
import { changed } from '../../src/app/character/wardrobe';
import { armedWith } from '../../src/app/proving/armory';
import { FightTraces } from '../../src/app/proving/fightTraces';
import { sharedSurface } from '../../src/app/proving/hero';
import { provingGeometry } from '../../src/app/proving/meshes';
import { PROVING_LIGHT } from '../../src/app/proving/scene';
import { CombatDrive } from '../../src/game/animation';
import { defaultPlayer } from '../../src/game/character/player';
import { shapeNamed } from '../../src/game/character/shapes';
import { Combat, SHAPE_GIFTS } from '../../src/game/combat';
import type { AbilityId, CombatEvent } from '../../src/game/combat';
import { setDrawn } from '../../src/game/items';
import { ProvingGround } from '../../src/game/proving';
import { openAssets, openStage } from './figureStage';

const env = process.env;
const OUT = env.OUT ?? join(import.meta.dirname, '../out/traces');
const W = Number(env.W ?? 400);
const H = Number(env.H ?? 380);
const FPS = Number(env.FPS ?? 60);
const list = (v: string | undefined, all: string) => (v ?? all).split(',');

/** Seconds after the blow lands, or after the use of what strikes nobody. */
const MOMENTS: Record<string, number[]> = {
  strike: [-0.05, 0, 0.07, 0.17, 0.3],
  hamstring: [-0.03, 0.03, 0.12, 0.3, 2],
  secondWind: [0.12, 0.4, 0.75, 1.1, 1.38],
  critical: [-0.02, 0.05, 0.12, 0.25, 0.42],
  criticalStrike: [-0.02, 0.05, 0.12, 0.25, 0.42],
  auto: [-0.05, 0, 0.07, 0.17, 0.3],
  swift: [-0.02, 0.03, 0.07, 0.13, 0.22],
  swiftStrike: [-0.02, 0.03, 0.07, 0.17, 0.3],
  tusk: [-0.02, 0.03, 0.08, 0.22, 0.4],
  tuskStrike: [-0.02, 0.03, 0.08, 0.22, 0.4],
  tine: [-0.02, 0.03, 0.08, 0.2, 0.35],
  tineStrike: [-0.02, 0.03, 0.08, 0.2, 0.35],
};
/** The styles whose user is in a shape. */
const SHAPES = [
  ['critical', 'bear'],
  ['swift', 'wolf'],
  ['tusk', 'boar'],
  ['tine', 'stag'],
] as const;
/** At once, or with the swing. */
const RULE = env.RULE === 'swing' ? 'swing' : 'atOnce';
const ON = { x: -70, y: -66 };

it('draws the traces of the styles', async () => {
  mkdirSync(OUT, { recursive: true });
  const stage = await openStage(W, H);
  if (!stage) throw new Error('no GPU adapter');
  const assets = await openAssets(env.SIZE === 'full' ? 'full' : 'touch');
  const ground = new ProvingGround();
  const scene = new Scene();
  const { east, north } = localFrame(ground.origin);
  const sun = new DirectionalLight();
  const hemi = new HemisphereLight(0xc9d8e3, 0x7fa34a, 1.1);
  hemi.position.set(ground.origin.x, ground.origin.y, ground.origin.z);
  scene.add(sun, sun.target, hemi);
  scene.background = new Color('#c9d8e3');
  scene.fog = new Fog(new Color('#c9d8e3'), 80, 600);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.02;
  Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 200 });
  stage.renderer.shadowMap.enabled = true;
  stage.renderer.toneMapping = AgXToneMapping;
  const world = new Group();
  const solid = new Mesh(
    provingGeometry(ground),
    new MeshLambertNodeMaterial({ vertexColors: true }),
  );
  solid.castShadow = solid.receiveShadow = true;
  world.add(solid);
  scene.add(world);
  const sunDir = new Vec3d()
    .addScaled(ground.origin, Math.sin(50 * DEG))
    .addScaled(north, Math.cos(50 * DEG) * Math.cos(220 * DEG))
    .addScaled(east, Math.cos(50 * DEG) * Math.sin(220 * DEG));
  const camera = new PerspectiveCamera(38, W / H, 0.1, 1500);
  const surface = sharedSurface((a) => sceneSurface(a, sun, stage.renderer));
  const vec = (v: Readonly<Vec3d>) => new Vector3(v.x, v.y, v.z);

  /** Two who fight: `n` pairs side by side. */
  const open = async (people: string, arms: string, style: string, n = 1) => {
    const combat = new Combat({ seed: 1983, attempt: 1, styles: RULE });
    const traces = new FightTraces(combat);
    scene.add(traces.traces.group);
    // Without a record of the shape the person strikes as one, as the page has it.
    const worn = SHAPES.find(([start]) => style.startsWith(start));
    const shape = worn ? shapeNamed(worn[1]) : null;
    const base = changed(defaultPlayer(), { people });
    const armed = armedWith(base, arms, assets.catalog);
    if (!armed) throw new Error(`${people} cannot hold ${arms}`);
    const make = async (id: string, x: number, y: number, deg: number, who: typeof armed) => {
      const f = new CharacterFigure(assets, surface(assets), {
        appearance: who.appearance,
        equipment: setDrawn(who.equipment, true),
        ...(shape && id !== 'other' && !id.startsWith('other') ? { shape } : {}),
      });
      await f.ready;
      scene.add(f.object);
      f.drive.stance = 'combat';
      f.drive.drawn = true;
      const feet = ground.point(x, y, 0);
      const up = vec(feet).normalize();
      const ahead = new Vec3d()
        .addScaled(north, Math.cos(deg * DEG))
        .addScaled(east, Math.sin(deg * DEG));
      const front = vec(ahead).addScaledVector(up, -vec(ahead).dot(up)).normalize();
      const side = new Vector3().crossVectors(up, front);
      f.object.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(side, up, front));
      const spec = combat.playerSpec(id, id);
      combat.add({
        ...spec,
        side: id.startsWith('other') ? 'hostile' : 'player',
        health: 1e6,
        ...drawnCapsule(who.appearance, f.inShape),
      } as typeof spec);
      combat.pose(id, feet, deg * DEG);
      const actor = traces.actor(id);
      if (shape && !id.startsWith('other')) {
        // As the shape's clock and the page have it: the shape's mark, and its hits critical or not.
        combat.get(id).critical = SHAPE_GIFTS[shape.id]?.critical ?? true;
        actor.hamn = shape.id;
      }
      return { id, f, feet, acts: new CombatDrive({ id }), actor };
    };
    let tall = 1.8;
    const all: Awaited<ReturnType<typeof make>>[] = [];
    const plain = changed(defaultPlayer(), { weapon: 'none' });
    for (let i = 0; i < n; i++) {
      const x = ON.x + i * 3.5;
      all.push(await make(i ? `me${i}` : 'me', x, ON.y, 0, armed));
      tall = all[2 * i].f.bounds.height;
      const reach = 0.62 * tall + 0.55 + (people === 'troll' ? 0.35 : 0) + (shape ? 0.4 : 0);
      all.push(await make(i ? `other${i}` : 'other', x, ON.y + reach, 180, plain));
      combat.select(all[2 * i].id, all[2 * i + 1].id);
    }
    const events: CombatEvent[] = [];
    const page = {
      combat,
      traces,
      all,
      events,
      ms: 0,
      tick(dt = 1 / FPS) {
        for (const o of all) combat.pose(o.id, o.feet, combat.get(o.id).heading);
        combat.step(dt);
        events.length = 0;
        events.push(...combat.drain());
        traces.frame(dt, events);
        for (const o of all) {
          for (const e of events) o.acts.take(e, o.f.drive, combat.time);
          o.actor.attach(o.f);
          o.actor.stand(o.feet, o.f.object.quaternion);
          o.f.update(dt, { distance: 0, visible: true });
        }
      },
      async shoot(cam: string): Promise<Buffer> {
        const k = Math.max(tall, 1.5) / 1.8 + (shape ? 0.25 : 0);
        const y = ON.y + 0.45 * k;
        const from: [number, number, number] =
          cam === 'chase'
            ? [ON.x + 1.4 * k, ON.y - 5.2 * k, 2.9 * k]
            : [ON.x + 4.4 * k, y + 2 * k, 1.75 * k];
        const eye = ground.point(...from);
        const at = ground.point(ON.x, y, 0.98 * k);
        placeCameraRelative(world, ground.anchor, eye);
        for (const o of all) placeCameraRelative(o.f.object, o.feet, eye);
        traces.place(eye);
        camera.position.set(0, 0, 0);
        camera.up.copy(vec(ground.origin));
        const look = vec(at.clone().sub(eye));
        camera.lookAt(look);
        sun.target.position.copy(look);
        sun.position.copy(vec(sunDir)).multiplyScalar(80).add(look);
        sun.target.updateMatrixWorld();
        stage.renderer.render(scene, camera);
        await stage.finish();
        const file = join(OUT, `.frame-${process.pid}.png`);
        await stage.save(file);
        return sharp(file).toBuffer();
      },
      close() {
        traces.traces.dispose();
        for (const o of all) {
          o.f.dispose();
          o.f.object.removeFromParent();
        }
      },
    };
    for (let i = 0; i < 40; i++) page.tick(1 / 60);
    return page;
  };

  if (env.COST) {
    for (const n of [1, 12]) {
      const p = await open('manniska', 'mace.axe', 'strike', n);
      const { traces } = p.traces;
      const eye = ground.point(ON.x, ON.y - 6, 2);
      const lay: number[] = [];
      let triangles = 0;
      for (let round = 0; round < 6; round++) {
        for (const o of p.all) p.combat.get(o.id).vigor = 100;
        for (let i = 0; i < 12; i++) if (p.all[2 * i]) p.combat.use(p.all[2 * i].id, 'strike');
        for (let k = 0; k < 6.5 * 60; k++) {
          p.tick(1 / 60);
          p.traces.place(eye);
          if (traces.group.visible && traces.ribbons.triangles > 2 && round > 0) {
            lay.push(traces.ms);
            triangles = Math.max(triangles, traces.triangles);
          }
        }
      }
      lay.sort((a, b) => a - b);
      console.log(
        `${n} striking: ${lay.length} frames, bands laid in ${lay[lay.length >> 1].toFixed(3)} ms ` +
          `(95%: ${lay[Math.floor(lay.length * 0.95)].toFixed(3)}), at most ${triangles} triangles`,
      );
      p.close();
    }
    return;
  }

  const arms = list(env.ARMS, 'sword,mace.axe,greatsword,staff');
  for (const style of list(env.STYLES, 'strike,hamstring,secondWind,critical'))
    for (const people of list(env.PEOPLE, 'manniska,dvarg,troll'))
      for (const cam of list(env.CAM, 'side')) {
        const lights = list(env.LIGHT, 'day,night') as ('day' | 'night')[];
        const tiles = new Map<string, Buffer[]>(lights.map((l) => [l, []]));
        const rows = style === 'secondWind' ? arms.slice(0, 1) : arms;
        for (const a of rows) {
          const p = await open(people, a, style);
          const blow = style !== 'secondWind';
          const ability: AbilityId | null = [
            'criticalStrike',
            'swiftStrike',
            'tuskStrike',
            'tineStrike',
          ].includes(style)
            ? 'strike'
            : style === 'strike' || style === 'hamstring'
              ? style
              : null;
          let at = p.combat.time;
          if (ability) p.combat.use('me', ability);
          else if (!blow) p.combat.use('me', 'secondWind');
          if (blow) {
            for (let i = 0; i < 6 * FPS; i++) {
              p.tick();
              const w = p.events.find((e) => e.type === 'windup' && e.id === 'me');
              if (w?.type === 'windup' && (!ability || w.ability === ability)) {
                at = w.time + w.duration;
                break;
              }
            }
          }
          for (const m of env.AT ? env.AT.split(',').map(Number) : MOMENTS[style]) {
            while (p.combat.time < at + m - 1e-6) p.tick();
            for (const l of lights) {
              const { color, light, exposure } = PROVING_LIGHT[l];
              sun.color.set(color);
              sun.intensity = light;
              stage.renderer.toneMappingExposure = exposure;
              tiles.get(l)!.push(await p.shoot(cam));
            }
          }
          p.close();
        }
        for (const [l, t] of tiles) {
          const wide = t.length / rows.length;
          const name = `${style}${RULE === 'swing' ? '-swing' : ''}-${people}-${l}${cam === 'side' ? '' : `-${cam}`}${FPS === 60 ? '' : `-${FPS}fps`}`;
          await sharp({
            create: { width: wide * W, height: rows.length * H, channels: 3, background: '#000' },
          })
            .composite(
              t.map((input, i) => ({
                input,
                left: (i % wide) * W,
                top: Math.floor(i / wide) * H,
              })),
            )
            .png()
            .toFile(join(OUT, `${name}.png`));
          console.log(`${name}.png: ${rows.join(', ')}`);
        }
      }
  if (stage.errors.length) throw new Error(stage.errors.slice(0, 3).join('\n'));
}, 1_800_000);
