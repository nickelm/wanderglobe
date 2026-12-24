/**
 * The `head` set's layout (P-051): the packs' two hair sheets and the eye's image on one atlas, so
 * that a character holds one set for its eyes, brows, hair and beard and not three. Unlike the
 * props' trims these are painted islands, so a cell is a rectangle of its sheet at one scale, and
 * the meshes' UVs go with it, island by island:
 *
 *     u' = (x + GUTTER + (u − u0) / (u1 − u0) · (width − 2 GUTTER)) / SIZE, and v' alike.
 *
 * The bake (`head` in `textures.ts`) and the skinned meshes (`skinBuild.ts`) use the same table.
 */
import { GUTTER, SIZE } from './texturesAtlas';
import type { UvMesh } from './texturesMesh';
import { islands } from './skinParts';
import type { MeshData } from './skinMesh';

/** The set's id: the texture of every mesh of eyes, brows, hair and beard from the packs. */
export const HEAD_SET = 'head' as const;

/** The packs' images the set is made of. */
export const HEAD_SHEETS = ['hair.1', 'hair.2', 'eyes'] as const;
export type HeadSheet = (typeof HEAD_SHEETS)[number];

export interface HeadCell {
  sheet: HeadSheet;
  /** The rectangle of the sheet the cell holds. */
  u: readonly [number, number];
  v: readonly [number, number];
  /** The cell in the atlas, gutters included (px of SIZE). */
  x: number;
  y: number;
  width: number;
  height: number;
}

const cell = (
  sheet: HeadSheet,
  u: readonly [number, number],
  v: readonly [number, number],
  x: number,
  y: number,
  width: number,
  height: number,
): HeadCell => ({ sheet, u, v, x, y, width, height });

/**
 * The second hair sheet is full of islands (long hair and buns, the feminine brows) and stays
 * whole, at two thirds of its size: its paint is soft. The first has eight islands, in seven
 * rectangles at their own size. The eye's image is 256 px wide and lies here at twice that: what
 * is dyed as iris and what as white is told apart texel by texel, and at its own size the iris
 * gets a ragged rim. Its cell holds the middle of the image, the white and the flesh beside it;
 * further out the image is flesh all over, and what of an eye lies there takes the cell's edge.
 * That cell is in a corner, and no mesh has cells on both sides of it: the coarsest hair lets its
 * seams go, and a triangle between two cells of one head of hair then crosses hair and no eye.
 */
export const HEAD_CELLS: readonly HeadCell[] = [
  cell('hair.2', [0, 1], [0, 1], 0, 0, 704, 704),
  cell('eyes', [0.2, 0.8], [0.2, 0.8], 704, 704, 320, 320),
  // Parted hair, and an island of the masculine brows.
  cell('hair.1', [0.14, 0.277], [0.625, 1], 704, 0, 156, 400),
  // Parted hair.
  cell('hair.1', [0.467, 0.589], [0.743, 1], 860, 0, 141, 279),
  cell('hair.1', [0.528, 0.699], [0.454, 0.7], 704, 400, 191, 268),
  // The masculine brows.
  cell('hair.1', [0.328, 0.458], [0, 0.05], 860, 279, 149, 67),
  cell('hair.1', [0.32, 0.347], [0.816, 0.909], 895, 346, 44, 111),
  // Cropped hair, and the beard.
  cell('hair.1', [0.335, 0.532], [0.429, 0.7], 0, 704, 218, 294),
  cell('hair.1', [0.528, 0.674], [0.248, 0.458], 218, 704, 166, 231),
];

/** The pixels of a cell that hold the sheet, without the gutters. */
export function cellInner(c: HeadCell): { x: number; y: number; width: number; height: number } {
  return {
    x: c.x + GUTTER,
    y: c.y + GUTTER,
    width: c.width - 2 * GUTTER,
    height: c.height - 2 * GUTTER,
  };
}

/** A place of a cell's sheet in the atlas. */
function place(c: HeadCell, u: number, v: number): [number, number] {
  const inner = cellInner(c);
  return [
    (inner.x + ((u - c.u[0]) / (c.u[1] - c.u[0])) * inner.width) / SIZE,
    (inner.y + ((v - c.v[0]) / (c.v[1] - c.v[0])) * inner.height) / SIZE,
  ];
}

