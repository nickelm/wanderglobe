/**
 * Messages of the settlement worker: plans and their urban ground
 * fields, built off the main thread from the global grid's heights and lakes.
 */
import type { WorldSeed } from '../core/rng';
import type { PackedPlan } from '../world/settlements/pack';
import type { GroundPatch, SettlementPast } from '../world/settlements/grown/types';
import type { ShoreTile } from '../world/settlements/shore';
import type { SettlementInput } from '../world/settlements/types';

/** An input without its ground: the worker builds the ground from its maps. */
export type PlanRequestInput = Omit<SettlementInput, 'ground'>;

export type ToCityWorker =
  | {
      type: 'init';
      height: Float32Array;
      lake: Float32Array;
      n: number;
      radius: number;
      seed: WorldSeed;
      fieldSeed: number;
    }
  | {
      type: 'plan';
      id: number;
      input: PlanRequestInput;
      /** The ground over the water that is drawn there, for a settlement near any. */
      shore: ShoreTile[] | null;
      /** The drawn ground: with it, a style that has a pack grows its settlement (P-065). */
      patch?: GroundPatch;
      /** Its past from the historian; the generator's own stands in. */
      past?: SettlementPast;
    }
  | {
      type: 'field';
      id: number;
      key: string;
      ci: number;
      cj: number;
      /** The plan's blocks and streets, for a worker started after it was made. */
      plan?: PackedPlan;
    };

export type FromCityWorker =
  | { type: 'plan'; id: number; plan: PackedPlan; ms: number }
  | { type: 'field'; id: number; key: string; ci: number; cj: number; data: Uint32Array }
  | { type: 'error'; id: number; message: string };
