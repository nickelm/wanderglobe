/**
 * The bjära (WP-2.161, P-054): a hare of yarn, built in code in the page's flat-shaded style, as
 * the blocky wolf is (D-826). About a hare's size: 0.45 m from nose to tail, 0.3 m at the back,
 * its ears to 0.5 m, inside which the rules' capsule stands (0.2 by 0.4 m).
 *
 * - **The hare.** A body and a head of undyed wool, two ears that are loops of yarn, a tail
 *   ball, two hind paws, three bands of dyed yarn wound round the body, a fourth round its neck
 *   and a knot of red yarn for a nose. No eyes, no teeth, nothing that bleeds (Rule 15).
 * - **At rest** it hops, the hop's phase carried by the distance gone. **Watching**, it sits up
 *   on its haunches with its ears raised.
 * - **Fleeing** it is a ball of yarn: head, ears, tail and paws tuck in, the body rounds, and
 *   the ball rolls by the distance it has gone over its radius.
 * - **Cornered** it is a hare again, crouched; its bite's wind-up draws it back and the bite
 *   throws it forward. **A hit** flashes it pale.
 * - **Death.** It unravels: the body and its bands shrink away over 0.6 s while twelve strands of
 *   yarn fall to the ground and fade, gone 1.45 s after the blow. Yarn only; nothing stays.
 */
import {
  BoxGeometry,
  Color,
  Group,
  IcosahedronGeometry,
  Matrix4,
  Mesh,
  MeshLambertNodeMaterial,
  TorusGeometry,
  Vector3,
} from 'three/webgpu';
import type { BufferGeometry } from 'three/webgpu';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { placeCameraRelative } from '@nickelm/wanderglobe/render';
import type { CombatEvent } from '../../game/combat';
import type { Foe, FoeEvent } from '../../game/foes';
import type { FoeDrawn, FoeView } from './foeView';
import { Spring } from './wolfView';

/** Undyed wool, and the four dyes of its bands: madder, woad, ochre, moss. */
const WOOL = 0xd9cfb8;
const YARNS = [0xa8452f, 0x45617d, 0xc79a3a, 0x6f7f45] as const;

export const BJARA_LOOK = {
  /** The body's radius before it is drawn out into a hare (m), and the ball's (m). */
  body: 0.16,
  ball: 0.2,
  /** A hop's length (m) and height (m). */
  hop: 0.5,
  rise: 0.07,
  /** The body and its bands are gone so long after the blow, and the strands so long (s). */
  unravel: 0.6,
  strands: 12,
  fadeFrom: 0.75,
  gone: 1.45,
} as const;

interface Strand {
  mesh: Mesh;
  /** Its velocity outward in the model's frame (m/s) and its spin (rad/s). */
  vx: number;
  vy: number;
  vz: number;
  spin: number;
  /** How it lies on the ground (rad about the up). */
  yaw: number;
}

const basis = new Matrix4();
const fwd = new Vector3();
const up = new Vector3();
const right = new Vector3();

export class BjaraView implements FoeView {
  /** At the feet, in the page's model frame: +x forward, +y up, +z right. */
  readonly root = new Group();
  readonly triangles: number;
  /** The body with its bands: it rounds into the ball and rolls. */
  private readonly ball = new Group();
  private readonly body: Mesh;
  private readonly head = new Group();
  private readonly ears: Mesh[] = [];
  private readonly tail: Mesh;
  private readonly paws: Mesh[] = [];
  private readonly live: MeshLambertNodeMaterial[] = [];
  private readonly strandMaterials: MeshLambertNodeMaterial[] = [];
  private readonly strands: Strand[] = [];
  private readonly lunge = new Spring(150, 13);
  private readonly feet = new Vec3d();
  /** How much of it is left as it unravels, 1 to 0. */
  private whole = 1;
  private curl = 0;
  private sitUp = 0;
  private crouch = 0;
  private flash = 0;
  private clock = 0;
  private windup: { at: number; duration: number } | null = null;
  private diedAt: number | null = null;
  private gone = false;

