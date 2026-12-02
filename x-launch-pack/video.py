# PING — post 1 opener (and LIVE), cut after reference-motion-2: giant cropped words with camera push,
# dot-matrix + bottom glow, typed "→ phrase" with cursor and accent word, UI card counting on a light glow,
# pixel-dissolve cuts, glowing logo end. 1920x1080, 60fps, no sound.  python3 video.py [opener|live]
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import os, sys, random, subprocess, math
import numpy as np, imageio_ffmpeg
os.chdir(os.path.dirname(os.path.abspath(__file__)))
W,H,FPS=1920,1080,60
INK=(10,8,7); ACC=(46,200,240); FG=(238,242,238); MUT=(139,148,142); WHITE=(246,248,244)
F=lambda s: ImageFont.truetype("fonts/tight.ttf", s); FI=lambda s: ImageFont.truetype("fonts/inter.ttf", s); FS=lambda s: ImageFont.truetype("fonts/inter-sb.ttf", s)
PFP=Image.open('pfp.png').convert('RGB')
ease=lambda t: 1-(1-max(0,min(1,t)))**3

def wmark(d,cx,cy,s,c=ACC,w=None):  # eclipse: dark disc, bitten by the accent
    k=s*1.3; d.rectangle([cx-32*k,cy-32*k,cx+32*k,cy+32*k],fill=c); d.ellipse([cx-22*k,cy-18*k,cx+18*k,cy+22*k],fill=INK); d.ellipse([cx-9*k,cy-23*k,cx+25*k,cy+11*k],fill=c)
def dots(light=False, glow=True, seed=0):
    a=np.zeros((H,W,3),np.float32); a[:]=WHITE if light else INK
    if glow:
        y=np.linspace(0,1,H)[:,None]; x=np.linspace(-1,1,W)[None,:]
        g=np.clip(1-np.sqrt(((y-1.05)/0.45)**2+(x/1.1)**2),0,1)[...,None]
        a=a*(1-g*0.85)+np.array(ACC if not light else (180,235,250),np.float32)*g*0.85
    if not light:
        rng=np.random.default_rng(seed); m=np.zeros((H+4,W+4),np.float32)
        yy,xx=np.mgrid[0:H:14,0:W:14]; lum=rng.random(yy.shape)**3*0.35
        cx,cy=W*0.62,H*0.42; r=np.sqrt((xx-cx)**2+(yy-cy)**2); lum+=np.clip(1-r/420,0,1)*0.25*rng.random(yy.shape)
        for dy in range(3):
            for dx in range(3): m[yy+dy,xx+dx]=lum
        a+=m[:H,:W,None]*np.array([60,170,230],np.float32)
    return Image.fromarray(np.clip(a,0,255).astype(np.uint8))
BG={k:None for k in ("d","l")}
def bg(kind):
    if BG[kind] is None: BG[kind]=dots(light=(kind=="l"))
    return BG[kind].copy()

