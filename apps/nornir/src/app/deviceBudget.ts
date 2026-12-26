/**
 * The device budget (WP-2.153, D-958): whether the app runs under the engine's `DEVICE_PROFILE`,
 * smaller pools and targets for a phone or a tablet, and the memory's readout on the page.
 *
 * `?device=1` forces the budget on, on any machine, and `?device=0` off; without the switch a
 * device whose first pointer is a finger has it. `?memory` shows what the page has asked of the
 * graphics device in a corner, for a phone has no console.
 */
import type { GpuMemoryMeter } from '@nickelm/wanderglobe/dev';

/** Whether the device budget applies: the switch, else a coarse first pointer on a touch screen. */
export function deviceBudget(
  wanted: string | null,
  device: { coarsePointer: boolean; touchPoints: number },
): boolean {
  if (wanted !== null) return wanted !== '0';
  return device.coarsePointer && device.touchPoints > 0;
}

/**
 * Whether the water's own surface is drawn over the painted water: the switch (`?waterSurface=1` or
 * `0`), else on a computer, and not where the device budget applies. A laptop with a touch screen
 * is a computer: its first pointer is no finger.
 */
export function drawsWaterSurface(wanted: string | null, onDevice: boolean): boolean {
  return wanted === null ? !onDevice : wanted !== '0';
}

/** This machine's pointer, as `deviceBudget` asks. */
export function thisDevice(): { coarsePointer: boolean; touchPoints: number } {
  return {
    coarsePointer: window.matchMedia('(pointer: coarse)').matches,
    touchPoints: navigator.maxTouchPoints,
  };
}

/** The readout's lines: the total, the most so far and the largest parts. */
export function memoryLines(meter: GpuMemoryMeter, parts = 8): string[] {
  const mib = (b: number) => `${(b / 2 ** 20).toFixed(0)} MiB`;
  return [
    `GPU ${mib(meter.bytes)}, at most ${mib(meter.peak)}`,
    ...meter
      .parts()
      .slice(0, parts)
      .map((p) => `${mib(p.bytes)} ${p.name}${p.count > 1 ? ` ×${p.count}` : ''}`),
  ];
}

/** Shows the readout in the corner of the page and keeps it current. */
export function showMemory(meter: GpuMemoryMeter, budget: string): void {
  const el = document.body.appendChild(document.createElement('pre'));
  el.className = 'wg-memory';
  const update = () => {
    el.textContent = [`Budget: ${budget}`, ...memoryLines(meter)].join('\n');
  };
  update();
  setInterval(update, 1000);
}
