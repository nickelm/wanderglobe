/**
 * The first picture of an opened world, without a wait for the GPU's compiler: the shaders that every
 * world needs are written and compiled beside the loading of the first one, and what lies over the
 * opening comes off when they are there. Only with `DrawingPipelines` on the renderer; without it
 * both do nothing.
 */
import { clearCanvas } from './common/clearCanvas';
import { DrawingPipelines } from './common/drawingPipelines';
import type { WorldMapScene } from './map/mapScene';
import type { WorldScene } from './world/worldScene';

/** Between two draws ahead of a world (ms): what is ready is found out by drawing it. */
const AHEAD_EVERY = 200;
/**
 * The longest an opened world waits for its first picture (ms): for the ground's and the map's own
 * materials, and for all the others. A browser that has compiled them on an earlier visit waits for
 * neither.
 */
const PICTURE_PATIENCE = { needed: 10_000, rest: 1500 };

/** Without these the map is an empty canvas: its ground, and three's own way onto the canvas. */
const MAP = ['map relief', 'outputColorTransform'];

/**
 * Has the shaders of every world's view written and compiled beside the loading of the first one, by
 * drawing them now and then (`WorldScene.drawAhead`). Call `end` once the world is shown.
 */
export function drawAhead(
  view: WorldScene,
  world: { radius: number; forms: boolean },
): { end(): void } {
  if (!DrawingPipelines.of(view.renderer) || view.terrain.currentWorld) return { end() {} };
  view.terrain.foresee(world);
  let over = false;
  const draw = () => {
    if (!over && !view.drawAhead()) setTimeout(draw, AHEAD_EVERY);
  };
  setTimeout(draw, 0);
  return {
    end() {
      over = true;
      view.endAhead();
    },
  };
}

/**
 * Waits, not long, until the map's first picture and the ground's materials are ready
 * (`PICTURE_PATIENCE`): what lies over the opening stays that much longer instead of an empty
 * picture. The map is drawn meanwhile, and cleared. One line on the console says how it went.
 */
export async function firstPicture(
  view: WorldScene,
  map: WorldMapScene | null,
  cancelled: () => boolean = () => false,
): Promise<void> {
  const { renderer } = view;
  const pipelines = DrawingPipelines.of(renderer);
  if (!pipelines) return;
  const t0 = performance.now();
  const { needed, rest } = PICTURE_PATIENCE;
  while (!cancelled()) {
    pipelines.begin();
    map?.render(0);
    clearCanvas(renderer);
    const took = performance.now() - t0;
    const { waiting } = pipelines;
    const least =
      waiting.some((n) => MAP.includes(n)) || pipelines.first.some((n) => pipelines.asked(n));
    if ((waiting.length === 0 && !least) || took > (least ? needed : rest)) {
      const s = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
      const { shaders, total, longest, slowest } = pipelines.writing;
      const late = [...new Set([...waiting, ...pipelines.first.filter((n) => pipelines.asked(n))])];
      console.info(
        `The first picture: waited ${s(took)} for its pipelines, ` +
          `${late.length > 0 ? `still compiling ${late.join(', ')}` : 'all there'}; ` +
          `${shaders} shaders written in ${s(total)}, ${longest.toFixed(0)} ms at once at most (${slowest})`,
      );
      return;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
}
