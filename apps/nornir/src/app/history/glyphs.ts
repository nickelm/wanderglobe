/**
 * The map's signs, drawn on a canvas about a point. Each kind has a shape of its own, so none is
 * told by its color alone; the key in the page draws them with the same functions.
 */
import type { Aspect, TraceKind } from '../../history/record/types';
import { css } from './palette';
import type { Theme } from './palette';

type Ctx = CanvasRenderingContext2D;

export type Place = 'city' | 'town' | 'village' | 'hamlet';
export const PLACE_RADIUS: Record<Place, number> = {
  city: 3.6,
  town: 2.4,
  village: 1.5,
  hamlet: 1,
};

export function drawPlace(g: Ctx, x: number, y: number, size: Place, theme: Theme): void {
  const r = PLACE_RADIUS[size];
  g.beginPath();
  g.arc(x, y, r + 1, 0, 7);
  g.fillStyle = css(theme.halo, 0.85);
  g.fill();
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fillStyle = css(theme.ink);
  g.fill();
}

/** A seat of rulers: a dot in a ring. */
export function drawCapital(g: Ctx, x: number, y: number, theme: Theme, r = 4.4): void {
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fillStyle = css(theme.halo);
  g.fill();
  g.strokeStyle = css(theme.ink);
  g.lineWidth = 1.4;
  g.stroke();
  g.beginPath();
  g.arc(x, y, r * 0.42, 0, 7);
  g.fillStyle = css(theme.ink);
  g.fill();
}

/** Three points, the old maps' sign for a ruin. */
export function drawRuin(g: Ctx, x: number, y: number, theme: Theme, r = 2.6): void {
  for (const [dx, dy] of [
    [0, -r],
    [-r, r * 0.8],
    [r, r * 0.8],
  ]) {
    g.beginPath();
    g.arc(x + dx, y + dy, 1.7, 0, 7);
    g.fillStyle = css(theme.halo, 0.8);
    g.fill();
  }
  g.fillStyle = css(theme.ink);
  for (const [dx, dy] of [
    [0, -r],
    [-r, r * 0.8],
    [r, r * 0.8],
  ]) {
    g.beginPath();
    g.arc(x + dx, y + dy, 1.05, 0, 7);
    g.fill();
  }
}

/** Something lives in a fallen hall: a gate round the ruin, with nobody's door in it. */
export function drawHeld(g: Ctx, x: number, y: number, theme: Theme, r = 6): void {
  for (const [color, width] of [
    [css(theme.halo, 0.85), 3.4],
    [css(theme.war), 1.4],
  ] as const) {
    g.beginPath();
    g.moveTo(x - r, y + r * 0.8);
    g.lineTo(x - r, y - r * 0.2);
    g.arc(x, y - r * 0.2, r, Math.PI, 0);
    g.lineTo(x + r, y + r * 0.8);
    g.strokeStyle = color;
    g.lineWidth = width;
    g.stroke();
  }
}

/** Crossed blades; a siege stands them before a wall. */
export function drawFight(
  g: Ctx,
  x: number,
  y: number,
  siege: boolean,
  theme: Theme,
  alpha = 1,
  r = 5.5,
): void {
  g.save();
  g.globalAlpha *= alpha;
  g.lineCap = 'round';
  const blades = (): void => {
    g.beginPath();
    for (const s of [-1, 1]) {
      g.moveTo(x - s * r, y - r);
      g.lineTo(x + s * r * 0.8, y + r * 0.8);
      // The guard, across the blade near its end.
      g.moveTo(x + s * r * 0.15, y + r * 0.75);
      g.lineTo(x + s * r * 0.75, y + r * 0.15);
    }
    if (siege) {
      g.moveTo(x - r, y + r * 1.35);
      g.lineTo(x + r, y + r * 1.35);
    }
  };
  blades();
  g.strokeStyle = css(theme.halo, 0.9);
  g.lineWidth = 4;
  g.stroke();
  blades();
  g.strokeStyle = css(theme.war);
  g.lineWidth = 1.6;
  g.stroke();
  g.restore();
}

