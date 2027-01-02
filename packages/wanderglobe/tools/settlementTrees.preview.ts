/**
 * A settlement's trees on a stage, as the older models and as the forest's grown ones (WP-2.294,
 * `settlementTrees.ts`), with crowns made of masses of leaves beside them: to PNGs, with what each
 * frame draws.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/settlementTrees.preview.ts
 *   env: W, H, OUT (default tools/out/settlement-trees), LOOK=simple,grown, SHOTS (below; `all`),
 *        MASSES=<file> a temple's masses in place of the made-up ring: { kind, halfShare, masses: [x, y up,
 *        z, radius][] } in a kit part's own frame, TREES=0 leaves the trees out.
 *
 * The green has a great oak with its hung lamps, a street of young trees leads away from it, a ring of
 * masses stands to the east and a guardian tree of needles and one of birch leaves to the west.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { float } from 'three/tsl';
import type { LeafMass } from '../src/world/placement/crowns';
import { PACKS } from '../src/world/settlements/grown/packs';
import type { Prop } from '../src/world/settlements/grown/types';
import { WARMEST_PHASE } from '../src/render/common/seasons';
import { ForestLayer } from '../src/render/world/forest/forestLayer';
import { SettlementTrees } from '../src/render/world/forest/settlementTrees';
import type { TerrainRenderer } from '../src/render/world/terrain/terrainRenderer';
import { testGpu } from '../tests/gpu/device';
import { headlessRenderer } from '../tests/gpu/renderer';
import { KitStage, planOfParts, roll } from './grownKit.scene';
import { readKit } from './kitDisk';
import { encodePng } from './png';
import { readTrees } from './treeKitFile';

const env = process.env;
const OUT = env.OUT ?? join(import.meta.dirname, 'out', 'settlement-trees');
const W = Number(env.W ?? 960);
const H = Number(env.H ?? 544);

type P3 = [number, number, number];
interface Shot {
  from: P3;
  to: P3;
  fov?: number;
  /** The mean temperature at midsummer's height and elsewhere (°C; a summer's day is 18). */
  warm?: number;
  sun?: [number, number];
}
const NOON: [number, number] = [48, 215];
const DUSK: [number, number] = [-7, 290];
const TEMPLE = [34, 4] as const;
const SHOTS: Record<string, Shot> = {
  green: { from: [-4, -17, 1.7], to: [0, 0, 5], fov: 60 },
  greenfall: { from: [-4, -17, 1.7], to: [0, 0, 5], fov: 60, warm: 7.5 },
  greenwinter: { from: [-4, -17, 1.7], to: [0, 0, 5], fov: 60, warm: -7 },
  greendusk: { from: [-3, -12, 1.7], to: [0, 0, 5], fov: 60, sun: DUSK },
  street: { from: [0, 12, 1.7], to: [0, 60, 4], fov: 60 },
  above: { from: [-40, -50, 45], to: [6, 20, 0], fov: 55 },
  far: { from: [-120, -210, 30], to: [6, 30, 0], fov: 22 },
  temple: { from: [TEMPLE[0], TEMPLE[1] - 22, 1.7], to: [TEMPLE[0], TEMPLE[1], 9], fov: 60 },
  templeup: { from: [TEMPLE[0], TEMPLE[1] - 1, 1.7], to: [TEMPLE[0], TEMPLE[1] + 1, 12], fov: 75 },
  templeaway: { from: [TEMPLE[0] + 20, TEMPLE[1] - 82, 6], to: [TEMPLE[0], TEMPLE[1], 9], fov: 22 },
  templefar: {
    from: [TEMPLE[0] + 60, TEMPLE[1] - 240, 20],
    to: [TEMPLE[0], TEMPLE[1], 9],
    fov: 9,
  },
  templefall: {
    from: [TEMPLE[0], TEMPLE[1] - 22, 1.7],
    to: [TEMPLE[0], TEMPLE[1], 9],
    fov: 60,
    warm: 7.5,
  },
  templewinter: {
    from: [TEMPLE[0], TEMPLE[1] - 22, 1.7],
    to: [TEMPLE[0], TEMPLE[1], 9],
    fov: 60,
    warm: -7,
  },
  guardians: { from: [-34, -14, 1.7], to: [-34, 4, 6], fov: 60 },
};

const PACK = 'celtic-greens';

function props(): { props: Prop[]; lanterns: number[] } {
  const out: Prop[] = [];
  const lanterns: number[] = [];
  const put = (part: string, x: number, y: number, z: number, scale: number, seed: number) =>
    out.push({
      part,
      x,
      y,
      z,
      angle: seed * 1.7,
      stretch: 1,
      scale,
      grade: 0,
      seed: seed * 7919,
      solid: false,
    });
  put('tree:oak', 0, 0, roll(0, 0), 1.14, 3);
  for (let i = 0; i < 5; i++) {
    const a = 0.4 + (i * 2 * Math.PI) / 5;
    const [x, y, z] = [3 * Math.cos(a), 3 * Math.sin(a), roll(0, 0) + 8.2 * 1.14];
    put('lamp-hung', x, y, z, 1.5, 40 + i);
    lanterns.push(x, y, z - 1.65);
  }
  for (let i = 0; i < 24; i++) {
    const side = i % 2 ? 1 : -1;
    const [x, y] = [side * (7 + 2 * ((i * 0.37) % 1)), 16 + 6.5 * (i >> 1)];
    const scale = 0.4 + 0.22 * ((i * 0.61) % 1);
    put(i % 3 ? 'tree:broadleaf' : 'tree:birch', x, y, roll(x, y), scale, 11 + i);
  }
  return { props: out, lanterns };
}

