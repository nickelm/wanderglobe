/**
 * The character's controls in the chase view (WP-2.121): what the intent and the touch controls
 * do to the character and its camera, the same for the shell and the proving page; the touch
 * view's gestures; and a left click (or a tap) on a dummy selecting it while a drag does not.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { ChaseCamera } from '@nickelm/wanderglobe/render';
import { Combat } from '../src/game/combat';
import { addProvingDummies, ProvingGround } from '../src/game/proving';
import { ChaseControls, FOLLOW_DELAY } from '../src/app/input/chaseControls';
import type { ChaseView, TouchSteer } from '../src/app/input/chaseControls';
import type { Action } from '../src/app/input/actions';
import { PINCH_STEP, TAP_SLOP, TAP_TIME, ViewGestures } from '../src/app/input/gestures';
import { CLICK_SLOP, InputManager } from '../src/app/input/inputManager';
import type { InputTargets, Intent } from '../src/app/input/inputManager';
import { PICK_MARGIN, pickShape } from '../src/app/proving/fight';
import { PROVING_RIG } from '../src/app/proving/cameras';

const RPP = 0.002;
const DT = 1 / 60;

const intent = (over: Partial<Intent> = {}, pressed: Action[] = []): Intent => ({
  forward: 0,
  sidestep: 0,
  turn: 0,
  ascend: false,
  fast: false,
  descend: false,
  run: true,
  autorun: false,
  orbit: { dx: 0, dy: 0 },
  look: { dx: 0, dy: 0 },
  zoom: 0,
  clicks: [],
  pressed: new Set(pressed),
  ...over,
});

const touch = (over: Partial<TouchSteer> = {}): TouchSteer => ({
  forward: 0,
  turn: 0,
  orbitDx: 0,
  orbitDy: 0,
  zoom: 0,
  jump: false,
  run: true,
  orbiting: false,
  taps: [],
  ...over,
});

/** A character that keeps its heading, and the engine's chase camera on the proving rig. */
function rig() {
  const character = { heading: 0, turn: (d: number) => (character.heading += d) };
  const chase = new ChaseCamera(6_371_000, { ...PROVING_RIG });
  return { character, chase, controls: new ChaseControls() };
}

