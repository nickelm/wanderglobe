/**
 * The crowd bench (P-051): the player and so many others, all equipped and at something, on the
 * yard at the distances of a village square, while the camera walks round among them behind the
 * player. It times each frame by its parts and says whether that is 60 a second. The figures are
 * made a few a frame, as a game would. Those out of the picture whose shadow is out of it as well
 * are left out, as the engine's entity layer does it in the world.
 */
import { Frustum, Matrix4, Sphere, Vector3 } from 'three/webgpu';
import type { WebGPURenderer } from 'three/webgpu';
import { describeAdapter, isSoftwareAdapter } from '@nickelm/wanderglobe/render';
import type { AttackVariant } from '../../../game/animation';
import { everyClip } from '../assets';
import type { CharacterAssets } from '../assets';
import { CharacterFigure } from '../figure';
import { playerBody } from '../playerBody';
import { sceneSurface } from '../material';
import { anyone } from './cast';
import type { Member } from './cast';
import { judge, Series } from './meter';
import type { Spread, Verdict } from './meter';
import { Performer } from './performer';
import { Player } from './program';
import type { Beat, Program } from './program';
import { STAGE } from './stage';
import type { GalleryStage } from './stage';

export const BENCH = {
  /** Figures asked for in a frame while the crowd gathers. */
  perFrame: 2,
  /** Seconds before the clock runs, so that every pipeline and level is there, and measured. */
  warm: 4,
  run: 20,
  /** A slow device goes on until it has so many frames, but not past this (s). */
  frames: 40,
  longest: 90,
  /** The longest step of the crowd's own time (s). */
  step: 0.1,
  /** The yard's middle stretch, where they stand: north of, and how far round it (m). */
  middle: -1,
  radius: 12,
  /** The player's round: its radius (m) and speed (m/s); the camera's place behind (m). */
  round: { radius: 7.5, speed: 2.6 },
  behind: { back: 4.6, up: 2.5, over: 1.35, turn: 2.2 },
  /** Every so many frames the GPU's clock is asked. */
  ask: 4,
} as const;

export interface BenchOptions {
  figures: number;
  seconds: number;
  shadows: boolean;
  cull: boolean;
  /** A level of detail for all, or null. */
  level: number | null;
}

export interface BenchReport {
  kind: 'nornir character crowd';
  when: string;
  build: string;
  adapter: string;
  software: boolean;
  browser: string;
  picture: { width: number; height: number; ratio: number; screenRatio: number };
  options: BenchOptions;
  verdict: Verdict;
  frames: number;
  seconds: number;
  fps: number;
  /** All in ms a frame. */
  frame: Spread;
  cpu: { all: Spread; pose: Spread; palette: Spread; draw: Spread; crowd: Spread };
  gpu: Spread | null;
  /** The yard without its people, for what the scene costs by itself. */
  empty: { draw: Spread | null; gpu: Spread | null };
  /** Means a frame. */
  draws: number;
  triangles: number;
  drawn: number;
  /** Shaders the renderer holds: they must not grow with the crowd. */
  programs: number;
  /** Means of the figures drawn at each level of detail, and of the poses worked out. */
  levels: number[];
  poses: number;
  memory: {
    gpuMB: number;
    texturesMB: number;
    meshesMB: number;
    clipsMB: number;
    pageMB: number | null;
  };
  load: {
    fetchedMB: number;
    assetsMs: number;
    crowdMs: number;
    buildMs: number;
    longestMs: number;
  };
}

interface Someone {
  figure: CharacterFigure;
  performer: Performer;
  player: Player;
  /** The time its animator took in this frame (ms). */
  pose: number;
  moved: boolean;
}

const cue = (label: string, seconds: number, begin: Beat['begin']): Beat => ({
  label,
  seconds,
  begin,
});