interface MassFile {
  kind: LeafMass['kind'];
  halfShare: number;
  masses: P3[] | number[][];
}

/** The temple's masses, in the plan: the part's x along x, its front (+z) to the south. */
function masses(): LeafMass[] {
  const file: MassFile = env.MASSES
    ? (JSON.parse(readFileSync(env.MASSES, 'utf8')) as MassFile)
    : {
        kind: 'leafy',
        halfShare: 0.8,
        masses: Array.from({ length: 48 }, (_, i) => {
          const a = (i * Math.PI) / 24;
          const r = 4.2 + 1.3 * ((i * 0.618) % 1);
          return [r * Math.cos(a), 11.2 + 2.6 * ((i * 0.377) % 1), r * Math.sin(a), 1.2];
        }),
      };
  const out = file.masses.map(([x, y, z, radius], i): LeafMass => {
    const at = [TEMPLE[0] + x!, TEMPLE[1] - z!] as const;
    const half = radius! * file.halfShare;
    return {
      x: at[0],
      y: at[1],
      z: roll(...TEMPLE) + y!,
      radius: radius!,
      half,
      kind: file.kind,
      seed: 900 + i,
    };
  });
  const lump = (x: number, y: number, z: number, radius: number, kind: LeafMass['kind']) =>
    out.push({
      x,
      y,
      z: roll(x, y) + z,
      radius,
      half: radius * (kind === 'needle' ? 0.45 : kind === 'birch' ? 1.1 : 0.75),
      kind,
      seed: 2000 + out.length,
    });
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4;
    const r = 2.6 * Math.sqrt(i / 9);
    lump(-40 + r * Math.cos(a), 4 + r * Math.sin(a), 9 - 1.1 * r + (i % 3), 1.9, 'needle');
    lump(-28 + r * Math.cos(a), 4 + r * Math.sin(a), 8 - 0.9 * r + (i % 3), 1.3, 'birch');
  }
  return out;
}

it('renders a settlement’s trees', { timeout: 1_800_000 }, async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  mkdirSync(OUT, { recursive: true });
  const head = await headlessRenderer(gpu.device, W, H, 4);
  const stage = new KitStage(head.renderer, true);
  const forest = new ForestLayer(
    { exaggerationUniform: float(1) } as unknown as TerrainRenderer,
    stage.lighting,
    stage.climate,
    stage.land,
  );
  const pack = PACKS[PACK]!;
  const kit = readKit(PACK);
  stage.layer.setKit(kit?.kit ?? null, kit?.manifest ?? null);
  const trees = new SettlementTrees(
    forest,
    stage.lighting,
    stage.climate,
    stage.land,
    () => head.renderer.samples > 1,
  );
  const given = props();
  const plan = planOfParts(
    { houses: [], ...(env.TREES === '0' ? { props: [], lanterns: [] } : given) },
    PACK,
  );
  stage.layer.setPlan(1, stage.frame, plan, () => null, pack);
  const breathe = async (ms = 0) => {
    await gpu.finish();
    await new Promise((r) => setTimeout(r, ms));
  };

  const names = env.SHOTS === 'all' ? Object.keys(SHOTS) : (env.SHOTS ?? 'green').split(',');
  for (const look of (env.LOOK ?? 'simple,grown').split(',')) {
    if (look === 'grown') {
      forest.grow(Promise.resolve(readTrees('grown')), head.renderer);
      for (let i = 0; i < 400 && !forest.step(); i++) await breathe(10);
      stage.layer.trees = trees;
      stage.layer.group.add(trees.group, forest.grown!.group);
      stage.layer.setMasses(1, masses());
    }
    for (const name of names) {
      const shot = SHOTS[name];
      if (!shot) throw new Error(`no shot "${name}"; known: ${Object.keys(SHOTS)}`);
      stage.look(shot.from, shot.to, shot.fov ?? 50);
      stage.setSun(...(shot.sun ?? NOON));
      stage.land.seasonPhase.value = WARMEST_PHASE + 0.25;
      stage.land.temperatureOffset.value = (shot.warm ?? 18) - 12;
      for (let i = 0; i < 6; i++) {
        stage.updateLayer();
        stage.settle();
        if (forest.grown && look === 'grown') {
          forest.grown.changed();
          forest.grown.gather([], stage.eye, 1, 230);
          forest.grown.place(stage.eye);
        }
        stage.draw();
        await breathe(10);
      }
      if (gpu.errors.length) throw new Error(gpu.errors.join('\n'));
      const path = join(OUT, `${name}-${look}.png`);
      writeFileSync(path, encodePng(W, H, await head.readRgb()));
      const c = stage.counted;
      console.log(
        `${path}: ${c.draws - c.shadowDraws} draws, ${c.triangles - c.shadowTriangles} triangles; shadows ${c.shadowDraws}, ${c.shadowTriangles}`,
      );
    }
  }
  trees.dispose();
  stage.dispose();
  head.dispose();
});