describe('the chase controls', () => {
  let character: { heading: number; turn: (d: number) => void };
  let chase: ChaseCamera;
  let controls: ChaseControls;
  const frame = (
    i: Intent,
    over: { orbiting?: boolean; touch?: TouchSteer; still?: boolean } = {},
  ) =>
    controls.frame(
      i,
      { dt: DT, radPerPixel: RPP, orbiting: over.orbiting ?? false, ...over },
      character,
      chase,
    );

  beforeEach(() => ({ character, chase, controls } = rig()));

  it('hands the keys’ movement, run and jump to the character', () => {
    const s = frame(intent({ forward: 1, sidestep: -1, turn: 1, run: false }, ['jump']));
    expect([s.forward, s.sidestep, s.turn, s.run, s.jump]).toEqual([1, -1, 1, false, true]);
    expect(frame(intent()).jump).toBe(false);
  });

  it('turns the character with a right drag and tilts the camera alone', () => {
    frame(intent({ look: { dx: 100, dy: -50 } }));
    expect(character.heading).toBeCloseTo(100 * RPP, 12);
    expect(chase.lookYaw).toBe(0);
    expect(chase.lookPitch).toBeCloseTo(-50 * RPP, 12);
  });

  it('orbits the camera with a left drag without turning the character', () => {
    frame(intent({ orbit: { dx: 200, dy: 30 } }), { orbiting: true });
    expect(character.heading).toBe(0);
    expect(chase.lookYaw).toBeCloseTo(200 * RPP, 12);
    expect(chase.lookPitch).toBeCloseTo(30 * RPP, 12);
    expect(chase.lookHeld).toBe(true);
  });

  it('swings the character to an orbit’s view when a right drag starts', () => {
    frame(intent({ orbit: { dx: 300, dy: 0 } }), { orbiting: true });
    frame(intent({ look: { dx: 10, dy: 0 } }));
    expect(character.heading).toBeCloseTo(310 * RPP, 12);
    expect(chase.lookYaw).toBe(0);
  });

  it('zooms by the wheel, and puts the camera back behind on Backspace', () => {
    frame(intent({ zoom: 3 }));
    expect(chase.zoom).toBeCloseTo(1.12 ** 3, 9);
    frame(intent({ orbit: { dx: 100, dy: 100 } }), { orbiting: true });
    frame(intent({}, ['resetCamera']));
    expect([chase.lookYaw, chase.lookPitch, chase.zoom]).toEqual([0, 0, 1]);
  });

  it('eases an orbit back behind once the character moves, and holds it while dragged', () => {
    frame(intent({ orbit: { dx: 500, dy: 0 } }), { orbiting: true });
    const yaw = chase.lookYaw;
    // Standing, or moving while the drag still holds: the orbit stays.
    for (let k = 0; k < 120; k++) frame(intent());
    expect(chase.lookYaw).toBe(yaw);
    for (let k = 0; k < 60; k++) frame(intent({ forward: 1 }), { orbiting: true });
    expect(chase.lookYaw).toBe(yaw);
    // Walking after the drag: mostly gone in a second.
    for (let k = 0; k < 60; k++) frame(intent({ forward: 1 }));
    expect(Math.abs(chase.lookYaw)).toBeLessThan(0.05 * yaw);
    expect(character.heading).toBe(0);
  });

  it('switches the snapback with F8 and keeps the orbit while it is off', () => {
    expect(controls.follow).toBe('moving');
    expect(frame(intent({}, ['snapback'])).followChanged).toBe('never');
    frame(intent({ orbit: { dx: 500, dy: 0 } }), { orbiting: true });
    const yaw = chase.lookYaw;
    for (let k = 0; k < 120; k++) frame(intent({ forward: 1 }));
    expect(chase.lookYaw).toBe(yaw);
    expect(frame(intent({}, ['snapback'])).followChanged).toBe('moving');
    // `always` (the shell's debug panel) brings it back standing, a moment after the drag.
    controls.follow = 'always';
    frame(intent({ orbit: { dx: 1, dy: 0 } }), { orbiting: true });
    const held = chase.lookYaw;
    const frames = Math.ceil(FOLLOW_DELAY / DT) - 2;
    for (let k = 0; k < frames; k++) frame(intent());
    expect(chase.lookYaw).toBe(held);
    for (let k = 0; k < 90; k++) frame(intent());
    expect(Math.abs(chase.lookYaw)).toBeLessThan(0.05 * held);
  });

  it('keeps a fallen character still while the camera still orbits and zooms', () => {
    const s = frame(intent({ forward: 1, turn: 1, look: { dx: 50, dy: 0 } }, ['jump']), {
      still: true,
    });
    expect([s.forward, s.sidestep, s.turn, s.jump]).toEqual([0, 0, 0, false]);
    expect(character.heading).toBe(0);
    frame(intent({ orbit: { dx: 50, dy: 0 }, zoom: 1 }), { still: true, orbiting: true });
    expect(chase.lookYaw).toBeCloseTo(50 * RPP, 12);
    expect(chase.zoom).toBeCloseTo(1.12, 9);
  });

  it('hands back left clicks and taps as picks, and no right click', () => {
    const s = frame(
      intent({
        clicks: [
          { button: 0, x: 10, y: 20 },
          { button: 2, x: 30, y: 40 },
        ],
      }),
      { touch: touch({ taps: [{ x: 5, y: 6 }] }) },
    );
    expect(s.picks).toEqual([
      { x: 10, y: 20 },
      { x: 5, y: 6 },
    ]);
  });

  describe('on a touch screen (Niklas, 2026-12-21)', () => {
    it('moves by the stick’s up and down and turns by its sideways push, never sidestepping', () => {
      const s = frame(intent(), { touch: touch({ forward: 0.6, turn: -0.5 }) });
      expect([s.forward, s.sidestep, s.turn]).toEqual([0.6, 0, -0.5]);
      // Added to the keys and clamped.
      const k = frame(intent({ turn: 1, sidestep: 1 }), { touch: touch({ turn: 0.5 }) });
      expect([k.sidestep, k.turn]).toEqual([1, 1]);
    });

    it('orbits the camera by one finger, without turning the character, and pinches the zoom', () => {
      frame(intent(), { touch: touch({ orbitDx: 120, orbitDy: -40, orbiting: true }) });
      expect(character.heading).toBe(0);
      expect(chase.lookYaw).toBeCloseTo(120 * RPP, 12);
      expect(chase.lookPitch).toBeCloseTo(-40 * RPP, 12);
      expect(chase.lookHeld).toBe(true);
      frame(intent(), { touch: touch({ zoom: -2 }) });
      expect(chase.zoom).toBeCloseTo(1.12 ** -2, 9);
    });

    it('eases the orbit back behind once the stick moves or turns the character', () => {
      for (const t of [touch({ forward: 1 }), touch({ turn: 1 })]) {
        ({ character, chase, controls } = rig());
        frame(intent(), { touch: touch({ orbitDx: 400, orbiting: true }) });
        const yaw = chase.lookYaw;
        for (let k = 0; k < 60; k++) frame(intent(), { touch: t });
        expect(Math.abs(chase.lookYaw)).toBeLessThan(0.05 * yaw);
      }
    });

    it('walks on the Walk button and jumps on Jump', () => {
      const s = frame(intent(), { touch: touch({ run: false, jump: true }) });
      expect([s.run, s.jump]).toEqual([false, true]);
    });
  });
});

