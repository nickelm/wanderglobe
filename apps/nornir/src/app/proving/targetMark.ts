/**
 * What marks the player's target (D-1667): a broad ring on the ground round its feet and an arrow that
 * hovers over its head and points down at it. Neither hangs from the figure, which tips as it falls and
 * leans as it goes: they stand by where it is and how the ground lies there. Flat colors with a dark
 * edge, so that they show on snow, on grass and at night.
 */
import {
  BackSide,
  ConeGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicNodeMaterial,
  Quaternion,
  RingGeometry,
  Vector3,
} from 'three/webgpu';
import type { BufferGeometry } from 'three/webgpu';
import type { Vec3d } from '@nickelm/wanderglobe/core';

const UP = new Vector3(0, 1, 0);
const AMBER = '#ffb02e';
const DARK = '#2a1606';

/** The ring round a body of this radius (m): how far outside it, how broad, and its dark edge. */
const RING = { out: 0.3, least: 0.62, broad: 0.15, edge: 0.045, over: 0.07 } as const;
/** The arrow: how high over the head (m), its size, and how it turns and bobs (rad/s, m). */
const ARROW = { over: 0.75, wide: 0.17, long: 0.42, turn: 1.6, bob: 0.07, pace: 3 } as const;

/** Where a target is drawn, and how large it is. */
export interface Marked {
  /** Planet-centered (m). */
  readonly feet: Readonly<Vec3d>;
  readonly radius: number;
  readonly tall: number;
  /** It lies dead: no arrow. */
  readonly fallen: boolean;
  /** The normal of the ground there; straight up where it is not known. */
  readonly normal: Readonly<Vec3d> | null;
}

const flat = (color: string, opacity = 1) =>
  new MeshBasicNodeMaterial({
    color,
    transparent: opacity < 1,
    opacity,
    depthWrite: opacity === 1,
    side: DoubleSide,
    fog: false,
  });

const lying = (from: number, to: number): BufferGeometry =>
  new RingGeometry(from, to, 48).rotateX(-Math.PI / 2);

export class TargetMark {
  readonly group = new Group();
  readonly ring = new Group();
  readonly arrow = new Group();
  private readonly up = new Vector3();
  private readonly turn = new Quaternion();
  private readonly inner: Mesh;
  private readonly rim: Mesh;
  /** The ring again, faint, through the grass that would hide it. */
  private readonly ghost: Mesh;
  private size = 0;

  constructor() {
    this.rim = new Mesh(undefined, flat(DARK, 0.75));
    this.inner = new Mesh(undefined, flat(AMBER, 0.95));
    this.rim.renderOrder = 3;
    this.inner.renderOrder = 4;
    const through = flat(AMBER, 0.25);
    through.depthTest = false;
    this.ghost = new Mesh(undefined, through);
    this.ghost.renderOrder = 2;
    this.ring.add(this.ghost, this.rim, this.inner);

    // Four sides, its point down; the dark one a little larger and drawn from behind only its rim shows.
    const cone = new ConeGeometry(ARROW.wide, ARROW.long, 4).rotateX(Math.PI);
    const shell = new Mesh(cone, flat(DARK));
    shell.scale.set(1.35, 1.2, 1.35);
    shell.material.side = BackSide;
    this.arrow.add(new Mesh(cone, flat(AMBER)), shell);
    this.group.add(this.ring, this.arrow);
    this.group.visible = false;
  }

  /** Stands it by a target, seen from `eye`, at `time` (s); null takes it away. */
  place(t: Marked | null, eye: Readonly<Vec3d>, time: number): void {
    this.group.visible = t !== null;
    if (!t) return;
    this.arrow.visible = !t.fallen;
    const r = Math.max(RING.least, t.radius + RING.out);
    if (r !== this.size) this.resize(r);

    const { feet, normal } = t;
    const from = feet.length();
    this.up.set(feet.x / from, feet.y / from, feet.z / from);
    this.group.position.set(feet.x - eye.x, feet.y - eye.y, feet.z - eye.z);

    const high = t.tall + ARROW.over + ARROW.bob * Math.sin(time * ARROW.pace);
    this.arrow.position.copy(this.up).multiplyScalar(high);
    this.arrow.quaternion
      .setFromUnitVectors(UP, this.up)
      .multiply(this.turn.setFromAxisAngle(UP, time * ARROW.turn));

    if (normal) this.up.set(normal.x, normal.y, normal.z);
    this.ring.quaternion.setFromUnitVectors(UP, this.up);
    this.ring.position.copy(this.up).multiplyScalar(RING.over);
  }

  private resize(r: number): void {
    this.size = r;
    for (const m of [this.rim, this.inner]) m.geometry.dispose();
    this.ghost.geometry = this.inner.geometry = lying(r, r + RING.broad);
    this.rim.geometry = lying(r - RING.edge, r + RING.broad + RING.edge);
  }
}
