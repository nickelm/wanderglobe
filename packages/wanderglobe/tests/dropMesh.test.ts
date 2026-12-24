/** A layer that drops a mesh lets the renderer's record of it go too (`dropMesh`). */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SegmentPool, STREAM_ROOM } from '../src/world/water/pool';

const render = fileURLToPath(new URL('../src/render/', import.meta.url));

/** `x.remove(m)` with `m.geometry.dispose()` in the lines after it, in either order. */
export function halfDropped(source: string): string[] {
  const lines = source.split('\n');
  const out: string[] = [];
  lines.forEach((line, i) => {
    const m = /([\w.!]+)\.geometry\.dispose\(\)/.exec(line);
    if (!m) return;
    const near = lines.slice(Math.max(0, i - 4), i + 5).join('\n');
    if (near.includes(`.remove(${m[1]})`)) out.push(line.trim());
  });
  return out;
}

describe('dropped meshes', () => {
  it('finds a mesh whose geometry alone is freed', () => {
    expect(halfDropped('this.group.remove(m);\nm.geometry.dispose();')).toHaveLength(1);
    expect(halfDropped('dropMesh(m);')).toHaveLength(0);
  });

  it('go through dropMesh in every layer', () => {
    const found = readdirSync(render, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.ts') && !f.endsWith('dropMesh.ts'))
      .flatMap((f) => halfDropped(readFileSync(join(render, f), 'utf8')).map((l) => `${f}: ${l}`))
      // Its meshes' materials go with them, which frees the records as well.
      .filter((f) => !f.includes('debris.ts'));
    expect(found).toEqual([]);
  });
});

describe('the pool of water segments', () => {
  it('grows by the room a walk needs once it holds a world of rivers', () => {
    const pool = new SegmentPool(300_000);
    const room = () => pool.all.data.length / 12 - pool.all.count;
    pool.all.count = 300_000;
    pool.push();
    expect(room()).toBe(STREAM_ROOM - 1);
    pool.all.count += room();
    const last = pool.all.count;
    pool.push();
    expect(pool.all.data.length / 12).toBe(last + STREAM_ROOM);
  });
});