/** What the crowd's people are at: a fifth each walk, run, talk, fight and pass the time. */
export function crowdProgram(i: number, m: Member): Program {
  const at = (beats: Beat[]): Program => ({ ground: 'level', beats });
  const turn = Math.PI / 1.5;
  switch (i % 5) {
    case 0:
      return at([
        cue('walk', 5, (p) => Object.assign(p.go, { forward: 1.3, turn: 0 })),
        cue('turn', 1.5, (p) => Object.assign(p.go, { forward: 0.5, turn })),
      ]);
    case 1:
      return at([cue('run round', 60, (p) => Object.assign(p.go, { forward: 3.4, turn: 1.1 }))]);
    case 2:
      return at([
        cue('talk', 20, (p) =>
          p.puppet.drive.events.push({ type: 'life', action: 'talk1', on: true }),
        ),
      ]);
    case 3: {
      const strike = (variant: AttackVariant) =>
        cue(`attack ${variant}`, 1.7, (p) => {
          p.puppet.drive.stance = 'combat';
          p.puppet.drive.events.push({ type: 'attack', windup: 0.45, variant });
        });
      return at([strike(1), strike(2), strike(3)]);
    }
    default:
      return at([
        cue('stand', 3, () => {}),
        cue('greet', 3, (p) =>
          p.puppet.drive.events.push({
            type: 'emote',
            emote: m.people.id.length % 2 ? 'wave' : 'cheer',
          }),
        ),
      ]);
  }
}

/** Where the `i`th stands, in the plan of a sunflower's seeds: even, and never in a line. */
export function place(i: number, count: number): [east: number, north: number, heading: number] {
  const r = BENCH.radius * Math.sqrt((i + 0.35) / count);
  const a = i * 2.399963;
  return [r * Math.sin(a), BENCH.middle + 0.85 * r * Math.cos(a), a * 1.7];
}

const wait = () => new Promise<number>((r) => requestAnimationFrame(r));
const MB = (bytes: number) => Math.round((bytes / 1048576) * 10) / 10;

export class CrowdBench {
  /** Tells how far it is, in words and as a share. */
  onProgress: (words: string, share: number) => void = () => {};
  /** Ends the run early. */
  stop = false;

  private readonly people: Someone[] = [];
  private readonly frustum = new Frustum();
  private readonly matrix = new Matrix4();
  private readonly ball = new Sphere();
  private readonly look = new Vector3();
  private angle = 0;
  private yaw = 0;
  private readonly renderer: WebGPURenderer;

  constructor(
    private readonly stage: GalleryStage,
    private readonly assets: CharacterAssets,
    private readonly options: BenchOptions,
  ) {
    this.renderer = stage.renderer;
  }

