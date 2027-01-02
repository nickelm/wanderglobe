/**
 * The character creator's preview (P-051): the character on a small round of ground in a plain
 * scene with a soft key light, a fill and a rim, turned by dragging. It draws only while it is
 * open, with a renderer of its own, so it works before there is a world and leaves the engine's
 * alone. That renderer has its own copy of the textures on the GPU, so over the game the stage is
 * disposed of with the creator and made again at the next opening.
 */
import {
  AgXToneMapping,
  CanvasTexture,
  CircleGeometry,
  CylinderGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshLambertNodeMaterial,
  PerspectiveCamera,
  RenderTarget,
  UnsignedByteType,
  Scene,
  Sprite,
  SpriteNodeMaterial,
  SRGBColorSpace,
  Vector3,
  WebGPURenderer,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { color, float, mix, positionLocal, screenUV, smoothstep, vec2 } from 'three/tsl';
import { isOnWebGpuBackend, probeWebGpu, requestRendererDevice } from '@nickelm/wanderglobe/render';
import { marksOf } from '../../game/character/face';
import { peopleById } from '../../game/character/peoples';
import type { PlayerCharacter } from '../../game/character/player';
import { setDrawn, unequip } from '../../game/items';
import type { Equipment } from '../../game/items';
import type { CharacterAssets } from './assets';
import { CharacterFigure } from './figure';
import { sceneSurface } from './material';
import type { CharacterSurface } from './material';

/** What the camera frames. */
export type StageFocus = 'body' | 'face';

export const STAGE_TUNING = {
  /** Vertical field of view (degrees). */
  fov: 26,
  /**
   * The framed height (m), one for every people, so that one sees how large each is, and where in it
   * the ground lies; one taller than what is framed is looked at in its middle, `at` of its stature.
   */
  body: { span: 3.6, low: 0.43, at: 0.54 },
  /** The post beside the figure: its height, where it stands and how near a narrow picture's edge (m, a share). */
  post: { height: 3, x: 1.5, z: -0.35, edge: 0.84 },
  /** The same in heights of the face, from the chin to the brow's top. */
  face: { span: 2.7, at: 0.62 },
  /** A portrait: what it frames (`broad` for a troll) and the height it looks at, in statures, and how far the figure is turned. */
  portrait: { span: 0.86, broad: 1, at: 0.63, turn: -0.4 },
  /** How far the camera stands over what it looks at, a share of its distance: 0 for a face. */
  over: 0.07,
  /** How fast the camera follows a change (1/s). */
  follow: 7,
  zoom: { min: 0.35, max: 1.5, step: 0.88 },
  /** Radians a pixel of drag; the spin left over when it is let go fades at `drag` (1/s). */
  turn: { perPixel: 0.0085, drag: 4 },
  /** Seconds between two small gestures of the character. */
  gestures: { first: 6, every: 13 },
  /** The most pixels a CSS pixel gets. */
  pixels: 2,
} as const;

const GESTURES = ['wave', 'bow', 'point'] as const;
const BACK = { middle: '#77858c', edge: '#262c31', ground: '#5c6349' } as const;

export class CreatorStage {
  /** Calls back when the renderer or the character fails, with the reason in words. */
  onProblem: (text: string) => void = () => {};
  /** Told when the figure goes without a piece that did not come, and when it has it. */
  onWaiting: (waits: boolean) => void = () => {};

  private readonly scene = new Scene();
  private readonly camera: PerspectiveCamera;
  private readonly key = new DirectionalLight(0xfff0dc, 2.5);
  private readonly rim = new DirectionalLight(0xbfd6ee, 1.7);
  private figure: CharacterFigure | null = null;
  private surface: CharacterSurface | null = null;
  private running = 0;
  private last = 0;
  /** The turntable: its angle and spin (rad, rad/s). */
  private angle = 0.35;
  private spin = 0;
  private held = false;
  private zoom = 1;
  private focus: StageFocus = 'body';
  /** What the camera has come to: the height it looks at, the height it frames. */
  private at = 1.55;
  private span: number = STAGE_TUNING.body.span;
  private over: number = STAGE_TUNING.over;
  private settled = false;
  private drawn = false;
  private gestureIn: number = STAGE_TUNING.gestures.first;
  private gestures = 0;
  /** The clips look down a little; this lifts the eyes to the horizon, straight ahead of the body. */
  private readonly ahead = { x: 0, y: 0.16, z: 1 };
  private wanted: PlayerCharacter | null = null;
  private shown: PlayerCharacter | null = null;
  private waits = false;
  /** The gear without the hat, which would hide the hair and the ears being picked. */
  private hatless: { of: Equipment; gear: Equipment } | null = null;
  private readonly sizes: ResizeObserver;
  /** Takes the canvas's listeners off. */
  private readonly off = new AbortController();
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** Frames drawn, for the tools. */
  frames = 0;
  private failed = false;
  /** Told once the GPU has finished the first frame with the figure in it (`seen`). */
  private onSeen: (() => void) | null = null;
  /** It draws portraits, and no page: the figure alone, from the knees up. */
  private sits = false;

  /** A stage on `canvas`; on `device` where the page has one already. */
  static async create(canvas: HTMLCanvasElement, device?: GPUDevice): Promise<CreatorStage> {
    if (!device) {
      const probe = await probeWebGpu();
      if ('problem' in probe) throw new Error(probe.problem);
      device = await requestRendererDevice(probe.adapter, probe.limits);
    }
    // Reversed, as the engine's renderer in the same page is: three draws every renderer's picture
    // onto its canvas with one camera, which the engine's turns round for all of them. Without it
    // the canvas stays empty from the world's first frame on, and nothing says why
    // (`secondRenderer.test.ts` of the engine).
    const renderer = new WebGPURenderer({
      canvas,
      device,
      antialias: true,
      reversedDepthBuffer: true,
    });
    await renderer.init();
    if (!isOnWebGpuBackend(renderer)) throw new Error('WebGPU is not available here.');
    const stage = new CreatorStage(canvas, renderer, device);
    void device.lost.then((info) => {
      if (info.reason === 'destroyed' || stage.off.signal.aborted) return;
      console.error('The character creator lost the GPU:', info.message);
      stage.onProblem(
        'The graphics card gave up. Your choices count; reload the page to see them.',
      );
    });
    return stage;
  }

  private constructor(
    readonly canvas: HTMLCanvasElement,
    readonly renderer: WebGPURenderer,
    private readonly device: GPUDevice,
  ) {
    const { scene, key, rim } = this;
    renderer.toneMapping = AgXToneMapping;
    renderer.shadowMap.enabled = true;
    this.camera = new PerspectiveCamera(STAGE_TUNING.fov, 1, 0.05, 60);
    const from = screenUV.sub(vec2(0.5, 0.42)).length();
    const backdrop = mix(color(BACK.middle), color(BACK.edge), smoothstep(0.1, 0.75, from));
    scene.backgroundNode = backdrop;
    scene.add(key, key.target, rim, rim.target, new HemisphereLight(0xccd6de, 0x857a66, 1.55));
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.normalBias = 0.02;
    key.shadow.radius = 4;
    const ground = new MeshLambertNodeMaterial({ transparent: true });
    ground.name = 'creator ground';
    ground.colorNode = color(BACK.ground);
    // It fades into the air behind it: there is no world here to stand in.
    const r = (positionLocal.xz as Node<'vec2'>).length();
    ground.opacityNode = float(1).sub(smoothstep(0.35, 1, r));
    const floor = new Mesh(new CircleGeometry(1, 48).rotateX(-Math.PI / 2), ground);
    floor.receiveShadow = true;
    this.floor = floor;
    scene.add(floor, this.post);
    this.sizes = new ResizeObserver(() => this.resize());
    this.sizes.observe(canvas);
    this.listen();
  }

  private readonly floor: Mesh;
  private readonly post = measuringPost();

  // ---- What is shown

  /** Shows a character; of changes between two frames the last one counts. */
  show(c: PlayerCharacter): void {
    this.wanted = c;
    if (this.figure) this.bounds(c.appearance.height);
  }

  /** The figure once the assets are there. Resolves when it is on screen; may be called again. */
  async setAssets(assets: CharacterAssets, c: PlayerCharacter): Promise<void> {
    if (this.figure) {
      this.show(c);
      // One that waits for its body, or had it meanwhile.
      if (!this.ready) await this.figure.setAppearance(c.appearance);
      return;
    }
    this.surface = sceneSurface(assets, this.key, this.renderer);
    const figure = new CharacterFigure(assets, this.surface, {
      appearance: c.appearance,
      equipment: c.equipment,
    });
    this.figure = figure;
    this.scene.add(figure.object);
    this.bounds(c.appearance.height);
    // Left so where its body does not come: `onWaiting` tells when it did after all.
    this.waits = true;
    await figure.ready;
    this.waits = false;
    this.settled = false;
  }

  /**
   * Resolves once the character is on the screen: the GPU has finished a frame drawn with it, and
   * the browser has had the time to show it. Over a world the GPU may be at that world's work for
   * long after the figure's files are there.
   */
  seen(): Promise<void> {
    return new Promise((resolve) => {
      this.onSeen = () => requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
  }

  get ready(): boolean {
    return (this.figure?.stats.level ?? -1) >= 0;
  }

  /** The figure's costs, for the tools. */
  get stats(): CharacterFigure['stats'] | null {
    return this.figure?.stats ?? null;
  }

  setFocus(f: StageFocus): void {
    if (f === this.focus) return;
    this.focus = f;
    // With or without the hat.
    this.again();
    this.zoom = 1;
    // A face is looked at from the front.
    if (f === 'face') this.turnTo(0.35);
  }

  /** The weapon in the hand or on its place of rest. */
  setWeaponOut(on: boolean): void {
    if (on === this.drawn) return;
    this.drawn = on;
    if (!this.figure) return;
    this.figure.drive.events.push({ type: on ? 'draw' : 'sheathe' });
    this.again();
  }

  /** The same character once more, worn another way. */
  private again(): void {
    this.wanted ??= this.shown;
  }

  /** The equipment as it is worn here; the same object for the same wish. */
  private worn(e: Equipment): Equipment {
    if (this.focus === 'face' && e.items.head) {
      if (this.hatless?.of !== e) {
        const off = unequip(e, 'head');
        this.hatless = { of: e, gear: off.ok ? off.equipment : e };
      }
      e = this.hatless.gear;
    }
    return setDrawn(e, this.drawn);
  }

  // ---- Portraits

  /**
   * The character as a picture of `w` × `h` pixels with nothing behind it, as the address of its data. Only
   * for a stage that is on no page and was never started. `w` is a multiple of 64: a row read back is one of
   * 256 bytes.
   */
  async portrait(assets: CharacterAssets, c: PlayerCharacter, w: number, h: number) {
    const { renderer, scene, camera } = this;
    this.sits = true;
    scene.backgroundNode = null;
    this.floor.visible = this.post.visible = false;
    renderer.setPixelRatio(1);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    this.angle = STAGE_TUNING.portrait.turn;
    await this.setAssets(assets, c);
    await this.figure!.setAppearance(c.appearance);
    await this.figure!.setEquipment(this.worn(c.equipment));
    this.shown = c;
    const target = new RenderTarget(w, h, { type: UnsignedByteType, samples: 4 });
    const over = async (backdrop: number) => {
      renderer.setClearColor(backdrop, 1);
      this.draw(0);
      const px = await renderer.readRenderTargetPixelsAsync(target, 0, 0, w, h);
      return new Uint8Array(px.buffer, px.byteOffset, 4 * w * h);
    };
    const until = performance.now() + PATIENCE;
    try {
      // Both: the picture comes as the page would show it, tones and all.
      renderer.setOutputRenderTarget(target);
      renderer.setRenderTarget(target);
      // A few frames for the pose to settle, as many as its pieces take to come, and as many as what draws
      // them takes to be compiled: until then the picture is empty.
      for (let i = 0, full = 0; ; i++) {
        if (performance.now() > until) throw new Error('The character did not come.');
        this.draw(0.1);
        await new Promise((resolve) => setTimeout(resolve, 30));
        if (i < 6 || i % 3 > 0 || !this.ready || this.figure!.waits) continue;
        const image = new ImageData(w, h);
        cutOut(await over(0x000000), await over(0xffffff), image.data);
        // The second one, for the first may have had the figure without all that is on it.
        if (image.data[4 * (w * (h / 2) + w / 2) + 3] === 0 || ++full < 2) continue;
        const flat = document.createElement('canvas');
        flat.width = w;
        flat.height = h;
        flat.getContext('2d')!.putImageData(image, 0, 0);
        return flat.toDataURL('image/webp', 0.9);
      }
    } finally {
      renderer.setRenderTarget(null);
      renderer.setOutputRenderTarget(null);
      target.dispose();
    }
  }

  // ---- Turning and nearness

  turnBy(radians: number): void {
    this.angle += radians;
    this.spin = 0;
  }

  zoomBy(steps: number): void {
    const { min, max, step } = STAGE_TUNING.zoom;
    this.zoom = Math.min(max, Math.max(min, this.zoom * step ** steps));
  }

  private turnTo(angle: number): void {
    // The short way round.
    const full = 2 * Math.PI;
    this.angle = angle + full * Math.round((this.angle - angle) / full);
    this.spin = 0;
  }

  resetView(): void {
    this.zoom = 1;
    this.turnTo(0.35);
  }

  private listen(): void {
    const { canvas } = this;
    const { signal } = this.off;
    const down = new Map<number, { x: number; y: number }>();
    let apart = 0;
    let moved = 0;
    const spread = () => {
      const [a, b] = [...down.values()];
      return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        canvas.setPointerCapture(e.pointerId);
        down.set(e.pointerId, { x: e.clientX, y: e.clientY });
        apart = spread();
        this.held = true;
        this.spin = 0;
        moved = performance.now();
      },
      { signal },
    );
    canvas.addEventListener(
      'pointermove',
      (e) => {
        const p = down.get(e.pointerId);
        if (!p) return;
        const dx = e.clientX - p.x;
        p.x = e.clientX;
        p.y = e.clientY;
        if (down.size === 1) {
          const by = dx * STAGE_TUNING.turn.perPixel;
          const now = performance.now();
          this.angle += by;
          this.spin = (by * 1000) / Math.max(8, now - moved);
          moved = now;
        } else if (down.size === 2) {
          const d = spread();
          if (apart > 0 && d > 0)
            this.zoomBy(Math.log(apart / d) / Math.log(STAGE_TUNING.zoom.step));
          apart = d;
        }
      },
      { signal },
    );
    const up = (e: PointerEvent) => {
      down.delete(e.pointerId);
      apart = spread();
      this.held = down.size > 0;
      if (this.calm || performance.now() - moved > 80) this.spin = 0;
    };
    canvas.addEventListener('pointerup', up, { signal });
    canvas.addEventListener('pointercancel', up, { signal });
    canvas.addEventListener('dblclick', () => this.resetView(), { signal });
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoomBy(-Math.sign(e.deltaY));
      },
      { passive: false, signal },
    );
  }

  // ---- The frames

  start(): void {
    if (this.running) return;
    this.last = performance.now();
    this.resize();
    const frame = (now: number) => {
      this.running = requestAnimationFrame(frame);
      const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
      this.last = now;
      try {
        this.draw(dt);
      } catch (e) {
        // Once: it would fail again with every frame.
        if (!this.failed) {
          console.error('The preview', e);
          this.onProblem('The preview could not be drawn (see the console).');
        }
        this.failed = true;
      }
    };
    this.running = requestAnimationFrame(frame);
  }

  stop(): void {
    cancelAnimationFrame(this.running);
    this.running = 0;
  }

  /** Gives back all it holds on the GPU; the canvas may take another stage. */
  dispose(): void {
    this.stop();
    this.off.abort();
    this.sizes.disconnect();
    this.figure?.dispose();
    this.surface?.dispose();
    this.key.dispose();
    void this.renderer.dispose();
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (w === 0 || h === 0) return;
    this.renderer.setPixelRatio(Math.min(STAGE_TUNING.pixels, window.devicePixelRatio));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** The lights, the shadow and the ground to a stature (m). */
  private bounds(height: number): void {
    const { key, rim } = this;
    const reach = 0.95 * height;
    key.position.set(-1.5, 2.3, 2.6).multiplyScalar(height);
    rim.position.set(1.9, 1.9, -2.4).multiplyScalar(height);
    key.target.position.set(0, 0.5 * height, 0);
    rim.target.position.set(0, 0.6 * height, 0);
    const cam = key.shadow.camera;
    if (cam.right !== reach) {
      Object.assign(cam, { left: -reach, right: reach, top: reach, bottom: -reach });
      cam.near = 0.5 * height;
      cam.far = 7 * height;
      cam.updateProjectionMatrix();
    }
    this.floor.scale.setScalar(Math.max(2.4, 0.95 * height));
  }

  private draw(dt: number): void {
    const { figure, camera } = this;
    if (!figure) {
      this.renderer.render(this.scene, camera);
      this.frames++;
      return;
    }
    if (this.wanted) {
      const { appearance, equipment } = this.wanted;
      this.shown = this.wanted;
      this.wanted = null;
      const fail = (e: unknown) => {
        console.error('The preview', e);
        this.onProblem('The preview could not be drawn (see the console).');
      };
      if (appearance !== figure.appearance) figure.setAppearance(appearance).catch(fail);
      const gear = this.worn(equipment);
      figure.drive.stance = this.drawn ? 'combat' : 'relaxed';
      if (gear !== figure.equipment) figure.setEquipment(gear).catch(fail);
    }
    if (!this.held && this.spin !== 0) {
      this.angle += this.spin * dt;
      this.spin *= Math.exp(-STAGE_TUNING.turn.drag * dt);
      if (Math.abs(this.spin) < 0.02) this.spin = 0;
    }
    figure.object.rotation.y = this.angle;
    // Straight ahead, however it is turned: so its profile is one.
    figure.drive.lookAt = this.ahead;
    this.gesture(dt);
    figure.update(dt, FINEST);
    if (figure.waits !== this.waits && this.ready) this.onWaiting((this.waits = figure.waits));
    this.follow(dt);
    this.renderer.render(this.scene, camera);
    this.frames++;
    const { onSeen } = this;
    if (!onSeen || !this.ready) return;
    this.onSeen = null;
    void this.device.queue.onSubmittedWorkDone().then(onSeen, () => {});
  }

  private gesture(dt: number): void {
    if (this.sits || this.calm || this.drawn || this.focus === 'face' || this.held || !this.ready)
      return;
    this.gestureIn -= dt;
    if (this.gestureIn > 0) return;
    this.gestureIn = STAGE_TUNING.gestures.every;
    const emote = GESTURES[this.gestures++ % GESTURES.length];
    this.figure!.drive.events.push({ type: 'emote', emote });
  }

  /** The camera to what it frames; the head is taken from the pose, so a stoop is followed. */
  private follow(dt: number): void {
    const T = STAGE_TUNING;
    const { figure, camera } = this;
    const { height } = figure!.bounds;
    let { span } = T.body;
    let at = Math.max(T.body.low * span * this.zoom, T.body.at * height);
    let ahead = 0;
    if (this.sits) {
      span = (figure!.appearance.people === 'troll' ? T.portrait.broad : T.portrait.span) * height;
      at = T.portrait.at * height;
    } else if (this.focus === 'face') {
      // The middle of the face as the head carries it now: a troll's lies under its brow.
      const { rig, palette } = figure!.animator;
      const { frame } = figure!.appearance.body;
      const marks = marksOf(frame, peopleById(figure!.appearance.people)?.head);
      const tall = marks.forehead[1] - marks.chin[1];
      const [y, z] = [marks.chin[1] + T.face.at * tall, marks.chin[2]];
      const m = rig.role.head * 16;
      at = palette[m + 5] * y + palette[m + 9] * z + palette[m + 13];
      ahead = palette[m + 6] * y + palette[m + 10] * z + palette[m + 14];
      let size = 0;
      for (let i = 0; i < 12; i++) if (i % 4 !== 3) size += palette[m + i] ** 2;
      span = T.face.span * tall * Math.sqrt(size / 3);
    }
    const k = this.settled && !this.calm && !this.sits ? 1 - Math.exp(-T.follow * dt) : 1;
    this.at += (at - this.at) * k;
    this.span += (span * this.zoom - this.span) * k;
    this.post.visible = this.focus !== 'face' && !this.sits;
    this.settled = true;
    // A tall narrow view must hold the shoulders too.
    const wide = Math.max(1, 0.62 / camera.aspect);
    const away = (0.5 * this.span * wide) / Math.tan((0.5 * T.fov * Math.PI) / 180);
    const half = 0.5 * this.span * wide * camera.aspect;
    this.post.position.set(Math.min(T.post.x, T.post.edge * half), 0, T.post.z);
    const over = this.focus === 'face' ? 0 : T.over;
    this.over += (over - this.over) * k;
    camera.position.set(0, this.at + this.over * away, away + ahead * Math.cos(this.angle));
    look.set(0, this.at, 0);
    camera.lookAt(look);
  }
}

/** A post of 3 m with a band for each half meter and the meters in figures. */
function measuringPost(): Group {
  const { height } = STAGE_TUNING.post;
  const post = new Group();
  const band = new CylinderGeometry(0.035, 0.035, 0.5, 12);
  const woods = ['#cdbb94', '#7a5a3c'].map((c) => new MeshLambertNodeMaterial({ color: c }));
  for (let i = 0; i < 2 * height; i++) {
    const m = new Mesh(band, woods[i % 2]);
    m.position.y = 0.25 + 0.5 * i;
    m.receiveShadow = true;
    post.add(m);
  }
  for (let meters = 1; meters <= height; meters++) {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 64;
    const g = canvas.getContext('2d')!;
    g.font = '600 46px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#efe6d2';
    g.fillText(`${meters} m`, 64, 34);
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    const label = new Sprite(new SpriteNodeMaterial({ map, transparent: true, depthWrite: false }));
    label.scale.set(0.36, 0.18, 1);
    label.position.set(-0.2, meters, 0.05);
    post.add(label);
  }
  return post;
}

/**
 * What stands before a black and before a white backdrop, cut out of both: where the two agree it hides the
 * backdrop whole. The figure's own alpha says nothing of that, for its material uses it otherwise.
 */
function cutOut(black: Uint8Array, white: Uint8Array, out: Uint8ClampedArray): void {
  const apart = (i: number) =>
    white[i] + white[i + 1] + white[i + 2] - black[i] - black[i + 1] - black[i + 2];
  // White is no full white once its tones are mapped: what nothing stands before says how white it is.
  let most = 1;
  for (let i = 0; i < out.length; i += 4) most = Math.max(most, apart(i));
  for (let i = 0; i < out.length; i += 4) {
    const a = Math.min(1, Math.max(0, 1 - apart(i) / most));
    for (let k = 0; k < 3; k++) out[i + k] = a > 0 ? black[i + k] / a : 0;
    out[i + 3] = 255 * a;
  }
}

/** How long a portrait waits for the figure's pieces (ms). */
const PATIENCE = 30_000;
const FINEST = { distance: 0, visible: true };
const look = new Vector3();
