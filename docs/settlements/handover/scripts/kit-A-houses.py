"""Scratch: whole houses from group A's parts. houses.py <what> <view> <size> [lod]"""
import sys, os, math
sys.path.insert(0, os.path.dirname(__file__))
import run  # noqa
import numpy as np
import assemble as A
from kit import parts, lib, export
from kit.scene import Scene, figure, matrix, place
parts.load(strict=False)
class H(A.House):
    def put(self,pid,m,scale=(1,1,1),tint=None):
        if pid not in lib.PARTS: return
        super().put(pid,m,scale)
    def slope(self,x,q,ry=0.0,off=0.0):
        return matrix(ry=ry)@matrix((x,self.H+q*math.sin(self.pitch),self.W/2-q*math.cos(self.pitch)),rx=self.pitch)@matrix((0,off,0))
    def ridge(self,kind,gable):
        pass
    def roof2(self,kind,gable=0.6,wave=False):
        if kind=='thatch':
            self.roof(kind,gable)
        else:
            # no -ridge-end: bays run from verge to verge
            real=lib.PARTS
            def putter(pid,m,scale=(1,1,1),tint=None,_p=self.put):
                if '-ridge' in pid: return
                _p(pid,m,scale)
            self.put=putter
            self.roof(kind,gable)
            del self.put
            reach=self.L/2+gable; run_=2*reach; m=max(1,round(run_/2.4))
            for c in range(m): self.put(f'{kind}-ridge',matrix((-reach+(c+.5)*run_/m,self.top,0)),(run_/m/2.4,1,1))
        if wave:
            n=max(1,round(self.W/2/math.cos(self.pitch)/1.2)); L=self.W/2/math.cos(self.pitch)
            for ry in (0.0,math.pi):
                for x in (-1,1):
                    for i in range(n): self.put('gable-wave-board',self.slope(x*(self.L/2+gable),i*L/n,ry),(1,1,L/n/1.2))
def cottage(kind,wall,lod=0):
    P={'thatch':50,'shingle':46,'turf':36}[kind]
    d=-lib.PARTS[kind+'-eave'].anchors['wall'][2]
    h=H(7.2,4.8,2.5,math.radians(P),.45,lod); h.base()
    h.story(0,2.5,{'front':wall,'left':wall,'right':wall,'back':wall}); h.roof2(kind,.45 if kind=='turf' else .6, kind=='shingle')
    h.put('door-basket',h.wall('front',3.6,0))
    for side,s,y in (('front',1.2,.9),('front',6,.9),('right',2.4,.9),('right',2.4,3.0)): h.put('window-small',h.wall(side,s,y))
    return h
def town(kind='shingle',lod=0):
    """Gable to +x (the street), jettied; stone below, on a slope."""
    h=H(7.2,6.0,4.95,math.radians({'thatch':50,'shingle':46,'turf':36}[kind]),2.4,lod)
    # tall base
    for side in A.SIDES:
        for i,(s,w) in enumerate(h.bays(side)):
            h.put('undercroft-door-bay' if side=='front' and i==1 else 'plinth-tall-bay',h.wall(side,s,-2.4),(w,1,1))
    for n in range(4):
        x,z=((1,1),(1,-1),(-1,-1),(-1,1))[n]
        for i in range(3): h.put('plinth-corner',matrix((x*3.6,-2.4+.8*i,z*3),ry=n*math.pi/2),(1,.8/.6,1))
    h.story(0,2.65,{'front':'wall-stone-bay','right':'wall-board-bay'})
    # upper story leans out by .45 toward the front
    h.W+=0.0
    out=.45
    for side in A.SIDES:
        for s,k in h.bays(side):
            h.put('wall-upper-bay',h.wall(side,s,2.65,out if side=='front' else 0),(k,2.3/2.2,1))
    for s,k in h.bays('front'):
        h.put('jetty-beam-bay',h.wall('front',s,2.65-.35),(k,1,(out+.06)/.55))
    for s in (.16,2.4,4.8,7.04): h.put('bracket-carved',h.wall('front',s,2.65-1.05),(1,1,.9))
    for n in range(4):
        x,z=((1,1),(1,-1),(-1,-1),(-1,1))[n]
        h.put('corner-post',matrix((x*3.6,2.65,z*3+(out if z>0 else 0)),ry=n*math.pi/2),(1,2.3/2.5,1))
    for s in (1.2,6): h.put('window-small',h.wall('front',s,.95)); 
    for s in (1.2,3.6,6): h.put('window-small',h.wall('front',s,3.4,out))
    h.put('door-basket',h.wall('front',3.6,0))
    h.roof2(kind,.6,True)
    if 'dormer-gabled' in lib.PARTS:
        for x in (-1.7,1.7): h.put('dormer-gabled',matrix((x,h.H+.55,h.W/2-.55/math.tan(h.pitch))))
    return h
