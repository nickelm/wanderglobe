"""view.py out.png id[,id] [px] [tones01] : each part as LOD0 front, LOD0 back, LOD1, LOD2; back faces glow red."""
import sys,os,math
sys.path.insert(0,os.path.dirname(__file__))
import run
import numpy as np
from kit import lib,export,parts,scene
from kit.scene import Scene,figure,matrix,place
from PIL import Image,ImageDraw
out,ids=sys.argv[1],sys.argv[2].split(",")
width=int(sys.argv[3]) if len(sys.argv)>3 else 1500
mode=sys.argv[4] if len(sys.argv)>4 else "all"
parts.load(strict=False)
orig=Scene.material
def material(self,slot):
    new=slot not in self.mats
    m=orig(self,slot)
    if new and not self.flat:
        t=m.node_tree; o=[n for n in t.nodes if n.type=="OUTPUT_MATERIAL"][0]
        src=o.inputs[0].links[0].from_socket
        g=t.nodes.new("ShaderNodeNewGeometry"); e=t.nodes.new("ShaderNodeEmission"); e.inputs[0].default_value=(1,0,0.1,1)
        x=t.nodes.new("ShaderNodeMixShader")
        t.links.new(g.outputs["Backfacing"],x.inputs[0]); t.links.new(src,x.inputs[1]); t.links.new(e.outputs[0],x.inputs[2]); t.links.new(x.outputs[0],o.inputs[0])
    return m
Scene.material=material
imgs=[]
for pid in ids:
    p=lib.PARTS[pid]; ms=export.build_part(pid)
    print(pid,[len(m["slot"]) for m in ms],"budget",p.budget,export.check(p,ms),flush=True)
    a=math.radians(-32); bk=math.radians(180-38)
    items=[(ms[0],a),(ms[0],bk),(ms[1],a),(ms[2],a)]
    if mode=="hero": items=items[:2]
    if mode=="front": items=[(ms[0],a),(ms[0],0.0)]
    if mode=="sil": items=[(ms[0],a),(ms[0],0),(ms[1],a),(ms[2],a)]
    pl=[place(m,matrix(ry=y)) for m,y in items]
    ws=[(m["pos"][...,0].min(),m["pos"][...,0].max()) for m in pl]
    span=0.9+sum(w1-w0+0.35 for w0,w1 in ws)
    tall=max(1.9,max(m["pos"][...,1].max() for m in pl)); low=min(0,min(m["pos"][...,1].min() for m in pl)) if p.ground is None else 0
    PI=math.radians(13)
    dep=max(m["pos"][...,2].max() for m in pl)
    high=(tall-low)*math.cos(PI)+2*dep*math.sin(PI)+0.5
    h=int(width*high/span/2)*2
    s=Scene(width,h,20,run.K and "/tmp/claude-0/s/277912194949/scratchpad/kit/tones",mode=="sil")
    x=-span/2+0.35
    s.add(place(figure(),matrix((x,low,0))),"figure"); x+=0.45
    for m,(w0,w1) in zip(pl,ws):
        s.add(place(m,matrix((x-w0,0,0)))); x+=w1-w0+0.35
    if mode!="sil": s.ground(low)
    s.light(back=(0.75,.8,.85) if mode=="sil" else (0.2,0.21,0.21))
    cy=(tall+low)/2; d=60
    s.camera((0,cy+d*math.sin(PI),d*math.cos(PI)),(0,cy,0),ortho=span)
    f=out+f".{pid}.tmp.png"; s.render(f); im=Image.open(f).convert("RGB"); os.remove(f)
    ImageDraw.Draw(im).text((6,4),f"{pid} {[len(m['slot']) for m in ms]}",fill=(255,255,255))
    imgs.append(im)
H=sum(i.height+4 for i in imgs); sh=Image.new("RGB",(width,H)); y=0
for i in imgs: sh.paste(i,(0,y)); y+=i.height+4
sh.save(out)
