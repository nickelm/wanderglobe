/**
 * The proving ground's fight, drawn (WP-2.126): the training dummies, the target's ring, and
 * what the combat rules' events look like (D-054's rule: the rules lead, the animation follows).
 *
 * - **The dummies.** A post on a crossed foot, a bundle for a body, a bar for arms and a round
 *   head, flat-shaded in the palette: straw, timber, and a leather-bound sparring dummy. Blocky
 *   and toy-like, no faces (Rule 15). Each is placed relative to the eye every frame (Rule 4).
 * - **A hit** flashes the struck dummy pale for a moment and rocks it on its post away from the
 *   blow, on a spring. **A wind-up** (D-716) leans the striker back over the wind-up and throws
 *   it forward when the blow lands; a dummy's wind-up also lights a ring on the ground under it,
 *   the telegraph a sidestep will read. **A fall** tips the dummy onto its back; it stands again
 *   when the rules revive it. No gore, nothing left lying (Tone Rules).
 * - **The target** wears an amber ring at its foot, a dummy's or a wolf's (whose figures
 *   `ProvingWolves` draws). **The player**, fallen, lies face down ahead of the camera until it
 *   rises.
 */
import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  Matrix4,
  Mesh,
  MeshBasicNodeMaterial,
  MeshLambertNodeMaterial,
  RingGeometry,
  Vector3,
} from 'three/webgpu';
import type { BufferGeometry } from 'three/webgpu';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { localFrame } from '@nickelm/wanderglobe/edits';
import { placeCameraRelative } from '@nickelm/wanderglobe/render';
import type { Combat, CombatEvent, Fighter } from '../../game/combat';
import type { ProvingDummy } from '../../game/proving';
import type { SceneExtra } from './scene';

/** The dummies' colors (sRGB): straw, timber, leather; the post and the foot are timber. */
const LOOKS = [
  { body: 0xc9b06a, head: 0xd8c28a },
  { body: 0x8b6b45, head: 0xa88457 },
  { body: 0x8e4f3a, head: 0xb98a63 },
] as const;
const POST = 0x6b4f32;
const FOOT = 0x574029;
const ROPE = 0xd9cba0;
const AMBER = 0xffb347;
const TELEGRAPH = 0xe0603a;

/** A lean on a spring: it follows `target`, and an impulse throws it (rad, rad/s). */
class Spring {
  x = 0;
  v = 0;
  target = 0;
  constructor(
    private readonly k = 160,
    private readonly c = 14,
  ) {}
  step(dt: number): void {
    // In steps of at most 1/120 s, so a long frame (or a sped-up clock) never throws it wild.
    const n = Math.ceil(dt * 120);
    const h = dt / Math.max(1, n);
    for (let i = 0; i < n; i++) {
      const a = this.k * (this.target - this.x) - this.c * this.v;
      this.v += a * h;
      this.x += this.v * h;
    }
  }
}

/** A wind-up under way: when it began and how long it lasts (the rules' clock, s). */
interface Windup {
  start: number;
  duration: number;
}

/** How far back a wind-up leans the striker (rad), and how hard the blow throws it forward. */
const WINDUP_LEAN = 0.22;
const LUNGE = 4.5;
/** How hard a blow of weapon damage rocks a dummy (rad/s). */
const ROCK = 2.6;
/** A fallen dummy lies this far back (rad), and gets there at this rate (1/s). */
const FALLEN = 1.45;
const FALL_RATE = 2.2;

class DummyView {
  readonly root = new Group();
  readonly pivot = new Group();
  readonly materials: MeshLambertNodeMaterial[] = [];
  /** Tilt toward the dummy's front (x) and its right (z). */
  readonly tiltX = new Spring(120, 7);
  readonly tiltZ = new Spring(120, 7);
  flash = 0;
  fall = 0;
  windup: Windup | null = null;
  heading: number;
  readonly telegraph: Mesh;
  private readonly telegraphMat: MeshBasicNodeMaterial;
  readonly feet: Vec3d;

