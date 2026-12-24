/**
 * The jättevarg on the proving ground's page (WP-2.161): the pack `?wolves=` names, the look a
 * pack's leader is drawn in, that look on the blocky stand-in and on Quaternius's wolf, and the
 * rings and the click's shape of the page's host, larger by the wolf's size. In Node, without a
 * GPU: the figures are built and measured, not drawn.
 */
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { Box3, Color, Mesh, Vector3 } from 'three/webgpu';
import type { MeshLambertNodeMaterial, Object3D } from 'three/webgpu';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BlockyWolf } from '../src/app/proving/blockyWolf';
import {
  gaitFor,
  GltfWolf,
  LENGTH,
  loadWolfModel,
  WOLF_MODEL_PATH,
} from '../src/app/proving/gltfWolf';
import { lookOf, packOf, ProvingWolves } from '../src/app/proving/provingWolves';
import { JATTEVARG_COAT } from '../src/app/proving/wolfView';
import type { WolfPose, WolfView } from '../src/app/proving/wolfView';
import { Combat } from '../src/game/combat';
import { ProvingGround } from '../src/game/proving';
import { JATTEVARG, WOLVES } from '../src/game/wolves';
import { WOLF_ASSETS } from '../tools/models/wolf';
import { testLayout } from './wolvesArena';

const SIZE = JATTEVARG.size;
const RESTING: WolfPose = { state: 'rest', activity: 'roam', speed: 0, walked: 0, slowed: false };

/** The figure's extent along the page's forward (x), up (y) and side (z), in meters. */
function extent(root: Object3D): Vector3 {
  root.updateMatrixWorld(true);
  return new Box3().setFromObject(root).getSize(new Vector3());
}

/** The figure's materials by the color they have, as sRGB hex. */
function colors(root: Object3D): Map<string, number> {
  const out = new Map<string, number>();
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    for (const m of [o.material].flat() as MeshLambertNodeMaterial[])
      out.set(m.name || m.uuid, m.color.getHex());
  });
  return out;
}

afterEach(() => vi.unstubAllGlobals());

describe('the jättevarg: the page', () => {
  it('reads a pack from ?wolves=, with a j for a jättevarg above it', () => {
    expect(packOf('2')).toEqual({ n: 2, leader: false });
    expect(packOf('4')).toEqual({ n: 4, leader: false });
    expect(packOf('3j')).toEqual({ n: 3, leader: true });
    expect(packOf('4J')).toEqual({ n: 4, leader: true });
    for (const no of [null, '', '1', '5', '1j', 'j', '3x', '3jj', '33', '3.5'])
      expect(packOf(no), String(no)).toBeNull();
  });

  it('draws a leader 1.8 times a varg in the dark coat, a varg as the figure is', () => {
    expect(lookOf({ n: WOLVES, leader: false })).toEqual({ size: 1 });
    expect(lookOf({ n: JATTEVARG, leader: true })).toEqual({ size: 1.8, coat: JATTEVARG_COAT });
    // The capsule the rules measure is inside the figure: 3.4 m long, about 1.7 m to the ears.
    expect(LENGTH * SIZE).toBeCloseTo(3.42, 2);
    expect(JATTEVARG.radius * 2).toBeLessThan(LENGTH * SIZE);
    expect(JATTEVARG.height).toBeLessThan(0.96 * SIZE);
  });
});

describe('the jättevarg: the blocky stand-in', () => {
  it('is the same boxes 1.8 times the size, in the coat', () => {
    const varg = new BlockyWolf();
    const big = new BlockyWolf();
    big.look({ size: SIZE, coat: JATTEVARG_COAT });
    varg.update(RESTING, 1 / 60);
    big.update(RESTING, 1 / 60);
    const a = extent(varg.root);
    const b = extent(big.root);
    expect(b.x / a.x).toBeCloseTo(SIZE, 3);
    expect(b.y / a.y).toBeCloseTo(SIZE, 3);
    expect(b.z / a.z).toBeCloseTo(SIZE, 3);
    expect(big.triangles).toBe(varg.triangles);
    // The root itself keeps its size: what the host hangs from it does not grow twice.
    expect(big.root.scale.x).toBe(1);
    // The fur, its darker back and the pale parts take the coat; the paws and the nose stay.
    const was = [...colors(varg.root).values()];
    const now = [...colors(big.root).values()];
    const shade = new Color(JATTEVARG_COAT.main).multiplyScalar(0.72).getHex();
    expect(new Set(now)).toEqual(
      new Set([JATTEVARG_COAT.main, shade, JATTEVARG_COAT.light, 0x3a342e]),
    );
    expect(now.filter((c) => c === 0x3a342e)).toHaveLength(
      was.filter((c) => c === 0x3a342e).length,
    );
    expect(now.filter((c) => c === JATTEVARG_COAT.light)).toHaveLength(
      was.filter((c) => c === 0xc6bca9).length,
    );
  });

  it('strides 1.8 times as far, and topples and fades as a varg does', () => {
    const legs = (v: WolfView) => {
      const out: number[] = [];
      v.root.traverse((o) => {
        if (o.children.length === 2 && o.children.every((c) => c instanceof Mesh))
          out.push(o.rotation.z);
      });
      return out;
    };
    const varg = new BlockyWolf();
    const big = new BlockyWolf();
    big.look({ size: SIZE });
    // The same point of the stride after 1.8 times the way.
    varg.update({ ...RESTING, state: 'chase', speed: 3, walked: 0.4 }, 1 / 60);
    big.update({ ...RESTING, state: 'chase', speed: 3, walked: 0.4 * SIZE }, 1 / 60);
    const a = legs(varg);
    const b = legs(big);
    expect(a.some((r) => Math.abs(r) > 0.1)).toBe(true);
    a.forEach((r, i) => expect(b[i]).toBeCloseTo(r, 6));
    big.cue({ type: 'death' });
    for (let i = 0; i < 4 * 60; i++) big.update({ ...RESTING, state: 'dead' }, 1 / 60);
    expect(big.done).toBe(true);
    expect(big.root.visible).toBe(false);
  });
});

