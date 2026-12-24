/**
 * The blocky stand-in wolf (WP-2.127): boxes in the page's flat-shaded style, as the training
 * dummies are (D-826), about a wolf's size (1.9 m from nose to tail's tip, 0.8 m at the shoulder,
 * against the 1.8 m figure). It is the fallback when the animated wolf cannot load, and the
 * figure under `?wolf=blocky`.
 *
 * - **The body.** A torso, a deeper chest, a head with a snout, a nose and two ears, four legs
 *   on hips and shoulders with dark paws, and a tail; grey fur over a pale chest. No eyes, no
 *   teeth, nothing that bleeds (Rule 15).
 * - **The gait.** A procedural trot: the diagonal pairs swing together, their phase carried by
 *   the distance run, the stride lengthening and the swing growing with the speed; above 6 m/s
 *   a bound, the front pair and the hind pair together. The body bobs on the stride.
 * - **Resting.** The sitter sits on its haunches; a sniffer lowers its head; a howl sits up and
 *   lifts the head.
 * - **The bite.** Its wind-up crouches and draws the head back (the telegraph); the bite throws
 *   the body forward and snaps the head down.
 * - **A hit** flashes it pale and jolts it back. **Fleeing**, the tail tucks and the head drops.
 * - **Death.** It topples onto its side, lies a moment, and fades out; nothing stays.
 * - **Another look** (`look`, WP-2.161: the jättevarg). The same boxes larger, the fur and its
 *   darker back in the look's main color and the pale parts in its light one; the stride grows
 *   with the size.
 */
import { BoxGeometry, Color, Group, Mesh, MeshLambertNodeMaterial } from 'three/webgpu';
import type { BufferGeometry } from 'three/webgpu';
import { FADE, LIE, Spring, TOPPLE } from './wolfView';
import type { WolfCue, WolfLook, WolfPose, WolfView } from './wolfView';

const FUR = 0x8a8174;
const BACK = 0x6b645a;
const PALE = 0xc6bca9;
const DARK = 0x3a342e;
/** The back's fur against the flanks', for a look's coat. */
const BACK_SHADE = 0.72;

/** Stride at a trot and at a bound (m per cycle). */
const TROT_STRIDE = 1.2;
const BOUND_STRIDE = 2.4;
const BOUND_SPEED = 6;

export class BlockyWolf implements WolfView {
  readonly root = new Group();
  readonly triangles: number;
  /** Topples about the forward axis at death. */
  private readonly topple = new Group();
  /** Everything but the hind legs: pitches about the hips to sit. */
  private readonly torso = new Group();
  private readonly head = new Group();
  private readonly tail = new Group();
  private readonly ears: Mesh[] = [];
  /** Front left, front right, hind left, hind right. */
  private readonly legs: Group[] = [];
  private readonly materials: MeshLambertNodeMaterial[] = [];
  /** Which of the body's four colors each material was made in. */
  private readonly tones: number[] = [];
  private size = 1;
  private readonly lunge = new Spring(150, 13);
  private readonly jolt = new Spring(180, 16);
  private phase = 0;
  private sit = 0;
  private headPitch = 0;
  private tailAngle = -0.5;
  private windup: { at: number; duration: number } | null = null;
  private clock = 0;
  private flash = 0;
  private diedAt: number | null = null;
  private faded = false;

