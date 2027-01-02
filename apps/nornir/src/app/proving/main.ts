/**
 * The proving ground's page (`proving.html`, WP-2.143, P-050, D-813): Nornir's character on the
 * proving ground's test pieces, drawn with WebGPU, on the input layer and, on a touch screen, the
 * page's touch controls. No world: no generation and no worker, so it opens at once, on a phone
 * too; IndexedDB only for its saves (WP-2.130), and the page plays on without them.
 *
 * Keys and mouse as in the shell's walk, through the same code (`ChaseControls`, D-090, P-019,
 * D-699, WP-2.121): W/S forward and back, A/D sidestep, Q/E or the arrows turn, Space jumps,
 * Shift toggles walk and run, Num Lock or a side button runs on until W or S; a left drag orbits
 * the camera, a right drag turns the character and tilts the camera, both buttons run forward,
 * the wheel zooms, Backspace puts the camera back behind, F8 switches the orbit's snapback. F9
 * detaches the free camera and brings it back (`ProvingCameras`; T there brings the character to
 * it). Alt with P (P with the interim interface) copies a link that opens the page where the character (or the free camera) stands. R (or
 * the Reset button) puts the character back at the start, and stands it up again if it has
 * fallen. On a touch screen: the stick moves and turns, one finger on the view orbits the camera,
 * two pinch the zoom.
 *
 * The fight (WP-2.126): three training dummies south of the start. Tab cycles the ones ahead, a
 * click or a tap selects one, Escape (or the target frame's ×) clears; 1, 2 and 3 (or the bar's
 * buttons) use _Strike_, _Hamstring cut_ and _Second wind_. The sparring dummy hits back. How often
 * the weapon swings and how hard is its own and its bearer's (WP-2.172): the player's frame says it,
 * a line over the bar fills until the next swing, and another weapon or people (the row _Character_)
 * changes it from the next swing on.
 *
 * The class (WP-2.195, P-066): the panel's row _Class_ has the player one of the classes at a level
 * from 10 to 50. Health and blows follow from class, level and people, as the foes' do.
 *
 * Spells (WP-2.206): the Runemaster and the Spiritmaster take up a staff and have spells on 1 to 3
 * in place of the styles: their base spells, and those of the one line they train (`?line=strikes`,
 * `binding`, `bolts`, or the button after the level), _Quick Cast_ on 4 and _Second wind_ on 5, with mana under the health and
 * the cast under way over the bar. They cast standing still, and a blow may interrupt them.
 *
 * Styles with the swing (WP-2.173, D-1067), a rule on trial beside today's: the panel's row _Styles_
 * or `?styles=swing`. 1 and 2 then hold _Strike_ or _Hamstring cut_ for the next swing, the same
 * again lets it go and the other takes its place; the button shows what is held, the line takes its
 * color, and the hit is one number with the style's part under it.
 *
 * The figure (P-051): Y opens the menu of emotes and rests, Z draws the weapon or puts it away;
 * the panel's rows _Fight_ and _Do_ show what no rule asks for yet (`actions.ts`).
 *
 * The wolves (WP-2.127): the panel's buttons start a pack of 2, 3 or 4 resting at the den north
 * of the ramps (× takes it away); walk within 18 m in its sight and it comes. Tab, a click or a
 * tap and the abilities work on wolves as on dummies; the steeper ramps, the ledges and the pool
 * are refuges. R puts the packs back at the den with the character at the start. The J button
 * starts a pack of three under a jättevarg (WP-2.161), which howls for it and holds back at first.
 *
 * The first foes (WP-2.161, P-054): the panel's row _Foes_ puts a kind's group at its spot of the
 * patch, in place of that kind and of no other: a jättevarg over three vargar at the den, two
 * bärsärkar on the road in the west, an ulvhedin at the birches in the northwest, a galtbärsärk
 * at the mire north of the pool, which charges from up to 23 m off (WP-2.170), a huskarl on
 * the heath by the stairs, which turns into a stag when it is badly hurt (WP-2.171), two draugar in the ruin
 * in the east, a bjära in the field in the southwest; and, after the word _Rövare_, those
 * of each people who rob: two människor at the camp in the north and a troll at its edge, two
 * dvärgar at the quarry in the northeast, two frostalver at the grove in the southeast, five kobolds at
 * the lane in the south; the bärsärkar, the ulvhednar, the galtbärsärkar and the
 * huskarlar have a word and a button a people too. 12 puts the mixed dozen (the dvärgar,
 * frostalver, kobolds, ulvhednar, galtbärsärkar and huskarlar are not in it), × takes all away.
 * _Night_ is the rules' sunset: everybody sees farther, and the draugar leave their ruin. On a
 * phone this row, _Fight_ and _Do_ are folded under their labels. Tab, a click or a tap and the abilities work on them as
 * on wolves; R puts every group back at its home. They are not saved: a load takes them away, and
 * puts the first pack of wolves back at the den, with its jättevarg where it had one.
 *
 * Moving (WP-2.122): the 46° ramp holds and is not climbed, the 55° one slides; the ledges hurt
 * from 6 m; trunks, boulders and dummies stop the character and everyone else; the pool is swum,
 * and left by its beach or, at its rim, with the jump.
 *
 * Saving (WP-2.130, `session.ts`): the panel's _Save_ and _Load_ buttons (and Ctrl S) write and
 * read the attempt's one slot; a save in a fight is refused with the reason where the fight's
 * refusals show; the game saves itself every 60 s of play, at the end of a fight survived and at
 * the fall, which closes the attempt; a load (or the page reopened, which resumes the newest open
 * attempt) puts back the place, heading, health, vigor and the pack at the den, its jättevarg too,
 * and the wolves take no aggro for 60 s. R, Reset and the rise after a fall begin the next attempt.
 * The slot holds the character too: the people, looks and gear it was saved with come back, unless
 * the creator has kept another since; the page never writes its character to what the creator
 * keeps.
 *
 * URL switches: the page opens on the arena (WP-2.224), and `?ground=course` on the obstacle course
 * with its ramps, ledges and pool; `?at=x,y,deg` starts at local (x, y) m from the patch's center facing `deg` degrees
 * from north; `?touch=1` or `?touch=0` shows or hides the touch controls whatever the device;
 * `?shadow=n` sets the shadow map's size; `?seed=n` and `?attempt=n` seed the fight's rolls (1983
 * and 1) and the wolves' decisions; `?wolves=2|3|4` starts a pack at the den, with a `j` after the
 * number (`?wolves=3j`) under a jättevarg;
 * `?foes=barsark.troll,draug:2,rovare:2,rovare.troll,bjara,jattevarg` starts groups of foes at
 * their spots (a number after a colon, a place as `kind@x,y`, a rövare by its people: `dvarg`,
 * `alv`, `vatte:5`, `troll`; a bärsärk, an ulvhedin, a galtbärsärk or a huskarl of a
 * people as `barsark.alv`, `ulvhedin.troll`, `galtbarsark.vatte`, `huskarl.dvarg`, of a drawn
 * one without; `?foes=dozen` for the mixed dozen)
 * and `?night=1` starts after sunset; `?shape=bear`, `?shape=stag` or `?shape=wolf.black` draws the
 * character in a shape (P-056), in a coat after a dot, to look at: it moves and fights as before,
 * so its hits have no shape's mark; `?styles=swing` and `?styles=once` have the slice’s two
 * styles, with the swing or at once, in place of the lines’ (WP-2.197); `?class=tank` and `?level=40` make the player one of
 * that class (`CLASS_IDS`) and level, a Berserker of 30 without them, by its name or its id, and are not saved; `?foelevel=7`
 * has every foe and varg of that level, 30 without it (D-1238); `?friend=warrior,healer`
 * puts up to seven, of these classes, into the player's group (WP-2.220);
 * `?script=` holds the text of the group's script, as the editor's _Link_ copies it (WP-2.221); `?fresh` begins a new attempt instead of resuming
 * the last (so do `?at=`, `?wolves=`, `?foes=`, `?night=` and the wardrobe's `?people=`, `?frame=`,
 * `?weapon=` and `?armor=`, which a resume would undo); `?timescale=k` runs the page's clock at k
 * times real time (0 stops it); `?wolf=blocky` draws the blocky stand-in instead of Quaternius's
 * wolf; `?skin=night` wears that skin of the interface (`vellum`, `night`, `contrast`), and `?ui=interim`
 * has the interim interface in its place, as a touch screen does; `?dev` hands the browser tools a handle (`window.proving`).
 */