def inn(lod=0):
    h=H(14.4,9.6,6.2,math.radians(50),.6,lod); h.base()
    h.story(0,3.7,{'front':'wall-plaster-bay'})
    for side in A.SIDES:
        for s,k in h.bays(side): h.put('wall-upper-bay',h.wall(side,s,3.7),(k,2.5/2.2,1))
    for n in range(4):
        x,z=((1,1),(1,-1),(-1,-1),(-1,1))[n]; h.put('corner-post',matrix((x*7.2,3.7,z*4.8),ry=n*math.pi/2))
    for side,ss in (('front',(1.2,6,8.4,10.8,13.2)),('right',())):
        for s in ss:
            h.put('window-row' if 'window-row' in lib.PARTS else 'window-small',h.wall(side,s,4.5))
            if s>5 and s!=8.4: h.put('window-row' if 'window-row' in lib.PARTS else 'window-small',h.wall(side,s,1.2),(1.15,1.15,1))
    h.put('door-great' if 'door-great' in lib.PARTS else 'door-basket',h.wall('front',3.6,0))
    h.put('bay-drum',matrix((7.2,0,0),ry=math.pi/2)); h.put('thatch-hip-cone',matrix((7.2,3.7,0),ry=math.pi/2))
    h.roof2('thatch',.6)
    for x in (-4.6,0,4.6): h.put('dormer-eyebrow',matrix((x,h.H+.55,h.W/2-.55/math.tan(h.pitch))))
    return h
def shed(lod=0):
    h=cottage('shingle','wall-log-bay',lod)
    for i in range(3): h.put('lean-to-bay',h.wall('right' if 0 else 'front',0.4+ (i+.5)*2.13,-.45),(2.13/2.4,(2.2+.45)/2.2,2.2/2.4))
    return h
what,view,size=sys.argv[1],sys.argv[2],sys.argv[3]
lod=int(sys.argv[4]) if len(sys.argv)>4 else 0
w,hh=map(int,size.split('x'))
h={'turf':lambda:cottage('turf','wall-log-bay',lod),'shingle':lambda:cottage('shingle','wall-stone-bay',lod),'town':lambda:town('shingle',lod),'townth':lambda:town('thatch',lod),'inn':lambda:inn(lod),'shed':lambda:shed(lod)}[what]()
m=h.bent()
print(what,len(h.out),'parts',len(m['slot']),'tris')
k={'inn':1.55,'town':1.25,'townth':1.25}.get(what,1.0)
V={'street':((5.6*k,1.9+(3 if what.startswith('town') else 0),11*k),(0,2.75*k,0),32),'close':((4.2,3.6,5.6),(2.2,2.8,1.4),40),'above':((7*k,8.5*k,9*k),(0,2.6*k,0),35),'gable':((12.5*k,1.9,3.2),(0,3*k,0),32),
 'bay':((17,2.2,8.5),(7.5,3.6,0),30),'front':((0,2,13*k),(0,3*k,0),32),'left':((-5.6*k,1.9,11*k),(0,2.75*k,0),32),'ridge':((6,8.6,3.2),(2.6,4.4,0),50)}[view]
s=Scene(w,hh,14,'/tmp/claude-0/s/277912194949/scratchpad/kit/tones')
s.add(place(m,matrix((0,h.drop,0)))); s.add(place(figure(),matrix((2.0 if what!='inn' else 1,0,h.W/2+1.4))))
s.ground(0,(.13,.14,.06)); s.light(elevation=25,azimuth=-10 if view not in('gable','bay') else 40,back=(.45,.55,.66)); s.camera(*V[:2],lens=V[2])
p=f'/tmp/claude-0/s/277912194949/scratchpad/kit/A/h-{what}-{view}{lod or ""}.png'; s.render(p); print(p)
