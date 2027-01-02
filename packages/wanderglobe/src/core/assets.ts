/**
 * Where the package's runtime files load from (WP-2.137, D-790): the three label fonts
 * (`assets/fonts/`) and the module workers: in the published package most in `dist/workers/`, the
 * water sheets' and the parchment map's beside their own modules in the renderer.
 *
 * By default each file loads by `new URL('…', import.meta.url)` beside the module that needs
 * it, the pattern Vite, webpack 5, Rollup with its URL plugin, Parcel 2 and plain browser
 * modules resolve, and which the workspace's Vite reads from source. A host whose bundler does
 * not follow that pattern copies the package (its `dist/` and `assets/` folders) to a place it
 * serves and calls `setAssetBase` with that copy's URL before the engine starts a worker or
 * loads the map's fonts: the fonts then load from `<base>/assets/fonts/` and the workers from
 * under `<base>/dist/`. Browsers start module workers from the page's own origin only, so a
 * base for the workers must be same-origin. The base applies to the main thread; the workers
 * start no workers and load no fonts.
 */

let base: URL | undefined;

/**
 * Sets the URL of a copy of the package's root, holding its `dist/` and `assets/` folders
 * (relative to the page when not absolute); `undefined` returns to the default, each file
 * beside its module.
 */
export function setAssetBase(url: string | URL | undefined): void {
  if (url === undefined) {
    base = undefined;
    return;
  }
  const s = String(url);
  base = new URL(s.endsWith('/') ? s : `${s}/`, globalThis.location?.href);
}

/** The asset base `setAssetBase` set, or undefined for the default. */
export function assetBase(): URL | undefined {
  return base;
}

/** A file of the package (`assets/fonts/…`) under the asset base, or undefined without one. */
export function assetUrl(path: string): URL | undefined {
  return base ? new URL(path, base) : undefined;
}

/**
 * The worker `name` (`worldgen`, `water`, `alignment`, `city`, `paint`, `forestKit`, `materialKit`,
 * `walk`, and `sheet` and `parchment` in a `folder` of their own) started from
 * `<base>/dist/<folder>/<name>.worker.js` when an asset base is set, else undefined: the caller
 * then starts it with its own `new Worker(new URL('./….worker.ts', import.meta.url), { type:
 * 'module' })`, written out so that bundlers see the worker.
 */
export function workerFromBase(name: string, folder = 'workers'): Worker | undefined {
  const url = assetUrl(`dist/${folder}/${name}.worker.js`);
  return url ? new Worker(url, { type: 'module' }) : undefined;
}
