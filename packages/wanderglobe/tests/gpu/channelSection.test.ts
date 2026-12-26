/**
 * The channels' sections in the kernels (`CHANNEL_SECTION_WGSL` through `editHeight` and the flat
 * walk) against the CPU's (`sectionsAt`): the same ground within a centimeter, the same water, and
 * the two walks bit for bit.
 */
import { describe, expect, it } from 'vitest';
import {
  EDIT_LISTS_WGSL,
  EDITS_FLAT_WGSL,
  EDITS_WGSL,
  packAnchorEdits,
} from '../../src/world/edits/gpuEdits';
import { TerrainEdits } from '../../src/world/edits/terrainEdits';
import { tileForDirection } from '../../src/core/tiles';
import { sampleChannels, samplePoint, SAMPLE_RADIUS, SAMPLE_RIVERS } from '../helpers/channels';
import { ChannelType, EX_FLAGS } from '../../src/world/water/types';
import { testGpu } from './device';

const gpu = await testGpu();
const R = SAMPLE_RADIUS;

const kernel = (flat: boolean) => /* wgsl */ `
@group(0) @binding(0) var<storage, read> job: array<u32>;
@group(0) @binding(1) var<storage, read> pts: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> res: array<vec2f>;
fn jf(i: u32) -> f32 { return bitcast<f32>(job[i]); }
fn eTally(n: u32) {}
${EDIT_LISTS_WGSL}
${flat ? EDITS_FLAT_WGSL : EDITS_WGSL}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= arrayLength(&pts)) { return; }
  let q = pts[g.x];
  let e = EditLists(job[0], job[1], job[2], job[3], job[4], job[5], job[6], job[7], job[8], job[9],
    jf(10u), job[11], job[12]);
  let h = ${flat ? 'editWalk(q.xyz, q.w, 0.0, e, false)' : 'editHeight(q.xyz, q.w, 0.0, e)'};
  res[g.x] = vec2f(h, eWater);
}
`;

/** Reaches of a stream down a wall, whose banks run on into the next one's; the last river's fall does not. */
const steep = {
  at: (s: number): [number, number] => [300 + 25 * Math.sin(s / 130), -2300 + s],
  length: 1200,
  step: 28,
  width: 4,
  depth: 0.4,
  bank: 0.5,
  level: (s: number) => 760 - 0.8 * s,
  type: ChannelType.Cascade,
  cut: 2,
  white: 1,
  flags: EX_FLAGS.stream | EX_FLAGS.runsUp | EX_FLAGS.runsDown,
};

describe.skipIf(!gpu)('the channels in the kernels', () => {
  it('gives the CPU’s ground and water, in both walks', async () => {
    const { source, points, ground } = sampleChannels([...SAMPLE_RIVERS, steep]);
    const edits = new TerrainEdits({ radius: R, channels: source });
    const a = samplePoint(0, -300);
    const g0 = 300;
    const tile = tileForDirection(a, 7);
    const lists = edits.tileLists(tile)!;
    expect(lists.sections!.length).toBeGreaterThan(20);
    const packed = packAnchorEdits(edits, lists, [a], [g0], 4000);
    const e = packed.anchors[0]!;
    const H = 16;
    const job = new Uint32Array(H + packed.data.length);
    const f = new Float32Array(job.buffer);
    [
      e.nudgeAt,
      e.nudges,
      e.formAt,
      e.forms,
      e.gradeAt,
      e.grades,
      e.holdAt,
      e.holds,
      e.channelAt,
      e.channels,
    ].forEach((v, i) => (job[i] = i % 2 === 0 ? v + H : v));
    f[10] = g0;
    job[11] = e.sectionAt + H;
    job[12] = e.sections;
    f.set(packed.data, H);
    const pts = new Float32Array(points.length * 4);
    points.forEach((p, i) => {
      pts[i * 4] = (p.x - a.x) * R;
      pts[i * 4 + 1] = (p.y - a.y) * R;
      pts[i * 4 + 2] = (p.z - a.z) * R;
      pts[i * 4 + 3] = ground[i]!;
    });
    const device = gpu!.device;
    const S = GPUBufferUsage.STORAGE;
    const buffer = (data: ArrayBufferLike, usage: number) => {
      const b = device.createBuffer({
        size: data.byteLength,
        usage: usage | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(b, 0, data as ArrayBuffer);
      return b;
    };
    const run = async (flat: boolean) => {
      const pipeline = await device.createComputePipelineAsync({
        layout: 'auto',
        compute: { module: device.createShaderModule({ code: kernel(flat) }), entryPoint: 'main' },
      });
      const out = buffer(new Float32Array(points.length * 2).buffer, S | GPUBufferUsage.COPY_SRC);
      const bind = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [buffer(job.buffer, S), buffer(pts.buffer, S), out].map((b, binding) => ({
          binding,
          resource: { buffer: b },
        })),
      });
      const enc = device.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bind);
      pass.dispatchWorkgroups(Math.ceil(points.length / 64));
      pass.end();
      device.queue.submit([enc.finish()]);
      return new Float32Array(await gpu!.read(out));
    };
    const walk = await run(false);
    const flat = await run(true);
    expect(flat).toEqual(walk);
    const fn = edits.forTile(tile)!;
    let worst = 0;
    let wet = 0;
    let moved = 0;
    points.forEach((p, i) => {
      const h = fn(p, ground[i]!);
      if (Math.abs(h - ground[i]!) > 0.1) moved++;
      worst = Math.max(worst, Math.abs(h - walk[i * 2]!));
      const w = fn.water!;
      if (w > -1e20) {
        wet++;
        // The water may end a hair earlier in one twin: only a level both give is compared.
        if (walk[i * 2 + 1]! > -1e20) worst = Math.max(worst, Math.abs(w - walk[i * 2 + 1]!));
      }
    });
    expect(moved).toBeGreaterThan(points.length / 10);
    expect(wet).toBeGreaterThan(points.length / 20);
    expect(worst).toBeLessThan(0.01);
  });
});