  constructor() {
    let tris = 0;
    const part = (parent: Group, g: BufferGeometry, color: number, x: number, y: number, z = 0) => {
      const m = new MeshLambertNodeMaterial({ color: new Color(color), flatShading: true });
      this.materials.push(m);
      this.tones.push(color);
      const mesh = new Mesh(g, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      tris += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
      return mesh;
    };
    this.root.add(this.topple);
    // The hips: the torso pitches about them to sit.
    this.torso.position.set(-0.34, 0.56, 0);
    this.topple.add(this.torso);
    const t = this.torso;
    part(t, new BoxGeometry(0.92, 0.3, 0.3), FUR, 0.34, 0.06);
    part(t, new BoxGeometry(0.78, 0.07, 0.26), BACK, 0.32, 0.23);
    part(t, new BoxGeometry(0.36, 0.4, 0.34), FUR, 0.66, 0.08);
    part(t, new BoxGeometry(0.2, 0.3, 0.28), PALE, 0.8, -0.02);
    // The head on its neck, at the chest's front.
    this.head.position.set(0.86, 0.24, 0);
    t.add(this.head);
    part(this.head, new BoxGeometry(0.28, 0.24, 0.24), FUR, 0.1, 0.04);
    part(this.head, new BoxGeometry(0.2, 0.12, 0.14), PALE, 0.32, -0.02);
    part(this.head, new BoxGeometry(0.05, 0.06, 0.08), DARK, 0.44, 0.01);
    for (const side of [-1, 1]) {
      const ear = part(this.head, new BoxGeometry(0.06, 0.14, 0.07), BACK, 0.03, 0.22, 0.08 * side);
      this.ears.push(ear);
    }
    // The tail, from the rump.
    this.tail.position.set(-0.12, 0.12, 0);
    t.add(this.tail);
    part(this.tail, new BoxGeometry(0.44, 0.1, 0.1), BACK, -0.22, 0);
    part(this.tail, new BoxGeometry(0.1, 0.09, 0.09), PALE, -0.46, 0);
    // The legs: shoulders on the torso, hips at its pivot.
    const leg = (parent: Group, x: number, y: number, z: number) => {
      const g = new Group();
      g.position.set(x, y, z);
      parent.add(g);
      part(g, new BoxGeometry(0.1, 0.52, 0.1), FUR, 0, -0.26);
      part(g, new BoxGeometry(0.13, 0.05, 0.12), DARK, 0.02, -0.52);
      this.legs.push(g);
    };
    leg(t, 0.68, -0.04, -0.11);
    leg(t, 0.68, -0.04, 0.11);
    leg(this.topple, -0.34, 0.56, -0.11);
    leg(this.topple, -0.34, 0.56, 0.11);
    this.triangles = tris;
  }

  get done(): boolean {
    return this.faded;
  }

  look(l: WolfLook): void {
    this.size = l.size;
    this.topple.scale.setScalar(l.size);
    if (!l.coat) return;
    this.materials.forEach((m, i) => {
      const tone = this.tones[i];
      if (tone === FUR) m.color.setHex(l.coat!.main);
      else if (tone === BACK) m.color.setHex(l.coat!.main).multiplyScalar(BACK_SHADE);
      else if (tone === PALE) m.color.setHex(l.coat!.light);
    });
  }

  cue(c: WolfCue): void {
    switch (c.type) {
      case 'windup':
        this.windup = { at: this.clock, duration: c.duration };
        break;
      case 'bite':
        this.windup = null;
        this.lunge.v += 3.2;
        this.headPitch = -0.5;
        break;
      case 'hit':
        this.flash = 1;
        this.jolt.v -= 1.6;
        break;
      case 'death':
        this.windup = null;
        if (this.diedAt === null) this.diedAt = this.clock;
        break;
      case 'howl':
      case 'flee':
        break;
    }
  }

  update(pose: WolfPose, dt: number): void {
    this.clock += dt;
    const k = Math.min(1, dt * 8);
    // The gait: phase from the distance run; a trot, or a bound when fast.
    const speed = pose.state === 'dead' ? 0 : pose.speed;
    const bound = speed > BOUND_SPEED;
    const stride = (bound ? BOUND_STRIDE : TROT_STRIDE) * this.size;
    this.phase = (pose.walked / stride) * 2 * Math.PI;
    const swing = speed > 0.1 ? Math.min(0.75, 0.25 + speed * 0.05) : 0;
    const p = this.phase;
    const offsets = bound ? [0, 0.25, Math.PI, Math.PI + 0.25] : [0, Math.PI, Math.PI, 0];
    // Resting postures.
    const sitting =
      (pose.state === 'rest' && pose.activity === 'sit' && speed < 0.2) || pose.state === 'howl';
    this.sit += ((sitting ? 1 : 0) - this.sit) * Math.min(1, dt * 4);
    const sniffing = pose.state === 'rest' && pose.activity !== 'sit' && speed < 1.5;
    const fleeing = pose.state === 'flee';
    let wantHead = sniffing ? -0.45 : fleeing ? -0.3 : 0;
    if (pose.state === 'howl') wantHead = 0.75;
    let crouch = 0;
    if (this.windup) {
      const w = Math.min(1, (this.clock - this.windup.at) / Math.max(0.05, this.windup.duration));
      crouch = w;
      wantHead = 0.25 * w;
    }
    this.headPitch += (wantHead - this.headPitch) * k;
    this.tailAngle += ((fleeing ? -1.25 : speed > 3 ? -0.15 : -0.55) - this.tailAngle) * k;
    this.lunge.step(dt);
    this.jolt.step(dt);

    // Sitting pitches the torso up about the hips and folds the hind legs.
    const pitch = 0.5 * this.sit - 0.12 * crouch;
    this.torso.rotation.z = pitch;
    this.torso.position.x = -0.34 + this.lunge.x * 0.3 - 0.06 * crouch + this.jolt.x * 0.12;
    const bob = speed > 0.1 ? 0.025 * Math.abs(Math.sin(p)) : 0;
    this.torso.position.y = 0.56 - 0.2 * this.sit - 0.07 * crouch + bob;
    for (let i = 0; i < 4; i++) {
      const lg = this.legs[i];
      let a = swing * Math.sin(p + offsets[i]);
      if (i < 2)
        a -= pitch; // the front legs stay upright under a pitched torso
      else a += 0.85 * this.sit; // the hind legs fold forward under the haunches
      lg.rotation.z = a;
      if (i >= 2) {
        lg.position.y = 0.56 - 0.2 * this.sit - 0.07 * crouch + bob;
        lg.position.x = -0.34 + this.lunge.x * 0.3 + this.jolt.x * 0.12;
      }
    }
    this.head.rotation.z = this.headPitch - 0.5 * this.sit * (pose.state === 'howl' ? 0 : 1);
    this.tail.rotation.z = this.tailAngle;
    for (const e of this.ears) e.rotation.z = fleeing ? -0.7 : 0;

    // A hit's flash; a death's topple and fade.
    this.flash = Math.max(0, this.flash - dt / 0.18);
    for (const m of this.materials) m.emissive.setScalar(0.55 * this.flash);
    if (this.diedAt !== null) {
      const t = this.clock - this.diedAt;
      const fall = Math.min(1, t / TOPPLE);
      this.topple.rotation.x = (Math.PI / 2) * fall * fall;
      this.topple.position.y = 0.12 * fall * this.size;
      const fade = Math.max(0, (t - TOPPLE - LIE) / FADE);
      if (fade > 0) {
        for (const m of this.materials) {
          if (!m.transparent) {
            m.transparent = true;
            m.depthWrite = false;
            m.needsUpdate = true;
          }
          m.opacity = Math.max(0, 1 - fade);
        }
      }
      if (fade >= 1) {
        this.faded = true;
        this.root.visible = false;
      }
    }
  }

  dispose(): void {
    this.root.traverse((o) => {
      if (o instanceof Mesh) o.geometry.dispose();
    });
    for (const m of this.materials) m.dispose();
    this.root.removeFromParent();
  }
}
