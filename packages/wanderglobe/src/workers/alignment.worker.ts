/**
 * Alignment worker: plans one link of the network tier at a time over the ground sent with it
 * (a road's over the drawn ground of the data tiles under its search bands, WP-2.112; a path's
 * over the level-5 tile heights), then designs a plan's profile over the drawn ground at its points,
 * from the data tiles sent with it (WP-2.93a), and transfers the results. After the roads it
 * traces the portals' seams, a task at a time (`traceSeamTask`, WP-2.96b), and last runs the
 * record's cheap checks (`recordChecks`, WP-2.99).
 */
import type { WorldSeed } from '../core/rng';
import type { Noise3 } from '../core/noise';
import { linkSides, softHeight } from '../world/networks/sides';
import {
  drawnGroundSampler,
  drawnLakeSampler,
  drawnRouterGround,
  organicProfile,
  planBuffers,
  renderDetailNoise,
} from '../world/networks/fineGround';
import { groundField, NETWORK, planLink } from '../world/networks/link';
import type { DrawnTile } from '../world/networks/fineGround';
import type { AlignedLink, LinkPlan, LinkTask } from '../world/networks/link';
import type { TaskRivers } from '../world/networks/riverCrossings';
import { traceSeamTask } from '../world/networks/seamBake';
import type { SeamTask, SeamTaskResult } from '../world/networks/seamBake';
import { tileHeightSampler } from '../world/networks/tileHeights';
import type { TileGround } from '../world/networks/tileHeights';
import { recordChecks } from '../world/networks/worldChecks';
import type { CheckRow, RecordChecksInput } from '../world/networks/worldChecks';

export type AlignRequest =
  | {
      kind: 'plan';
      id: number;
      task: LinkTask;
      radius: number;
      seed: WorldSeed;
      /** A road's data tiles (`DrawnTile`, with cover), or a path's level-5 tiles. */
      tiles: [string, TileGround | DrawnTile][];
      /** The tiles are the data tiles: the road routes over the drawn ground (WP-2.112). */
      drawn: boolean;
      /** The router's ground with the render detail (`ROUTER_GROUND.detail`). */
      detail: boolean;
      rivers: TaskRivers | null;
    }
  | {
      kind: 'profile';
      id: number;
      plan: LinkPlan;
      radius: number;
      seed: WorldSeed;
      tiles: [string, DrawnTile][];
      /** The roads' plans wobble (WP-2.104a, organicRoads.ts). */
      wobble: boolean;
    }
  | { kind: 'seams'; id: number; task: SeamTask }
  | { kind: 'checks'; id: number; input: RecordChecksInput };
export type AlignResponse =
  | { id: number; checks: CheckRow[]; missing: number }
  | { id: number; seams: SeamTaskResult; missing: number }
  | { id: number; plan: LinkPlan; missing: number; ms: number }
  | { id: number; link: AlignedLink; missing: number }
  | { id: number; error: string };

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<AlignRequest>) => void) | null;
  postMessage(message: AlignResponse, transfer?: Transferable[]): void;
};

let field: { seed: WorldSeed; radius: number; at: ReturnType<typeof groundField> } | null = null;
let detail: { seed: WorldSeed; noise: Noise3 } | null = null;

ctx.onmessage = (e) => {
  const m = e.data;
  try {
    if (m.kind === 'checks') {
      ctx.postMessage({ id: m.id, checks: recordChecks(m.input), missing: 0 });
      return;
    }
    if (m.kind === 'seams') {
      const seams = traceSeamTask(m.task);
      ctx.postMessage({ id: m.id, seams, missing: seams.missing }, [seams.seams]);
      return;
    }
    if (m.kind === 'plan') {
      const { id, task, radius, seed, tiles, rivers } = m;
      const t0 = performance.now();
      if (!field || field.seed !== seed || field.radius !== radius)
        field = { seed, radius, at: groundField(seed, radius) };
      if (!detail || detail.seed !== seed) detail = { seed, noise: renderDetailNoise(seed) };
      const ground =
        m.drawn && task.network === NETWORK.Road
          ? drawnRouterGround(new Map(tiles), radius, detail.noise, m.detail)
          : tileHeightSampler(new Map(tiles));
      const plan = planLink(
        task,
        {
          height: ground.height,
          cover: ground.cover,
          rivers: rivers ?? undefined,
          field: field.at,
          seed,
        },
        radius,
      );
      ctx.postMessage(
        { id, plan, missing: ground.missing(), ms: performance.now() - t0 },
        planBuffers(plan),
      );
      return;
    }
    const { id, plan, radius, seed, tiles } = m;
    if (!detail || detail.seed !== seed) detail = { seed, noise: renderDetailNoise(seed) };
    const t0 = performance.now();
    const ground = drawnGroundSampler(
      new Map(tiles.map(([k, t]) => [k, t.height])),
      radius,
      detail.noise,
    );
    // The wobble moves the plan's points, the ground is read at them and the profile designed
    // (WP-2.104a); the profile's time is its own, the rest is the ground's.
    const { link: profiled } = organicProfile(
      plan,
      ground.height,
      drawnLakeSampler(new Map(tiles)),
      radius,
      seed,
      { wobble: m.wobble },
    );
    const groundMs = performance.now() - t0 - (profiled.profileMs ?? 0);
    // The ground beside the road (WP-2.103): a second sampler, so its reads off the tiles are
    // dropped and not counted with the profile's.
    const beside = drawnGroundSampler(
      new Map(tiles.map(([k, t]) => [k, t.height])),
      radius,
      detail.noise,
    );
    const sides = linkSides(profiled, softHeight(beside), radius);
    const link = { ...profiled, groundMs, sides };
    ctx.postMessage({ id, link, missing: ground.missing() }, [
      link.sides.buffer,
      link.points.buffer,
      link.design.buffer,
      link.ground.buffer,
      link.structure.buffer,
      link.cls.buffer,
      link.crossings.buffer,
    ]);
  } catch (err) {
    ctx.postMessage({
      id: m.id,
      error: err instanceof Error ? (err.stack ?? err.message) : String(err),
    });
  }
};
