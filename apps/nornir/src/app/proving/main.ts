/**
 * The proving ground's page (`proving.html`, WP-2.143, P-050, D-813): Nornir's character on the
 * proving ground's test pieces, drawn with WebGPU, on the input layer and, on a touch screen, the
 * page's touch controls. No world: no generation, no worker, no IndexedDB, so it opens at once,
 * on a phone too.
 *
 * Keys and mouse as in the shell's walk (D-090, P-019): W/S forward and back, A/D sidestep, Q/E
 * or the arrows turn, Space jumps, Shift toggles walk and run, Num Lock or a side button runs on;
 * a left drag orbits the camera, a right drag turns the character and tilts the camera, the wheel
 * zooms, Backspace puts the camera back behind. R (or the Reset button) puts the character back
 * at the start, and stands it up again if it has fallen.
 *
 * The fight (WP-2.126): three training dummies south of the start. Tab cycles the ones ahead, a
 * click or a tap selects one, Escape (or the target frame's ×) clears; 1, 2 and 3 (or the bar's
 * buttons) use _Strike_, _Hamstring cut_ and _Second wind_. The sparring dummy hits back.
 *
 * URL switches: `?at=x,y,deg` starts at local (x, y) m from the patch's center facing `deg`
 * degrees from north; `?touch=1` or `?touch=0` shows or hides the touch controls whatever the
 * device; `?shadow=n` sets the shadow map's size; `?seed=n` and `?attempt=n` seed the fight's
 * rolls (1983 and 1); `?dev` hands the browser tools a handle (`window.proving`).
 */
import './proving.css';
import { WebGPURenderer } from 'three/webgpu';
import { DEG } from '@nickelm/wanderglobe/core';
import {
  ChaseCamera,
  isOnWebGpuBackend,
  probeWebGpu,
  requestRendererDevice,
  showFatalError,
  showWebGpuRequired,
} from '@nickelm/wanderglobe/render';
import type { ChaseRig } from '@nickelm/wanderglobe/render';
import { ProvingGround } from '../../game/proving';
import { InputManager } from '../input/inputManager';
import { hasTouch } from '../touchControls';
import { ProvingFight } from './fight';
import { ProvingPanel } from './panel';
import { ProvingPlayer } from './player';
import { ProvingScene } from './scene';
import { ProvingTouch } from './touch';

/**
 * The chase rig: the shell's walker rig (`WALKER_RIG` of the engine's reference walker), close
 * behind and a little above the head, rigid, pulled in by the ground; its values copied, so the
 * page does not load the reference walker's module and the world view's layers it imports.
 */
const RIG: ChaseRig = {
  distance: 4.5,
  height: 1.08,
  groundDistance: 4.5,
  groundHeight: 1.08,
  aimAhead: 2.5,
  aimUp: 0.28,
  rotation: 3,
  stretch: 8,
  stretchPerAccel: 0,
  fov: 50 * DEG,
  rigid: true,
  pullIn: true,
  minDistance: 2,
  maxDistance: 25,
};

const HELP_KEYS =
  'W A S D move · Q E turn · Space jump · Shift walk/run · drag: orbit, right drag: turn · wheel zoom · R reset · Tab target, click select, Esc clear, 1 2 3 abilities';
const HELP_TOUCH = 'Stick moves · drag the view to turn · pinch to zoom · tap a dummy to select';