  constructor(
    parent: Group,
    /** Its fighter's id. */
    private readonly id: string,
  ) {
    let tris = 0;
    const material = (color: number) => {
      const m = new MeshLambertNodeMaterial({ color: new Color(color), flatShading: true });
      this.live.push(m);
      return m;
    };
    const wool = material(WOOL);
    const part = (to: Group, g: BufferGeometry, m: MeshLambertNodeMaterial) => {
      const mesh = new Mesh(g, m);
      mesh.castShadow = mesh.receiveShadow = true;
      to.add(mesh);
      tris += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
      return mesh;
    };
    const L = BJARA_LOOK;
    this.root.add(this.ball);
    this.body = part(this.ball, new IcosahedronGeometry(L.body, 1), wool);
    // Three bands of yarn wound round the body, each in its own plane: they round with it into
    // the ball, where they are what tells it rolls.
    const turns: readonly (readonly [number, number, number])[] = [
      [0, Math.PI / 2, 0.3],
      [0.5, 0.2, 0],
      [-0.6, -0.5, 1.1],
    ];
    const wound = new Group();
    this.body.add(wound);
    turns.forEach(([x, y, z], i) => {
      const band = part(wound, new TorusGeometry(L.body * 1.03, 0.014, 3, 12), material(YARNS[i]));
      band.rotation.set(x, y, z);
    });
    // The head on the body's front, with a band round the neck, a knot for a nose and its two
    // loops for ears.
    this.root.add(this.head);
    part(this.head, new IcosahedronGeometry(0.085, 1), wool);
    const collar = part(this.head, new TorusGeometry(0.07, 0.014, 3, 12), material(YARNS[3]));
    collar.position.set(-0.05, -0.045, 0);
    collar.rotation.set(0, Math.PI / 2, -0.7);
    const nose = part(this.head, new IcosahedronGeometry(0.017, 0), this.live[1]);
    nose.position.set(0.085, 0.005, 0);
    for (const side of [-1, 1]) {
      const ear = part(this.head, new TorusGeometry(0.05, 0.016, 4, 8), wool);
      ear.scale.set(1, 2.1, 1);
      ear.position.set(-0.03, 0.15, 0.035 * side);
      ear.rotation.set(0, 0.5 * side, 0);
      this.ears.push(ear);
    }
    this.tail = part(this.root, new IcosahedronGeometry(0.045, 0), wool);
    for (const side of [-1, 1]) {
      const paw = part(this.root, new IcosahedronGeometry(0.05, 0), wool);
      paw.scale.set(1.7, 0.55, 0.9);
      paw.position.set(-0.08, 0.03, 0.09 * side);
      this.paws.push(paw);
    }
    this.triangles = tris;
    // The strands it falls into: made now, shown at its death.
    const colors = [WOOL, ...YARNS];
    for (const c of colors) {
      const m = new MeshLambertNodeMaterial({
        color: new Color(c),
        flatShading: true,
        transparent: true,
        depthWrite: false,
      });
      this.strandMaterials.push(m);
    }
    const strand = new BoxGeometry(0.2, 0.014, 0.014);
    for (let i = 0; i < L.strands; i++) {
      const mesh = new Mesh(strand, this.strandMaterials[i % colors.length]);
      mesh.visible = false;
      this.root.add(mesh);
      // Round the body, by the golden angle: the same every time.
      const a = i * 2.39996;
      const out = 0.45 + 0.16 * ((i * 7) % 5);
      this.strands.push({
        mesh,
        vx: Math.cos(a) * out,
        vy: 0.5 + 0.12 * (i % 4),
        vz: Math.sin(a) * out,
        spin: 3 + (i % 3) * 2.5,
        yaw: a + 1.2 * ((i % 3) - 1),
      });
    }
    parent.add(this.root);
    this.pose(0, 0);
  }

  get done(): boolean {
    return this.gone;
  }

  take(e: Readonly<CombatEvent>): void {
    if (e.type === 'windup' && e.id === this.id)
      this.windup = { at: this.clock, duration: e.duration };
    else if ((e.type === 'hit' || e.type === 'miss') && e.id === this.id) {
      this.windup = null;
      this.lunge.v += 2.6;
    } else if (e.type === 'hit' && e.target === this.id) this.flash = 1;
    else if (e.type === 'death' && e.id === this.id) this.fall();
  }

  tell(e: Readonly<FoeEvent>): void {
    if (e.type === 'state' && e.state === 'dead') this.fall();
  }

  update(foe: Foe, drawn: Readonly<FoeDrawn>, dt: number): void {
    this.clock += dt;
    this.feet.copy(drawn.feet);
    fwd.set(drawn.forward.x, drawn.forward.y, drawn.forward.z);
    up.set(drawn.spot.x, drawn.spot.y, drawn.spot.z);
    right.copy(fwd).cross(up);
    this.root.quaternion.setFromRotationMatrix(basis.makeBasis(fwd, up, right));

    const k = Math.min(1, dt * 9);
    const s = foe.state;
    const rolls = s === 'flee' || (s === 'return' && foe.speed > 2);
    this.curl += ((rolls ? 1 : 0) - this.curl) * k;
    this.sitUp += ((s === 'watch' ? 1 : 0) - this.sitUp) * Math.min(1, dt * 5);
    let crouch = s === 'cornered' ? 0.35 : 0;
    if (this.windup) {
      const w = (this.clock - this.windup.at) / Math.max(0.05, this.windup.duration);
      crouch = Math.max(crouch, Math.min(1, w));
      if (w > 1.5) this.windup = null;
    }
    this.crouch += (crouch - this.crouch) * k;
    this.lunge.step(dt);
    this.flash = Math.max(0, this.flash - dt / 0.18);
    for (const m of this.live) m.emissive.setScalar(0.55 * this.flash);
    if (this.diedAt !== null) this.unravel(this.clock - this.diedAt);
    this.pose(foe.walked, foe.alive ? foe.speed : 0);
  }

