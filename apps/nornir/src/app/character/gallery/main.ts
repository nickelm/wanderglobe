/**
 * The character gallery's page (`gallery.html`, P-051): Nornir's characters on uneven ground,
 * going through every clip, every change of state, every weapon class and every outfit, the five
 * peoples side by side. Everything on show is read from the manifest, the role table, the state
 * machine and the item types.
 *
 * Drag turns the camera, the wheel or two fingers bring it nearer, a double click puts it back.
 * Space stops the time, `.` goes a sixtieth of a second on, Home starts again, the left and right
 * arrows change the view.
 *
 * URL switches (`address.ts`): `?view=clip:Walk_Loop` (or `role:`, `state:`, `change:sit>sitUp`,
 * `fight:bow`, `armor:medium.2`, `item:cloak`, `people:troll`); `?people=dvarg,troll`,
 * `?frame=masculine|feminine|both|mixed`, `?build=-1,0,1`, `?outfit=`, `?weapon=`, `?drawn=1`,
 * `?ground=stairs`; `?shape=bear`, `bear.black` or `none,bear` for a shape along the row (`shapes.ts`); `?t=1.5` and `?pause` for a moment, the same at every visit; `?speed=`,
 * `?level=0|1|2`, `?bones`, `?sockets`, `?cam=yaw,pitch,zoom`, `?cycle`. `?bench=31` measures a
 * crowd (`crowd.ts`), with `?seconds=`, `?shadows=0` and `?cull=0`. `?dev` hands the browser
 * tools a handle (`window.gallery`).
 */
import './gallery.css';
import { showFatalError, showWebGpuRequired } from '@nickelm/wanderglobe/render';
import { everyClip, loadCharacterAssets } from '../assets';
import type { CharacterAssets } from '../assets';
import type { AnimClip } from '../../../game/animation';
import { castRow, peopleOf, PLAIN, shapesOf } from './cast';
import type { CastWish } from './cast';
import { readAddress, writeAddress } from './address';
import type { GalleryAddress } from './address';
import { BenchPanel } from './benchPanel';
import { CrowdBench } from './crowd';
import type { BenchReport } from './crowd';
import { GalleryPanel } from './panel';
import { composeSheet, doing, LEAST, shotCount, takeShots } from './reel';
import type { SheetRow } from './reel';
import { assetsWith, GalleryStage, STEP } from './stage';
import { viewGroups, viewOf } from './views';
import type { Shelf, View, ViewGroup } from './views';

const query = new URLSearchParams(location.search);

/** The tools' handle on the page (`window.gallery` with `?dev`). */
interface Handle {
  error: string | null;
  groups: { id: string; title: string; views: { id: string; pictures: number }[] }[];
  /** What the clip table lacks. */
  report: Record<string, { missing: string[]; unknown: string[]; borrowed: string[] }>;
  adapter: string;
  sheet(
    heading: string,
    views: string[],
    o: { w: number; h: number; columns: number; query?: string },
  ): Promise<{ data: string; problems: string[]; width: number; height: number }>;
  bench: BenchReport | null;
  state(): unknown;
}

class Gallery {
  private address: GalleryAddress = readAddress(location.search);
  private readonly shelf: Shelf;
  readonly groups: ViewGroup[];
  private readonly order: string[];
  private readonly panel: GalleryPanel;
  private readonly say = document.createElement('div');
  private readonly names: HTMLElement[] = [];
  private readonly clipped = new Map<string, CharacterAssets>();
  private view: View | null = null;
  private showing = 0;
  private ready = false;
  private last = 0;
  private running = 0;
  private linking = 0;
  private spoken = '';
  private bench: { run: CrowdBench; panel: BenchPanel } | null = null;
  lastBench: BenchReport | null = null;

  constructor(
    private readonly stage: GalleryStage,
    private readonly assets: CharacterAssets,
    private readonly canvas: HTMLCanvasElement,
  ) {
    const { masculine, feminine } = assets.frames;
    // They came in any order.
    const { clips, peopleClips } = assets.manifest;
    const sorted = (library: readonly AnimClip[], records: readonly { name: string }[] = clips) =>
      records.flatMap((r) => library.find((c) => c.name === r.name) ?? []);
    this.shelf = {
      own: Object.entries(masculine.own).map(([people, set]) => ({
        people,
        set,
        clips: sorted(masculine.library, peopleClips[people].clips),
      })),
      clips: { masculine: sorted(masculine.library), feminine: sorted(feminine.library) },
      sets: { masculine: masculine.clips, feminine: feminine.clips },
    };
    this.groups = viewGroups(this.shelf);
    this.order = this.groups.flatMap((g) => g.views);
    this.panel = new GalleryPanel(this.groups, (id) => viewOf(id, this.shelf)?.title ?? id, {
      set: (c) => this.set(c),
      next: (by) => this.next(by),
      step: () => this.step(),
      again: () => this.set({ t: 0 }),
      copy: () => this.copy(),
      bench: () => this.set({ bench: 31 }),
    });
    this.say.className = 'cg-say';
    document.body.append(this.panel.element, this.say);
    this.listen();
    const size = () => stage.resize(canvas.clientWidth, canvas.clientHeight);
    new ResizeObserver(size).observe(canvas);
    size();
    // Beside the panel on a wide screen, over it on a narrow one.
    const { element } = this.panel;
    const cover = () => {
      const { offsetWidth: w, offsetHeight: h, offsetLeft: x } = element;
      const along = w > 0.9 * canvas.clientWidth;
      stage.cover(along ? 0 : h > 200 ? w + x : 0, along ? h : 0);
    };
    new ResizeObserver(cover).observe(element);
  }