async function start(): Promise<void> {
  const query = new URLSearchParams(location.search);
  // The adapter and device as the shell's engine takes them (`Engine.probe`, `Engine.create`):
  // the high-performance adapter, its own limits, every feature it offers.
  const probe = await probeWebGpu();
  if ('problem' in probe) {
    showWebGpuRequired(probe.problem);
    return;
  }
  const device = await requestRendererDevice(probe.adapter, probe.limits);
  const canvas = document.createElement('canvas');
  canvas.className = 'pg-view';
  document.body.appendChild(canvas);
  const renderer = new WebGPURenderer({ canvas, device, antialias: true });
  await renderer.init();
  // WebGPURenderer falls back to WebGL 2 without saying so (Rule 7).
  if (!isOnWebGpuBackend(renderer)) {
    renderer.dispose();
    canvas.remove();
    showWebGpuRequired('The renderer fell back to WebGL 2: WebGPU is not available here.');
    return;
  }

  const touchOn = query.has('touch') ? query.get('touch') !== '0' : hasTouch();
  const shadow = Number(query.get('shadow')) || (touchOn ? 1024 : 2048);
  const ground = new ProvingGround();
  const scene = new ProvingScene(renderer, ground, shadow);
  const player = new ProvingPlayer(ground);
  const chase = new ChaseCamera(ground.radius, RIG);
  chase.groundAt = (d) => ground.height(d);
  chase.stickyLook = true;

  const at = (query.get('at') ?? '').split(',').map(Number);
  const spawn =
    at.length === 3 && at.every(Number.isFinite)
      ? { x: at[0], y: at[1], heading: at[2] * DEG }
      : ground.layout.spawn;
  const number = (k: string, fallback: number) => {
    const v = Number(query.get(k));
    return query.has(k) && Number.isFinite(v) ? v : fallback;
  };
  let fight: ProvingFight | null = null;
  const reset = () => {
    player.place(spawn.x, spawn.y, spawn.heading);
    chase.resetView();
    chase.reset();
    fight?.revive();
  };
  fight = new ProvingFight(
    ground,
    scene.camera,
    { seed: number('seed', 1983), attempt: number('attempt', 1), touch: touchOn },
    reset,
  );
  scene.scene.add(fight.view.group);
  scene.extras.push(fight.view);
  reset();

  const input = new InputManager({ window, element: canvas, document });
  const touch = new ProvingTouch(canvas);
  touch.visible = touchOn;
  const panel = new ProvingPanel(document.body, touchOn ? HELP_TOUCH : HELP_KEYS, ground.elevation);
  // A narrow touch screen starts with the readout folded, so the fight's frames have the room.
  if (touchOn && window.innerWidth < 1000) panel.open = false;
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyR' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat) reset();
  });

  // A phone held upright: the vertical field of view widens (to 75° at most) so the view keeps
  // about 55° across, rather than the rig's 50° up and down and a slit across.
  const resize = () => {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    RIG.fov = Math.min(75 * DEG, Math.max(50 * DEG, 2 * Math.atan(Math.tan(27.5 * DEG) / aspect)));
    scene.resize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', resize);
  resize();

  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  let last = performance.now();
  /** The page's clock against real time: the browser tools slow it to catch a wind-up (`?dev`). */
  let timeScale = 1;
  let fps = 60;
  const frame = (now: number) => {
    const real = Math.min(0.1, Math.max(0, (now - last) / 1000));
    const dt = real * timeScale;
    last = now;
    if (real > 0) fps += (1 / real - fps) * Math.min(1, real * 2);
    const c = player.controller;
    const intent = input.sample(c.onGround ? 'ground' : 'air');
    const t = touch.take();
    if (t.reset) reset();
    // Fallen, the character lies still until it rises.
    const down = fight.playerDead;
    c.input.forward = down ? 0 : clamp(intent.forward + t.forward);
    c.input.sidestep = down ? 0 : clamp(intent.sidestep + t.right);
    c.input.turn = down ? 0 : intent.turn;
    c.input.run = intent.run && t.run;
    if (!down && (intent.pressed.has('jump') || t.jump)) c.input.jump = true;
    // As the shell's walk: a right drag turns the character (first swinging to where an orbit
    // left the camera) and tilts the camera; a left drag orbits the camera alone.
    const rpp = chase.fov / Math.max(1, window.innerHeight);
    const lookDx = intent.look.dx + t.lookDx;
    const lookDy = intent.look.dy + t.lookDy;
    if ((lookDx || lookDy) && !down) {
      if (chase.lookYaw !== 0) {
        c.turn(chase.lookYaw);
        chase.lookYaw = 0;
      }
      c.turn(lookDx * rpp);
      chase.look(0, lookDy, rpp);
    }
    if (intent.orbit.dx || intent.orbit.dy) chase.look(intent.orbit.dx, intent.orbit.dy, rpp);
    if (intent.zoom || t.zoom) chase.zoomBy(intent.zoom + t.zoom);
    if (intent.pressed.has('resetCamera')) chase.resetView();
    // An orbit eases back behind the character once it moves.
    const moving = c.input.forward !== 0 || c.input.sidestep !== 0;
    if (!input.orbiting && moving && chase.lookYaw !== 0) {
      chase.lookYaw *= Math.exp(-dt / 0.3);
      if (Math.abs(chase.lookYaw) < 1e-4) chase.lookYaw = 0;
    }
    chase.lookHeld = input.orbiting;

    player.advance(dt);
    const picks = [
      ...intent.clicks.filter((k) => k.button === 0).map((k) => ({ x: k.x, y: k.y })),
      ...t.taps,
    ];
    fight.frame(dt, player, intent.pressed, picks);
    player.pose(chase.target);
    chase.update(dt);
    scene.draw(chase.eye, chase.forward, chase.up, chase.fov, {
      spot: player.renderSpot,
      height: player.renderHeight,
      heading: player.renderHeading,
      walked: c.walked,
      speed: c.speed,
      lean: fight.view.playerPose,
    });
    fight.drawHud(chase.eye);
    panel.update(now, c, {
      fps,
      triangles: renderer.info.render.triangles,
      pixelRatio: renderer.getPixelRatio(),
    });
  };
  // `?dev`: a handle for the browser tools, which read the character's state through it.
  if (query.has('dev'))
    (window as unknown as Record<string, unknown>).proving = {
      ground,
      player,
      chase,
      input,
      fight,
      combat: fight.combat,
      get timeScale() {
        return timeScale;
      },
      set timeScale(k: number) {
        timeScale = Math.max(0, k);
      },
    };
  await renderer.setAnimationLoop(frame);
}

start().catch((err: unknown) => {
  console.error(err);
  showFatalError(err instanceof Error ? err.message : String(err));
});
