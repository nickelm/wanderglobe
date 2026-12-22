/**
 * Contact sheets of clips (P-051): the library's mannequin in chosen frames, seen from the front
 * and the side, with plain sticks for what it holds. Drawn in headless Chromium.
 */
import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { libraryFile } from './rig';
import { Body } from './clipsLib';
import type { DenseClip } from './clipsLib';
import type { SocketFrame } from '../../src/game/character/manifest';

export interface SheetProp {
  kind: 'sword' | 'greatsword' | 'staff' | 'bow' | 'arrow' | 'shield';
  socket: SocketFrame;
}

export interface SheetCell {
  clip: DenseClip;
  frame: number;
  /** Turned by this much from facing the viewer (rad). */
  yaw?: number;
  props?: readonly SheetProp[];
  label?: string;
  /** The middle and the height of what is seen (m). */
  center?: readonly [number, number, number];
  size?: number;
}

const PAGE = `<script type="importmap">{"imports":{"three":"/nm/three/build/three.module.js","three/addons/":"/nm/three/examples/jsm/"}}</script>
<body style="margin:0"><script type="module">
import * as T from 'three'; import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
const r=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true}); document.body.append(r.domElement);
const bar=(w,h,d,y,c)=>{const m=new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshLambertMaterial({color:c})); m.position.y=y; return m};
const PROPS={
 sword:()=>{const g=new T.Group(); g.add(bar(.03,.18,.03,-.02,0x5a3a20),bar(.03,.03,.2,.08,0xc9a53a),bar(.01,.75,.05,.46,0xe8eef5)); return g},
 greatsword:()=>{const g=new T.Group(); g.add(bar(.035,.4,.035,-.1,0x5a3a20),bar(.03,.04,.28,.12,0xc9a53a),bar(.012,1.05,.07,.66,0xe8eef5)); return g},
 staff:()=>{const g=new T.Group(); g.add(bar(.035,1.7,.035,.1,0x7a5530),bar(.1,.1,.1,.98,0x4aa3ff)); return g},
 bow:()=>{const g=new T.Group(); const c=new T.CatmullRomCurve3([[0,-.7,-.18],[0,-.45,-.03],[0,0,.02],[0,.45,-.03],[0,.7,-.18]].map(p=>new T.Vector3(...p)));
  g.add(new T.Mesh(new T.TubeGeometry(c,30,.015,6),new T.MeshLambertMaterial({color:0x7a5530}))); return g},
 arrow:()=>{const g=new T.Group(); g.add(bar(.012,.75,.012,.375,0xe0c060)); return g},
 shield:()=>{const g=new T.Group(); const m=new T.Mesh(new T.CylinderGeometry(.3,.3,.03,24),new T.MeshLambertMaterial({color:0x8a6a3a})); m.rotation.x=Math.PI/2; m.position.z=.04; g.add(m); return g}};
const file=await new GLTFLoader().loadAsync('/library.glb');
window.draw=({w,h,cols,cells,names})=>{ r.setSize(w,h); r.setScissorTest(true); const rows=Math.ceil(cells.length/cols),cw=w/cols,ch=h/rows;
 const s=new T.Scene(); s.background=new T.Color(0x8a94a0); s.add(new T.HemisphereLight(0xffffff,0x776655,2.2)); const d=new T.DirectionalLight(0xffffff,2.4); d.position.set(1,2,3); s.add(d);
 const g=file.scene; g.traverse(o=>{o.frustumCulled=false}); const by={}; g.traverse(o=>{by[o.name]=o}); const hold=new T.Group(); hold.add(g); s.add(hold);
 const grid=new T.GridHelper(4,16,0x445566,0x6b7683); hold.add(grid);
 cells.forEach((c,i)=>{ names.forEach((n,b)=>{by[n].quaternion.fromArray(c.r,b*4)}); by.root.position.fromArray(c.root); by.pelvis.position.fromArray(c.pelvis);
  const made=c.props.map(p=>{const o=PROPS[p.kind](); o.position.fromArray(p.socket.position); o.quaternion.fromArray(p.socket.rotation); by[p.socket.bone].add(o); return o});
  hold.rotation.y=c.yaw; const S=c.size,C=c.center,a=cw/ch,k=new T.OrthographicCamera(-S*a/2,S*a/2,S/2,-S/2,.01,20); k.position.set(C[0],C[1]+.6,C[2]+5); k.lookAt(...C);
  r.setViewport((i%cols)*cw,h-ch*(1+Math.floor(i/cols)),cw,ch); r.setScissor((i%cols)*cw,h-ch*(1+Math.floor(i/cols)),cw,ch); r.render(s,k); made.forEach(o=>o.removeFromParent());
  const l=document.createElement('div'); l.textContent=c.label; l.style.cssText='position:absolute;font:12px sans-serif;color:#fff;left:'+((i%cols)*cw+4)+'px;top:'+(Math.floor(i/cols)*ch+3)+'px'; document.body.append(l); }); };
window.ready=1</script>`;

