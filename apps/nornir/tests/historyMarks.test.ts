import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { describe, expect, it } from 'vitest';
import { decodeSnapshot, marksOf, seatsOf, simulateHistory, sitesOf } from '../src/history';
import type { Mark } from '../src/history';
import { MARK_TUNING } from '../src/history/writer/marks';
import { SITE_TUNING } from '../src/history/writer/site';
import type { MarkSite } from '../src/history';

const snapshot = decodeSnapshot(
  readFileSync(join(import.meta.dirname, '../assets/history/snapshot-1983.json'), 'utf8'),
);
const radius = snapshot.source.radius;
/** Dry, open, gently rolling ground everywhere. */
const open = {
  radius,
  height: (d: Readonly<Vec3d>) => 60 + 4 * Math.sin(d.x * 900) + 3 * Math.cos(d.y * 700),
  wet: () => false,
  forest: () => 0,
  prepare: function* () {},
  taken: () => false,
};
const lay = (site: MarkSite, ground = open) => {
  const run = site.lay(ground);
  for (;;) {
    const s = run.next();
    if (s.done) return s.value;
  }
};

describe("the history's marks (P-079)", () => {
  const record = simulateHistory(snapshot);
  const marks = marksOf(record, snapshot);

  it('are every ruin, villa and mound of the record but its great works, as plain data', () => {
    const works = new Set(record.works.map((w) => w.trace));
    const want = record.traces.filter(
      (t) => ['addRuin', 'addVilla', 'addMound'].includes(t.edit.call) && !works.has(t.id),
    );
    expect(marks.map((m) => m.id)).toEqual(want.map((t) => t.id));
    expect(structuredClone(marks)).toEqual(marks);
  });

  it('are sooty where the town ended in fire, mossy where it is damp, and of its own stone', () => {
    const ruins = marks.filter((m) => m.edit.call === 'addRuin');
    const of = (m: Mark) => record.traces[m.id];
    const burned = ruins.filter((m) => m.look.soot > 0);
    // Those the record says burned down, were sacked or fell with their hall.
    expect(burned.length).toBeGreaterThan(30);
    expect(burned.length).toBeLessThan(0.5 * ruins.length);
    for (const m of ruins.filter((x) => record.events[of(x).cause].kind === 'settlement-sacked'))
      expect(m.look.soot, m.name).toBeGreaterThan(0.5);
    const damp = (m: Mark) => snapshot.regions.moisture[of(m).region];
    for (const m of ruins) {
      if (damp(m) < 0.2) expect(m.look.moss, m.name).toBe(0);
      if (damp(m) > 0.6) expect(m.look.moss, m.name).toBeGreaterThan(0.3);
      expect(m.look.color).toMatch(/^#[0-9A-F]{6}$/);
    }
    expect(new Set(ruins.map((m) => m.look.color)).size).toBeGreaterThan(3);
  });

  it('have seats of their own where the history put several at one place', () => {
    const seats = seatsOf(marks, radius);
    seats.forEach((s, i) => {
      expect(s.distanceTo(new Vec3d(...marks[i].dir)) * radius).toBeLessThan(
        MARK_TUNING.spread + MARK_TUNING.same,
      );
      for (let j = 0; j < i; j++)
        expect(s.distanceTo(seats[j]) * radius, `${i} and ${j}`).toBeGreaterThan(100);
    });
  });

  it('never overlap, even on ground where every place is as good as the next', () => {
    const at = marks.find((m) => m.edit.call === 'addRuin')!;
    const crowd: Mark[] = [0, 1, 2, 3].map((k) => ({ ...at, id: k + 1 }));
    const laid = sitesOf(crowd, record.seed, radius).map((s) => lay(s));
    laid.forEach((a, i) => {
      if (typeof a === 'string') throw new Error(a);
      for (const b of laid.slice(0, i)) {
        if (typeof b === 'string') throw new Error(b);
        const apart = new Vec3d(...a.dir).distanceTo(new Vec3d(...b.dir)) * radius;
        expect(apart).toBeGreaterThanOrEqual(a.radius + b.radius);
      }
    });
  });

  it('read no ground beyond the reach they ask for', () => {
    for (const site of sitesOf(marks.slice(0, 4), record.seed, radius)) {
      const at = new Vec3d(...site.at);
      let most = 0;
      // Nowhere is dry, so every spot is tried.
      const wet = (d: Readonly<Vec3d>) => {
        most = Math.max(most, d.distanceTo(at) * radius);
        return true;
      };
      const got = lay(site, { ...open, wet } as unknown as typeof open);
      expect(typeof got).toBe('string');
      expect(most).toBeGreaterThan(SITE_TUNING.reach / 2);
      expect(most).toBeLessThanOrEqual(site.reach);
    }
  });
});
