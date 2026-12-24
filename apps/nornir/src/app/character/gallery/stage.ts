/**
 * The gallery's picture (P-051): the yard, a row of characters on it that each play a program,
 * the sun, and a camera that orbits them. A plain three scene as the proving ground's, with a
 * renderer of its own. Time goes in fixed steps, so a view at a time looks the same at every
 * visit, and `capture` reads a picture back where the canvas cannot be photographed.
 */
import {
  AgXToneMapping,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  LinearSRGBColorSpace,
  Mesh,
  MeshLambertNodeMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  RenderTarget,
  Scene,
  UnsignedByteType,
  Vector3,
  WebGPURenderer,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  abs,
  attribute,
  float,
  fract,
  fwidth,
  min,
  mix,
  positionWorld,
  smoothstep,
} from 'three/tsl';
import { isOnWebGpuBackend, probeWebGpu, requestRendererDevice } from '@nickelm/wanderglobe/render';
import { ClipSet, createDrive } from '../../../game/animation';
import { inShape, shapeById } from '../../../game/character/shapes';
import type { FigureShape } from '../../../game/character/shapes';
import type { CharacterAssets } from '../assets';
import { CharacterFigure } from '../figure';
import { sceneSurface } from '../material';
import type { CharacterSurface } from '../material';
import { playerBody } from '../playerBody';
import type { Member } from './cast';
import { Performer } from './performer';
import { Player, RAW_ROLE, SEAT } from './program';
import type { Program } from './program';
import { Rigging } from './rigging';
import { groundOf, YARD, yardMesh } from './yard';

export const STEP = 1 / 60;
export const STAGE = {
  /** Vertical (degrees). */
  fov: 28,
  sky: '#aebfca',
  grass: [0.13, 0.155, 0.065],
  stone: [0.23, 0.215, 0.19],
  /** The sun over the horizon and round from north, clockwise (degrees). */
  sun: { high: 44, round: 38 },
  /** The camera, from the front of the row toward its left and over the horizon (degrees). */
  row: { yaw: 16, pitch: 8 },
  file: { yaw: 68, pitch: 9 },
  /** A figure's room in the row and in the file, in statures. */
  room: { row: 0.78, file: 0.85 },
  /** How far a forced level of detail is seen from, in statures (`FIGURE_TUNING`). */
  away: [0, 11, 24],
  pixels: 2,
} as const;

const DEG = Math.PI / 180;

/** One of the people on the stage. */
export interface Someone {
  member: Member;
  figure: CharacterFigure;
  performer: Performer;
  player: Player;
  rigging: Rigging | null;
  /** What it sits on. */
  stool: Mesh;
}

/** The box round one of the people in a picture (px). */
export interface Place {
  label: string;
  x: number;
  top: number;
  bottom: number;
  /** Half its width. */
  half: number;
}

export interface ShowOptions {
  members: readonly Member[];
  program(m: Member): Program;
  /** The shapes they are in, one after the other along the row; nobody is in one by default. */
  shapes?: readonly (FigureShape | null)[];
  /** A ground's id in place of the program's. */
  ground?: string | null;
  /** Whose clips they play (`FigureOptions.moves`). */
  moves?: string | undefined;
  /** The clip's file entries, for one that is played by itself. */
  assetsFor(raw: string): CharacterAssets;
}

/** The assets with one clip in the place of `RAW_ROLE`'s. */
export function assetsWith(assets: CharacterAssets, clip: string): CharacterAssets {
  const frames = { ...assets.frames };
  for (const f of ['masculine', 'feminine'] as const) {
    const { rig, library, own } = frames[f];
    const table = { ...assets.manifest.clipTable, [RAW_ROLE]: clip };
    frames[f] = { ...frames[f], clips: new ClipSet(rig, library, table), own: {} };
    for (const [people, set] of Object.entries(own)) {
      const theirs = { ...table, ...assets.manifest.peopleClips[people].table };
      Object.assign(frames[f].own, { [people]: new ClipSet(rig, library, theirs, set.body) });
    }
  }
  return { ...assets, frames };
}

/** When those who go one behind the other are evenly spread (s). */
const EVEN = 1.7;

/** How far north a program takes a body by then (m), tried on one that is not drawn. */
function ahead({ figure, performer, player }: Someone): number {
  const { locomotion, state } = figure.animator;
  const still = { locomotion, state, snap() {} };
  const p = new Performer({ animator: still, drive: createDrive() }, performer.body);
  p.stand(0, 0, 0);
  const trial = new Player(player.program, p);
  for (let t = 0; t < EVEN; t += STEP) {
    trial.step(STEP);
    p.step(STEP);
  }
  return p.north;
}

