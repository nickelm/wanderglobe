"""Writes docs/settlements/report.md and its pictures from the renders and logs."""
import re,glob,sys
from PIL import Image
S='/tmp/claude-0/s/277912194949/scratchpad'
ROOT='/home/user/wanderglobe/.claude/worktrees/settlements/docs/settlements/'
SITES=[ # id, kind, place, slug, text
(69,'Town','hillside','69-taunmath',"A town on a slope. The street climbs from the market between benches held by low walls."),
(480,'Village','hillside','480-bradrei',"The street ends at the green, with its old tree. Hall and inn stand round it."),
(2,'City','harbor','2-krakoz',"A walled city where a river meets the sea. The high street is cobbled, the lanes behind it are earth."),
(386,'Village','harbor','386-bedeirstad',"A fishing village round a cove. The old planner had set its houses in the sea."),
(881,'Village','river ford','881-bonvurn',"The steepest of the ten. The street follows the gorge, and houses on the lower side show a full story of stone."),
(12691,'Hamlet','river ford','12691-thorfek',"One lane up from the ford, four homes and three sheds."),
(23,'Town','plain','23-grauvuth',"The largest town of the ten, on level ground. The frame budget is measured here."),
(3154,'Hamlet','plain','3154-teikest',"Farmhouses with their gardens along one street."),
(5,'City','mountain','5-krenstad',"A city in a mountain valley. Its floor is level enough that few benches are needed."),
(840,'Village','mountain','840-krunness',"A mountain village, laid along the contours."),
]
plans={}
for l in open(S+'/plans.txt'):
    m=re.match(r"(\d+) (\S+) \((\d+), ([^)]+)\): (\d+) homes of (\d+) buildings, (\d+) streets, (\d+) flights, (\d+) benches, (\d+) walls; .*steepest ([\d.]+), .*lower story max ([\d.]+)",l)
    if m: plans[int(m[1])]=m
walks={}
for l in open(S+'/walks.txt'):
    m=re.match(r"(\d+) (\S+): (\d+) doors, (\d+) shut, ([\d.]+)% joined, (\d+) of (\d+) links blocked; (\d+) shops, (\d+) spawns, \d+ garden gates, (\d+) props",l)
    if m: walks[int(m[1])]=m
perf={}
for f in glob.glob(S+'/world6*/log*'):
    for l in open(f):
        m=re.match(r"\s*perf (\w+)-(\d+)-.*?grown (\d+) draws .*?\), ([\d.]+) M tris .*?shadow (\d+) draws ([\d.]+) M",l)
        if m: perf[(int(m[2]),m[1])]=(int(m[3]),float(m[4]),int(m[5]),float(m[6]))
missing=[(s[0],k) for s in SITES for k in('street','rooftop','vista') if (s[0],k) not in perf]
print('missing',missing)
n=lambda x:f'{int(x):,}'
a=[]; b=[]; c=[]; pics=[]
for id,kind,place,slug,text in SITES:
    p,w=plans[id],walks[id]
    a.append(f"| {p[2]} | {kind}, {place} | {n(p[3])} | {p[4]} | {n(p[6])} | {n(p[5])} | {p[7]} | {p[8]} | {p[10]} | {float(p[11])*100:.0f}% | {p[12]} m |")
    b.append(f"| {p[2]} | {n(w[3])} | {w[4]} | {w[8]} | {n(w[9])} | {n(w[10])} | {w[6]} of {n(w[7])} |")
    row=[p[2]]
    for k in('street','rooftop','vista'):
        if (id,k) in perf:
            d,t,sd,st=perf[(id,k)]; row.append(f"{d+sd} / {round((t+st)*1000)}k")
        else: row.append('–')
    c.append('| '+' | '.join(row)+' |')
    ims=[]
    for k in('street','rooftop','vista'):
        g=glob.glob(f'{S}/world6*/render-1983-{k}-{slug}.png')
        if g: ims.append(Image.open(g[0]).convert('RGB'))
    if len(ims)==3:
        o=Image.new('RGB',(1448,580+434+8),'white'); 
        big=ims[0].resize((960,576)); o=Image.new('RGB',(1448,576),'white'); o.paste(big,(0,0))
        for i,im in enumerate(ims[1:]): o.paste(im.resize((480,288-(i==0)*0)),(968,i*288+(i*0)))
        o.save(ROOT+f'images/site-{slug}.webp',quality=82,method=6)
    pics.append(f"**{p[2]}, a {kind.lower()} ({place}).** {text}\n\n![{p[2]}: street, rooftop and vista](images/site-{slug}.webp)\n")
t=open(S+'/report.tmpl.md').read()
for k,v in(('PLANS',a),('WALKS',b),('PERF',c),('PICS',pics)): t=t.replace('{{'+k+'}}','\n'.join(v))
open(ROOT+'report.md','w').write(t)
print(max((v[0]+v[2],round((v[1]+v[3])*1000),k) for k,v in perf.items())); print(max((round((v[1]+v[3])*1000),k) for k,v in perf.items()))
