/**
 * Contact sheets of generated gear (P-051), in the engine's daylight: outfits by culture, the
 * rarities and the states of wear side by side, and what hangs on a body from behind. Into
 * `tools/out/gear/`, with each piece's name in `names.txt`.
 *
 * Env: SHEETS=culture.0,culture.1,culture.2,faction,trolls,rarity,wear,far,hung (all by default);
 * W and H the size of one row.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { it } from 'vitest';
import { CharacterFigure } from '../../src/app/character/figure';
import type { Appearance } from '../../src/game/character/appearance';
import { RARITIES, setDrawn, SLOTS, TRIM_IDS } from '../../src/game/items';
import type { Equipment, Slot, TrimId } from '../../src/game/items';
import { openAssets, openStage, worldHost } from './figureStage';
import type { View } from './figureStage';
import { dressed, gearCast, STYLES } from './gearCast';
import type { GearCast } from './gearCast';

const OUT = join(import.meta.dirname, '../out/gear');
const env = process.env;
const W = Number(env.W ?? 1900);
const H = Number(env.H ?? 560);
const NOON = [45, 215] as const;

interface Row {
  label: string;
  cast: { appearance: Appearance; equipment: Equipment; label: string }[];
  step?: number;
  /** Compass direction the row faces; 180 looks at the eye. */
  facing?: number;
  view?: Omit<View, 'sun'>;
}

const near: Omit<View, 'sun'> = { eye: [0, 2, -12], at: [0, 1.12, 0], fov: 11.6 };

