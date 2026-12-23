/**
 * The page's own word when the graphics device is lost (WP-2.153): the browser took it back (a
 * driver reset, out of memory), nothing draws again until the page loads anew, and a phone shows
 * no console. One message and a Reload button; the page never reloads itself.
 */
export function showDeviceLost(detail: string, reload: () => void = () => location.reload()): void {
  const el =
    document.getElementById('fatal') ?? document.body.appendChild(document.createElement('div'));
  el.id = 'fatal';
  el.hidden = false;
  el.innerHTML = `
    <h1>The graphics device was lost</h1>
    <p>The browser took the graphics device back, so nothing can be drawn until the page is loaded
       again. This happens when the device runs out of graphics memory or its driver restarts.</p>
    <p>A world that was built is in the browser's cache and loads from there. A walk since its last
       save is lost.</p>
    <p class="reason"></p>
    <p><button type="button" class="reload">Reload the page</button></p>`;
  el.querySelector('.reason')!.textContent = detail;
  el.querySelector('button')!.addEventListener('click', () => reload());
}