describe("the jättevarg: Quaternius's wolf", () => {
  const model = async () => {
    const file = Uint8Array.from(readFileSync(join(WOLF_ASSETS, basename(WOLF_MODEL_PATH))));
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(Uint8Array.from(file))));
    return loadWolfModel('wolf');
  };

  it('is the same figure 1.8 times the size, its two fur materials in the coat', async () => {
    const m = await model();
    const varg = new GltfWolf(m);
    const big = new GltfWolf(m);
    big.look({ size: SIZE, coat: JATTEVARG_COAT });
    const a = extent(varg.root);
    const b = extent(big.root);
    expect(a.x).toBeCloseTo(LENGTH, 2);
    expect(b.x).toBeCloseTo(LENGTH * SIZE, 2);
    expect(b.y / a.y).toBeCloseTo(SIZE, 3);
    expect(big.root.scale.x).toBe(1);
    expect(big.triangles).toBe(varg.triangles);
    const was = colors(varg.root);
    const now = colors(big.root);
    expect([...now.keys()].sort()).toEqual(['Eyes_Black', 'Main', 'Main_Light', 'Nose']);
    expect(now.get('Main')).toBe(JATTEVARG_COAT.main);
    expect(now.get('Main_Light')).toBe(JATTEVARG_COAT.light);
    expect(now.get('Nose')).toBe(was.get('Nose'));
    expect(now.get('Eyes_Black')).toBe(was.get('Eyes_Black'));
    // The varg beside it keeps its grey: every figure has its own materials.
    expect(was.get('Main')).not.toBe(JATTEVARG_COAT.main);
    expect(colors(varg.root).get('Main')).toBe(was.get('Main'));
    // It plays: a bite's wind-up, a hit and a death on the larger figure, to its fade.
    big.update({ ...RESTING, state: 'chase', speed: JATTEVARG.speed.chase, walked: 3 }, 0.1);
    big.cue({ type: 'windup', duration: JATTEVARG.bite.windup });
    big.update({ ...RESTING, state: 'chase' }, 0.7);
    big.cue({ type: 'hit' });
    big.cue({ type: 'death' });
    for (let i = 0; i < 4 * 60; i++) big.update({ ...RESTING, state: 'dead' }, 1 / 60);
    expect(big.done).toBe(true);
    expect(extent(big.root).x).toBeGreaterThan(LENGTH);
  });

  it('keeps its clips to its longer stride', () => {
    // A varg walks its clip at 1.5 m/s and gallops it at 7; a jättevarg at 1.8 times those.
    expect(gaitFor(1.5, 1)).toEqual({ name: 'Walk', scale: 1 });
    expect(gaitFor(7, 1)).toEqual({ name: 'Gallop', scale: 1 });
    expect(gaitFor(1.5 * SIZE, SIZE)).toEqual({ name: 'Walk', scale: 1 });
    const chase = gaitFor(JATTEVARG.speed.chase, SIZE)!;
    expect(chase.name).toBe('Gallop');
    expect(chase.scale).toBeCloseTo(10 / 12.6, 6);
    // Holding back it walks (4 m/s, where a varg gallops); going home at 6 m/s it gallops.
    expect(gaitFor(4, 1)?.name).toBe('Gallop');
    expect(gaitFor(4, SIZE)?.name).toBe('Walk');
    expect(gaitFor(JATTEVARG.speed.circle, SIZE)?.name).toBe('Walk');
    expect(gaitFor(JATTEVARG.speed.back, SIZE)?.name).toBe('Gallop');
    expect(gaitFor(0.1, SIZE)).toBeNull();
  });
});