describe('the touch view’s gestures', () => {
  it('orbits by one finger’s drag and is no tap then', () => {
    const g = new ViewGestures();
    g.down(1, 100, 100, 0);
    expect(g.orbiting).toBe(true);
    g.move(1, 130, 90);
    g.move(1, 160, 95);
    g.up(1, 0.2);
    expect(g.take()).toEqual({ orbitDx: 60, orbitDy: -5, zoom: 0, taps: [] });
    expect(g.orbiting).toBe(false);
  });

  it('taps under the slop and the time, at the press, and not after them', () => {
    const g = new ViewGestures();
    g.down(1, 50, 60, 1);
    g.move(1, 50 + TAP_SLOP - 1, 60);
    g.up(1, 1 + TAP_TIME - 0.01);
    expect(g.take().taps).toEqual([{ x: 50, y: 60 }]);
    g.down(2, 50, 60, 2);
    g.up(2, 2 + TAP_TIME + 0.01);
    g.down(3, 50, 60, 3);
    g.move(3, 50 + TAP_SLOP, 60);
    g.up(3, 3.1);
    g.down(4, 50, 60, 4);
    g.up(4, 4.1, true);
    expect(g.take().taps).toEqual([]);
  });

  it('pinches the zoom with two fingers, which neither orbit nor tap', () => {
    const g = new ViewGestures();
    g.down(1, 100, 100, 0);
    g.down(2, 200, 100, 0);
    expect(g.orbiting).toBe(false);
    // The fingers part to twice their spread: zoom in by log(2)/log(PINCH_STEP) steps.
    g.move(2, 300, 100);
    const d = g.take();
    expect(d.zoom).toBeCloseTo(-Math.log(2) / Math.log(PINCH_STEP), 9);
    expect([d.orbitDx, d.orbitDy]).toEqual([0, 0]);
    g.up(2, 0.1);
    g.up(1, 0.1);
    expect(g.take().taps).toEqual([]);
  });

  it('forgets every finger when released (the window lost focus)', () => {
    const g = new ViewGestures();
    g.down(1, 10, 10, 0);
    g.release();
    expect(g.count).toBe(0);
    g.move(1, 90, 10);
    g.up(1, 0.05);
    expect(g.take()).toEqual({ orbitDx: 0, orbitDy: 0, zoom: 0, taps: [] });
  });
});