const MIME: Record<string, string> = { js: 'text/javascript', html: 'text/html' };

/** Draws the cells to a PNG, `cols` in a row. */
export async function renderSheet(
  packsDir: string,
  body: Body,
  cells: readonly SheetCell[],
  out: string,
  { cols = 8, cell = [220, 300] as readonly [number, number] } = {},
): Promise<void> {
  const need = createRequire(import.meta.url);

  const { chromium } = need('playwright');
  const three = dirname(dirname(need.resolve('three')));
  const glb = libraryFile(packsDir);
  const server = createServer((q, a) => {
    const url = decodeURIComponent(q.url!.split('?')[0]);
    const send = (type: string, data: string | Buffer) => {
      a.writeHead(200, { 'content-type': type });
      a.end(data);
    };
    try {
      if (url === '/') send(MIME.html, PAGE);
      else if (url === '/library.glb') send('model/gltf-binary', readFileSync(glb));
      else if (url.startsWith('/nm/three/') && !url.includes('..'))
        send(MIME.js, readFileSync(join(three, url.slice(10))));
      else throw new Error(url);
    } catch {
      a.writeHead(404);
      a.end();
    }
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as { port: number };

  const browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  try {
    const page = await browser.newPage();
    page.on('pageerror', (e: unknown) => console.log(String(e)));
    const w = cols * cell[0];
    const h = Math.ceil(cells.length / cols) * cell[1];
    await page.setViewportSize({ width: w, height: h });
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.waitForFunction('window.ready');
    const data = cells.map((c) => {
      const n = body.rig.count * 4;
      return {
        r: Array.from(c.clip.r.subarray(c.frame * n, c.frame * n + n)),
        root: Array.from(c.clip.root.subarray(c.frame * 3, c.frame * 3 + 3)),
        pelvis: Array.from(c.clip.pelvis.subarray(c.frame * 3, c.frame * 3 + 3)),
        yaw: c.yaw ?? 0.5,
        props: c.props ?? [],
        label: c.label ?? `${c.clip.name} ${c.frame}`,
        center: c.center ?? [0, 0.95, 0],
        size: c.size ?? 2.2,
      };
    });
    await page.evaluate(
      `draw(${JSON.stringify({ w, h, cols, cells: data, names: body.rig.names })})`,
    );
    mkdirSync(dirname(out), { recursive: true });
    await page.screenshot({ path: out });
  } finally {
    await browser.close();
    server.close();
  }
}

/** `count` frames spread over a clip, each from the front and, with `side`, from the side. */
export function spread(
  clip: DenseClip,
  count: number,
  props: readonly SheetProp[] = [],
  yaws: readonly number[] = [0.5],
): SheetCell[] {
  return yaws.flatMap((yaw) =>
    Array.from({ length: count }, (_, i) => {
      const frame = Math.round((i * (clip.frames - 1)) / Math.max(1, count - 1));
      return { clip, frame, yaw, props };
    }),
  );
}