  constructor(
    readonly dummy: ProvingDummy,
    look: (typeof LOOKS)[number],
  ) {
    this.feet = dummy.feet.clone();
    this.heading = dummy.piece.heading;
    const part = (g: BufferGeometry, color: number, y: number) => {
      const m = new MeshLambertNodeMaterial({ color: new Color(color), flatShading: true });
      this.materials.push(m);
      const mesh = new Mesh(g, m);
      mesh.position.y = y;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.pivot.add(mesh);
      return mesh;
    };
    // The foot: two crossed planks on the ground.
    part(new BoxGeometry(0.9, 0.12, 0.16), FOOT, 0.06);
    part(new BoxGeometry(0.16, 0.12, 0.9), FOOT, 0.06);
    part(new CylinderGeometry(0.06, 0.075, 1.95, 6), POST, 0.975);
    part(new CylinderGeometry(0.27, 0.23, 0.78, 7), look.body, 1.2);
    part(new CylinderGeometry(0.285, 0.285, 0.08, 7), ROPE, 1.05);
    part(new BoxGeometry(0.14, 0.11, 1.15), POST, 1.5);
    part(new IcosahedronGeometry(0.19, 0), look.head, 1.86);
    this.root.add(this.pivot);

    this.telegraphMat = new MeshBasicNodeMaterial({
      color: new Color(TELEGRAPH),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: DoubleSide,
      fog: false,
    });
    this.telegraph = new Mesh(new RingGeometry(0.75, 1.0, 32), this.telegraphMat);
    this.telegraph.rotation.x = -Math.PI / 2;
    this.telegraph.position.y = 0.04;
    this.telegraph.renderOrder = 3;
    this.root.add(this.telegraph);
  }

  setTelegraph(k: number): void {
    this.telegraphMat.opacity = 0.85 * k;
    this.telegraph.visible = k > 0.01;
  }
}

const delta = new Vec3d();
const basis = new Matrix4();
const fwd = new Vector3();
const up = new Vector3();
const right = new Vector3();

export class FightView implements SceneExtra {
  readonly group = new Group();
  readonly dummies = new Map<string, DummyView>();
  /** The player's lean: back over a wind-up, forward on the blow (rad, forward positive). */
  readonly playerLean = new Spring();
  /** The player's fall onto its back (0 standing, 1 down). */
  playerFall = 0;
  private playerWindup: Windup | null = null;
  private readonly ring: Mesh;
  /** The root of a fighter drawn elsewhere (a wolf, WP-2.127), for the target's ring. */
  rootOf: ((id: string) => Group | undefined) | null = null;