/** A shard of the god: a splinter, with the sign of its aspect. */
export function drawShard(
  g: Ctx,
  x: number,
  y: number,
  aspect: Aspect,
  theme: Theme,
  r = 11,
): void {
  g.save();
  g.translate(x, y);
  g.beginPath();
  g.moveTo(0, -r * 1.2);
  g.lineTo(r * 0.8, -r * 0.25);
  g.lineTo(r * 0.45, r * 0.95);
  g.lineTo(-r * 0.35, r * 1.1);
  g.lineTo(-r * 0.8, r * 0.05);
  g.closePath();
  g.fillStyle = css(theme.shard);
  g.fill();
  g.lineWidth = 1.8;
  g.strokeStyle = css(theme.halo);
  g.stroke();
  g.lineWidth = Math.max(1, r * 0.13);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = css(theme.halo);
  g.fillStyle = css(theme.halo);
  const s = r * 0.42;
  g.beginPath();
  switch (aspect) {
    case 'fire':
      g.moveTo(0, -s * 1.2);
      g.bezierCurveTo(s * 1.3, 0, s * 0.8, s * 1.1, 0, s * 1.1);
      g.bezierCurveTo(-s * 0.9, s * 1.1, -s * 1.1, 0, -s * 0.35, -s * 0.2);
      g.closePath();
      g.fill();
      break;
    case 'ice':
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI) / 3 + Math.PI / 2;
        g.moveTo(-Math.cos(a) * s * 1.1, -Math.sin(a) * s * 1.1);
        g.lineTo(Math.cos(a) * s * 1.1, Math.sin(a) * s * 1.1);
      }
      g.stroke();
      break;
    case 'deep':
      for (const dy of [-0.55, 0.45]) {
        g.moveTo(-s * 1.1, dy * s);
        g.quadraticCurveTo(-s * 0.55, (dy - 0.8) * s, 0, dy * s);
        g.quadraticCurveTo(s * 0.55, (dy + 0.8) * s, s * 1.1, dy * s);
      }
      g.stroke();
      break;
    case 'storm':
      g.moveTo(s * 0.5, -s * 1.2);
      g.lineTo(-s * 0.5, s * 0.1);
      g.lineTo(s * 0.4, s * 0.05);
      g.lineTo(-s * 0.35, s * 1.2);
      g.stroke();
      break;
    case 'stone':
      g.moveTo(-s * 1.1, s * 0.9);
      g.lineTo(-s * 0.1, -s * 0.95);
      g.lineTo(s * 1.0, s * 0.9);
      g.closePath();
      g.fill();
      break;
    case 'bloom':
      for (let k = 0; k < 5; k++) {
        const a = (k * 2 * Math.PI) / 5 - Math.PI / 2;
        const [u, v] = [Math.cos(a) * s * 0.7, Math.sin(a) * s * 0.7];
        g.moveTo(u + s * 0.45, v);
        g.arc(u, v, s * 0.45, 0, 7);
      }
      g.fill();
      break;
    case 'sand':
      g.moveTo(-s, -s);
      g.lineTo(s, -s);
      g.lineTo(-s, s);
      g.lineTo(s, s);
      g.closePath();
      g.fill();
      break;
  }
  g.restore();
}