  place(eye: Readonly<Vec3d>): void {
    placeCameraRelative(this.root, this.feet, eye);
  }

  dispose(): void {
    const seen = new Set<BufferGeometry>();
    this.root.traverse((o) => {
      if (o instanceof Mesh) seen.add(o.geometry as BufferGeometry);
    });
    for (const g of seen) g.dispose();
    for (const m of [...this.live, ...this.strandMaterials]) m.dispose();
    this.root.removeFromParent();
  }

  /** The hare, the ball or something between, `walked` m gone at `speed` m/s. */
  private pose(walked: number, speed: number): void {
    const L = BJARA_LOOK;
    const c = this.curl;
    const hare = 1 - c;
    // A hop: up and forward on the first half of its length, down on the second.
    const hop = speed > 0.1 ? Math.abs(Math.sin((walked / L.hop) * Math.PI)) : 0;
    const lift = L.rise * hop * hare;
    const low = 1 - 0.3 * this.crouch * hare;
    const round = L.ball / L.body;
    this.ball.position.set(
      this.lunge.x * 0.25 - 0.05 * this.crouch * hare,
      (0.17 * hare + L.ball * c) * low + lift,
      0,
    );
    this.ball.scale.setScalar(this.whole);
    this.body.scale.set(
      1.35 * hare + round * c,
      (0.95 * hare + round * c) * low,
      0.9 * hare + round * c,
    );
    // Sitting up pitches the hare about its haunches; rolling turns the ball about its axle.
    const pitch = 0.75 * this.sitUp * hare + 0.25 * hop * hare;
    this.ball.rotation.z = pitch - (walked / L.ball) * c;
    const cs = Math.cos(pitch);
    const sn = Math.sin(pitch);
    this.head.position.set(
      this.ball.position.x + (0.21 * cs - 0.1 * sn) * hare,
      this.ball.position.y + (0.21 * sn + 0.1 * cs) * hare,
      0,
    );
    const rest = Math.max(0.001, hare * this.whole);
    this.head.scale.setScalar(rest);
    this.head.rotation.z = 0.3 * this.sitUp - 0.35 * this.crouch;
    // The ears lie back, flat when it crouches, and stand when it watches.
    for (const e of this.ears) e.rotation.z = 0.55 - 0.45 * this.sitUp + 0.3 * this.crouch;
    this.tail.position.set(
      this.ball.position.x - (0.21 * cs + 0.02 * sn) * hare,
      this.ball.position.y + (-0.21 * sn + 0.02 * cs) * hare,
      0,
    );
    this.tail.scale.setScalar(rest);
    for (const p of this.paws) {
      p.scale.set(1.7 * rest, 0.55 * rest, 0.9 * rest);
      p.position.y = 0.03 + lift * 0.6;
    }
  }

  private fall(): void {
    if (this.diedAt !== null) return;
    this.diedAt = this.clock;
    this.windup = null;
    const y = this.ball.position.y;
    for (const s of this.strands) {
      s.mesh.visible = true;
      s.mesh.position.set(this.ball.position.x, y, 0);
      s.mesh.rotation.set(0, s.yaw, 0.6);
    }
  }

  /** `t` s after the blow: the body shrinks away, the strands fall and fade. */
  private unravel(t: number): void {
    const L = BJARA_LOOK;
    const left = Math.max(0, 1 - t / L.unravel);
    this.whole = Math.max(0.001, left * left);
    const fade = Math.max(0, Math.min(1, (t - L.fadeFrom) / (L.gone - L.fadeFrom)));
    for (const m of this.strandMaterials) m.opacity = 1 - fade;
    const y0 = this.ball.position.y;
    for (const s of this.strands) {
      // Thrown out and up, down under gravity, at rest on the ground.
      const y = y0 + s.vy * t - 4.9 * t * t;
      const lies = y <= 0.01;
      const tl = lies ? (s.vy + Math.sqrt(s.vy * s.vy + 19.6 * (y0 - 0.01))) / 9.8 : t;
      s.mesh.position.set(this.ball.position.x + s.vx * tl, lies ? 0.01 : y, s.vz * tl);
      s.mesh.rotation.z = lies ? 0 : 0.6 + s.spin * t;
    }
    if (t >= L.gone) {
      this.gone = true;
      this.root.visible = false;
    }
  }
}
