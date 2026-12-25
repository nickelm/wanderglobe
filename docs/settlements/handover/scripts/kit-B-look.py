"""look.py ids out.png [--lod n] [--wall] [--yaws 0,-35] [--h 640] [--bare] [--el .1]: each part from the front and at 3/4, before a wall."""
import argparse, math, os, sys
import run
from kit import lib, parts, export
from kit.scene import Scene, figure, matrix, place
from kit.sheet import posed
from PIL import Image
ap=argparse.ArgumentParser(); ap.add_argument("ids"); ap.add_argument("out"); ap.add_argument("--lod",default="0")
ap.add_argument("--yaws",default="0,-38"); ap.add_argument("--px",type=int,default=620); ap.add_argument("--wall",default="")
ap.add_argument("--samples",type=int,default=14); ap.add_argument("--flat",action="store_true"); ap.add_argument("--pitch",type=float,default=8)
ap.add_argument("--wy",type=float,default=0.0); ap.add_argument("--y",type=float,default=None); ap.add_argument("--zoom",type=float,default=1.0); ap.add_argument("--cols",type=int,default=2)
a=ap.parse_args(); parts.load(strict=False)
T="/tmp/claude-0/s/277912194949/scratchpad/kit/tones"
import numpy as np
tiles=[]
for pid in a.ids.split(","):
    p=lib.PARTS[pid]; ms=export.build_part(pid)
    print(pid,[len(m["slot"]) for m in ms],p.budget); [print("   !",n) for n in export.check(p,ms)]
    for lod in map(int,a.lod.split(",")):
        m=ms[lod]; q=m["pos"].reshape(-1,3); lo,hi=q.min(0),q.max(0); c=(lo+hi)/2
        if lod==0: print("   bounds",lo.round(3),hi.round(3))
        for yaw in map(float,a.yaws.split(",")):
            r=matrix(ry=math.radians(yaw)); s=Scene(a.px,a.px,a.samples,T,a.flat)
            y0 = a.y if a.y is not None else (0.0+a.wy if lo[1]>-0.3 else None)
            items=[place(m,r)]
            if a.wall:
                w=export.build_part(a.wall)[0]
                n=max(1,math.ceil((hi[0]-lo[0]+0.6)/2.4)); up=max(1,math.ceil((hi[1]+.1)/2.5)) if hi[1]>2.6 or a.wy<-1.5 else 1
                for i in range(n):
                    for j in range(up): items.append(place(w,r@matrix(((i-(n-1)/2)*2.4,j*2.5+a.wy,0))))
            for it in items: s.add(it)
            fx=lo[0]-0.5 if yaw==0 else hi[0]+0.45
            if y0 is not None:
                if hi[1]-lo[1]>1.2 or a.y is not None: s.add(place(figure(),r@matrix((fx,y0,hi[2]*0.7+0.2))),"figure")
                s.ground(y0)
            s.light(elevation=28,azimuth=-35,back=(0.2,0.21,0.21) if not a.flat else (.75,.8,.85))
            d=np.linalg.norm(hi-lo); size=max(hi[1]-lo[1],hi[0]-lo[0],(hi[2]-lo[2])*.9)*1.18+0.25; size=size/a.zoom
            cc=(r@np.array([*c,1]))[:3]; pt=math.radians(a.pitch)
            s.camera((cc[0],cc[1]+40*math.sin(pt),cc[2]+40*math.cos(pt)),tuple(cc),ortho=size)
            f=f"/tmp/claude-0/s/277912194949/scratchpad/kit/B/.t{len(tiles)}.png"; s.render(f); tiles.append(Image.open(f).convert("RGB")); os.remove(f)
cols=a.cols*1 if a.cols else 2; rows=math.ceil(len(tiles)/cols); im=Image.new("RGB",(cols*a.px,rows*a.px))
for i,t in enumerate(tiles): im.paste(t,(i%cols*a.px,i//cols*a.px))
im.save(a.out); print(a.out,im.size)