export class GalleryStage {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(STAGE.fov, 1, 0.1, 400);
  readonly sun = new DirectionalLight(0xfff1dc, 3.4);
  surface: CharacterSurface | null = null;
  people: Someone[] = [];
  /** Seconds the people have been at it. */
  time = 0;
  /** A forced level of detail, or null for the camera's own. */
  level: number | null = null;
  bones = false;
  sockets = false;
  /** The user's turn of the camera against the view's own (degrees), and nearness. */
  readonly orbit = { yaw: 0, pitch: 0, zoom: 1 };
  /** Frames drawn. */
  frames = 0;
  /** Where everyone was in the last picture `capture` took. */
  taken: Place[] = [];

  readonly crowd = new Group();
  private readonly wood = new MeshLambertNodeMaterial({ color: new Color('#6f5a43') });
  private readonly center = new Vector3();
  /** What `frame` moves the middle by, so that the row fills the picture. */
  private readonly beside = new Vector3();
  private file = false;
  private assets: CharacterAssets | null = null;
  private away = 8;
  private shown = 0;
  private size = { w: 1, h: 1 };
  private covered = { left: 0, bottom: 0 };
  private target: RenderTarget | null = null;

  static async create(canvas: HTMLCanvasElement): Promise<GalleryStage> {
    const probe = await probeWebGpu();
    if ('problem' in probe) throw new Error(probe.problem);
    const device = await requestRendererDevice(probe.adapter, probe.limits);
    const renderer = new WebGPURenderer({
      canvas,
      device,
      antialias: true,
      trackTimestamp: device.features.has('timestamp-query'),
    });
    await renderer.init();
    if (!isOnWebGpuBackend(renderer)) throw new Error('WebGPU is not available here.');
    return new GalleryStage(renderer, device, probe.adapter);
  }

  private constructor(
    readonly renderer: WebGPURenderer,
    readonly device: GPUDevice,
    readonly adapter: GPUAdapter,
  ) {
    const { scene, sun } = this;
    renderer.toneMapping = AgXToneMapping;
    renderer.toneMappingExposure = 1.65;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    // The clock is asked only where someone reads it (`clocked`).
    this.clocked = false;
    scene.background = new Color(STAGE.sky);
    scene.fog = new Fog(STAGE.sky, 45, 130);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.normalBias = 0.02;
    sun.shadow.bias = -0.0002;
    scene.add(sun, sun.target, new HemisphereLight(0xc9d8e3, 0x6b6a4a, 2.0), this.crowd);
    this.ground();
  }

