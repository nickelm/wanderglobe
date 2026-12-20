/**
 * The edits' debug view in the app (WP-2.91, `?debug=edits`): the footprints, catch lines,
 * seams and classes of `EditsDebug` round the camera, with the raster checks' hits near it
 * (spikes and steps on a 1 m raster, `edits/checks.ts`), drawn by the world view's debug layer.
 * It refreshes when the eye has moved `refresh` m or the ground it read was not yet resident.
 */
import type { WorldSeed } from '../core/rng';
import { Vec3d } from '../core/vec3d';
import {
  continuitySteps,
  EDIT_CHECKS,
  quantile,
  RasterWindow,
  scanWindow,
  slopeBreaks,
  spikeHits,
} from '../world/edits/checks';
import type { EditSurfaces } from '../world/edits/checks';
import { openingHoles } from '../world/networks/editChecks';
import { EditsDebug } from '../world/networks/editsDebug';
import { tunnelMouthSegments, tunnelRecords } from '../world/networks/tunnels';
import type { Openings } from '../world/edits/openings';
import type { DebugMark } from '../world/networks/editsDebug';
import type { Alignments } from '../world/networks/alignments';
import type { WorldScene } from '../render/world/worldScene';

/** The view's reach round the eye and its checks' window (m). */
export const EDITS_VIEW = { range: 600, refresh: 150, checks: 100, retry: 1500 } as const;

export class EditsDebugView {
  private readonly debug: EditsDebug;
  private readonly holes: Openings;
  private last: Vec3d | null = null;
  private lastAt = 0;
  private pending = false;
  /** The checks' hits of the last refresh, for a status line. */
  hits = { spikes: 0, steps: 0 };

  constructor(
    private readonly scene: WorldScene,
    al: Alignments,
    private readonly radius: number,
    seed: WorldSeed,
  ) {
    this.debug = new EditsDebug(al, radius, seed);
    this.holes = tunnelMouthSegments(tunnelRecords(al), radius);
  }

  /** Redraws round the eye when it has moved far enough, or when the last pass lacked ground. */
  update(eye: Readonly<Vec3d>, now: number): void {
    const dir = new Vec3d(eye.x, eye.y, eye.z).normalize();
    const moved = this.last ? this.last.distanceTo(dir) * this.radius : Infinity;
    if (moved < EDITS_VIEW.refresh && !(this.pending && now - this.lastAt > EDITS_VIEW.retry))
      return;
    this.last = dir;
    this.lastAt = now;
    let missing = false;
    const terrain = this.scene.terrain;
    const surf: EditSurfaces = {
      base: (d) => {
        const s = terrain.editSurfacesAt(d);
        if (!s) missing = true;
        return s?.base ?? 0;
      },
      final: (d) => {
        const s = terrain.editSurfacesAt(d);
        if (!s) missing = true;
        return s?.final ?? 0;
      },
    };
    const marks = this.checks(dir, surf);
    this.scene.debugLines.set(this.debug.lines(dir, EDITS_VIEW.range, surf, marks));
    this.pending = missing;
  }

  /** The spikes and steps in a window round the eye (the base's own breaks set the floor). */
  private checks(center: Vec3d, surf: EditSurfaces): DebugMark[] {
    const scan = scanWindow(
      new RasterWindow(center, EDITS_VIEW.checks, EDIT_CHECKS.raster, this.radius),
      surf,
      EDIT_CHECKS.margin,
      openingHoles(this.holes, center, 1.5 * EDITS_VIEW.checks, this.radius),
    );
    const base = slopeBreaks(scan.base, scan.window.n, scan.window.step);
    const threshold = Math.max(EDIT_CHECKS.creaseFloor, quantile(base, EDIT_CHECKS.baseQuantile));
    const spikes = spikeHits(scan, threshold);
    const steps = continuitySteps(scan, surf, EDIT_CHECKS.continuityStep, 4).steps;
    this.hits = { spikes: spikes.length, steps: steps.length };
    return [
      ...spikes.map((s): DebugMark => ({ dir: s.dir, kind: 'spike' })),
      ...steps.slice(0, 200).map((s): DebugMark => ({ dir: s.dir, kind: 'step' })),
    ];
  }

  dispose(): void {
    this.scene.debugLines.set(null);
  }
}