  /** Makes the crowd, lets it settle and measures it. */
  async run(): Promise<BenchReport | null> {
    const { stage, renderer, options } = this;
    stage.clear();
    stage.sun.castShadow = options.shadows;
    renderer.info.autoReset = false;
    stage.clocked = true;
    let hidden = document.hidden;
    const see = () => void (hidden ||= document.hidden);
    document.addEventListener('visibilitychange', see);
    try {
      this.camera(1);
      const empty = await this.empty();
      const gathered = await this.gather();
      if (this.stop) return null;
      const frame = new Series();
      const all = new Series();
      const pose = new Series();
      const palette = new Series();
      const draw = new Series();
      const crowd = new Series();
      const gpu = new Series();
      const levels = [0, 0, 0];
      let [draws, triangles, drawn, poses, asked] = [0, 0, 0, 0, 0];
      let last = await wait();
      const began = last;
      let start = 0;
      let seconds = 0;
      const warm = Math.min(BENCH.warm, options.seconds);
      for (;;) {
        const now = await wait();
        if (this.stop) return null;
        const dt = now - last;
        last = now;
        // The first frames go by unmeasured; so does what happened out of sight before them.
        if (start === 0 && now - began > warm * 1000) {
          start = now - dt;
          hidden = document.hidden;
        }
        const on = start > 0;
        if (on) {
          frame.add(dt);
          seconds = (now - start) / 1000;
        }
        const t0 = performance.now();
        const cost = this.step(Math.min(BENCH.step, dt / 1000));
        const t1 = performance.now();
        renderer.info.reset();
        renderer.render(stage.scene, stage.camera);
        const t2 = performance.now();
        stage.frames++;
        if (on) {
          all.add(t2 - t0);
          pose.add(cost.pose);
          palette.add(cost.palette);
          crowd.add(t1 - t0 - cost.pose - cost.palette);
          draw.add(t2 - t1);
          draws += renderer.info.render.drawCalls;
          triangles += renderer.info.render.triangles;
          drawn += cost.drawn;
          poses += cost.poses;
          for (const s of this.people)
            if (s.figure.object.visible) levels[Math.max(0, s.figure.stats.level)]++;
        }
        if (asked++ % BENCH.ask === 0) void this.clock(on ? gpu : null);
        const share = on ? seconds / options.seconds : 0;
        this.onProgress(on ? 'Measuring' : 'Settling', Math.min(1, share));
        const enough = frame.count >= BENCH.frames || seconds >= BENCH.longest;
        if (on && seconds >= options.seconds && enough) break;
      }
      const n = frame.count;
      const [f, a] = [frame.spread()!, all.spread()!];
      const g = gpu.spread();
      const name = describeAdapter(stage.adapter);
      const software =
        isSoftwareAdapter(stage.adapter) || /llvmpipe|lavapipe|swiftshader/i.test(name);
      const { memory } = renderer.info;
      const { report } = this.assets;
      const heap = (performance as { memory?: { usedJSHeapSize: number } }).memory;
      const canvas = renderer.domElement as HTMLCanvasElement;
      return {
        kind: 'nornir character crowd',
        when: new Date().toISOString(),
        build: `${__BUILD_COMMIT__} ${__BUILD_TIME__}`.trim(),
        adapter: name,
        software,
        browser: navigator.userAgent,
        picture: {
          width: canvas.width,
          height: canvas.height,
          ratio: renderer.getPixelRatio(),
          screenRatio: window.devicePixelRatio,
        },
        options,
        verdict: judge({ frame: f, frames: n, cpu: a, gpu: g, software, hidden }),
        frames: n,
        seconds,
        fps: 1000 / f.mean,
        frame: f,
        cpu: {
          all: a,
          pose: pose.spread()!,
          palette: palette.spread()!,
          draw: draw.spread()!,
          crowd: crowd.spread()!,
        },
        gpu: g,
        empty,
        draws: draws / n,
        triangles: triangles / n,
        drawn: drawn / n,
        programs: memory.programs,
        levels: levels.map((l) => l / n),
        poses: poses / n,
        memory: {
          gpuMB: MB(memory.total),
          texturesMB: MB(memory.texturesSize),
          meshesMB: MB(memory.attributesSize + memory.indexAttributesSize),
          clipsMB: MB(report.clipBytes),
          pageMB: heap ? MB(heap.usedJSHeapSize) : null,
        },
        load: { fetchedMB: MB(report.bytes), ...gathered },
      };
    } finally {
      document.removeEventListener('visibilitychange', see);
      renderer.info.autoReset = true;
      stage.clocked = false;
      stage.sun.castShadow = true;
      this.clear();
    }
  }

  clear(): void {
    for (const s of this.people) s.figure.dispose();
    this.people.length = 0;
  }

  /** The time the GPU took for the last frame, shadows and picture. */
  private asking = false;
  private async clock(into: Series | null): Promise<void> {
    const { trackTimestamp } = this.renderer.backend as { trackTimestamp?: boolean };
    if (this.asking || !trackTimestamp) return;
    this.asking = true;
    try {
      const ms = await this.renderer.resolveTimestampsAsync('render');
      if (into && ms !== undefined && ms > 0 && Number.isFinite(ms)) into.add(ms);
    } finally {
      this.asking = false;
    }
  }

  /** The yard alone. */
  private async empty(): Promise<BenchReport['empty']> {
    const { stage, renderer } = this;
    const draw = new Series();
    const gpu = new Series();
    const until = performance.now() + 1500;
    for (let i = 0; i < 6 || (i < 40 && performance.now() < until); i++) {
      await wait();
      if (this.stop) break;
      const t = performance.now();
      renderer.info.reset();
      renderer.render(stage.scene, stage.camera);
      // The first frames make the pipelines.
      if (i > 2) draw.add(performance.now() - t);
      if (i > 2) await this.clock(gpu);
      this.onProgress('Looking at the empty yard', 0);
    }
    return { draw: draw.spread(), gpu: gpu.spread() };
  }