describe('the jättevarg: the host', () => {
  /** A patch with a den 20 m north of its center, a pack of two under a leader resting there. */
  const host = () => {
    const ground = new ProvingGround(testLayout([{ kind: 'den', x: 0, y: 20, radius: 30 }]));
    const combat = new Combat({ seed: 1983, attempt: 1 });
    combat.add(combat.playerSpec());
    combat.pose('player', ground.point(0, -80, 0), 0);
    const looks: unknown[] = [];
    const wolves = new ProvingWolves(ground, combat, { seed: 1983, attempt: 1 }, () => {
      const v = new BlockyWolf();
      const look = v.look.bind(v);
      v.look = (l) => (looks.push(l), look(l));
      return v;
    });
    return { ground, combat, wolves, looks };
  };

  it('keeps a pack of vargar for a save, and never a jättevarg’s', () => {
    const { wolves } = host();
    wolves.spawn(3, { leader: true });
    expect(wolves.kept).toEqual([]);
    wolves.spawnAt(20, 20, 2);
    expect(wolves.kept).toEqual([2]);
    wolves.spawn(4);
    expect(wolves.kept).toEqual([4]);
  });

  it('starts a pack under a leader at the den and gives each figure its look', () => {
    const { wolves, looks } = host();
    wolves.spawn(2, { leader: true });
    expect(wolves.rules.all.map((w) => w.fighter.name)).toEqual(['Varg', 'Varg', 'Jättevarg']);
    expect(wolves.entries.size).toBe(3);
    expect(looks).toEqual([{ size: 1 }, { size: 1 }, { size: 1.8, coat: JATTEVARG_COAT }]);
    // The buttons' packs replace it; a pack without a leader has none.
    wolves.spawn(3);
    expect(wolves.rules.all.map((w) => w.fighter.name)).toEqual(['Varg', 'Varg', 'Varg']);
    // The page's reset keeps the leader.
    wolves.spawn(2, { leader: true });
    wolves.reset();
    expect(wolves.rules.all.map((w) => w.leader)).toEqual([false, false, true]);
    expect(wolves.entries.size).toBe(3);
    // The animated wolf arrives: the new figures have the looks again.
    looks.length = 0;
    wolves.setFactory(() => new BlockyWolf(), 'gltf');
    const drawn = [...wolves.entries.values()];
    expect(drawn.map((e) => e.wolf.leader)).toEqual([false, false, true]);
    expect(extent(drawn[2].view.root).x / extent(drawn[0].view.root).x).toBeCloseTo(SIZE, 3);
  });

  it('hangs the rings 1.8 times as wide under the leader', () => {
    const { wolves } = host();
    wolves.spawn(2, { leader: true });
    const lead = wolves.entries.get('wolf-0-lead')!;
    const varg = wolves.entries.get('wolf-0-0')!;
    for (const [e, size] of [
      [lead, SIZE],
      [varg, 1],
    ] as const) {
      // The target's ring hangs from `rootOf`, the telegraph beside it, both at the feet.
      const anchor = wolves.rootOf(e.wolf.id)!;
      expect(anchor.parent).toBe(e.view.root);
      expect(e.ring.parent).toBe(anchor);
      expect(anchor.scale.toArray()).toEqual([size, size, size]);
      expect(e.view.root.scale.x).toBe(1);
      e.ring.visible = true;
      // The telegraph's outer edge: 1.1 m round a varg, 1.98 m round the jättevarg, outside its body.
      expect(extent(anchor).x / 2).toBeCloseTo(1.1 * size, 3);
      expect(extent(anchor).x / 2).toBeGreaterThan(e.wolf.fighter.spec.radius + 0.6);
    }
  });

  it('gives a click a shape 1.8 times as long and as high', () => {
    const { ground, wolves } = host();
    wolves.spawn(2, { leader: true });
    wolves.frame(1 / 60, []);
    // Seen from the east, level: north to the right, up on the screen, a pixel a centimeter.
    const project = (p: { x: number; y: number; z: number }) => {
      const q = ground.local(p as never);
      const up = Math.hypot(p.x, p.y, p.z) - ground.radius - ground.elevation;
      return { x: q.y * 100, y: -up * 100 };
    };
    const shapes = new Map(wolves.shapes(project).map((s) => [s.id, s]));
    expect([...shapes.keys()]).toEqual(['wolf-0-0', 'wolf-0-1', 'wolf-0-lead']);
    const measure = (id: string) => {
      const s = shapes.get(id)!;
      const w = wolves.rules.find(id)!;
      // Nose to tail along the heading, as far as it is turned to the eye, and the back's height.
      const along = Math.abs(Math.cos(w.fighter.heading)) || 1e-9;
      return { long: Math.abs(s.b.x - s.a.x) / along, high: -(s.a.y + s.b.y) / 2, width: s.width };
    };
    const a = measure('wolf-0-0');
    const b = measure('wolf-0-lead');
    expect(a.long).toBeCloseTo(145, 0);
    expect(b.long).toBeCloseTo(145 * SIZE, 0);
    expect(a.high).toBeCloseTo(55, 0);
    expect(b.high).toBeCloseTo(55 * SIZE, 0);
    expect(b.width).toBeGreaterThanOrEqual(0.6 * 90 * SIZE - 1);
  });
});