  open(): void {
    // The page by itself goes through everything; one that was sent to a view stays there.
    if (!this.address.view) Object.assign(this.address, { view: this.order[0], cycle: true });
    this.set({});
    this.running = requestAnimationFrame(this.frame);
  }

  // ---- What is on show

  /** Takes a change of the address and shows it. */
  private set(change: Partial<GalleryAddress>): void {
    const { address, stage } = this;
    const looks = ['pause', 'speed', 'level', 'bones', 'sockets', 'cam', 'cycle'];
    const only =
      Object.keys(change).length > 0 && Object.keys(change).every((k) => looks.includes(k));
    Object.assign(address, change);
    stage.level = address.level;
    stage.bones = address.bones;
    stage.sockets = address.sockets;
    if (!only || !change.cam) {
      const [yaw, pitch, zoom] = address.cam;
      Object.assign(stage.orbit, { yaw, pitch, zoom });
    }
    if (address.bench > 0) return void this.measure();
    this.panel.show(address);
    this.link();
    if (only && this.ready) {
      if (address.pause) stage.step(0);
      return;
    }
    void this.show().catch((e: unknown) => this.fail(e));
  }

  /** Writes the address a moment later: Safari takes a hundred in ten seconds, a wheel gives more. */
  private link(): void {
    clearTimeout(this.linking);
    this.linking = window.setTimeout(() => this.write(), 200);
  }

  private write(): void {
    clearTimeout(this.linking);
    const kept = ['dev', 'seconds', 'shadows', 'cull', 'surface'].filter((k) => query.has(k));
    const own = writeAddress(this.address);
    const rest = kept.map((k) => (query.get(k) ? `${k}=${query.get(k)}` : k));
    history.replaceState(null, '', `?${[own, ...rest].filter(Boolean).join('&')}`);
  }

  private wish(view: View, a: GalleryAddress): CastWish {
    const own = view.cast;
    return {
      people: a.people ? peopleOf(a.people) : (own.people ?? peopleOf(null)),
      frame: a.frame ?? own.frame ?? 'mixed',
      builds: a.builds ?? own.builds ?? [0],
      outfit: a.outfit ?? own.outfit ?? PLAIN,
      weapon: a.weapon ?? own.weapon ?? 'none',
      drawn: a.drawn ?? own.drawn ?? false,
      // A weapon of the address's own is held as it comes.
      ...(own.offHand && !a.weapon ? { offHand: own.offHand } : {}),
    };
  }

  /** Stands a view's people on the stage, at the address's time. */
  private async stand(view: View, a: GalleryAddress): Promise<void> {
    await this.stage.show(this.assets, {
      members: castRow(this.wish(view, a), this.assets),
      program: (m) => view.program(m.appearance.body.frame),
      shapes: shapesOf(a.shape),
      ground: a.ground,
      moves: view.moves,
      assetsFor: (raw) => this.withClip(raw),
    });
    this.stage.seek(a.t);
  }

  private withClip(raw: string): CharacterAssets {
    const made = this.clipped.get(raw) ?? assetsWith(this.assets, raw);
    this.clipped.set(raw, made);
    return made;
  }

  private async show(): Promise<void> {
    const mine = ++this.showing;
    const { address } = this;
    const view = viewOf(address.view, this.shelf);
    if (!view) {
      this.speak(`There is no view "${address.view}".`, '');
      return;
    }
    this.view = view;
    address.view = view.id;
    this.panel.show(address);
    this.ready = false;
    await this.stand(view, address);
    if (mine !== this.showing) return;
    this.last = 0;
    this.ready = true;
    for (const n of this.names) n.remove();
    this.names.length = 0;
    for (const s of this.stage.people) {
      const n = document.createElement('div');
      n.className = 'cg-name';
      n.textContent = s.member.label;
      document.body.append(n);
      this.names.push(n);
    }
  }