  /** Makes the figures, a few a frame, and draws meanwhile as a game would. */
  private async gather(): Promise<Omit<BenchReport['load'], 'fetchedMB'>> {
    const { stage, assets, options, renderer } = this;
    const began = performance.now();
    stage.surface ??= sceneSurface(assets, stage.sun, renderer);
    const surface = stage.surface;
    // The fights and the greetings are measured with their own clips.
    await everyClip(assets);
    const assetsMs = performance.now() - began;
    const t0 = performance.now();
    let ready = 0;
    let longestMs = 0;
    let failed: unknown = null;
    for (let i = 0; ready < options.figures && !this.stop;) {
      const t = performance.now();
      for (let k = 0; k < BENCH.perFrame && i < options.figures; k++, i++) {
        const m = anyone(i, assets);
        const fights = i % 5 === 3;
        const { appearance, equipment } = m;
        const figure = new CharacterFigure(assets, surface, {
          appearance,
          equipment: { ...equipment, drawn: fights },
          stagger: i,
        });
        figure.ready.then(
          () => void ready++,
          (e: unknown) => void (failed ??= e),
        );
        const performer = new Performer(figure, playerBody(appearance));
        const program = i === 0 ? { ground: 'level', beats: [this.round()] } : crowdProgram(i, m);
        const s: Someone = {
          figure,
          performer,
          player: new Player(program, performer),
          pose: 0,
          moved: false,
        };
        if (i === 0) {
          const r = BENCH.round.radius;
          performer.stand(-r, BENCH.middle, 0);
        } else performer.stand(...place(i, options.figures));
        this.time(s);
        stage.crowd.add(figure.object);
        this.people.push(s);
      }
      this.step(1 / 60);
      renderer.info.reset();
      renderer.render(stage.scene, stage.camera);
      stage.frames++;
      longestMs = Math.max(longestMs, performance.now() - t);
      this.onProgress(`Making ${ready} of ${options.figures}`, 0);
      await wait();
      if (failed) throw failed;
    }
    const builds = this.people.map((s) => s.figure.stats.buildMs);
    return {
      assetsMs,
      crowdMs: performance.now() - t0,
      buildMs: builds.reduce((a, b) => a + b, 0) / Math.max(1, builds.length),
      longestMs,
    };
  }

  /** The player runs round among the others, once in about 18 s. */
  private round(): Beat {
    const { radius, speed } = BENCH.round;
    return cue('run round', 1e6, (p) =>
      Object.assign(p.go, { forward: speed, turn: speed / radius }),
    );
  }

  /** Times the animator inside the figure's update. */
  private time(s: Someone): void {
    const { animator } = s.figure;
    const update = animator.update.bind(animator);
    animator.update = (drive, dt) => {
      const t = performance.now();
      const moved = update(drive, dt);
      s.pose = performance.now() - t;
      s.moved = moved;
      return moved;
    };
  }