def push(im,p,amt=0.08):
    s=1+amt*ease(p) if amt>0 else 1+(-amt)*(1-ease(p)); w,h=int(W/s),int(H/s)
    return im.crop(((W-w)//2,(H-h)//2,(W-w)//2+w,(H-h)//2+h)).resize((W,H),Image.BILINEAR)

# ---- shot kinds: each returns frame(p) ----
def giant(word,bgc=INK,fgc=FG,size=0,slide=0):
    # editorial reveal: sentence case, mid size, left-aligned, word by word rising out of a mask, a hairline drawn under it
    words=(word[:1]+word[1:].lower()).rstrip(".").split()+[]
    text=" ".join(words)+"."
    def f(p):
        im=Image.new("RGB",(W,H),bgc); d=ImageDraw.Draw(im); fo=F(118); x0,y0=200,H//2-90
        x=x0; parts=text.split(" ")
        for i,w in enumerate(parts):
            t=ease((p-i*0.09)/0.35); ww=d.textlength(w+" ",font=fo)
            if t>0:
                layer=Image.new("RGBA",(int(ww)+20,170),(0,0,0,0)); ImageDraw.Draw(layer).text((0,int(130*(1-t))),w,font=fo,fill=fgc+(255,))
                im.paste(layer,(int(x),y0),layer)
            x+=ww
        lw=(x-x0-30)*ease((p-0.25)/0.5)
        acc=ACC if bgc!=ACC else INK
        if lw>0: d.rectangle([x0,y0+190,x0+lw,y0+193],fill=acc)
        return push(im,p,0.03)
    return f
def typed(arrow, plain, accent, light=False):
    full=plain+accent
    def f(p):
        im=bg("l" if light else "d"); d=ImageDraw.Draw(im); fo=F(92)
        n=int(len(full)*min(1,p*1.7)); a_n=max(0,n-len(plain))
        tw=d.textlength(full,font=fo)+(130 if arrow else 0); x=(W-tw)/2; y=H/2-60
        if arrow:
            ap=ease(p*3); d.line([(x,y+58),(x+90*ap,y+58)],fill=ACC,width=12)
            if ap>0.5: d.line([(x+60,y+28),(x+92,y+58),(x+60,y+88)],fill=ACC,width=12)
            x+=130
        c=(20,24,22) if light else FG
        d.text((x,y),plain[:n],font=fo,fill=c); x2=x+d.textlength(plain,font=fo)
        # accent word: ghost first, fills as typed
        d.text((x2,y),accent,font=fo,fill=(200,238,250) if light else (12,50,62))
        d.text((x2,y),accent[:a_n],font=fo,fill=(20,150,200) if light else ACC)
        if int(p*FPS/8)%2==0: cx=x+d.textlength(full[:n],font=fo)+6; d.rectangle([cx,y+8,cx+6,y+108],fill=c)
        return push(im,p,0.05)
    return f
def ticket(title,label,target,unit,btn):
    def f(p):
        im=bg("l"); d=ImageDraw.Draw(im)
        cw,ch=760,520; x0,y0=(W-cw)//2,(H-ch)//2+int(40*(1-ease(p*2)))
        d.rectangle([x0-6,y0-6,x0+cw+6,y0+ch+6],fill=(170,230,248))
        d.rectangle([x0,y0,x0+cw,y0+ch],fill=(255,255,255))
        d.text((x0+48,y0+44),title,font=FS(30),fill=(30,34,32))
        d.text((x0+48,y0+120),label,font=FI(28),fill=(120,128,122))
        v=target*ease((p-0.15)/0.55)
        fs=150
        while d.textlength(f"{target:,.2f}",font=F(fs))>cw-96: fs-=4
        d.text((x0+44,y0+165+(150-fs)//2),f"{v:,.2f}",font=F(fs),fill=(12,14,13))
        d.text((x0+52,y0+335),unit,font=FI(28),fill=(120,128,122))
        bx=[x0+48,y0+410,x0+cw-48,y0+474]; pressed=0.72<p<0.8
        d.rectangle(bx,fill=(20,140,190) if pressed else ACC)
        tw=d.textlength(btn,font=FS(28)); d.text(((W-tw)/2,y0+426),btn,font=FS(28),fill=(255,255,255))
        # cursor travels to the button
        t=ease((p-0.35)/0.35); cx=W*0.78+(W/2+120-W*0.78)*t; cy=H*0.85+(y0+450-H*0.85)*t
        d.polygon([(cx,cy),(cx,cy+44),(cx+12,cy+33),(cx+22,cy+54),(cx+30,cy+50),(cx+20,cy+30),(cx+36,cy+30)],fill=(12,14,13),outline=(255,255,255))
        return push(im,p,0.06)
    return f
def chain_wall(rows,hdr=("Wallet","Position","Size","Liq. price","uPnL")):
    def f(p):
        im=bg("l"); d=ImageDraw.Draw(im); fo=FI(30); fb=FS(30)
        y=180-int(260*ease(p))
        for i,h in enumerate(hdr): d.text((260+i*290,y),h,font=FI(24),fill=(130,138,132))
        for r_i,r in enumerate(rows):
            yy=y+70+r_i*82; atm=r_i==len(rows)//2
            if atm: d.rectangle([250,yy-16,W-250,yy+58],fill=(214,244,252))
            for i,c in enumerate(r): d.text((260+i*290,yy),c,font=fb if i==0 else fo,fill=(12,14,13) if i in (0,) else ((200,40,60) if i==3 else (40,44,42)))
        return push(im,p,0.12)
    return f
def logo(sub):
    def f(p):
        im=Image.new("RGB",(W,H),INK); g=Image.new("RGB",(W,H),INK); gd=ImageDraw.Draw(g)
        r=260*ease(p*1.5); gd.ellipse([W/2-r,H/2-80-r,W/2+r,H/2-80+r],fill=(10,80,110)); im=g.filter(ImageFilter.GaussianBlur(120))
        d=ImageDraw.Draw(im); sz=max(2,int(300*ease(p*2))); pf=PFP.resize((sz,sz),Image.LANCZOS); im.paste(pf,(int(W/2-sz/2),int(H/2-90-sz/2)))
        if p>0.3:
            fo=F(110); t="PING"[:max(1,int(4*(p-0.3)*6))]; d.text(((W-d.textlength("PING",font=fo))/2,H/2+60),t,font=fo,fill=FG)
        if p>0.5: fo=FI(34); d.text(((W-d.textlength(sub,font=fo))/2,H/2+210),sub,font=fo,fill=MUT)
        return im
    return f

def render(shots,out):
    ff=imageio_ffmpeg.get_ffmpeg_exe(); random.seed(3)
    pr=subprocess.Popen([ff,"-y","-loglevel","error","-f","rawvideo","-pix_fmt","rgb24","-s",f"{W}x{H}","-r",str(FPS),"-i","-","-c:v","libx264","-preset","medium","-pix_fmt","yuv420p","-crf","18","-movflags","+faststart",out],stdin=subprocess.PIPE)
    prev=None; B=60
    for dur,fn in shots:
        n=int(dur*FPS); order=list(range((W//B+1)*(H//B+1))); random.shuffle(order)
        for k in range(n):
            im=fn(k/n)
            if prev is not None and k<12:  # pixel-dissolve cut
                keep=order[int(len(order)*k/12):]; pa=np.array(prev); ia=np.array(im); cols=W//B+1
                for b in keep:
                    by,bx=divmod(b,cols); ia[by*B:(by+1)*B,bx*B:(bx+1)*B]=pa[by*B:(by+1)*B,bx*B:(bx+1)*B]
                im=Image.fromarray(ia)
            pr.stdin.write(im.tobytes())
        prev=im
    pr.stdin.close(); pr.wait()

ROWS=[["@nightcoder","2 HYPE","waiting",""],["@degen_mia","0.5 HYPE","claimed",""],["@hypurrfan","10 HYPE","claimed",""],["@k_builds","1 HYPE","waiting",""],["@you","5 HYPE","claimed",""]]
OPENER=[(1.1,giant("NO WALLET?")),(1.5,typed(True,"send to ","@anyone")),(1.1,giant("NO PROBLEM.",ACC,FG,620)),
 (2.4,ticket("Send · PING · Elysium","to @nightcoder",5,"HYPE, claimed with X","Send")),
 (2.0,chain_wall(ROWS,("Sent to","Amount","Status",""))),
 (1.5,typed(False,"they sign in with ","X",light=True)),(1.1,giant("PAID.",INK,ACC,520)),(1.5,typed(True,"pay anyone on X in ","HYPE")),(2.2,logo("pay anyone on X in HYPE"))]
LIVE=[(0.9,giant("WE ARE",INK,FG,520)),(1.0,giant("LIVE.",ACC,FG,700)),(1.4,typed(True,"ping ","@anyone")),
 (2.2,ticket("Send · PING · Elysium","to @anyone",1,"HYPE, claimed with X","Send")),(2.2,logo("pay anyone on X in HYPE"))]
which=sys.argv[1] if len(sys.argv)>1 else "both"
os.makedirs("video",exist_ok=True)
if which in ("opener","both"): render(OPENER,"video/opener.mp4")
if which in ("live","both"): render(LIVE,"video/live.mp4")
print("ok")