  constructor(
    readonly combat: Combat,
    dummies: readonly ProvingDummy[],
  ) {
    dummies.forEach((d, i) => {
      const v = new DummyView(d, LOOKS[i % LOOKS.length]);
      this.dummies.set(d.spec.id, v);
      this.group.add(v.root);
    });
    this.ring = new Mesh(
      new RingGeometry(0.55, 0.68, 32),
      new MeshBasicNodeMaterial({
        color: new Color(AMBER),
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        side: DoubleSide,
        fog: false,
      }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.03;
    this.ring.renderOrder = 3;
    this.ring.visible = false;
  }

  /** Reads the rules' events: wind-ups, blows, falls. */
  apply(events: readonly CombatEvent[], playerId: string): void {
    for (const e of events) {
      switch (e.type) {
        case 'windup': {
          const w = { start: e.time, duration: e.duration };
          if (e.id === playerId) this.playerWindup = w;
          else {
            const v = this.dummies.get(e.id);
            if (v) v.windup = w;
          }
          break;
        }
        case 'hit':
        case 'miss':
        case 'slow': {
          // The striker's blow lands: thrown forward out of its wind-up.
          if (e.id === playerId) {
            this.playerWindup = null;
            this.playerLean.v += LUNGE;
          } else {
            const v = this.dummies.get(e.id);
            if (v) {
              v.windup = null;
              v.tiltX.v += LUNGE * 0.7;
            }
          }
          if (e.type === 'miss') break;
          const struck = this.dummies.get(e.target);
          if (struck) {
            const amount = e.type === 'hit' ? e.amount : 8;
            this.rock(struck, this.combat.get(e.id), Math.min(2, amount / 22));
            struck.flash = 1;
          } else if (e.target === playerId) {
            this.playerLean.v -= ROCK * 0.6;
          }
          break;
        }
        case 'fall':
          // Doubled up over the landing.
          if (e.id === playerId) this.playerLean.v += LUNGE;
          break;
        case 'death':
          if (e.id === playerId) this.playerWindup = null;
          else {
            const v = this.dummies.get(e.id);
            if (v) v.windup = null;
          }
          break;
      }
    }
  }

  /** Advances the springs and the falls by `dt` seconds of the page. */
  update(dt: number, playerId: string): void {
    const now = this.combat.time;
    const player = this.combat.get(playerId);
    const k = (w: Windup | null) =>
      w ? Math.min(1, Math.max(0, (now - w.start) / Math.max(0.05, w.duration))) : 0;
    this.playerLean.target = -WINDUP_LEAN * k(this.playerWindup);
    this.playerLean.step(dt);
    this.playerFall = approach(this.playerFall, player.dead ? 1 : 0, dt * FALL_RATE);
    for (const [id, v] of this.dummies) {
      const f = this.combat.get(id);
      // A dummy that fights back turns on its post toward its target.
      if (f.target !== null) {
        const t = this.combat.get(f.target);
        const { east, north } = localFrame(f.up);
        delta.copy(t.feet).sub(f.feet);
        const want = Math.atan2(delta.dot(east), delta.dot(north));
        let dh = want - v.heading;
        dh -= 2 * Math.PI * Math.round(dh / (2 * Math.PI));
        v.heading += dh * Math.min(1, dt * 6);
        this.combat.pose(id, f.feet, v.heading);
      }
      v.tiltX.target = -WINDUP_LEAN * 1.4 * k(v.windup);
      v.tiltX.step(dt);
      v.tiltZ.step(dt);
      v.fall = approach(v.fall, f.dead ? 1 : 0, dt * FALL_RATE);
      v.flash = Math.max(0, v.flash - dt / 0.18);
      for (const m of v.materials) m.emissive.setScalar(0.55 * v.flash);
      v.setTelegraph(v.windup ? 0.35 + 0.65 * k(v.windup) : 0);
    }
    // The ring at the target's foot: a dummy's, or another figure's (a wolf's, `rootOf`).
    const target =
      player.target === null
        ? null
        : (this.dummies.get(player.target)?.root ?? this.rootOf?.(player.target) ?? null);
    if (target) {
      if (this.ring.parent !== target) target.add(this.ring);
      this.ring.visible = true;
    } else {
      this.ring.visible = false;
    }
  }

  /** The player's lean for the scene's figure (rad, forward positive): fallen, face down ahead. */
  get playerPose(): number {
    return this.playerLean.x * (1 - this.playerFall) + (Math.PI / 2) * smooth(this.playerFall);
  }

  /** Places every dummy relative to the eye (Rule 4). */
  place(eye: Readonly<Vec3d>): void {
    for (const v of this.dummies.values()) {
      placeCameraRelative(v.root, v.feet, eye);
      const u = v.feet.clone().normalize();
      const { east, north } = localFrame(u);
      const s = Math.sin(v.heading);
      const c = Math.cos(v.heading);
      fwd.set(north.x * c + east.x * s, north.y * c + east.y * s, north.z * c + east.z * s);
      up.set(u.x, u.y, u.z);
      right.copy(fwd).cross(up);
      basis.makeBasis(fwd, up, right);
      v.root.quaternion.setFromRotationMatrix(basis);
      // Forward tilt (head toward +x) is about +z, negative; toward +z (right) is about +x.
      const fallen = smooth(v.fall) * FALLEN;
      v.pivot.rotation.set(v.tiltZ.x, 0, -(v.tiltX.x - fallen));
    }
  }

  /** Rocks a dummy away from its striker. */
  private rock(v: DummyView, from: Fighter, strength: number): void {
    const f = this.combat.get(v.dummy.spec.id);
    delta.copy(f.feet).sub(from.feet);
    const { east, north } = localFrame(f.up);
    const e = delta.dot(east);
    const n = delta.dot(north);
    const len = Math.hypot(e, n) || 1;
    // The blow's way in the dummy's frame: forward along its heading, right across it.
    const s = Math.sin(v.heading);
    const c = Math.cos(v.heading);
    const along = (n * c + e * s) / len;
    const across = (e * c - n * s) / len;
    v.tiltX.v += ROCK * strength * along;
    v.tiltZ.v += ROCK * strength * across;
  }
}

function approach(x: number, to: number, step: number): number {
  return x < to ? Math.min(to, x + step) : Math.max(to, x - step);
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}
