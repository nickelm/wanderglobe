/** Building the page's elements. Text always goes in as text, never as markup. */
export type Child = Node | string | number | null | undefined | false | readonly Child[];

const SVG = 'http://www.w3.org/2000/svg';

function fill(e: Element, attrs: Record<string, unknown>, children: readonly Child[]): void {
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener);
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  const add = (c: Child): void => {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) c.forEach(add);
    else e.append(c instanceof Node ? c : String(c as string | number));
  };
  children.forEach(add);
}

/** An element: attributes by name, listeners as `onclick` and the like. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, unknown> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  fill(e, attrs, children);
  return e;
}

/** The same for a drawing. */
export function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, unknown> = {},
  ...children: Child[]
): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG, tag);
  fill(e, attrs, children);
  return e;
}

export const count = (n: number): string => Math.round(n).toLocaleString('en-US');
/** "1.2 million", "45,000": people are never known to the head. */
export function about(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} million`;
  const step = n >= 1e5 ? 1000 : n >= 1e4 ? 100 : n >= 1000 ? 10 : 1;
  return count(Math.round(n / step) * step);
}
export const plural = (n: number, one: string, many = `${one}s`): string =>
  `${count(n)} ${n === 1 ? one : many}`;
export const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