  private readonly cost = { pose: 0, palette: 0, drawn: 0, poses: 0 };
  private step(
    dt: number,
  ): Readonly<{ pose: number; palette: number; drawn: number; poses: number }> {
    const { cost, stage, options } = this;
    cost.pose = cost.palette = cost.drawn = cost.poses = 0;
    for (const s of this.people) {
      const p = s.performer;
      s.player.step(dt);
      p.step(dt);
      s.figure.object.position.set(p.east, p.up, -p.north);
      s.figure.object.rotation.y = Math.PI - p.heading;
    }
    this.camera(dt);
    const { camera } = stage;
    camera.updateMatrixWorld();
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.matrix, camera.coordinateSystem);
    for (const s of this.people) {
      const { object, bounds } = s.figure;
      const visible = !options.cull || this.inView(object.position, bounds);
      object.visible = visible;
      FROM.visible = visible;
      FROM.distance =
        options.level === null
          ? object.position.distanceTo(camera.position)
          : STAGE.away[options.level] * bounds.height;
      s.pose = 0;
      s.moved = false;
      const t = performance.now();
      s.figure.update(dt, FROM);
      const ms = performance.now() - t;
      cost.pose += s.pose;
      cost.palette += ms - s.pose;
      if (visible) cost.drawn++;
      if (s.moved) cost.poses++;
    }
    return cost;
  }

  /** The figure, or the shadow it throws, is in the picture. */
  private inView(at: Readonly<Vector3>, b: CharacterFigure['bounds']): boolean {
    const { ball, stage } = this;
    ball.center.set(at.x, at.y + b.center, at.z);
    ball.radius = b.radius;
    if (this.frustum.intersectsSphere(ball)) return true;
    if (!this.options.shadows) return false;
    // Its shadow lies as long as the sun is low, away from it.
    const { position, target } = stage.sun;
    const [x, y, z] = [
      position.x - target.position.x,
      position.y - target.position.y,
      position.z - target.position.z,
    ];
    ball.center.set(at.x - ((x / y) * b.height) / 2, at.y, at.z - ((z / y) * b.height) / 2);
    return this.frustum.intersectsSphere(ball);
  }

  /** Behind the player and over it, swinging slowly from side to side. */
  private camera(dt: number): void {
    const { stage, look } = this;
    const { back, up, over, turn } = BENCH.behind;
    this.angle += dt;
    const p = this.people[0]?.performer;
    const heading = p?.heading ?? 0;
    this.yaw += (heading - this.yaw) * (1 - Math.exp(-turn * dt));
    const way = this.yaw + 0.9 * Math.sin(this.angle * 0.45);
    const [x, y, z] = p ? [p.east, p.up, -p.north] : [0, 0, -BENCH.middle];
    stage.camera.position.set(x - back * Math.sin(way), y + up, z + back * Math.cos(way));
    look.set(x, y + over, z);
    stage.camera.lookAt(look);
    look.set(0, 0, -BENCH.middle);
    stage.light(look, 18);
  }
}

/** The report in lines, as the page shows it. */
export function reportLines(r: BenchReport): string[] {
  const ms = (v: number) => (v < 10 ? v.toFixed(2) : v.toFixed(1));
  const three = (s: Spread) => [s.median, s.p95, s.worst].map((v) => ms(v).padStart(6)).join(' ');
  const { cpu, gpu, memory, load } = r;
  return [
    `${r.options.figures} characters, ${r.drawn.toFixed(0)} in the picture`,
    '',
    'Frame (ms)          middle   95%  worst',
    `  frame to frame    ${three(r.frame)}`,
    `  the page's work   ${three(cpu.all)}`,
    gpu ? `  graphics card     ${three(gpu)}` : '  graphics card     gives no times here',
    '',
    "The page's work, mean (ms)",
    `  poses             ${ms(cpu.pose.mean)}`,
    `  bones to the card ${ms(cpu.palette.mean)}`,
    `  drawing           ${ms(cpu.draw.mean)}`,
    `  moving the crowd  ${ms(cpu.crowd.mean)}`,
    `  the yard alone    ${ms(r.empty.draw?.mean ?? 0)}${r.empty.gpu ? `, card ${ms(r.empty.gpu.mean)}` : ''}`,
    '',
    `Draws ${r.draws.toFixed(0)}, triangles ${(r.triangles / 1000).toFixed(0)}k`,
    `Poses ${r.poses.toFixed(0)} a frame, shaders ${r.programs}`,
    `Detail near ${r.levels[0].toFixed(0)}, middle ${r.levels[1].toFixed(0)}, far ${r.levels[2].toFixed(0)}`,
    `Card memory ${memory.gpuMB} MB (textures ${memory.texturesMB})`,
    `Clips ${memory.clipsMB} MB, loaded ${load.fetchedMB} MB`,
    `Made in ${(load.crowdMs / 1000).toFixed(1)} s, ${ms(load.buildMs)} ms each in the worker`,
    `${r.picture.width} × ${r.picture.height} pixels at ${r.picture.ratio} (screen ${r.picture.screenRatio})`,
    `${r.frames} frames in ${r.seconds.toFixed(0)} s`,
    r.adapter,
  ];
}

const FROM = { distance: 0, visible: true };
