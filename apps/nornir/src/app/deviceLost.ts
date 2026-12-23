/**
 * The page's own word when the graphics device is lost (WP-2.153): the browser took it back (a
 * driver reset, out of memory), nothing draws again until the page loads anew, and a phone shows
 * no console. One message and a Reload button; the page never reloads itself.
 */
export function showDeviceLost(detail: string, reload: () => void = () => location.reload()): void {
  if (document.querySelector('.wg-device-lost')) return;
  const el = document.body.appendChild(document.createElement('div'));
  el.className = 'wg-device-lost';
  el.setAttribute('role', 'alertdialog');
  el.innerHTML = `
    <div class="wg-panel">
      <h1>The graphics device was lost</h1>
      <p>The browser took the graphics device back, so nothing can be drawn until the page is
         loaded again. This happens when the device runs out of graphics memory or its driver
         restarts.</p>
      <p>A world that was built is in the browser's cache and loads from there. A walk since its
         last save is lost.</p>
      <p class="wg-note"></p>
      <button type="button" class="wg-primary">Reload the page</button>
    </div>`;
  el.querySelector('.wg-note')!.textContent = `The browser's reason: ${detail}`;
  el.querySelector('button')!.addEventListener('click', () => reload());
}