  private next(by: 1 | -1): void {
    const { order, address } = this;
    const i = Math.max(0, order.indexOf(address.view));
    this.set({ view: order[(i + by + order.length) % order.length], t: 0 });
  }

  private step(): void {
    if (!this.address.pause) this.set({ pause: true });
    if (this.ready) this.stage.step(STEP);
    this.address.t = this.stage.time;
    this.link();
  }

  private async copy(): Promise<boolean> {
    this.address.t = this.stage.time;
    this.address.pause = true;
    this.panel.show(this.address);
    this.write();
    try {
      await navigator.clipboard.writeText(location.href);
      return true;
    } catch {
      return false;
    }
  }

  // ---- Frames

  private readonly frame = (now: number): void => {
    this.running = requestAnimationFrame(this.frame);
    const { stage, address } = this;
    if (!this.ready) return;
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0;
    this.last = now;
    if (!address.pause) stage.step(dt * address.speed);
    stage.draw();
    this.tell();
    if (address.cycle && !address.pause && stage.time > 2.5 && stage.people[0]?.player.rounds > 0)
      this.next(1);
  };

  /** What the first of the row is at, and everyone's name at their feet. */
  private tell(): void {
    const { stage, view } = this;
    const first = stage.people[0];
    if (!first || !view) return;
    const { state } = first.figure.animator;
    const what = doing(state);
    this.speak(view.title, `${view.note} · ${what} · ${stage.time.toFixed(2)} s`);
    const { clientWidth: w, clientHeight: h } = this.canvas;
    stage.places(w, h).forEach((p, i) => {
      const n = this.names[i];
      if (n) n.style.transform = `translate(${p.x}px, ${p.bottom + 6}px) translateX(-50%)`;
    });
  }

  private speak(title: string, rest: string): void {
    const text = `${title}\n${rest}`;
    if (text === this.spoken) return;
    this.spoken = text;
    const b = document.createElement('b');
    b.textContent = title;
    this.say.replaceChildren(b, rest ? ` ${rest.replace(/^ · /, '')}` : '');
  }

  private fail(e: unknown): void {
    console.error(e);
    this.speak('That did not work.', e instanceof Error ? e.message : String(e));
  }

  // ---- The crowd

  private measure(): void {
    if (this.bench) return;
    const { address, stage } = this;
    cancelAnimationFrame(this.running);
    this.showing++;
    this.ready = false;
    this.link();
    for (const n of this.names) n.remove();
    this.names.length = 0;
    this.say.hidden = true;
    this.panel.element.style.display = 'none';
    const over = () => {
      run.stop = true;
      panel.element.remove();
      this.bench = null;
    };
    const panel = new BenchPanel(address.bench, {
      again: () => {
        over();
        // After the run that was stopped has let go of its people.
        void done.then(() => this.measure());
      },
      leave: () => {
        over();
        void done.then(() => {
          address.bench = 0;
          this.say.hidden = false;
          this.panel.element.style.display = '';
          this.open();
        });
      },
    });
    const seconds = Number(query.get('seconds'));
    const run = new CrowdBench(stage, this.assets, {
      figures: address.bench,
      seconds: seconds > 0 ? seconds : 20,
      shadows: query.get('shadows') !== '0',
      cull: query.get('cull') !== '0',
      level: address.level,
    });
    this.bench = { run, panel };
    this.lastBench = null;
    document.body.append(panel.element);
    run.onProgress = (words, share) => panel.progress(words, share);
    const done = run
      .run()
      .then((r) => {
        if (!r) return;
        this.lastBench = r;
        panel.show(r);
      })
      .catch((e: unknown) => {
        console.error(e);
        panel.fail(e instanceof Error ? e.message : String(e));
      });
  }

  // ---- The hands