describe('a left click on a dummy', () => {
  class FakeDocument extends EventTarget {
    pointerLockElement: unknown = null;
    exitPointerLock(): void {
      this.pointerLockElement = null;
      this.dispatchEvent(new Event('pointerlockchange'));
    }
  }
  const press = (type: string, fields: Record<string, unknown>) => {
    const e = new Event(type, { cancelable: true });
    for (const [k, v] of Object.entries(fields)) Object.defineProperty(e, k, { value: v });
    return e;
  };

  it('selects it, and a drag from the same spot does not', () => {
    const ground = new ProvingGround();
    const combat = new Combat({ seed: 1983, attempt: 1 });
    combat.add(combat.playerSpec());
    const dummies = addProvingDummies(ground, combat);
    // The dummies as a camera draws them: the straw dummy's axis at x 400, the timber's at 600.
    const shapes = [
      { id: dummies[0]!.spec.id, a: { x: 400, y: 500 }, b: { x: 400, y: 300 }, width: 40 },
      { id: dummies[1]!.spec.id, a: { x: 600, y: 480 }, b: { x: 600, y: 330 }, width: 30 },
    ];
    const win = new EventTarget();
    const doc = new FakeDocument();
    const el = Object.assign(new EventTarget(), {
      requestPointerLock(): void {
        doc.pointerLockElement = el;
      },
    });
    const input = new InputManager({ window: win, element: el, document: doc });
    const controls = new ChaseControls();
    const chase: ChaseView = {
      lookYaw: 0,
      lookHeld: false,
      look: () => undefined,
      zoomBy: () => undefined,
      resetView: () => undefined,
    };
    const frame = () => {
      const s = controls.frame(
        input.sample('ground'),
        { dt: DT, radPerPixel: RPP, orbiting: input.orbiting },
        { turn: () => undefined },
        chase,
      );
      for (const p of s.picks) {
        const id = pickShape(p.x, p.y, shapes);
        if (id) combat.select('player', id);
      }
    };
    const mouse = (target: EventTarget, type: string, f: Record<string, unknown>) =>
      target.dispatchEvent(
        press(type, { button: 0, clientX: 0, clientY: 0, movementX: 0, movementY: 0, ...f }),
      );

    // A drag that starts on the timber dummy orbits and selects nothing.
    mouse(el, 'mousedown', { clientX: 600, clientY: 400 });
    mouse(win, 'mousemove', { movementX: CLICK_SLOP, movementY: 0 });
    mouse(win, 'mouseup', {});
    frame();
    expect(combat.get('player').target).toBe(null);
    // A click that jitters under the slop selects it.
    mouse(el, 'mousedown', { clientX: 603, clientY: 400 });
    mouse(win, 'mousemove', { movementX: 1, movementY: 1 });
    mouse(win, 'mouseup', {});
    frame();
    expect(combat.get('player').target).toBe(dummies[1]!.spec.id);
    // A click beside the straw dummy, within a thumb's margin, selects it; one far off does not.
    mouse(el, 'mousedown', { clientX: 400 + PICK_MARGIN - 1, clientY: 420 });
    mouse(win, 'mouseup', {});
    frame();
    expect(combat.get('player').target).toBe(dummies[0]!.spec.id);
    mouse(el, 'mousedown', { clientX: 500, clientY: 100 });
    mouse(win, 'mouseup', {});
    frame();
    expect(combat.get('player').target).toBe(dummies[0]!.spec.id);
    // A right click selects nothing (it will interact, P-019).
    mouse(el, 'mousedown', { button: 2, clientX: 600, clientY: 400 });
    mouse(win, 'mouseup', { button: 2 });
    frame();
    expect(combat.get('player').target).toBe(dummies[0]!.spec.id);
  });
});

