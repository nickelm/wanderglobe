import sys
from PIL import Image,ImageDraw
D='/home/user/wanderglobe/.claude/worktrees/settlements/packages/wanderglobe/tools/out/grown/'
pre=sys.argv[1]; ids=sys.argv[2].split(','); n=int(sys.argv[3]) if len(sys.argv)>3 else 2; sz=int(sys.argv[4]) if len(sys.argv)>4 else 900
rows=(len(ids)+n-1)//n
W=Image.new('RGB',(n*sz,rows*sz))
for k,i in enumerate(ids):
    im=Image.open(D+i+pre+'.png').resize((sz,sz),Image.LANCZOS); W.paste(im,((k%n)*sz,(k//n)*sz)); ImageDraw.Draw(W).text(((k%n)*sz+6,(k//n)*sz+6),i,fill='red')
W.save('/tmp/claude-0/s/277912194949/scratchpad/layout/sheet.png')