import './proving.css';
import { WebGPURenderer } from 'three/webgpu';
import { DEG } from '@nickelm/wanderglobe/core';
import {
  isOnWebGpuBackend,
  probeWebGpu,
  requestRendererDevice,
  showFatalError,
  showWebGpuRequired,
} from '@nickelm/wanderglobe/render';
import type { CharacterController } from '../../game/character/controller';
import { CLASS_IDS } from '../../game/classes';
import type { ClassId } from '../../game/classes';
import { GROUP } from '../../game/group';
import { ARENA_LAYOUT, ProvingGround } from '../../game/proving';
import { ChaseControls } from '../input/chaseControls';
import type { CameraFollow } from '../input/chaseControls';
import { InputManager } from '../input/inputManager';
import { readLayout } from '../input/keyNames';
import { PlayerLight } from '../playerLight';
import { hasTouch } from '../touchControls';
import { PROVING_RIG, ProvingCameras } from './cameras';
import { PLAYER, READY } from './fight';
import type { Trained } from './fight';
import { FightTraces } from './fightTraces';
import { ProvingHero, provingFloor, sharedSurface } from './hero';
import { ProvingPanel } from './panel';
import { ProvingPlayer } from './player';
import { actionRows } from './actions';
import { panelButton, rowLabel } from './rows';
import { ClassStore } from './classStore';
import { classOf, classRow, levelOf, nextLevel } from './classRow';
import { styleRow } from './styleRow';
import { abilityHelpTouch, BARS_HELP, stylesOf, withStyles } from './styleText';
import { peopleById } from '../../game/character/peoples';
import { shapeNamed } from '../../game/character/shapes';
import { foeKind, kindLabel } from '../../game/foes';
import type { StyleMode } from '../../game/combat';
import { heldWeapons, startingChoiceOf } from '../../game/items';
import { ActionMenu } from '../character/actionMenu';
import { loadCharacterAssets } from '../character/assets';
import { sceneSurface } from '../character/material';
import { armedWith, inArmory, nextArms } from './armory';
import { Pursuing } from './pursuing';
import { ProvingScene } from './scene';
import { ScriptPanel } from './scriptPanel';
import { ProvingTouch } from './touch';
import { Bag } from './bag';
import { BlockyWolf } from './blockyWolf';
import type { WolfModel } from './gltfWolf';
import { ProvingFight } from './provingFight';
import { ProvingInterface } from './provingInterface';
import { dozenAsks, foesOf, friendsOf, ProvingFoes, spotOf, startFoes } from './provingFoes';
import type { FoeAsk } from './provingFoes';
import { packOf, ProvingWolves } from './provingWolves';
import { playerOf, recordOf } from '../../game/character/player';
import { fightState, SAVE_RULES } from '../../game/save';
import { SaveStore } from '../saves';
import {
  currentCharacter,
  onCharacterChange,
  recallCharacter,
  setCurrentCharacter,
} from '../character/current';
import { rigFor } from '../character/playerBody';
import type { PlayerBody } from '../character/playerBody';
import { changed, next, wardrobeOf } from '../character/wardrobe';
import { ProvingSaves } from './saves';
import { asksFresh, ProvingSession, STORE_TIMEOUT, withTimeout } from './session';

