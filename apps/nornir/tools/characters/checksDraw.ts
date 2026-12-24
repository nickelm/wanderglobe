/** Pictures of the places a check found (P-051): the figure held in the pose, drawn on Dawn. */
import { mkdirSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import sharp from 'sharp';
import type { SkinnedMesh } from 'three/webgpu';
import type { EntitySkeleton } from '@nickelm/wanderglobe/render';
import type { CharacterAssets } from '../../src/app/character/assets';
import { CharacterFigure } from '../../src/app/character/figure';
import type { Appearance } from '../../src/game/character/appearance';
import type { Equipment } from '../../src/game/items';
import { bodyNamed } from './checksBodies';
import type { CheckPose } from './checksClip';
import { heldCast, throughSet } from './checksHeld';
import type { HeldDepth } from './checksHeld';
import { openStage, plainHost } from './figureStage';

export interface Shot {
  appearance: Appearance;
  equipment: Equipment;
  pose: CheckPose;
  label: string;
  /** Compass directions the figure is seen from; 0 is its front. */
  from?: readonly number[];
}

/** Without what hangs at the hips, whose place goes by the figure's own pose. */
const bare = (e: Equipment): Equipment => {
  const { mainHand: _m, offHand: _o, ...items } = e.items;
  return { ...e, items };
};

/** Draws each shot from its sides into one sheet. */
export async function drawShots(
  assets: CharacterAssets,
  shots: readonly Shot[],
  path: string,
  size = 420,
): Promise<void> {
  mkdirSync(dirname(path), { recursive: true });
  const stage = await openStage(size, size);
  if (!stage) throw new Error('no GPU adapter');
  const host = plainHost(stage, assets);
  const cell = `${path}.cell.png`;
  const cells: { input: Buffer; left: number; top: number }[] = [];
  const sides = Math.max(...shots.map((s) => (s.from ?? VIEWS).length));
  for (const [row, s] of shots.entries()) {
    const f = new CharacterFigure(assets, host.surface, {
      appearance: s.appearance,
      equipment: bare(s.equipment),
    });
    await f.ready;
    f.update(1 / 30, { distance: 2, visible: true });
    const skeleton = (f.object.children[0] as SkinnedMesh).skeleton as unknown as EntitySkeleton;
    skeleton.palette.set(s.pose.palette);
    skeleton.commit();
    const h = s.appearance.height;
    for (const [k, turn] of (s.from ?? VIEWS).entries()) {
      host.stand(f, 0, 0, 180 + turn);
      await host.draw(
        { eye: [0, h * 0.75, -h * 4.2], at: [0, h * 0.5, 0], fov: 17, sun: [45, 215] },
        1,
      );
      await stage.save(cell);
      const text = k === 0 ? s.label : '';
      const svg = `<svg width="${size}" height="${size}" font-family="sans-serif" font-size="12" fill="#fff"><text x="6" y="15">${text}</text></svg>`;
      cells.push({
        input: await sharp(cell)
          .composite([{ input: Buffer.from(svg) }])
          .png()
          .toBuffer(),
        left: k * size,
        top: row * size,
      });
    }
    f.dispose();
  }
  await sharp({
    create: {
      width: sides * size,
      height: shots.length * size,
      channels: 3,
      background: '#000',
    },
  })
    .composite(cells)
    .png()
    .toFile(path);
  rmSync(cell, { force: true });
}
const VIEWS = [0, 90, 180, 270] as const;

/** Draws what is held where it is deepest in the body: each row's figure at that moment of its set. */
export async function drawHeld(
  assets: CharacterAssets,
  rows: readonly HeldDepth[],
  path: string,
  size = 420,
): Promise<void> {
  mkdirSync(dirname(path), { recursive: true });
  const stage = await openStage(size, size);
  if (!stage) throw new Error('no GPU adapter');
  const host = plainHost(stage, assets);
  const cell = `${path}.cell.png`;
  const cells: { input: Buffer; left: number; top: number }[] = [];
  for (const [row, r] of rows.entries()) {
    const body = bodyNamed(r.people);
    const f = new CharacterFigure(
      assets,
      host.surface,
      heldCast(
        assets,
        body,
        r.weapon as Parameters<typeof heldCast>[2],
        body.shape ? undefined : (r.frame as never),
      ),
    );
    await f.ready;
    throughSet(f, (doing, at) => doing !== r.doing || at < r.at - 1e-6);
    const h = f.appearance.height;
    for (const [k, turn] of VIEWS.entries()) {
      host.stand(f, 0, 0, 180 + turn);
      await host.draw(
        { eye: [0, h * 0.75, -h * 4.2], at: [0, h * 0.5, 0], fov: 17, sun: [45, 215] },
        1,
      );
      await stage.save(cell);
      const text =
        k === 0
          ? [
              `${r.people}, ${r.weapon}, ${r.doing} ${r.at.toFixed(2)} s`,
              `${(r.depth * 1e3).toFixed(0)} mm in ${r.bone}, ${(r.legs * 1e3).toFixed(0)} mm in legs and hips`,
            ]
          : [];
      const lines = text.map((t, i) => `<text x="6" y="${15 + 15 * i}">${t}</text>`).join('');
      const svg = `<svg width="${size}" height="${size}" font-family="sans-serif" font-size="12" fill="#fff">${lines}</svg>`;
      cells.push({
        input: await sharp(cell)
          .composite([{ input: Buffer.from(svg) }])
          .png()
          .toBuffer(),
        left: k * size,
        top: row * size,
      });
    }
    f.dispose();
  }
  await sharp({
    create: {
      width: VIEWS.length * size,
      height: rows.length * size,
      channels: 3,
      background: '#000',
    },
  })
    .composite(cells)
    .png()
    .toFile(path);
  rmSync(cell, { force: true });
}