/** What history left in the ground. Roads are drawn as lines. */
export function drawTrace(g: Ctx, x: number, y: number, kind: TraceKind, theme: Theme): void {
  if (kind === 'ruin') return drawRuin(g, x, y, theme);
  const path = (): void => {
    g.beginPath();
    switch (kind) {
      case 'battlefield':
        g.moveTo(x - 3, y - 3);
        g.lineTo(x + 3, y + 3);
        g.moveTo(x + 3, y - 3);
        g.lineTo(x - 3, y + 3);
        break;
      case 'tomb':
        // A mound.
        g.moveTo(x - 4, y + 2.4);
        g.arc(x, y + 2.4, 4, Math.PI, 0);
        g.closePath();
        break;
      case 'monument':
        // An upright stone.
        g.moveTo(x - 1.6, y + 3.6);
        g.lineTo(x - 1.1, y - 4);
        g.lineTo(x + 1.1, y - 4);
        g.lineTo(x + 1.6, y + 3.6);
        g.closePath();
        break;
      case 'scar':
        g.moveTo(x - 4, y - 2);
        g.lineTo(x - 1.2, y + 1.4);
        g.lineTo(x + 0.6, y - 1.4);
        g.lineTo(x + 4, y + 2.4);
        break;
      case 'mine':
      case 'crypt':
      case 'hall':
      case 'dwelling':
      case 'cistern':
        // The mouth of a gallery.
        g.moveTo(x - 3, y + 3);
        g.lineTo(x - 3, y - 2.6);
        g.lineTo(x + 3, y - 2.6);
        g.lineTo(x + 3, y + 3);
        break;
      case 'canal':
      case 'dam':
      case 'causeway':
        // Two banks and what goes between them.
        g.moveTo(x - 4, y - 2.2);
        g.lineTo(x + 4, y - 2.2);
        g.moveTo(x - 4, y + 2.2);
        g.lineTo(x + 4, y + 2.2);
        if (kind === 'dam') {
          g.moveTo(x, y - 3.8);
          g.lineTo(x, y + 3.8);
        }
        break;
      case 'wall':
        // Battlements.
        g.moveTo(x - 4.4, y + 2);
        for (const [dx, dy] of [
          [-4.4, -2],
          [-2.2, -2],
          [-2.2, 0],
          [0, 0],
          [0, -2],
          [2.2, -2],
          [2.2, 0],
          [4.4, 0],
          [4.4, 2],
        ])
          // prettier-ignore
          g.lineTo(x + dx, y + dy);
        g.closePath();
        break;
      case 'terraces':
        g.moveTo(x - 4, y + 3);
        for (const [dx, dy] of [
          [-1.4, 3],
          [-1.4, 0.4],
          [1.2, 0.4],
          [1.2, -2.4],
          [4, -2.4],
        ])
          // prettier-ignore
          g.lineTo(x + dx, y + dy);
        break;
      case 'drain':
        for (const dx of [-3, 0, 3]) {
          g.moveTo(x + dx - 1, y + 3);
          g.lineTo(x + dx + 1, y - 3);
        }
        break;
      case 'villa':
        // A gable and its court.
        g.moveTo(x - 4, y + 3);
        g.lineTo(x - 4, y - 0.6);
        g.lineTo(x - 1.6, y - 3.4);
        g.lineTo(x + 0.8, y - 0.6);
        g.lineTo(x + 0.8, y + 3);
        g.moveTo(x + 0.8, y + 0.6);
        g.lineTo(x + 4, y + 0.6);
        g.lineTo(x + 4, y + 3);
        break;
      case 'aqueduct':
        // The channel on three arches.
        g.moveTo(x - 5, y - 3);
        g.lineTo(x + 5, y - 3);
        for (const dx of [-3.2, 0, 3.2]) {
          g.moveTo(x + dx - 1.2, y + 3);
          g.lineTo(x + dx - 1.2, y);
          g.arc(x + dx, y, 1.2, Math.PI, 0);
          g.lineTo(x + dx + 1.2, y + 3);
        }
        break;
      case 'cave':
        // The arch of its mouth.
        g.moveTo(x - 3.6, y + 3);
        g.arc(x, y + 0.6, 3.6, Math.PI, 0);
        g.lineTo(x + 3.6, y + 3);
        break;
      default:
        g.moveTo(x - 4, y);
        g.lineTo(x + 4, y);
    }
  };
  g.lineCap = 'round';
  g.lineJoin = 'round';
  path();
  g.strokeStyle = css(theme.halo, 0.85);
  g.lineWidth = 3.6;
  g.stroke();
  path();
  g.strokeStyle = css(
    kind === 'battlefield' ? theme.war : kind === 'scar' ? theme.shard : theme.ink,
  );
  g.lineWidth = 1.4;
  if (kind === 'tomb' || kind === 'monument') {
    g.fillStyle = css(theme.ink);
    g.fill();
  }
  g.stroke();
}