/** What a class takes in hand unless it is told otherwise (`P-066`). */
const ARMS_OF: Readonly<Record<ClassId, string>> = {
  tank: 'shield',
  lightTank: 'dual',
  mage: 'staff',
  summoner: 'staff',
  priest: 'mace.shield',
  shaman: 'mace.shield',
  archer: 'bow',
  assassin: 'sword.axe',
};
/** The abilities come first: a screen of 720 px shows the line's beginning alone. */
const HELP_KEYS = `${BARS_HELP} · Y emotes, sit · Z draw weapon · T light · W S move · A D sidestep · Q E turn · Space jump, and out of the water at an edge · Shift walk/run · Num Lock or Mouse 4 autorun · left drag orbits · right drag turns · both buttons run · wheel zoom · Backspace camera back · F8 snapback · F9 free camera · Alt P copy place · R reset · Tab target, click select, Esc clear`;
/** The interface lists its keys itself (P-084). */
const HELP_UI = 'F1 the list of keys · R reset · Ctrl S save · F9 free camera';
const HELP_FREE =
  'Free camera: W A S D move · Space X up, down · Q E turn · right drag looks · wheel speed · Shift ×10 · T bring the character · G collision · 1–9 bookmarks, Shift stores · F9 back';
const HELP_TOUCH = (mode: StyleMode, casts: boolean) =>
  `${abilityHelpTouch(mode, casts)} · Stick: up and down move, sideways turns · drag the view to orbit the camera · pinch to zoom · tap a dummy, a varg or a foe to select · Jump leaves the water at an edge`;
/** Where the snapback's choice is kept in the browser (the shell keeps its own). */
const FOLLOW_KEY = 'nornir.proving.cameraFollow';

