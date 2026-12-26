/**
 * The settlement worker's work, shared by the worker and the in-process
 * fallback (Node previews have no Web Workers): plans from inputs, fields from plans.
 */
import type { WorldSeed } from '../core/rng';
import { Vec3d } from '../core/vec3d';
import { globalMapSampler } from '../world/edits/samplers';
import { SettlementFrame } from '../world/settlements/frame';
import { growSettlement } from '../world/settlements/grown';
import { packForStyle } from '../world/settlements/grown/packs';
import { chunkField, FieldIndex, packedBuffers, packPlan } from '../world/settlements/pack';
import type { PackedPlan } from '../world/settlements/pack';
import { planSettlement } from '../world/settlements/plan';
import { shoreWater } from '../world/settlements/shore';
import type { ShoreTile } from '../world/settlements/shore';
import type { SettlementGround } from '../world/settlements/types';
import type { FromCityWorker, ToCityWorker } from './cityProtocol';

/** Field indices kept per plan (the plans near the camera). */
const KEEP = 24;

export class CityCore {
  private height: ((d: Readonly<Vec3d>) => number) | null = null;
  private lake: ((d: Readonly<Vec3d>) => number) | null = null;
  private radius = 1e6;
  private seed: WorldSeed = 0;
  private fieldSeed = 0;
  private readonly indices = new Map<string, FieldIndex>();

  /** Handles one message; returns the reply and its transfer list. */
  handle(msg: ToCityWorker): { reply: FromCityWorker | null; transfer: ArrayBuffer[] } {
    try {
      if (msg.type === 'init') {
        this.height = globalMapSampler(msg.height, msg.n);
        this.lake = globalMapSampler(msg.lake, msg.n);
        this.radius = msg.radius;
        this.seed = msg.seed;
        this.fieldSeed = msg.fieldSeed;
        this.indices.clear();
        return { reply: null, transfer: [] };
      }
      if (msg.type === 'plan') {
        const t0 = performance.now();
        const input = { ...msg.input, ground: this.ground(msg.input.center, msg.shore) };
        const pack = msg.patch ? packForStyle(input.style) : null;
        const plan = packPlan(
          pack
            ? growSettlement(input, msg.patch!, this.seed, pack, {
                radius: this.radius,
                ...(msg.past ? { past: msg.past } : {}),
              })
            : planSettlement(input, this.seed, { radius: this.radius, fieldSeed: this.fieldSeed }),
        );
        this.keep(plan);
        const ms = performance.now() - t0;
        // The worker keeps its index on its own copy; the reply transfers a copy.
        const copy = { ...plan, ...cloneArrays(plan) };
        return {
          reply: { type: 'plan', id: msg.id, plan: copy, ms },
          transfer: packedBuffers(copy),
        };
      }
      if (msg.plan && !this.indices.has(msg.key)) this.keep(msg.plan);
      const index = this.indices.get(msg.key);
      if (!index)
        return {
          reply: { type: 'error', id: msg.id, message: `no plan ${msg.key}` },
          transfer: [],
        };
      const data = chunkField(index, msg.ci, msg.cj);
      return {
        reply: { type: 'field', id: msg.id, key: msg.key, ci: msg.ci, cj: msg.cj, data },
        transfer: [data.buffer as ArrayBuffer],
      };
    } catch (e) {
      return {
        reply: { type: 'error', id: 'id' in msg ? msg.id : -1, message: String(e) },
        transfer: [],
      };
    }
  }

  /** Keeps a plan's index for its fields, without the houses and props of one that grew. */
  private keep(plan: PackedPlan): void {
    this.indices.delete(plan.key);
    this.indices.set(plan.key, new FieldIndex(groundOnly(plan)));
    while (this.indices.size > KEEP) this.indices.delete(this.indices.keys().next().value!);
  }

  private ground(
    center: [number, number, number],
    shore: readonly ShoreTile[] | null,
  ): SettlementGround {
    const frame = new SettlementFrame(center, this.radius);
    const d = new Vec3d();
    const tmp: [number, number, number] = [0, 0, 0];
    const at = (x: number, y: number) => {
      frame.toSphere(x, y, tmp);
      return d.set(tmp[0], tmp[1], tmp[2]);
    };
    const height = this.height!;
    const lake = this.lake!;
    const drawn = shore && shoreWater(shore);
    return {
      height: (x, y) => height(at(x, y)),
      water: (x, y) => {
        const p = at(x, y);
        return drawn ? drawn(p) : height(p) <= 0 || lake(p) > 0.5;
      },
    };
  }
}

/** A plan as its ground's fields need it. */
export function groundOnly(plan: PackedPlan): PackedPlan {
  const { grown: _grown, ...rest } = plan;
  return rest;
}

function cloneArrays<T extends object>(p: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(p))
    if (ArrayBuffer.isView(v)) out[k] = (v as Float32Array).slice();
  return out as Partial<T>;
}