describe('the cursor in a drag (D-1634)', () => {
  const stage = (screen: InputTargets['screen'] = { width: 1920, height: 1080 }) => {
    const win = new EventTarget();
    const classes = new Set<string>();
    const doc = Object.assign(new EventTarget(), {
      pointerLockElement: null as unknown,
      documentElement: {
        classList: {
          toggle: (c: string, on: boolean) => (on ? classes.add(c) : classes.delete(c)),
        },
      },
      exitPointerLock: () => {
        doc.pointerLockElement = null;
        doc.dispatchEvent(new Event('pointerlockchange'));
      },
    });
    let locks = 0;
    const el = Object.assign(new EventTarget(), {
      requestPointerLock: () => {
        locks++;
        doc.pointerLockElement = el;
        doc.dispatchEvent(new Event('pointerlockchange'));
      },
    });
    const input = new InputManager({ window: win, element: el, document: doc, screen });
    const send = (to: EventTarget, type: string, f: Record<string, unknown> = {}) => {
      const e = new Event(type, { cancelable: true });
      const all = {
        button: 0,
        buttons: 1,
        clientX: 0,
        clientY: 0,
        movementX: 0,
        movementY: 0,
        ...f,
      };
      for (const [k, v] of Object.entries(all)) Object.defineProperty(e, k, { value: v });
      to.dispatchEvent(e);
      return e;
    };
    return {
      input,
      down: (f = {}) => send(el, 'mousedown', f),
      to: (screenX: number, screenY: number, dx = 10, f = {}) =>
        send(win, 'mousemove', { screenX, screenY, movementX: dx, ...f }),
      up: (f = {}) => send(win, 'mouseup', { buttons: 0, ...f }),
      menu: () => send(win, 'contextmenu', { button: 2, buttons: 0 }).defaultPrevented,
      hidden: () => classes.has('turning'),
      locks: () => locks,
    };
  };

  it('is hidden, and not locked away from the edge of the screen', () => {
    const s = stage();
    s.down();
    expect(s.hidden()).toBe(false);
    for (const x of [500, 900, 1400]) s.to(x, 500);
    expect(s.hidden()).toBe(true);
    expect(s.input.sample('ground').orbit.dx).toBe(30);
    s.up();
    expect(s.hidden()).toBe(false);
    expect(s.locks()).toBe(0);
  });

  it('is locked once where the drag comes near the edge, and given back at the end', () => {
    for (const [x, y] of [
      [10, 500],
      [1900, 500],
      [900, 5],
      [900, 1079],
    ] as const) {
      const s = stage();
      s.down();
      s.to(960, 540);
      expect(s.input.locked).toBe(false);
      s.to(x, y);
      // Chromium's own, as it grants the lock.
      s.to(x, y, 0, { buttons: 0 });
      s.to(x, y);
      expect(s.locks()).toBe(1);
      expect(s.input.locked).toBe(true);
      s.up();
      expect(s.input.locked).toBe(false);
      expect(s.hidden()).toBe(false);
    }
  });

  it('knows a second screen by where it begins', () => {
    const s = stage({ width: 1920, height: 1080, availLeft: 1920, availTop: 0 });
    s.down();
    s.to(2900, 500);
    expect(s.locks()).toBe(0);
    s.to(1930, 500);
    expect(s.locks()).toBe(1);
  });

  it('comes back when the button was let go unheard, and the keys stay held', () => {
    const s = stage();
    s.down();
    s.to(900, 500);
    s.to(905, 500, 5, { buttons: 0 });
    expect(s.hidden()).toBe(false);
    expect(s.input.dragging).toBe(false);
  });

  it('leaves no menu where a turn ends over the interface', () => {
    const s = stage();
    expect(s.menu()).toBe(false);
    s.down({ button: 2, buttons: 2 });
    s.to(900, 500, 10, { buttons: 2 });
    s.up({ button: 2 });
    expect(s.menu()).toBe(true);
    // A plain click over the interface is its own again.
    s.down();
    s.up();
    expect(s.menu()).toBe(false);
  });
});
