/** The map's key: what its colors mean, and its marks, each with a switch. */
import { splitRef } from '../../history/chronicle/prose';
import { BASES, kindsOf, raceName } from '../../history/record/kinds';
import type { EntityRef } from '../../history/record/types';
import { CAVE_KINDS } from '../../history/snapshot/format';
import { about, cap, count, h } from './dom';
import {
  drawCapital,
  drawFight,
  drawHeld,
  drawPlace,
  drawRuin,
  drawShard,
  drawTrace,
} from './glyphs';
import { DENSITY_TOP } from './mapView';
import type { MapView, MarkKind, Shown } from './mapView';
import { FATE_WORDS, traceAge, WORK_WORDS } from './model';
import type { Layer, Model } from './model';
import {
  corruptionRamp,
  css,
  factionFill,
  peopleRamp,
  raceFills,
  schoolColor,
  themeOf,
  tribeFill,
} from './palette';
import type { Ramp, Theme } from './palette';

const BASE_WORDS = { norse: 'Norse', celtic: 'Celtic', english: 'English' } as const;

export interface LegendHooks {
  toggle(mark: MarkKind, on: boolean): void;
  select(ref: EntityRef): void;
}

const MARK_NAMES: [MarkKind, string][] = [
  ['names', 'Names'],
  ['places', 'Capitals, cities, towns'],
  ['shards', 'Shards of the god'],
  ['wars', 'War, battles, sieges'],
  ['sickness', 'Plague'],
  ['ruins', 'Ruins of settlements'],
  ['traces', 'Traces and old roads'],
];

export class Legend {
  readonly element: HTMLElement;
  private readonly colors: HTMLElement;
  private readonly marks: HTMLElement;
  private layer: Layer = 'realms';
  private year = NaN;
  private last = '';

  constructor(
    private readonly model: Model,
    private readonly map: MapView,
    private readonly shown: Shown,
    private readonly hooks: LegendHooks,
  ) {
    this.colors = h('div', { class: 'colors' });
    this.marks = h('div', { class: 'mark-list' });
    this.element = h(
      'div',
      { class: 'legend' },
      this.colors,
      h(
        'details',
        { class: 'marks' },
        h(
          'summary',
          {},
          h('span', { class: 'key-word' }, 'Colors and marks'),
          h('span', { class: 'marks-word' }, 'Marks'),
        ),
        this.marks,
      ),
    );
    this.refresh();
  }