/** How far the plain figure leans about its feet: back in a slide, forward as it swims (rad). */
function bodyLean(c: CharacterController): number {
  if (c.sliding) return -0.45 * Math.sign(c.velocity.forward || 1);
  if (c.swimming) return 0.5 * Math.min(1, Math.max(0, c.velocity.forward) / 2);
  return 0;
}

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
  // The arena, or with `?ground=course` the obstacle course.
  const course = query.get('ground') === 'course';
  const ground = new ProvingGround(course ? undefined : ARENA_LAYOUT);
  const scene = new ProvingScene(renderer, ground, shadow);
  const player = new ProvingPlayer(ground);
  const storage = () => {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  };
  const cameras = new ProvingCameras(ground, PROVING_RIG, storage);
  const chase = cameras.chase;
  const controls = new ChaseControls();
  try {
    const kept = storage()?.getItem(FOLLOW_KEY);
    if (kept === 'always' || kept === 'moving' || kept === 'never') controls.follow = kept;
  } catch {
    // No storage: the default follow.
  }
  const storeFollow = (f: CameraFollow) => {
    try {
      storage()?.setItem(FOLLOW_KEY, f);
    } catch {
      // Kept for this visit only.
    }
  };

  const at = (query.get('at') ?? '').split(',').map(Number);
  const spawn =
    at.length === 3 && at.every(Number.isFinite)
      ? { x: at[0], y: at[1], heading: at[2] * DEG }
      : ground.layout.spawn;
  const number = (k: string, fallback: number) => {
    const v = Number(query.get(k));
    return query.has(k) && Number.isFinite(v) ? v : fallback;
  };
  const input = new InputManager({ window, element: canvas, document, screen: window.screen });
  // The game's interface (P-084) on a computer; a phone, and `?ui=interim`, keep the interim one.
  const ui =
    touchOn || query.get('ui') === 'interim'
      ? null
      : new ProvingInterface(input, storage, query.get('skin'));
  let fight: ProvingFight | null = null;
  let resetWolves = () => {};
  /** What is in the air is gone after a reset or a load. */
  let clearAir = () => {};
  /** After a teleport the figure starts afresh. */
  let snap = () => {};
  /** Nobody is gone after any more after a reset or a load. */
  let stopGoing = () => {};
  /** The saves (WP-2.130), once the page has opened its attempt. */
  let session: ProvingSession | null = null;
  const reset = () => {
    // A reset, or the rise after a fall, begins the next attempt.
    session?.begin();
    resetWolves();
    clearAir();
    cameras.attach();
    input.rightButtonOnly = false;
    player.place(spawn.x, spawn.y, spawn.heading);
    snap();
    chase.resetView();
    chase.reset();
    fight?.revive();
    stopGoing();
  };
  fight = new ProvingFight(
    ground,
    scene.camera,
    {
      seed: number('seed', 1983),
      attempt: number('attempt', 1),
      touch: touchOn,
      styles: stylesOf(query),
      bars: ui,
    },
    reset,
  );
  player.controller.obstacles = fight.obstacles;
  // The player's character (P-051); the plain figure walks until it is there. `?figure=plain`
  // keeps that one.
  const worn = wardrobeOf(query);
  // A class that is asked for comes with its own arms, unless the address says otherwise.
  /** What the player was last, here or in the world. */
  const classes = new ClassStore(storage);
  const lastClass = classes.read();
  const asked =
    query.get('weapon') ??
    ((query.has('class') || lastClass) && ARMS_OF[classOf(query, lastClass).class]);
  if (asked) worn.weapon = asked;
  const dressed = changed(currentCharacter(), worn);
  if (dressed !== currentCharacter()) setCurrentCharacter(dressed);
  // Its weapon and its people make its swing, whoever changes them: a button, a load, the creator's.
  fight.train(classOf(query, lastClass));
  const ready = READY.find((r) => r === query.get('ready')) ?? 'full';
  fight.ready = ready;
  fight.arm(currentCharacter());
  onCharacterChange((c) => fight!.arm(c));
  // One surface for the page's characters, the hero and the foes: one material, one set of
  // texture arrays (WP-2.161).
  const surface = sharedSurface((assets) => sceneSurface(assets, scene.sun, scene.renderer));
  const look = { shape: shapeNamed(query.get('shape') ?? '') };
  const hero = new ProvingHero(scene, fight.combat, fight.obstacles, PLAYER, look, surface);
  fight.onEvent = (e) => {
    hero.take(e);
    ui?.take(e);
  };
  // The traces of the styles in the air (WP-2.166), told of a blow before the figures strike it.
  const traces = new FightTraces(fight.combat);
  hero.trace = traces.actor(PLAYER);
  const mine = (id: string) => id === PLAYER && hero.player.figure !== null;
  const tallOf = (id: string) => (mine(id) ? hero.player.capsule.height : undefined);
  traces.drawn.push((id) => (mine(id) ? hero.feet : undefined));
  traces.sized.push((id) => (mine(id) ? hero.player.capsule : undefined));
  fight.hud.tallOf = tallOf;
  fight.hunters.push(traces);
  scene.scene.add(traces.traces.group);
  const fitBody = (b: PlayerBody) => {
    player.controller.tuning = b.tuning;
    chase.rig = rigFor(PROVING_RIG, b);
  };
  hero.player.onBody = fitBody;
  fitBody(hero.player.body);
  if (query.get('figure') !== 'plain') hero.player.load();
  player.onLand = (fall) => fight!.land(fall);
  scene.scene.add(fight.view.group);
  scene.extras.push(fight.view);

  // The wolves (WP-2.127): the blocky stand-in until Quaternius's wolf has loaded, or always
  // under `?wolf=blocky`.
  const wolves = new ProvingWolves(
    ground,
    fight.combat,
    { seed: number('seed', 1983), attempt: number('attempt', 1), obstacles: fight.obstacles },
    () => new BlockyWolf(),
  );
  // The other foes (WP-2.161): the characters' figures on the hero's surface, boxes until the
  // files are there, and the bjära's yarn hare.
  const foes = new ProvingFoes(ground, fight.combat, {
    seed: number('seed', 1983),
    attempt: number('attempt', 1),
    obstacles: fight.obstacles,
    floorAt: provingFloor(ground, fight.obstacles),
    assets: () => loadCharacterAssets(),
    surface,
    trace: traces.actor,
  });
  traces.drawn.push(foes.feetOf, wolves.feetOf);
  // The wolves step first, as the tests' arenas step them.
  fight.hunters.push(wolves, foes);
  fight.view.rootOf = (id) => wolves.rootOf(id) ?? foes.rootOf(id);
  fight.hud.moodOf = (id) => foes.moodOf(id);
  scene.scene.add(wolves.group, foes.group);
  const bag = new Bag({ character: currentCharacter, change: setCurrentCharacter });
  if (ui)
    void loadCharacterAssets().then(
      ({ catalog }) => bag.fill(catalog),
      (e: unknown) => console.warn('An empty bag:', e),
    );
  // The panel's row of the class shows what the main window trains.
  let classLine: ReturnType<typeof classRow> | null = null;
  const train = (of: Trained) => {
    fight?.train(of);
    classes.write(of);
    classLine?.show();
  };
  ui?.open(
    fight,
    {
      feetOf: (id) => (mine(id) ? hero.feet : (foes.feetOf(id) ?? wolves.feetOf(id))),
      tallOf,
      hides: (id) => foes.hides(id),
      leads: (id) => wolves.rules.all.some((w) => w.leader && w.id === id),
    },
    course ? 'The Proving Course' : 'The Proving Ground',
    {
      bag,
      train,
      script: () => script.toggle(),
      others: { KeyR: 'reset', 'Ctrl+KeyS': 'save' },
      keyLines: [
        [['actionMenu'], 'Emotes'],
        [['playerLight'], 'Your light'],
        ['R', 'Begin anew'],
        ['Ctrl S', 'Save'],
      ],
    },
  );
  const led = {
    controller: player.controller,
    run: (forward: number) =>
      void Object.assign(player.controller.input, { forward, sidestep: 0, turn: 0, run: true }),
  };
  const pursuing = new Pursuing(fight, led, input, controls, chase, (text) =>
    notice(text, performance.now()),
  );
  fight.onGo = (how, id) => pursuing.go(how, id);
  fight.goes = () => pursuing.now;
  stopGoing = () => pursuing.end();
  // The traces after everybody they are beside.
  scene.extras.push(wolves, foes, traces);
  let wolfModel: WolfModel | null = null;
  let wolfModelError: string | null = null;
  if (query.get('wolf') !== 'blocky') {
    // Its own script, fetched after the page has opened: the loader and the file.
    import('./gltfWolf')
      .then(async ({ GltfWolf, loadWolfModel, WOLF_MODEL_PATH }) => {
        const m = await loadWolfModel(`${import.meta.env.BASE_URL}${WOLF_MODEL_PATH}`);
        wolfModel = m;
        wolves.setFactory(() => new GltfWolf(m), 'gltf');
      })
      .catch((err: unknown) => {
        // The stand-in stays.
        wolfModelError = err instanceof Error ? err.message : String(err);
        console.warn(wolfModelError);
      });
  }
  snap = () => hero.player.snap();
  clearAir = () => traces.clear();
  reset();

  resetWolves = () => {
    wolves.reset();
    foes.reset();
  };

  const touch = new ProvingTouch(canvas);
  touch.visible = touchOn;
  const help = () =>
    touchOn
      ? HELP_TOUCH(
          fight!.combat.styles,
          fight!.combat.get(PLAYER).spec.spells?.some((s) => s.damage) === true,
        )
      : ui
        ? HELP_UI
        : HELP_KEYS;
  const panel = new ProvingPanel(document.body, help(), ground.elevation);
  panel.el.classList.toggle('pg-panel-touch', touchOn);
  // Under the group's window, and only its title until it is asked for.
  if (ui) panel.tuck();
  // A narrow touch screen starts with the readout folded, so the fight's frames have the room.
  if (touchOn && window.innerWidth < 1000) panel.open = false;
  // The wolves' buttons: a pack of 2, 3 or 4 at the den, or none.
  const wolfRow = document.createElement('div');
  wolfRow.className = 'pg-wolves';
  const wolfLabel = document.createElement('span');
  wolfLabel.textContent = 'Vargar';
  wolfRow.appendChild(wolfLabel);
  const wolfButton = (text: string, title: string, act: () => void) =>
    wolfRow.append(panelButton(text, title, act));
  for (const n of [2, 3, 4])
    wolfButton(String(n), `A pack of ${n} at the den`, () => wolves.put(n));
  wolfButton('J', 'A pack of 3 under a jättevarg', () => wolves.put(3, { leader: true }));
  wolfButton('×', 'No vargar', () => wolves.clear());
  panel.addRow(wolfRow);
  // The foes' buttons (WP-2.161): a kind's group at its spot, in place of that kind only.
  const foeRow = document.createElement('div');
  foeRow.className = 'pg-wolves pg-foes';
  const foeButton = (text: string, title: string, act: () => void) =>
    foeRow.appendChild(panelButton(text, title, act));
  foeRow.appendChild(rowLabel(foeRow, 'Foes', 'the foes'));
  const start = (asks: readonly FoeAsk[]) => startFoes(asks, foes, wolves);
  const groupButton = (ask: FoeAsk, text: string, who: (count: number) => string) => {
    // The spot's own number of the kind, at the spot.
    const spot = spotOf(ask.kind, ask.people);
    const count = spot?.pack ?? spot?.count ?? 1;
    const where = spot ? ` at the ${spot.label}` : '';
    foeButton(text, `${who(count)}${where}`, () => start([{ ...ask, count }]));
  };
  for (const kind of [
    'jattevarg',
    'barsark',
    'ulvhedin',
    'galtbarsark',
    'huskarl',
    'draug',
    'bjara',
  ] as const) {
    const { name, mixed } = foeKind(kind);
    if (mixed) {
      // Of a drawn people, as many as is usual for it: another every time.
      const a = kind === 'ulvhedin' ? 'An' : 'A';
      const text = `${a} ${name.singular} of any people, at the ${spotOf(kind)!.label}`;
      foeButton(kindLabel(foeKind(kind)), text, () => start([{ kind }]));
      continue;
    }
    groupButton({ kind }, kindLabel(foeKind(kind)), (n) =>
      kind === 'jattevarg'
        ? `A jättevarg over ${n} vargar`
        : `${n} ${n === 1 ? name.singular : name.plural}`,
    );
  }
  // The place's level, for every kind alike (D-1238): the groups started from now on have it.
  const setFoeLevel = (level: number) => {
    foes.level = wolves.level = level;
  };
  setFoeLevel(levelOf(query.get('foelevel')));
  foeRow.appendChild(
    panelButton(
      `Level ${foes.level}`,
      'The next level for foes and vargar you start from now on',
      (b) => {
        setFoeLevel(nextLevel(foes.level));
        b.textContent = `Level ${foes.level}`;
      },
    ),
  );
  foeButton('12', 'The mixed dozen, each kind at its spot', () => start(dozenAsks()));
  foeButton('×', 'No foes', () => {
    foes.clear();
    // The jättevarg's pack is the wolves': it goes with the foes it was put among, and one that
    // has fallen does not come back with the reset.
    if (wolves.rules.led) wolves.clear();
  });
  const nightButton = foeButton('Night', 'After sunset: foes see farther, the draugar walk', () =>
    setNight(!foes.night),
  );
  const setNight = (on: boolean) => {
    wolves.rules.night = foes.night = scene.night = on;
    nightButton.classList.toggle('active', on);
  };
  // The rövare, the bärsärkar, the ulvhednar, the galtbärsärkar and the huskarlar, a button a
  // people: no people is hostile by birth, and any has members who rob or rage.
  const DOES = {
    rovare: ['robs', 'rob'],
    barsark: ['rages', 'rage'],
    ulvhedin: ['rages as a wolf', 'rage as wolves'],
    galtbarsark: ['charges as a boar', 'charge as boars'],
    huskarl: ['turns into a stag', 'turn into stags'],
  };
  for (const kind of ['rovare', 'barsark', 'ulvhedin', 'galtbarsark', 'huskarl'] as const) {
    const k = foeKind(kind);
    const label = document.createElement('span');
    label.textContent = kindLabel(k);
    foeRow.appendChild(label);
    const does = DOES[kind];
    for (const id of k.peoples!) {
      const p = peopleById(id)!;
      groupButton({ kind, people: id }, p.name, (n) =>
        n === 1
          ? `1 ${p.name.toLowerCase()} that ${does[0]}`
          : `${n} ${p.plural.toLowerCase()} that ${does[1]}`,
      );
    }
  }
  panel.addRow(foeRow);
  // The player's group (WP-2.220): a button a class, and whoever came first makes room.
  const friendRow = document.createElement('div');
  friendRow.className = 'pg-wolves';
  const friendLabel = document.createElement('span');
  friendLabel.textContent = 'Group';
  friendRow.appendChild(friendLabel);
  const befriend = (of: ClassId | null) => foes.befriend(PLAYER, of);
  void readLayout();
  fight.hud.deeds.group = foes.companyOf(PLAYER);
  for (const id of CLASS_IDS)
    friendRow.append(
      panelButton(
        kindLabel(foeKind(id)),
        `Joins your group; at ${GROUP.most} the first one leaves`,
        () => befriend(id),
      ),
    );
  friendRow.append(panelButton('×', 'Nobody in your group', () => befriend(null)));
  const script = new ScriptPanel(foes.companyOf(PLAYER), storage, query.get('script'));
  document.body.append(script.el);
  friendRow.append(
    panelButton('Script', 'What your group does, as rules you may write', () => script.toggle()),
  );
  panel.addRow(friendRow);
  // The character's buttons: the next people, clothes or weapon. The choice is saved with the
  // attempt and not kept for other pages (the creator's character is).
  let arms = asked;
  const complain = (e: unknown) => console.warn('No arms:', e);
  /** Puts these arms into the player's hands, once the parts' catalog is there. */
  const take = (what: string) => {
    arms = what;
    void loadCharacterAssets().then(({ catalog }) => {
      if (arms !== what) return;
      const c = armedWith(currentCharacter(), what, catalog);
      if (c) setCurrentCharacter(c);
    }, complain);
  };
  // `?weapon=` of the armory waits for the parts' catalog.
  if (asked && inArmory(asked))
    void loadCharacterAssets().then(({ catalog }) => {
      // A button or a load since has its own.
      if (arms !== asked) return;
      const c = armedWith(currentCharacter(), asked, catalog);
      if (c) setCurrentCharacter(c);
    }, complain);
  const gearRow = document.createElement('div');
  gearRow.className = 'pg-wolves';
  const gearLabel = document.createElement('span');
  gearLabel.textContent = 'Character';
  gearRow.appendChild(gearLabel);
  for (const what of ['people', 'armor', 'weapon'] as const) {
    const b = panelButton(what[0].toUpperCase() + what.slice(1), `The next ${what}`, () => {
      if (what !== 'weapon') {
        const now = currentCharacter();
        setCurrentCharacter(changed(now, next(now, what)));
      } else
        void loadCharacterAssets().then(({ catalog }) => {
          // It may have changed while the files were on their way.
          const now = currentCharacter();
          const on = nextArms(now, arms ?? startingChoiceOf(now.equipment)?.arms ?? '', catalog);
          arms = on.id;
          setCurrentCharacter(on.character);
        }, complain);
    });
    gearRow.appendChild(b);
  }
  panel.addRow(gearRow);
  const notNow = (text: string) => fight?.refuse(text);
  const menu = new ActionMenu(hero.player, notNow);
  for (const r of actionRows(hero.player, notNow)) panel.addRow(r);
  // When a style strikes (WP-2.173): both rules, until one is settled.
  const trainer = fight;
  classLine = classRow({
    get playerClass() {
      return trainer.playerClass;
    },
    train(of) {
      const other = of.class !== trainer.playerClass.class;
      trainer.train(of);
      classes.write(of);
      if (other) take(ARMS_OF[of.class]);
    },
  });
  panel.addRow(classLine.el);
  panel.addRow(styleRow(fight.combat));
  // The best gear and all that strengthens, the gear, or neither (D-1441), for the whole group.
  foes.ready = ready;
  const readyRow = document.createElement('div');
  readyRow.className = 'pg-wolves';
  const readyLabel = document.createElement('span');
  readyLabel.textContent = 'Ready';
  const READY_WORDS = { full: 'Gear and buffs', gear: 'Gear', none: 'Neither' };
  readyRow.append(
    readyLabel,
    panelButton(READY_WORDS[ready], 'What you and your group have on you', (b) => {
      const how = READY[(READY.indexOf(trainer.ready) + 1) % READY.length];
      trainer.ready = foes.ready = how;
      b.textContent = READY_WORDS[how];
    }),
  );
  panel.addRow(readyRow);
  const groundRow = document.createElement('div');
  groundRow.className = 'pg-wolves';
  const groundLabel = document.createElement('span');
  groundLabel.textContent = 'Ground';
  const other = course ? 'arena' : 'course';
  groundRow.append(
    groundLabel,
    panelButton(course ? 'Course' : 'Arena', `Opens the ${other}`, () => {
      const url = new URL(location.href);
      url.searchParams.set('ground', other);
      location.assign(url);
    }),
  );
  panel.addRow(groundRow);
  fight.onSwap = () => {
    take(heldWeapons(currentCharacter().equipment)[0] === 'bow' ? 'spear' : 'bow');
  };

  // ---- Saving (WP-2.130): the attempt's slot in the saves' store, the autosave and the quiet.
  let store: ProvingSaves | null = null;
  /** The character the creator kept, taken up, and when it was kept (wall s; null for none). */
  let recalled: Promise<number | null> = Promise.resolve(null);
  let keptAt: number | null = null;
  try {
    if (typeof indexedDB !== 'undefined') {
      const kept = new SaveStore(indexedDB);
      store = new ProvingSaves(kept);
      recalled = withTimeout(recallCharacter(kept), STORE_TIMEOUT).catch(() => null);
    }
  } catch (err) {
    // A browser that bars IndexedDB outright (some private windows): the page plays without saves.
    console.warn('No IndexedDB:', err);
  }
  // An address that names a place, a pack or a wardrobe is not undone by a resume.
  const fresh = asksFresh(query);
  const say = (text: string, refusal: boolean) => {
    if (refusal) fight?.refuse(text);
    else notice(text, performance.now());
  };
  const opening = new ProvingSession(
    store,
    {
      layout: ground.layout.name,
      snapshot: () => {
        const c = player.controller;
        const p = ground.local(c.spot);
        const me = fight!.combat.get(PLAYER);
        return {
          x: p.x,
          y: p.y,
          heading: c.heading,
          feet: c.height - ground.elevation,
          health: me.health,
          vigor: me.vigor,
          packs: wolves.rules.packs.map((k) => k.size),
          led: wolves.rules.packs.map((k) => k.leader !== null),
          // What is drawn, made in the creator or not.
          character: recordOf(currentCharacter()),
        };
      },
      fight: () => fightState(fight!.combat, PLAYER, wolves.rules, [foes.rules]),
      characterKeptAt: () => keptAt,
      restore: (save, notes) => {
        // The character first: its body (the capsule, the speeds, the camera's rig) is fitted as
        // it is set, before it is placed. It is not kept for other pages.
        const record = save.game.character;
        if (record) {
          setCurrentCharacter(playerOf(record, notes));
          // The Weapon button's round starts from the loaded gear.
          arms = null;
        }
        const p = save.proving;
        cameras.attach();
        input.rightButtonOnly = false;
        // On what it stood on, a boulder's top too; a save in the air comes down under it.
        if (p.layout === ground.layout.name) player.place(p.x, p.y, p.heading, p.feet + 0.01);
        // Saved on the other ground: it begins where one begins here.
        else player.place(spawn.x, spawn.y, spawn.heading);
        snap();
        chase.resetView();
        chase.reset();
        fight!.revive();
        stopGoing();
        const me = fight!.combat.get(PLAYER);
        const v = save.game.vitals;
        if (v) {
          me.health = Math.max(1, Math.min(me.full, v.health));
          me.vigor = v.vigor;
        }
        // The wolves are not saved (D-712): the pack rests at the den again, quiet a while.
        wolves.clear();
        if (p.packs.length > 0) wolves.put(p.packs[0], { leader: p.led[0] });
        wolves.rules.quiet(SAVE_RULES.quiet);
        // Nor are the other foes: a load takes them away.
        foes.clear();
        clearAir();
      },
      wall: () => Date.now() / 1000,
    },
    say,
  );
  const saveRow = document.createElement('div');
  saveRow.className = 'pg-wolves pg-saves';
  const saveLabel = document.createElement('span');
  saveLabel.textContent = 'Game';
  const saveState = document.createElement('span');
  saveState.className = 'pg-save-state';
  const askSave = () => {
    if (!session) return;
    void session.save().then((r) => say(r.text, !r.ok));
  };
  const askLoad = () => {
    if (!session) return;
    void session.load().then((r) => say(r.text, !r.ok));
  };
  saveRow.append(
    saveLabel,
    panelButton('Save', 'Save this attempt (Ctrl S); refused in a fight', askSave),
    panelButton('Load', 'Back to the last save', askLoad),
    saveState,
  );
  panel.addRow(saveRow);
  window.addEventListener('keydown', (e) => {
    if (!e.defaultPrevented && (e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
      e.preventDefault();
      if (!e.repeat) askSave();
    }
  });
  // The kept character first, so that the resume knows which of the two is newer.
  void recalled
    .then((at) => {
      keptAt = at;
      return opening.open(fresh);
    })
    .then((text) => {
      session = opening;
      notice(text, performance.now());
    });
  // Ctrl W closes the page and no page can keep it from that, and a hand on the second bar's keys is
  // soon there: with Ctrl held, the browser asks first.
  let ctrl = false;
  for (const type of ['keydown', 'keyup'] as const)
    window.addEventListener(type, (e) => (ctrl = e.ctrlKey));
  window.addEventListener('blur', () => (ctrl = false));
  window.addEventListener('beforeunload', (e) => {
    if (ctrl) e.preventDefault();
  });
  const startPack = packOf(query.get('wolves'));
  if (startPack) wolves.put(startPack.n, startPack);
  // After the pack: a jättevarg among the foes takes the den.
  start(foesOf(query.get('foes')));
  const friends = friendsOf(query.get('friend'));
  // Before the first frame: they come to where the player is.
  if (friends.length) fight.stand(player);
  friends.forEach(befriend);
  if (query.has('night')) setNight(query.get('night') !== '0');
  window.addEventListener('keydown', (e) => {
    // A key that a player gave to something does no more than that.
    if (e.defaultPrevented) return;
    if (e.code === 'KeyR' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat) reset();
  });
  /** The free camera's line (speed, place, collision) and the toggles' notices. */
  const line = document.createElement('div');
  line.className = touchOn ? 'pg-line pg-line-touch' : 'pg-line';
  line.hidden = true;
  document.body.appendChild(line);
  let noticeUntil = 0;
  const notice = (text: string, now: number) => {
    if (ui && !cameras.detached) return ui.say(text);
    line.textContent = text;
    line.hidden = false;
    noticeUntil = now + 2000;
  };
  fight.onSay = (text) => notice(text, performance.now());
  /** Copies a link that opens the page with the character at local (x, y), facing `heading`. */
  const copyPlace = (x: number, y: number, heading: number, now: number) => {
    const url = new URL(location.href);
    const deg = (((heading / DEG) % 360) + 360) % 360;
    url.searchParams.set('at', `${x.toFixed(1)},${y.toFixed(1)},${deg.toFixed(0)}`);
    withStyles(url, fight!.combat.styles);
    const text = url.toString();
    try {
      void navigator.clipboard?.writeText(text).catch(() => undefined);
    } catch {
      // No clipboard (an insecure origin): the link shows in the line all the same.
    }
    if (!cameras.detached) notice(`place copied: ${text}`, now);
  };

  // A phone held upright: the vertical field of view widens (to 75° at most) so the view keeps
  // about 55° across, rather than the rig's 50° up and down and a slit across.
  const resize = () => {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    PROVING_RIG.fov = Math.min(
      75 * DEG,
      Math.max(50 * DEG, 2 * Math.atan(Math.tan(27.5 * DEG) / aspect)),
    );
    // The camera copies the rig's field of view only when made: hand it the new one.
    chase.rig.fov = chase.fov = PROVING_RIG.fov;
    scene.resize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', resize);
  resize();

  /** The player's light, on T as in the world. */
  const light = new PlayerLight();
  let last = performance.now();
  let saveShownAt = -Infinity;
  /** The figure's lean in a slide and in the water, eased. */
  let lean = 0;
  /**
   * The page's clock against real time: the browser tools slow it to catch a wind-up (`?dev`), or
   * stop it (`?timescale=0`) to read a loaded game before a frame has moved it on.
   */
  let timeScale = Math.max(0, number('timescale', 1));
  let fps = 60;
  const frame = (now: number) => {
    const real = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    if (real > 0) fps += (1 / real - fps) * Math.min(1, real * 2);
    const c = player.controller;
    const intent = input.sample(
      cameras.detached ? 'freeCamera' : c.swimming ? 'swim' : c.onGround ? 'ground' : 'air',
    );
    const t = touch.take();
    script.update();
    if (t.reset) reset();
    if (t.actions || intent.pressed.has('actionMenu')) menu.toggle();
    if (intent.pressed.has('drawWeapon')) hero.player.toggleWeapon();
    if (intent.pressed.has('playerLight')) light.toggle();
    if (cameras.detached || fight.playerDead) menu.open = false;
    if (intent.pressed.has('freeCamera') && cameras.mode !== 'returning') {
      cameras.toggle();
      // The free camera looks on the right button alone (D-097).
      input.rightButtonOnly = cameras.detached;
    }
    const rpp = chase.fov / Math.max(1, window.innerHeight);
    if (ui) ui.shown = !cameras.detached;
    if (!cameras.detached) ui?.act(intent.pressed);
    // The game waits while the main window is read.
    const reads = ui?.reading === true;
    const dt = reads ? 0 : real * timeScale;
    if (reads) {
      input.halt();
      pursuing.end();
    }
    if (!cameras.detached && !reads) {
      // The character's controls, as the shell's walk; fallen, it lies still until it rises.
      const led = pursuing.now !== null;
      const s = controls.frame(
        intent,
        {
          dt,
          radPerPixel: rpp,
          orbiting: input.orbiting || (led && input.dragging),
          touch: t,
          still: fight.playerDead,
          led,
        },
        c,
        chase,
      );
      pursuing.heed(s, intent.pressed);
      c.input.forward = s.forward;
      c.input.sidestep = s.sidestep;
      c.input.turn = s.turn;
      c.input.run = s.run;
      if (s.jump) c.input.jump = true;
      // The touch stick pushed up or down takes over from autorun, as W and S do.
      if (t.forward !== 0) input.autorun = false;
      if (s.followChanged) {
        storeFollow(s.followChanged);
        notice(
          s.followChanged === 'never'
            ? 'Camera snapback off'
            : 'Camera snapback on: it swings back behind as you move',
          now,
        );
      }
      if (intent.pressed.has('copyView')) {
        const p = ground.local(c.spot);
        copyPlace(p.x, p.y, c.heading, now);
      }
      fight.frame(dt, player, intent.pressed, s.picks);
      pursuing.frame(dt);
    } else {
      // The character stands where the free camera left it, or the main window.
      c.input.forward = c.input.sidestep = c.input.turn = 0;
      c.input.jump = false;
      fight.frame(dt, player, new Set(), []);
    }
    player.advance(dt);
    // The way out of the pool over its rim, told where it is open.
    if (c.swimming && c.atEdge)
      notice(touchOn ? 'Jump: out over the edge' : 'Space: out over the edge', now);
    lean += (bodyLean(c) - lean) * Math.min(1, dt * 8);
    // The autosave, and the saves at a fight survived and at the fall (WP-2.130).
    if (session) void session.frame(dt);
    player.eye = hero.player.eye;
    player.pose(chase.target);
    chase.update(dt);
    if (cameras.detached) {
      // A touch screen's stick and finger fly the free camera too.
      const ob = cameras.observer;
      ob.stick.forward = t.forward;
      if (t.orbitDx || t.orbitDy) ob.drag(t.orbitDx, t.orbitDy, rpp);
      const ev = cameras.frame(intent, rpp, dt);
      if (ev.teleport) {
        player.place(ev.teleport.x, ev.teleport.y, ev.teleport.heading);
        snap();
        chase.resetView();
        chase.reset();
        player.pose(chase.target);
        chase.update(0);
      }
      if (ev.copy) {
        const p = ground.local(ob.spot);
        copyPlace(p.x, p.y, ob.heading, now);
      }
      if (!cameras.detached) {
        ob.stick.forward = 0;
        input.rightButtonOnly = false;
      }
    }
    if (cameras.mode === 'free') {
      line.textContent = cameras.free.status();
      line.hidden = false;
    } else if (now > noticeUntil) line.hidden = true;
    panel.help = cameras.mode === 'free' ? HELP_FREE : help();
    const view = cameras.view;
    // The time the body was stepped through: a longer frame drops the rest.
    const stepped = Math.min(dt, player.steps.dt * player.steps.maxSteps);
    hero.frame(player, view.eye, view.forward, !cameras.detached, stepped);
    light.update(
      dt,
      {
        spot: player.renderSpot,
        height: player.renderHeight,
        heading: player.renderHeading,
        eye: player.eye,
        radius: ground.radius,
        ceiling: Infinity,
      },
      scene.carried,
    );
    scene.draw(view.eye, view.forward, view.up, view.fov, {
      spot: player.renderSpot,
      height: player.renderHeight,
      heading: player.renderHeading,
      walked: c.walked,
      speed: c.speed,
      lean: fight.view.playerPose + lean,
    });
    fight.drawHud(view.eye);
    ui?.draw(view.forward, now);
    const pack = wolves.rules.all.filter((w) => !w.removed);
    const quiet = wolves.rules.quietLeft;
    const saveText = session
      ? `${session.status()}${quiet > 0 ? ` · quiet ${Math.ceil(quiet)} s` : ''}`
      : 'opening…';
    if (now - saveShownAt > 250) {
      saveShownAt = now;
      if (saveState.textContent !== saveText) saveState.textContent = saveText;
    }
    panel.update(now, c, {
      fps,
      swing: fight.combat.explain(PLAYER),
      triangles: renderer.info.render.triangles,
      pixelRatio: renderer.getPixelRatio(),
      wolves: pack.length
        ? `${pack.length}: ${pack.map((w) => w.state).join(' ')} · ${wolves.ms.toFixed(2)} ms`
        : undefined,
      foes: foes.summary
        ? {
            doing: foes.summary,
            time: `rules ${foes.ms.toFixed(2)} ms, figures ${foes.viewMs.toFixed(2)} ms`,
          }
        : undefined,
    });
  };
  // `?dev`: a handle for the browser tools, which read the character's state through it.
  if (query.has('dev'))
    (window as unknown as Record<string, unknown>).proving = {
      ground,
      scene,
      player,
      chase,
      cameras,
      controls,
      touch,
      input,
      ui,
      hero,
      fight,
      combat: fight.combat,
      wolves,
      foes,
      traces: traces.traces,
      setNight,
      get session() {
        return session;
      },
      get wolfModel() {
        return wolfModel
          ? {
              bytes: wolfModel.bytes,
              loadMs: wolfModel.loadMs,
              scale: wolfModel.scale,
              triangles: wolfModel.triangles,
            }
          : wolfModelError;
      },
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
