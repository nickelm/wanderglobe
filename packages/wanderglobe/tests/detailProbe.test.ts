/**
 * The detail kernel's probes (D-565, `?detailProbe=`): the names they parse from, and what
 * each leaves of a tile's packed edits. That the flat walk (`?detailWgsl=flat`) writes the
 * same bits as the current one is a GPU test (tests/gpu/detailKernel.test.ts).
 */
import { describe, expect, it } from 'vitest';
import { tileForDirection } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import {
  corridorOperator,
  LAYER,
  offsetPoint,
  packAnchorEdits,
  TerrainEdits,
} from '../src/world/edits';
import type { EditOperator } from '../src/world/edits';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import {
  detailKernelWgsl,
  parseDetailProbes,
  probeFilter,
} from '../src/render/common/terrain/detailKernel';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';

const R = DEFAULT_PLANET_PARAMS.radius;

describe('the detail kernel’s probes (D-565)', () => {
  const c = new Vec3d(0.3, 0.5, 0.8).normalize();
  const at = (along: number, across: number) => offsetPoint(c, 0.3, along, across, R);
  const pts = [-400, -200, 0, 200, 400].map((a) => at(a, 0));
  const road = corridorOperator(
    {
      points: Float64Array.from(pts.flatMap((p) => [p.x, p.y, p.z])),
      elevation: Float64Array.from([500, 510, 520, 530, 540]),
      halfWidth: 4,
      fillRun: 1.5,
      cutRun: 1,
      reach: 40,
      fade: 10,
      priority: 2,
    },
    0,
  );
  const disc: EditOperator = {
    layer: LAYER.grading,
    priority: 0,
    source: { kind: 'terraform', ref: 1 },
    footprint: { kind: 'disc', center: at(100, 100), radius: 30 },
    target: { kind: 'base' },
    blend: 'min',
    falloff: { inner: 0, outer: 15 },
  };
  const capsule: EditOperator = {
    layer: LAYER.hold,
    priority: 0,
    source: { kind: 'hold', ref: 2 },
    footprint: { kind: 'capsule', a: at(-100, -100), b: at(0, -120), radius: 20 },
    target: { kind: 'offset', delta: 5 },
    blend: 'max',
    falloff: { inner: 0, outer: 10 },
  };
  const edits = new TerrainEdits({ radius: R, operators: [road, disc, capsule] });
  const lists = edits.tileLists(tileForDirection(c, 7))!;
  const counts = (probes: string) => {
    const filter = probeFilter(parseDetailProbes(probes).probes);
    const e = packAnchorEdits(
      edits,
      lists,
      [c],
      [500],
      3000,
      true,
      filter ?? {
        keep: () => false,
        channels: false,
      },
    ).anchors[0]!;
    return [e.nudges, e.forms, e.grades, e.holds];
  };

  it('parses a comma-separated list and reports the names it does not know', () => {
    expect(parseDetailProbes(' spline, disc ,,bogus')).toEqual({
      probes: ['spline', 'disc'],
      unknown: ['bogus'],
    });
    expect(parseDetailProbes(null)).toEqual({ probes: [], unknown: [] });
  });

  it('packs everything without a probe, nothing with noedits', () => {
    expect(counts('')).toEqual([0, 1, 1, 1]);
    expect(counts('compile')).toEqual([0, 1, 1, 1]);
    expect(counts('noedits')).toEqual([0, 0, 0, 0]);
  });

  it('packs only the footprints or layers named', () => {
    expect(counts('spline')).toEqual([0, 1, 0, 0]);
    expect(counts('disc')).toEqual([0, 0, 1, 0]);
    expect(counts('capsule')).toEqual([0, 0, 0, 1]);
    expect(counts('polygon')).toEqual([0, 0, 0, 0]);
    expect(counts('disc,capsule')).toEqual([0, 0, 1, 1]);
    expect(counts('grading')).toEqual([0, 0, 1, 0]);
    expect(counts('formation,hold')).toEqual([0, 1, 0, 1]);
    expect(counts('spline,hold')).toEqual([0, 0, 0, 0]);
  });

  it('compiles the flat walk with one call into the edits, and nocover without editCover', () => {
    const opts = {
      radius: R,
      reliefScale: DEFAULT_PLANET_PARAMS.reliefScale,
      detail: new Noise3(rng(1, 'render-detail')),
      octaves: () => 3,
    };
    const calls = (code: string, fn: string) =>
      code.split('\n').filter((l) => l.includes(`${fn}(`) && !l.startsWith('fn ')).length;
    const current = detailKernelWgsl({ ...opts, wgsl: 'current' }).main;
    // The flat walk is the default.
    const flat = detailKernelWgsl(opts).main;
    expect(detailKernelWgsl({ ...opts, wgsl: 'flat' }).main).toBe(flat);
    expect(calls(current, 'editCover')).toBe(1);
    expect(
      calls(detailKernelWgsl({ ...opts, wgsl: 'current', probes: ['nocover'] }).main, 'editCover'),
    ).toBe(0);
    expect(calls(flat, 'editWalk')).toBe(1);
    expect(calls(flat, 'eOp')).toBe(1);
    expect(flat).not.toMatch(/editHeight\(|editCover\(/);
  });
});