type Box = [u0: number, v0: number, u1: number, v1: number];
const EMPTY = (): Box => [Infinity, Infinity, -Infinity, -Infinity];
function grow(b: Box, u: number, v: number): void {
  b[0] = Math.min(b[0], u);
  b[1] = Math.min(b[1], v);
  b[2] = Math.max(b[2], u);
  b[3] = Math.max(b[3], v);
}

/** A rounding of the packs' numbers. */
const SLACK = 1e-4;

/**
 * Where an island goes: the one cell of its sheet that holds all of it, and how far it is moved
 * within the sheet first. Hair has to lie in its cell as it is. An eye has one cell: the front of
 * the eyeball lies round the middle of the image and reaches past the cell, and its back lies
 * anywhere, on the masculine body past the image's edge, and is moved into the cell as it is.
 */
function cellOf(
  sheet: HeadSheet,
  b: Box,
  what: string,
): { cell: HeadCell; du: number; dv: number } {
  const cells = HEAD_CELLS.filter((c) => c.sheet === sheet);
  const holds = cells.filter(
    (c) =>
      b[0] >= c.u[0] - SLACK &&
      b[2] <= c.u[1] + SLACK &&
      b[1] >= c.v[0] - SLACK &&
      b[3] <= c.v[1] + SLACK,
  );
  if (holds.length === 1) return { cell: holds[0], du: 0, dv: 0 };
  if (sheet !== 'eyes' || cells.length !== 1) {
    const box = b.map((n) => n.toFixed(4)).join(' ');
    throw new Error(`${what}: ${holds.length} cells of ${sheet} hold the island at ${box}`);
  }
  const [c] = cells;
  const into = (lo: number, hi: number, [from, to]: readonly [number, number]) =>
    hi - lo > to - from ? 0 : lo < from ? from - lo : hi > to ? to - hi : 0;
  return { cell: c, du: into(b[0], b[2], c.u), dv: into(b[1], b[3], c.v) };
}

/** A place of the sheet, kept within the cell. */
function placeIn(c: HeadCell, u: number, v: number): [number, number] {
  const within = (n: number, [from, to]: readonly [number, number]) =>
    Math.min(to, Math.max(from, n));
  return place(c, within(u, c.u), within(v, c.v));
}

/** A skinned mesh of one of the sheets with its UVs on the atlas. */
export function headUv(sheet: HeadSheet, m: MeshData, what: string = sheet): MeshData {
  const of = islands(m);
  const boxes = new Map<number, Box>();
  of.forEach((island, t) => {
    let b = boxes.get(island);
    if (!b) boxes.set(island, (b = EMPTY()));
    for (let k = 0; k < 3; k++) {
      const i = m.index[t * 3 + k];
      grow(b, m.uv[i * 2], m.uv[i * 2 + 1]);
    }
  });
  const to = new Map([...boxes].map(([island, b]) => [island, cellOf(sheet, b, what)]));
  const uv = m.uv.slice();
  const done = new Uint8Array(uv.length / 2);
  of.forEach((island, t) => {
    const { cell: c, du, dv } = to.get(island)!;
    for (let k = 0; k < 3; k++) {
      const i = m.index[t * 3 + k];
      if (done[i]) continue;
      done[i] = 1;
      uv.set(placeIn(c, m.uv[i * 2] + du, m.uv[i * 2 + 1] + dv), i * 2);
    }
  });
  return { ...m, uv };
}

/** The same for a mesh's triangles in texture space, which the bake reads. */
export function headUvMesh(sheet: HeadSheet, m: UvMesh): UvMesh {
  const boxes = Array.from({ length: m.pieces }, EMPTY);
  m.piece.forEach((p, t) => {
    for (let k = 0; k < 3; k++) grow(boxes[p], m.uv[t * 6 + k * 2], m.uv[t * 6 + k * 2 + 1]);
  });
  const to = boxes.map((b) => cellOf(sheet, b, m.part));
  const uv = m.uv.slice();
  m.piece.forEach((p, t) => {
    const { cell: c, du, dv } = to[p];
    for (let k = 0; k < 3; k++) {
      const at = t * 6 + k * 2;
      uv.set(placeIn(c, m.uv[at] + du, m.uv[at + 1] + dv), at);
    }
  });
  return { ...m, uv };
}