it('draws the gear', async () => {
  mkdirSync(OUT, { recursive: true });
  const assets = await openAssets();
  const stage = await openStage(W, H);
  if (!stage) throw new Error('no GPU adapter');
  const host = worldHost(stage, assets);
  const of = (c: GearCast) => dressed(c, assets.catalog, assets.available);
  const lines: string[] = [];
  const tell = (title: string, e: Equipment) => {
    const say = (s: Slot) => {
      const it = e.items[s];
      return it ? `    ${s}: ${it.name} [${it.rarity}, ${it.trim}, wear ${it.wear}]` : '';
    };
    lines.push(title, ...SLOTS.map(say).filter((x) => x));
  };

  const cast = gearCast(60);
  const sheets: Record<string, () => Row[]> = {};
  STYLES.forEach((style, s) => {
    sheets[style.kind === 'faction' ? 'faction' : `culture.${s}`] = () => {
      const own = cast.filter((c) => c.style === s && c.people !== 'troll');
      return [own.slice(0, 7), own.slice(7)].map((part, i) => ({
        label: `${style.id}: ${style.palette.cloth.join(', ')}; ${style.palette.leather.join(', ')}; ${style.palette.metal.join(', ')}; ${style.trim}; wear ${style.wearBias}`,
        facing: i === 0 ? 180 : 195,
        cast: part.map((c, k) => {
          const d = of(c);
          tell(`${style.id} ${c.key} ${c.people} ${c.weight} ${c.rarity ?? ''}`, d.equipment);
          return {
            ...d,
            equipment: setDrawn(d.equipment, k % 2 === 0),
            label: `${c.key.slice(5)} ${c.people} ${c.weight} ${c.rarity ?? ''}`,
          };
        }),
      }));
    };
  });
  sheets.trolls = () =>
    [180, 20].map((facing) => ({
      label: 'trolls',
      facing,
      step: 2.6,
      view: { eye: [0, 2, -20], at: [0, 1.75, 0], fov: 11.4 },
      cast: cast
        .filter((c) => c.people === 'troll')
        .slice(0, 5)
        .map((c, k) => {
          const d = of(c);
          return {
            ...d,
            equipment: setDrawn(d.equipment, facing === 180 && k % 2 === 0),
            label: `${c.key.slice(5)} ${c.weight} ${c.rarity ?? ''}`,
          };
        }),
    }));
  sheets.rarity = () =>
    (['cloth', 'leather', 'mail', 'plate'] as const).map((weight, w) => ({
      label: `one ${weight} outfit of ${STYLES[w % 3].id} by rarity, front and back`,
      step: 0.84,
      cast: [0, 1].flatMap((back) =>
        RARITIES.map((rarity) => ({
          ...of({
            key: `rarity/${weight}`,
            people: 'lowland',
            frame: w % 2 ? 'feminine' : 'masculine',
            style: w % 3,
            weight,
            weapon: 'oneHanded',
            offHand: 'shield',
            level: 40,
            rarity,
          }),
          label: rarity,
          turn: back * 160,
        })),
      ),
    }));
  const worn = (view?: Omit<View, 'sun'>) => () =>
    (['cloth', 'leather', 'mail', 'plate'] as const).map((weight, w) => {
      const d = of({
        key: `wear/${weight}`,
        people: 'lowland',
        frame: w % 2 ? 'feminine' : 'masculine',
        style: w % 3,
        weight,
        weapon: 'twoHanded',
        offHand: 'none',
        level: 40,
        rarity: 'rare',
      });
      const like = (wear: number, trim: TrimId) => ({
        ...d,
        equipment: {
          ...d.equipment,
          items: Object.fromEntries(
            Object.entries(d.equipment.items).map(([k, it]) => [k, { ...it, wear, trim }]),
          ),
        },
        label: `${trim} ${wear}`,
      });
      return {
        label: `${weight}: wear 0 to 1, then the trims`,
        ...(view ? { view } : {}),
        cast: [
          ...[0, 0.3, 0.6, 1].map((x) => like(x, 'none')),
          ...TRIM_IDS.slice(1).map((t) => like(0.1, t)),
        ],
      };
    });
  sheets.wear = worn({ eye: [0, 2, -12], at: [0, 1.12, 0], fov: 11.2 });
  sheets.far = worn({ eye: [0, 2, -40], at: [0, 1.12, 0], fov: 11.2 });
  sheets.hung = () =>
    ['lowland', 'hill', 'forest', 'river'].map((people, p) => ({
      label: `${people}: what hangs, from behind`,
      facing: 20,
      cast: (
        [
          ['oneHanded', 'shield'],
          ['oneHanded', 'focus'],
          ['twoHanded', 'none'],
          ['bow', 'none'],
          ['staff', 'none'],
          ['oneHanded', 'oneHanded'],
          ['twoHanded', 'none'],
          ['oneHanded', 'shield'],
        ] as const
      ).map(([weapon, offHand], i) => ({
        ...of({
          key: `hung/${p}/${i}`,
          people,
          frame: i % 2 ? 'feminine' : 'masculine',
          style: p % 3,
          weight: (['cloth', 'leather', 'mail', 'plate'] as const)[i % 4],
          weapon,
          offHand,
          level: 40,
          rarity: 'epic',
        }),
        label: `${weapon} ${offHand}`,
      })),
    }));

  for (const name of env.SHEETS?.split(',') ?? Object.keys(sheets)) {
    const rows: Buffer[] = [];
    for (const row of sheets[name]()) {
      const view = row.view ?? near;
      const away = -view.eye[2];
      const step = row.step ?? Math.min(1.3, 8 / row.cast.length);
      const figures = row.cast.map((c, i) => {
        const f = new CharacterFigure(assets, host.surface, { ...c, stagger: i });
        if (c.equipment.drawn) f.drive.stance = 'combat';
        return f;
      });
      await Promise.all(figures.map((f) => f.ready));
      figures.forEach((f, i) => {
        const turn = (row.cast[i] as { turn?: number }).turn ?? 0;
        host.stand(f, (i - (figures.length - 1) / 2) * step, 0, (row.facing ?? 180) + turn);
        for (let k = 0; k < 45; k++) f.update(1 / 30, { distance: away / 2.5, visible: true });
      });
      await host.draw({ ...view, sun: NOON }, 2);
      const path = join(OUT, 'row.png');
      await stage.save(path);
      const wide = 2 * away * Math.tan((view.fov * Math.PI) / 360) * (W / H);
      const text = row.cast
        .map((c, i) => {
          const x = W / 2 + (((i - (figures.length - 1) / 2) * step) / wide) * W;
          return `<text x="${x}" y="${H - 8}" text-anchor="middle">${c.label}</text>`;
        })
        .join('');
      const svg = `<svg width="${W}" height="${H}" font-family="sans-serif" font-size="13" fill="#fff"><text x="8" y="18">${row.label}</text>${text}</svg>`;
      rows.push(
        await sharp(path)
          .composite([{ input: Buffer.from(svg) }])
          .png()
          .toBuffer(),
      );
      figures.forEach((f) => f.dispose());
      if (stage.errors.length > 0) throw new Error(stage.errors.slice(0, 3).join('\n'));
    }
    const path = join(OUT, `${name}.png`);
    await sharp({ create: { width: W, height: H * rows.length, channels: 3, background: '#000' } })
      .composite(rows.map((input, i) => ({ input, top: i * H, left: 0 })))
      .png()
      .toFile(path);
    console.log(path);
  }
  writeFileSync(join(OUT, 'names.txt'), lines.join('\n') + '\n');
}, 1_200_000);
