/**
 * The round map (P-084), an option beside the compass: the ground from above, north up, drawn at most ten
 * times a second. The wheel over it, its two buttons and their keys take it closer and farther out. The
 * arrowhead in its middle turns with the character, in every frame.
 */
import type { Action } from '../input/actions';
import { button, el, Slot } from './dom';
import { ZOOMS } from './layout';
import { skinVars } from './skin';
import type { Skin } from './skin';
import { iconOf } from './icons';
import type { GroundMark, MapView, MarkView } from './view';

const SIDE = 168;
/** What it shows from edge to edge (m). */
const ACROSS = 120;
const EVERY = 100;
/** A ground is drawn no smaller than this (px), and only this near: farther out they would lie on one another (px/m). */
const GROUND = { least: 7, near: 1 / 40 };

export class RoundMap {
  readonly el = el('ni-map');
  private readonly canvas = el('ni-map-ground', 'canvas');
  private readonly ctx = this.canvas.getContext('2d');
  private last = -Infinity;
  private colors: Record<string, string> = {};
  private readonly zoom: Slot<number>;
  private readonly self = el('ni-map-self', 'span');
  private readonly faces = new Slot<number>(
    (deg) => (this.self.style.transform = `rotate(${deg}deg)`),
  );

  constructor(ask: (a: Action) => void, keyOf: (a: Action) => string) {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = this.canvas.height = SIDE * ratio;
    this.canvas.style.width = this.canvas.style.height = `${SIDE}px`;
    const { ctx } = this;
    if (ctx) {
      ctx.scale(ratio, ratio);
      ctx.beginPath();
      ctx.arc(SIDE / 2, SIDE / 2, SIDE / 2 - 0.5, 0, 2 * Math.PI);
      ctx.clip();
    }
    const step = (a: 'mapCloser' | 'mapFarther', name: string, sign: string) =>
      button('ni-map-step', `${name} (${keyOf(a)})`, () => ask(a), sign);
    const closer = step('mapCloser', 'Closer', '+');
    const farther = step('mapFarther', 'Farther out', '−');
    this.zoom = new Slot((now) => {
      closer.disabled = now <= ZOOMS.least;
      farther.disabled = now >= ZOOMS.most;
      this.last = -Infinity;
    });
    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        if (e.deltaY) ask(e.deltaY < 0 ? 'mapCloser' : 'mapFarther');
      },
      { passive: false },
    );
    this.el.append(
      this.canvas,
      this.self,
      el('ni-map-north', 'span', 'N'),
      el('ni-map-steps', 'div', closer, farther),
    );
  }

  dress(skin: Skin): void {
    this.colors = skinVars(skin);
    this.last = -Infinity;
  }

  /** Turns the player's arrowhead to where the character faces, clockwise from north (rad). */
  turn(facing: number): void {
    this.faces.set(Math.round((facing * 180) / Math.PI));
  }

  show(map: MapView | null, zoom: number, marks: readonly MarkView[], now: number): void {
    const { ctx, colors } = this;
    this.zoom.set(zoom);
    if (!ctx || now - this.last < EVERY) return;
    this.last = now;
    const px = SIDE / ((map?.shows ?? ACROSS) * 2 ** zoom);
    const c = SIDE / 2;
    ctx.clearRect(0, 0, SIDE, SIDE);
    ctx.fillStyle = colors['--shade'];
    ctx.fillRect(0, 0, SIDE, SIDE);
    if (map) {
      const side = map.across * px;
      ctx.drawImage(map.picture, c - map.x * side, c - map.y * side, side, side);
    }
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = colors['--shade'];
    for (const { kind, bearing, away, ground } of marks) {
      if (ground && px >= GROUND.near)
        this.ground(
          ctx,
          ground,
          c + away * px * Math.sin(bearing),
          c - away * px * Math.cos(bearing),
          px,
        );
      // The picture has the settlements already, and what stands in them is too near for it.
      if (kind !== 'goal' && kind !== 'enemy' && kind !== 'friend') continue;
      const r = Math.min(away * px, c - 7);
      const x = c + r * Math.sin(bearing);
      const y = c - r * Math.cos(bearing);
      ctx.fillStyle = colors[kind === 'goal' ? '--wordsTitle' : `--name-${kind}`];
      ctx.beginPath();
      if (kind === 'friend') ctx.arc(x, y, 3.6, 0, 2 * Math.PI);
      else {
        ctx.moveTo(x, y - 5);
        ctx.lineTo(x + 4.6, y);
        ctx.lineTo(x, y + 5);
        ctx.lineTo(x - 4.6, y);
        ctx.closePath();
      }
      ctx.fill();
      ctx.stroke();
      // A goal is hollow, an enemy full.
      if (kind === 'goal') {
        ctx.fillStyle = colors['--shade'];
        ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
      }
    }
  }

  /** A ground with its level, in the color of how that compares; dashed where one has only heard of it. */
  private ground(ctx: CanvasRenderingContext2D, g: GroundMark, x: number, y: number, px: number) {
    const { color = '' } = iconOf(`con.${g.con}`);
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, Math.max(GROUND.least, g.over * px), 0, 2 * Math.PI);
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = color;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = color;
    if (!g.found) ctx.setLineDash([2.5, 2]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = '700 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = this.colors['--shade'];
    ctx.strokeText(String(g.level), x, y + 0.5);
    ctx.fillStyle = color;
    ctx.fillText(String(g.level), x, y + 0.5);
    ctx.restore();
  }
}