  private ground(): void {
    const at = yardMesh();
    const n = at.length / 3;
    const colors = new Float32Array(n * 3);
    // East, up, north to the scene's x, y, −z.
    for (let i = 0; i < n; i++) at[i * 3 + 2] = -at[i * 3 + 2];
    // That turned them over: two corners of each triangle change places.
    for (let i = 0; i < at.length; i += 9)
      for (let k = 3; k < 6; k++) [at[i + k], at[i + k + 3]] = [at[i + k + 3], at[i + k]];
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(at, 3));
    g.computeVertexNormals();
    const up = g.getAttribute('normal');
    const { from, to } = YARD.stairs;
    for (let i = 0; i < n; i++) {
      const north = -at[i * 3 + 2];
      const rock = Math.min(1, Math.max(0, (0.9 - up.getY(i)) / 0.12));
      const k = north > from - 0.01 && north < to + 0.01 ? 1 : rock;
      for (let c = 0; c < 3; c++)
        colors[i * 3 + c] = STAGE.grass[c] + (STAGE.stone[c] - STAGE.grass[c]) * k;
    }
    g.setAttribute('color', new BufferAttribute(colors, 3));
    const material = new MeshLambertNodeMaterial();
    // Lines every meter, so that a foot that slides is seen to.
    const flat = positionWorld.xz as Node<'vec2'>;
    const off = float(0.5).sub(abs(fract(flat).sub(0.5)));
    const lines = off.div(fwidth(flat).add(0.004));
    const line = float(1).sub(smoothstep(0.4, 1.4, min(lines.x, lines.y)));
    const own = attribute('color', 'vec3') as Node<'vec3'>;
    material.colorNode = mix(own, own.mul(0.62), line.mul(0.55));
    const ground = new Mesh(g, material);
    ground.receiveShadow = ground.castShadow = true;
    const { pool, half } = YARD;
    const water = new Mesh(
      new PlaneGeometry(2 * half, pool.to - pool.from).rotateX(-Math.PI / 2),
      new MeshLambertNodeMaterial({
        color: new Color('#5b8791'),
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      }),
    );
    water.position.set(0, pool.water, -(pool.from + pool.to) / 2);
    water.renderOrder = 1;
    this.scene.add(ground, water);
  }

  /** Whether each pass is timed on the GPU, on a device that can (`resolveTimestampsAsync`). */
  set clocked(on: boolean) {
    const backend = this.renderer.backend as { trackTimestamp?: boolean };
    backend.trackTimestamp = on && this.device.features.has('timestamp-query');
  }

  /** Puts a new row of people on the stage; the old one stays until it is there. */
  async show(assets: CharacterAssets, o: ShowOptions): Promise<void> {
    const mine = ++this.shown;
    this.assets = assets;
    this.surface ??= sceneSurface(assets, this.sun, this.renderer);
    const next: Someone[] = o.members.map((member, i) => {
      const shape = o.shapes?.[i % o.shapes.length] ?? null;
      const beast = shape && shapeById(shape.id);
      const program = o.program(member);
      const figure = new CharacterFigure(
        program.raw ? o.assetsFor(program.raw) : assets,
        this.surface!,
        {
          appearance: member.appearance,
          equipment: member.equipment,
          stagger: i,
          shape,
          ...(o.moves === undefined ? {} : { moves: o.moves }),
        },
      );
      const body = playerBody(beast ? inShape(beast) : member.appearance);
      const performer = new Performer(figure, body);
      return {
        member,
        figure,
        performer,
        player: new Player(program, performer),
        rigging: null,
        stool: this.stool(body.height),
      };
    });
    const drop = () => next.forEach((s) => s.figure.dispose());
    try {
      await Promise.all(next.map((s) => s.figure.ready));
    } catch (e) {
      drop();
      throw e;
    }
    // Asked for something else meanwhile.
    if (mine !== this.shown) return drop();
    this.clear();
    this.people = next;
    this.file = next.length > 1 && next[0].player.program.file === true;
    const ground = groundOf(o.ground ?? next[0]?.player.program.ground);
    this.line(ground.start);
    for (const s of next) this.crowd.add(s.figure.object, s.stool);
    this.time = 0;
    this.frame();
    this.step(0);
  }

  clear(): void {
    // Who is still being made ready for the stage stays off it.
    this.shown++;
    for (const s of this.people) {
      s.rigging?.dispose();
      s.stool.removeFromParent();
      s.stool.geometry.dispose();
      s.figure.dispose();
    }
    this.people = [];
  }

  /**
   * Side by side facing north, the first at the left of the picture, or one behind the other with
   * the longest legs in front, so that nobody runs through anybody. Each has a stride of its own,
   * so they start where they will be evenly spread a little later.
   */
  private line(north: number): void {
    const { people, file } = this;
    const room = file ? STAGE.room.file : STAGE.room.row;
    const wide = (s: Someone) => room * s.performer.body.height;
    const order = file
      ? [...people].sort((a, b) => b.performer.body.height - a.performer.body.height)
      : people;
    let at = people.reduce((sum, s) => sum + wide(s), 0) / 2;
    for (const s of order) {
      const x = at - wide(s) / 2;
      at -= wide(s);
      if (file) s.performer.stand(0, north + x - ahead(s), 0);
      // From the front the left is the east.
      else s.performer.stand(x, north, 0);
    }
  }

  /** The people `dt` s on. */
  step(dt: number): void {
    for (const s of this.people) {
      s.player.step(dt);
      s.performer.step(dt);
    }
    this.place();
    this.follow();
    for (const s of this.people) {
      const { height } = s.performer.body;
      const { position } = s.figure.object;
      FROM.distance =
        this.level === null
          ? position.distanceTo(this.camera.position)
          : STAGE.away[this.level] * height;
      s.figure.update(dt, FROM);
    }
    this.time += dt;
  }

  /** Goes on in fixed steps until `t`. */
  seek(t: number): void {
    while (this.time < t - 0.5 * STEP) this.step(STEP);
  }

  private stool(height: number): Mesh {
    const seat = SEAT * height;
    const wide = 0.2 * height;
    const mesh = new Mesh(new BoxGeometry(wide, seat + 0.4, wide), this.wood);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.visible = false;
    return mesh;
  }

  private place(): void {
    for (const s of this.people) {
      const p = s.performer;
      const { drive } = s.figure;
      s.stool.visible = drive.seat !== null && s.figure.animator.state.base.startsWith('sit');
      if (s.stool.visible) {
        // Behind the feet and into the ground, as the slope may have it.
        const { height } = p.body;
        const back = 0.21 * height;
        s.stool.position.set(
          p.east - back * Math.sin(p.heading),
          p.up + SEAT * height - (SEAT * height + 0.4) / 2,
          -p.north + back * Math.cos(p.heading),
        );
        s.stool.rotation.y = -p.heading;
      }
      s.figure.object.position.set(p.east, p.up, -p.north);
      s.figure.object.rotation.y = Math.PI - p.heading;
    }
  }

  // ---- The camera

  /** The view's own angles with the user's turn worked in (rad). */
  private angles(): { yaw: number; pitch: number } {
    const own = this.file ? STAGE.file : STAGE.row;
    return {
      yaw: (own.yaw + this.orbit.yaw) * DEG,
      pitch: Math.min(88, Math.max(-4, own.pitch + this.orbit.pitch)) * DEG,
    };
  }

  /** How far off and how far beside its middle the row fits the picture, as it stands now. */
  frame(): void {
    const { yaw, pitch } = this.angles();
    const tall = Math.tan((STAGE.fov * DEG) / 2);
    const wide = tall * this.camera.aspect;
    // The camera's axes: toward it, to one side, and up.
    back.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    side.set(-back.z, 0, back.x).normalize();
    over.crossVectors(back, side);
    if (over.y < 0) over.negate();
    this.beside.set(0, 0, 0);
    let away = 1.5;
    // Moved until as much is free on either side, and then as near as that allows.
    for (let round = 0; round < 6; round++) {
      this.middle();
      away = 1.5;
      for (let pass = 0; pass < 2; pass++) {
        let [left, right, low, high] = [Infinity, -Infinity, Infinity, -Infinity];
        for (const { performer: p } of this.people)
          for (const h of [0, 1.12])
            for (const arm of [-0.36, 0.36]) {
              const { height } = p.body;
              at.set(p.east, p.up + h * height, -p.north).sub(this.center);
              const [x, y, z] = [at.dot(side) + arm * height, at.dot(over), at.dot(back)];
              if (pass === 0)
                away = Math.max(away, z + Math.max(Math.abs(x) / wide, Math.abs(y) / tall) * 1.05);
              else {
                left = Math.min(left, x / (away - z));
                right = Math.max(right, x / (away - z));
                low = Math.min(low, y / (away - z));
                high = Math.max(high, y / (away - z));
              }
            }
        if (pass === 0 || left > right) continue;
        this.beside.addScaledVector(side, ((left + right) / 2) * away);
        this.beside.addScaledVector(over, ((low + high) / 2) * away);
      }
    }
    this.away = away;
  }

  /** The middle of the row, a little under halfway up. A leap is seen; a throw is followed. */
  private middle(): void {
    const { people, center } = this;
    let height = 0;
    least.setScalar(Infinity);
    most.setScalar(-Infinity);
    for (const { performer: p } of people) {
      const room = 0.4 * p.body.height;
      at.set(p.east, p.up - Math.min(1.3, p.height), -p.north);
      least.min(at.addScalar(-room));
      most.max(at.addScalar(2 * room));
      height = Math.max(height, p.body.height);
    }
    if (people.length === 0) return void center.set(0, 0, 0);
    center.addVectors(least, most).multiplyScalar(0.5);
    center.y += 0.43 * height;
    center.add(this.beside);
  }

  private follow(): void {
    const { yaw, pitch } = this.angles();
    this.middle();
    const { camera, center } = this;
    const d = this.away * this.orbit.zoom;
    camera.position.set(
      center.x - d * Math.sin(yaw) * Math.cos(pitch),
      center.y + d * Math.sin(pitch),
      center.z - d * Math.cos(yaw) * Math.cos(pitch),
    );
    camera.lookAt(center);
    this.light(center, 2 + 0.5 * this.away);
  }

  /** The sun over a place, its shadows reaching `reach` m round it. */
  light(where: Readonly<Vector3>, reach: number): void {
    const { sun } = this;
    const { high, round } = STAGE.sun;
    sun.target.position.copy(where);
    sun.position
      .set(
        Math.cos(high * DEG) * Math.sin(round * DEG),
        Math.sin(high * DEG),
        -Math.cos(high * DEG) * Math.cos(round * DEG),
      )
      .multiplyScalar(60)
      .add(where);
    const cam = sun.shadow.camera;
    const r = Math.ceil(reach);
    if (cam.right === r) return;
    Object.assign(cam, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 140 });
    cam.updateProjectionMatrix();
  }

  // ---- Drawing

  resize(w: number, h: number, ratio = window.devicePixelRatio): void {
    if (w < 1 || h < 1) return;
    this.size = { w, h };
    this.renderer.setPixelRatio(Math.min(STAGE.pixels, ratio || 1));
    this.renderer.setSize(w, h, false);
    this.fit();
  }

  /** The panel covers so much of the picture at its left and its bottom (px). */
  cover(left: number, bottom: number): void {
    if (this.covered.left === left && this.covered.bottom === bottom) return;
    this.covered = { left, bottom };
    this.fit();
  }

  /** The people fill what the panel leaves free. */
  private fit(): void {
    const { w, h } = this.size;
    const left = Math.min(this.covered.left, 0.6 * w);
    const bottom = Math.min(this.covered.bottom, 0.6 * h);
    this.lens(w - left, h - bottom);
    if (left || bottom) this.camera.setViewOffset(w - left, h - bottom, -left, 0, w, h);
  }

  /** The camera for a picture `w` by `h`. */
  private lens(w: number, h: number): void {
    const { camera } = this;
    camera.clearViewOffset();
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (this.people.length) this.frame();
    this.follow();
  }

  /** The bones and the sockets over the figures, as they are now. */
  private trace(): void {
    const on = this.bones || this.sockets;
    for (const s of this.people) {
      if (on && !s.rigging) {
        const { frame } = s.figure.appearance.body;
        s.rigging = new Rigging(s.figure, this.assets!.frames[frame].sockets);
      }
      s.rigging?.update(this.bones, this.sockets);
    }
  }

  draw(): void {
    this.trace();
    this.renderer.render(this.scene, this.camera);
    this.frames++;
  }

  /** Where everyone is in a picture `w` by `h`: the box round it, in pixels. */
  places(w: number, h: number): Place[] {
    const { camera } = this;
    camera.updateMatrixWorld();
    const tall = camera.view?.enabled ? camera.view.fullHeight : h;
    return this.people.map(({ member, performer: p }) => {
      const { height } = p.body;
      at.set(p.east, p.up + 0.5 * height, -p.north);
      const d = at.distanceTo(camera.position);
      at.project(camera);
      const half = (0.5 * height * tall) / (2 * d * Math.tan((STAGE.fov * DEG) / 2));
      const [x, y] = [(0.5 + 0.5 * at.x) * w, (0.5 - 0.5 * at.y) * h];
      return { label: member.label, x, top: y - half, bottom: y + half, half: 0.35 * half };
    });
  }

  /**
   * A picture of the view, `w` by `h` pixels, RGBA from the top left. Without its people it
   * shows what is behind them.
   */
  async capture(w: number, h: number, people = true): Promise<Uint8ClampedArray<ArrayBuffer>> {
    const { renderer } = this;
    if (this.target?.width !== w || this.target.height !== h) {
      this.target?.dispose();
      this.target = new RenderTarget(w, h, {
        type: UnsignedByteType,
        depthBuffer: true,
        samples: 4,
      });
      this.target.texture.colorSpace = LinearSRGBColorSpace;
    }
    this.lens(w, h);
    this.crowd.visible = people;
    renderer.setOutputRenderTarget(this.target);
    renderer.setRenderTarget(this.target);
    try {
      this.trace();
      renderer.render(this.scene, this.camera);
      this.taken = this.places(w, h);
      const got = (await renderer.readRenderTargetPixelsAsync(
        this.target,
        0,
        0,
        w,
        h,
      )) as Uint8Array;
      const out = new Uint8ClampedArray(w * h * 4);
      out.set(got.subarray(0, out.length));
      return out;
    } finally {
      renderer.setOutputRenderTarget(null);
      renderer.setRenderTarget(null);
      this.crowd.visible = true;
      this.fit();
    }
  }
}

const FROM = { distance: 0, visible: true };
const back = new Vector3();
const side = new Vector3();
const over = new Vector3();
const at = new Vector3();
const least = new Vector3();
const most = new Vector3();