  private get theme(): Theme {
    return themeOf(window.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  refresh(): void {
    this.last = '';
    this.drawColors();
    this.marks.replaceChildren(
      ...MARK_NAMES.map(([kind, name]) => {
        const box = h('input', {
          type: 'checkbox',
          onchange: () => this.hooks.toggle(kind, box.checked),
        });
        box.checked = this.shown[kind];
        return h('label', {}, box, this.sign(kind), h('span', {}, name));
      }),
    );
  }

  /** The mark itself, drawn as on the map. */
  private sign(kind: MarkKind): HTMLCanvasElement {
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const wide = ['places', 'traces', 'wars'].includes(kind) ? 58 : kind === 'ruins' ? 42 : 24;
    const c = h('canvas', { 'aria-hidden': 'true', style: `width:${wide}px;height:22px` });
    c.width = wide * dpr;
    c.height = 22 * dpr;
    const g = c.getContext('2d')!;
    g.scale(dpr, dpr);
    const t = this.theme;
    switch (kind) {
      case 'names':
        g.font = '600 13px Georgia, serif';
        g.fillStyle = css(t.ink);
        g.fillText('Ab', 4, 15);
        break;
      case 'places':
        drawCapital(g, 9, 11, t);
        drawPlace(g, 26, 11, 'city', t);
        drawPlace(g, 38, 11, 'town', t);
        drawPlace(g, 48, 11, 'village', t);
        break;
      case 'ruins':
        drawRuin(g, 9, 11, t);
        drawRuin(g, 29, 12, t);
        drawHeld(g, 29, 12, t);
        break;
      case 'shards':
        drawShard(g, 12, 11, 'storm', t, 8);
        break;
      case 'wars':
        drawFight(g, 9, 11, false, t);
        drawFight(g, 28, 10, true, t);
        g.strokeStyle = css(t.war);
        g.lineWidth = 1.2;
        g.beginPath();
        for (let x = 40; x < 60; x += 5) {
          g.moveTo(x, 17);
          g.lineTo(x + 12, 5);
        }
        g.save();
        g.clip(new Path2D('M42 5h14v12h-14z'));
        g.stroke();
        g.restore();
        break;
      case 'sickness':
        g.fillStyle = css(t.plague);
        for (let j = 0; j < 3; j++)
          for (let i = 0; i < 3; i++) g.fillRect(5 + i * 6 + (j % 2) * 3, 5 + j * 5, 2, 2);
        break;
      case 'traces':
        drawTrace(g, 8, 11, 'tomb', t);
        drawTrace(g, 20, 11, 'monument', t);
        drawTrace(g, 32, 11, 'battlefield', t);
        g.setLineDash([4, 3]);
        g.lineWidth = 1.2;
        g.strokeStyle = css(t.ink);
        g.beginPath();
        g.moveTo(41, 15);
        g.quadraticCurveTo(48, 5, 57, 9);
        g.stroke();
        break;
    }
    return c;
  }

  setLayer(layer: Layer): void {
    this.layer = layer;
    this.last = '';
    this.drawColors();
  }
  setYear(year: number): void {
    this.year = year;
    this.drawColors();
  }

  private drawColors(): void {
    const { model, layer, year } = this;
    if (Number.isNaN(year)) return;
    const { dark } = this.theme;
    if (layer === 'people' || layer === 'corruption') {
      const key = `${layer}/${dark}`;
      if (this.last === key) return;
      this.last = key;
      this.colors.replaceChildren(
        ...(layer === 'people'
          ? this.ramp('People per km²', peopleRamp, [0, 0.25, 0.5, 0.75, 1], (t) => {
              const v = t * t * DENSITY_TOP;
              return t === 1 ? `${v}+` : v < 10 ? v.toFixed(v % 1 === 0 ? 0 : 1) : v.toFixed(0);
            })
          : this.ramp(
              'Corruption by the shards',
              corruptionRamp,
              [0, 0.5, 1],
              (t) => ['none', 'half', 'whole'][t * 2],
            )),
      );
      return;
    }
    if (layer === 'schools') {
      const key = `${layer}/${dark}`;
      if (this.last === key) return;
      this.last = key;
      this.colors.replaceChildren(
        h(
          'p',
          { class: 'soft' },
          'The schools of the present: the paler, the weaker. Two strong schools mix, and a hybrid grows there.',
        ),
        h(
          'ul',
          {},
          model.record.shards.map((x) =>
            h(
              'li',
              {},
              h(
                'button',
                { type: 'button', onclick: () => this.hooks.select(`shard/${x.id}`) },
                h('span', {
                  class: 'swatch',
                  style: `background:${css(schoolColor(x.aspect, dark))}`,
                }),
                cap(x.aspect),
              ),
            ),
          ),
        ),
      );
      return;
    }
    if (layer === 'realms' || layer === 'land') {
      const key = layer;
      if (this.last === key) return;
      this.last = key;
      this.colors.replaceChildren(
        h(
          'p',
          { class: 'soft' },
          layer === 'realms'
            ? 'Neighbors differ in color. A vassal wears its overlord’s, a step lighter, within a broken line.'
            : 'The land as it lies, without its peoples.',
        ),
      );
      return;
    }
    if (layer === 'races') {
      const key = `${layer}/${dark}`;
      if (this.last === key) return;
      this.last = key;
      const fill = raceFills(dark);
      this.colors.replaceChildren(
        h('p', { class: 'soft' }, 'The race most people of a district are of, by its homeland'),
        ...[...BASES, null].flatMap((base) => [
          h('p', {}, base ? BASE_WORDS[base] : 'Neutral lands'),
          h(
            'ul',
            {},
            kindsOf(base).map((race) =>
              h(
                'li',
                {},
                h('span', { class: 'swatch', style: `background:${css(fill(race, base))}` }),
                cap(raceName(race, base)),
              ),
            ),
          ),
        ]),
      );
      return;
    }
    const s = model.at(year);
    const kind = layer === 'cultures' ? 'culture' : layer === 'faiths' ? 'faith' : 'faction';
    const of = layer === 'cultures' ? s.culture : layer === 'faiths' ? s.faith : model.factionOf;
    const sizes = new Map<number, number>();
    for (let r = 0; r < of.length; r++)
      if (of[r] >= 0 && (kind === 'faction' || s.people[r] >= 1))
        sizes.set(of[r], (sizes.get(of[r]) ?? 0) + 1);
    const order = [...sizes].sort((a, b) => b[1] - a[1]).map(([id]) => id);
    const shown = order.slice(0, 9);
    const key = `${layer}/${dark}/${shown.join()}/${order.length}/${kind === 'faction' && year < model.end}`;
    if (this.last === key) return;
    this.last = key;
    this.colors.replaceChildren(
      ...(kind === 'faction'
        ? [
            h(
              'p',
              { class: 'soft' },
              year < model.end
                ? `Today’s realms, over the year ${model.end}’s borders: in the year shown they were not yet.`
                : 'Today’s realms, and who stands outside them',
            ),
          ]
        : []),
      h(
        'ul',
        {},
        shown.map((id) => {
          const c =
            kind === 'faction'
              ? factionFill(id, dark)
              : this.map.families(layer as 'cultures' | 'faiths')[id];
          const ref: EntityRef = `${kind}/${id}`;
          return h(
            'li',
            {},
            h(
              'button',
              { type: 'button', onclick: () => this.hooks.select(ref) },
              h('span', { class: 'swatch', style: `background:${css(c)}` }),
              cap(model.name(ref, year)),
              kind === 'faction' && !model.record.factions[id].base
                ? h('span', { class: 'soft' }, ' neutral')
                : null,
            ),
          );
        }),
        kind === 'faction' && model.record.tribes.length > 0
          ? h(
              'li',
              {},
              h('span', { class: 'swatch', style: `background:${css(tribeFill(dark))}` }),
              'Tribes, under no realm',
            )
          : null,
      ),
      order.length > shown.length
        ? h('p', { class: 'soft' }, `and ${order.length - shown.length} smaller`)
        : '',
      order.length === 0 ? h('p', { class: 'soft' }, 'None yet.') : '',
    );
  }

  private ramp(title: string, ramp: Ramp, at: number[], text: (t: number) => string): Node[] {
    const { dark } = this.theme;
    const stops = Array.from({ length: 11 }, (_, i) => css(ramp(i / 10, dark)));
    return [
      h('p', {}, title),
      h('div', { class: 'ramp', style: `background:linear-gradient(to right,${stops.join(',')})` }),
      h(
        'div',
        { class: 'ramp-ticks' },
        at.map((t) => h('span', { style: `left:${t * 100}%` }, text(t))),
      ),
    ];
  }

  /** The words at the pointer: the thing first, then the place, a line each. */
  describe(ref: EntityRef, region: number, year: number, again: boolean): string {
    const { model } = this;
    const s = model.at(year);
    const [kind, id] = splitRef(ref);
    const { record } = model;
    const lines = [cap(model.name(ref, year))];
    if (kind === 'event')
      lines.push(
        `${record.events[id].year}${record.events[id].war !== undefined ? `, in ${model.name(`war/${record.events[id].war}`, year)}` : ''}`,
      );
    if (kind === 'shard') lines.push(`shard of ${record.shards[id].aspect}`);
    if (kind === 'trace') lines.push(`${record.traces[id].kind}, ${traceAge(record.traces[id])}`);
    if (kind === 'work') {
      const w = record.works[id];
      lines.push(`${WORK_WORDS[w.kind]}, ${FATE_WORDS[w.fate]}, begun ${w.begun}`);
    }
    if (kind === 'cave') lines.push(CAVE_KINDS[model.snapshot.caves.kind[id]]);
    if (region >= 0) {
      if (kind !== 'region' && kind !== 'settlement')
        lines.push(cap(model.name(`region/${region}`, year)));
      const o = s.owner[region];
      if (kind !== 'realm' && o >= 0) lines.push(model.name(`realm/${o}`, year));
      if (this.layer === 'races' && s.culture[region] >= 0) {
        const c = record.cultures[s.culture[region]];
        lines.push(`mostly ${raceName(c.people, c.base)}`);
      }
      const density = s.people[region] / model.snapshot.regions.area[region];
      lines.push(
        this.layer === 'corruption'
          ? `corruption ${Math.round(100 * s.corruption[region])}%`
          : this.layer === 'schools'
            ? model.magicWords(region)
            : `${about(s.people[region])} people here, ${density < 1 ? density.toFixed(1) : count(density)} per km²`,
      );
      if (again) lines.push('Click again for this region');
    }
    return lines.join('\n');
  }
}
