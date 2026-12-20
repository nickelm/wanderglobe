/**
 * The adapter check of the terrain benchmark (D-077, D-120, WP-2.29): which GPU a run was
 * measured on, named in every result of both runners (headless on Dawn, and in the browser).
 *
 * The G14 of D-077 carries two GPUs: an NVIDIA RTX 5070 Ti Laptop GPU and the AMD processor's
 * integrated Radeon. Its runs so far reported `amd rdna-3`, the integrated one (D-120). This
 * module turns an adapter's info into a record of every field the platform exposes and a class:
 *
 * - `software`: a CPU rasterizer (lavapipe, llvmpipe, SwiftShader, WARP), or a fallback adapter.
 * - `discrete` or `integrated`: from the adapter's own `type` where the browser gives one
 *   (Chromium with `chrome://flags/#enable-webgpu-developer-features`), else from the vendor and
 *   the description: NVIDIA is discrete, Apple and Intel's plain graphics integrated, AMD by its
 *   product name (Radeon … Graphics and the nnnM parts are integrated, RX and Pro discrete).
 * - `unknown`: a browser that hides the description (Chromium does by default) and a vendor
 *   that makes both kinds, such as AMD; `note` says how to find out.
 *
 * The class is a reading of the names, not a measurement; the record keeps the names, so a
 * result can be judged again later.
 */

export type AdapterClass = 'discrete' | 'integrated' | 'software' | 'unknown';

/** What a result records of the adapter it ran on. */
export interface AdapterFacts {
  /** A short name: vendor, architecture and description where they exist. */
  name: string;
  class: AdapterClass;
  /** Why the class is unknown, or what it rests on. */
  note: string;
  /** Every scalar field of the adapter's info, as the platform gives it. */
  info: Record<string, string | number | boolean>;
}

/** The fields of GPUAdapterInfo this module reads; the platform may give more. */
export interface AdapterInfoLike {
  readonly vendor?: string;
  readonly architecture?: string;
  readonly device?: string;
  readonly description?: string;
  readonly isFallbackAdapter?: boolean;
  /** Chromium's developer fields: "discrete GPU", "integrated GPU", "CPU", "unknown". */
  readonly type?: string;
}

const SOFTWARE = /llvmpipe|lavapipe|swiftshader|software|microsoft basic render|\bwarp\b/i;

/** Every scalar field of an adapter info object, its own and its prototype's getters. */
export function adapterInfoFields(
  info: AdapterInfoLike | null | undefined,
): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!info) return out;
  // WebIDL attributes are enumerable getters on the prototype, so for…in finds them.
  for (const k in info) {
    const v = (info as unknown as Record<string, unknown>)[k];
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') out[k] = v;
  }
  return out;
}

/** The class of an adapter from its info (see the module's header). */
export function classifyAdapter(
  info: AdapterInfoLike | null | undefined,
  fallback = false,
): { class: AdapterClass; note: string } {
  if (!info) return { class: 'unknown', note: 'no adapter info' };
  const vendor = (info.vendor ?? '').toLowerCase();
  const arch = info.architecture ?? '';
  const text = [info.description, info.device, arch].filter(Boolean).join(' ');
  if (fallback || info.isFallbackAdapter === true)
    return { class: 'software', note: 'the platform calls it a fallback adapter' };
  if (SOFTWARE.test(text) || (vendor === 'mesa' && /software/i.test(arch)))
    return { class: 'software', note: 'a CPU rasterizer by its name' };
  const type = info.type ?? '';
  if (/discrete/i.test(type)) return { class: 'discrete', note: `type "${type}"` };
  if (/integrated/i.test(type)) return { class: 'integrated', note: `type "${type}"` };
  if (/\bcpu\b/i.test(type)) return { class: 'software', note: `type "${type}"` };
  const desc = `${info.description ?? ''} ${info.device ?? ''}`;
  if (vendor === 'nvidia' || /nvidia|geforce|rtx|quadro/i.test(desc)) {
    if (/tegra/i.test(desc)) return { class: 'integrated', note: 'NVIDIA Tegra' };
    return { class: 'discrete', note: 'NVIDIA makes discrete GPUs only (but Tegra)' };
  }
  if (vendor === 'apple') return { class: 'integrated', note: 'Apple silicon' };
  if (vendor === 'amd' || vendor === 'ati' || /radeon/i.test(desc)) {
    if (/\brx\s?\d|radeon pro|\bw\d{4}\b|firepro|instinct/i.test(desc))
      return { class: 'discrete', note: 'an AMD discrete part by its name' };
    if (/radeon\s*(\(tm\)\s*)?(\d{3,4}m\s*)?graphics|\b\d{3}m\b|vega \d+ graphics/i.test(desc))
      return { class: 'integrated', note: 'an AMD integrated part by its name' };
    return {
      class: 'unknown',
      note:
        'AMD makes both kinds and the description is hidden; in Chromium, ' +
        'chrome://flags/#enable-webgpu-developer-features shows it',
    };
  }
  if (vendor === 'intel' || /intel/i.test(desc)) {
    if (/\barc\b\s*(\(tm\)\s*)?a\d{3}|\barc\b\s*(\(tm\)\s*)?b\d{3}/i.test(desc))
      return { class: 'discrete', note: 'an Intel Arc discrete part by its name' };
    if (/\barc\b/i.test(desc) || /alchemist|battlemage/i.test(arch))
      return { class: 'unknown', note: 'Intel Arc comes in both kinds' };
    return { class: 'integrated', note: 'Intel graphics' };
  }
  return { class: 'unknown', note: 'vendor not recognized' };
}

/** The record a benchmark result keeps of its adapter. */
export function adapterFacts(
  info: AdapterInfoLike | null | undefined,
  fallback = false,
): AdapterFacts {
  const name = [info?.vendor, info?.architecture, info?.description]
    .filter((s) => typeof s === 'string' && s.length > 0)
    .join(' ');
  const c = classifyAdapter(info, fallback);
  return {
    name: name || 'unknown GPU',
    class: c.class,
    note: c.note,
    info: adapterInfoFields(info),
  };
}

/** One line for logs and panels: the name and the class. */
export function adapterLine(f: AdapterFacts): string {
  return `${f.name} [${f.class}${f.class === 'unknown' ? `: ${f.note}` : ''}]`;
}