  private listen(): void {
    const { canvas, stage } = this;
    const held = new Map<number, { x: number; y: number }>();
    let apart = 0;
    const zoom = (k: number) =>
      void (stage.orbit.zoom = Math.min(2.5, Math.max(0.12, stage.orbit.zoom * k)));
    const settled = () => {
      const { yaw, pitch, zoom: z } = stage.orbit;
      this.set({ cam: [yaw, pitch, z] });
    };
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      held.set(e.pointerId, { x: e.clientX, y: e.clientY });
      apart = 0;
    });
    canvas.addEventListener('pointermove', (e) => {
      const p = held.get(e.pointerId);
      if (!p) return;
      const [dx, dy] = [e.clientX - p.x, e.clientY - p.y];
      p.x = e.clientX;
      p.y = e.clientY;
      if (held.size === 1) {
        stage.orbit.yaw = (stage.orbit.yaw + dx * 0.4) % 360;
        stage.orbit.pitch = Math.min(80, Math.max(-14, stage.orbit.pitch + dy * 0.3));
      } else if (held.size === 2) {
        const [a, b] = [...held.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (apart > 0 && d > 0) zoom(apart / d);
        apart = d;
      }
      if (this.address.pause && this.ready) stage.step(0);
    });
    const up = (e: PointerEvent) => {
      if (held.delete(e.pointerId) && held.size === 0) settled();
      apart = 0;
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        zoom(Math.exp(Math.sign(e.deltaY) * Math.min(0.2, Math.abs(e.deltaY) * 0.002)));
        settled();
      },
      { passive: false },
    );
    canvas.addEventListener('dblclick', () => {
      Object.assign(stage.orbit, { yaw: 0, pitch: 0, zoom: 1 });
      settled();
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('keydown', (e) => {
      if (this.bench || e.target instanceof HTMLSelectElement || e.ctrlKey || e.metaKey) return;
      if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement))
        this.set({ pause: !this.address.pause });
      else if (e.key === '.') this.step();
      else if (e.key === 'Home') this.set({ t: 0 });
      else if (e.key === 'ArrowLeft') this.next(-1);
      else if (e.key === 'ArrowRight') this.next(1);
      else return;
      e.preventDefault();
    });
  }

  // ---- The tools

  handle(adapter: string): Handle {
    const { shelf } = this;
    const report: Handle['report'] = {};
    for (const [f, set] of Object.entries(shelf.sets)) {
      const { missing, unknown, fallenBack } = set.report;
      report[f] = {
        missing: [...missing],
        unknown: unknown.map((u) => (typeof u === 'string' ? u : JSON.stringify(u))),
        borrowed: fallenBack.map((b) => `${b.role} from ${b.to}`),
      };
    }
    return {
      error: null,
      adapter,
      report,
      bench: null,
      groups: this.groups.map((g) => ({
        id: g.id,
        title: g.title,
        views: g.views.map((id) => ({
          id,
          pictures: shotCount(viewOf(id, shelf)!.program('masculine')),
        })),
      })),
      sheet: async (heading, views, o) => {
        // The page's own frames would only be in the way.
        cancelAnimationFrame(this.running);
        this.ready = false;
        const problems: string[] = [];
        const rows: SheetRow[] = [];
        for (const id of views) {
          const view = viewOf(id, shelf);
          if (!view) {
            problems.push(`${id}: there is no such view`);
            continue;
          }
          await this.stand(view, readAddress(`?${o.query ?? ''}`));
          const shots = await takeShots(this.stage, o.w, o.h);
          const want = shotCount(this.stage.people[0].player.program);
          if (shots.length < want) problems.push(`${id}: ${shots.length} of ${want} pictures`);
          for (const s of shots)
            if (s.least < LEAST)
              problems.push(`${id}, "${s.caption}": ${s.who} fills ${(s.least * 100).toFixed(1)}%`);
          rows.push({ title: `${view.title}   ${view.id}`, note: view.note, shots });
        }
        const canvas = composeSheet(heading, rows, o);
        const { width, height } = canvas;
        return { data: canvas.toDataURL('image/webp', 0.86), problems, width, height };
      },
      state: () => ({
        address: this.address,
        time: this.stage.time,
        frames: this.stage.frames,
        ready: this.ready,
        people: this.stage.people.map((s) => ({
          ...s.figure.stats,
          label: s.member.label,
          base: s.figure.animator.state.base,
          action: s.figure.animator.state.action,
        })),
      }),
    };
  }
}

async function start(): Promise<void> {
  const canvas = document.createElement('canvas');
  canvas.className = 'cg-view';
  document.body.append(canvas);
  const words = document.createElement('div');
  words.className = 'cg-say';
  words.textContent = 'Loading the characters';
  document.body.append(words);
  let stage: GalleryStage;
  try {
    stage = await GalleryStage.create(canvas);
  } catch (e) {
    showWebGpuRequired(e instanceof Error ? e.message : String(e));
    return;
  }
  const assets = await loadCharacterAssets();
  // Its lists and its views are made from all of them; meshes and textures come with who is shown.
  await everyClip(assets);
  words.remove();
  const gallery = new Gallery(stage, assets, canvas);
  if (query.has('dev')) {
    const { info } = stage.adapter;
    const handle = gallery.handle([info.vendor, info.architecture, info.description].join(' '));
    Object.defineProperty(handle, 'bench', { get: () => gallery.lastBench });
    (window as { gallery?: Handle }).gallery = handle;
    // The tools ask for what they want.
    if (query.get('dev') === 'still') return;
  }
  gallery.open();
}

start().catch((e: unknown) => {
  console.error(e);
  showFatalError(e instanceof Error ? e.message : String(e));
});
