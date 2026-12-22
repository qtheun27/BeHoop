# Musiques BeHoop sur mesure : chaque style est rendu une fois en « banque » (intro, montée, explosion, coup final), que
# shared/ownMusic.ts assemble à la durée du montage. python3 ops/music/styles.py [style] → web/public/music/{style}.m4a
# Le fichier : clic repère à MARK s (retrouve le décalage du décodeur), morceau à partir de HEAD s, coup final juste après.
# INTRO, BUILD, DROP (mesures) et tempo : les mêmes que OWN dans shared/ownMusic.ts
from drums import *
import sys
SWISH=SW
def f_(n): return 440*2**((n-69)/12)
def asaw(f,cut,res=.0,H=60,odd=False,ph=0.):
    """dents de scie additive, filtre passe-bas mobile (cut en Hz, tableau) avec résonance"""
    p=2*np.pi*(np.cumsum(f)/SR+ph); y=np.zeros(len(f)); fm=f.max(); mn=f.min()
    for h in range(1,H+1,2 if odd else 1):
        fh=f*h
        if mn*h>15000: break
        r=fh/cut; g=1/np.sqrt(1+r**6)+res*np.exp(-.5*((r-1)/.12)**2); y+=np.sin(p*h)*g*(fh<16000)/h
    return y*.6
def bell(n,d,v=1,idx=2.4,ratio=3.51):
    s=np.arange(int((d+.6)*SR))/SR; f=f_(n); e=np.exp(-s*3.2/max(.25,d)); y=np.sin(2*np.pi*f*s+idx*np.exp(-s*7)*np.sin(2*np.pi*f*ratio*s))*e+.35*np.sin(2*np.pi*2*f*s)*np.exp(-s*9); y*=np.minimum(1,s/.002)*np.minimum(1,(s[-1]-s)/.05); return np.stack([y,np.roll(y,int(.0007*SR))],1)*v*.6
def pluck(n,d,v=1,c0=5200,c1=500,det=.12,res=.6):
    m=int((d+.12)*SR); s=np.arange(m)/SR; cut=c1+(c0-c1)*np.exp(-s*14); o=[asaw(np.full(m,f_(n+x)),cut,res,40,ph=k*.37) for k,x in enumerate((-det,det))]; e=np.minimum(1,s/.002)*np.exp(-s*2.5/d)*np.minimum(1,(s[-1]-s)/.04); return np.stack(o,1)*e[:,None]*v*.8
MARK,HEAD,TAIL,BUILD=.1,.5,2.6,4
class Song:
    def __init__(o,bpm,intro,drop,seed=1):
        o.bpm=bpm; o.b=60/bpm; o.bar=4*o.b; o.bu=BUILD; o.I=intro; o.pre=o.dr=intro+BUILD; o.post=drop; o.N=o.pre+drop
        o.L=o.N*o.bar+1; o.g=np.random.default_rng(seed)
        o.d=Z(o.L); o.lo=Z(o.L); o.m=Z(o.L); o.v=Z(o.L); o.gap=Z(o.L); o.ks=[]; o.wet=Z(o.L)
    def t(o,r,s=0): return r*o.bar+s*o.b/4                      # s : seizièmes
    def pat(o,x,p,r0,r1,g=1,pan=0,kick=False,bus=None,swing=0):
        p=p.replace(' ',''); bs=len(p)//16
        for r in range(r0,r1):
            q=p[(r-r0)%bs*16:][:16]
            for i,c in enumerate(q):
                if c=='.': continue
                tt=o.t(r,i+(swing if i%2 else 0)); add(o.d if bus is None else bus,x,tt+(0 if kick else abs(o.g.normal(0,.0015))),g*int(c)/9,pan)
                if kick: o.ks.append(tt)
    def roll(o,x,r,s,n,span,g0,g1,pan=0,up=0):
        for k in range(n): add(o.d,x if not up else pitch(x,up*k/n),o.t(r,s+span*k/n),g0+(g1-g0)*k/max(1,n-1),pan*(1-2*k/n))
    def b8(o,l,r0,r1,drive=2.8,dec=1.0,g=1):
        """808 : (pas, durée en pas, note[, note d'arrivée]) sur une boucle de mesures"""
        bars=int(max(x[0] for x in l)//16+1)
        for r in range(r0,r1,bars):
            for x in l:
                st,d,n=x[:3]
                if r+st/16>=r1: continue
                m=int(d*o.b/4*SR)+int(.03*SR); s=np.arange(m)/SR; f=np.full(m,f_(n))
                if len(x)>3: q=np.clip((s/s[-1]-.45)/.3,0,1); f=f_(n)*2**((x[3]-n)/12*q*q*(3-2*q))
                f=f*(1+1.8*np.exp(-s*50)); e=np.exp(-s*dec)*np.minimum(1,s/.0015)*np.minimum(1,(s[-1]-s)/.03); y=np.tanh(drive*np.sin(2*np.pi*np.cumsum(f)/SR)*e)*e**.35; add(o.lo,np.stack([y,y],1),o.t(r,st),g)
    def mel(o,fn,l,r0,r1,g=1,bus=None,pan=0,tr=0,**k):
        bars=int(max(x[0] for x in l)//16+1); C={}
        for r in range(r0,r1,bars):
            for x in l:
                if r+x[0]/16>=r1: continue
                q=(x[1],x[2]); C.setdefault(q,fn(x[2]+tr,x[1]*o.b/4,**k)); add(o.m if bus is None else bus,C[q],o.t(r,x[0]),g*(x[3] if len(x)>3 else 1),pan)
    def chant(o,x,steps,r0,r1,g): 
        for r in range(r0,r1): [add(o.v,x,o.t(r,s),g) for s in steps]
    def lift(o,g=.5,rolls=True):
        """montée : souffle, roulement qui accélère, trou d'un temps avec dribble et filet, impact"""
        n=min(2,o.bu); add(o.v,riser(n*o.bar-o.b,280,10000),o.t(o.dr-n),g)
        if rolls:
            for k in range(8): add(o.d,SN,o.t(o.dr-n)+k*(n-.5)*o.bar/8 if n>1 else o.t(o.dr-1,k),.14+.02*k)
            o.roll(SN,o.dr-1,4 if n>1 else 8,16 if n>1 else 8,8 if n>1 else 4,.2,.6,.3,up=5)
        G=o.gap; T=o.t(o.dr); add(G,rev(bl,1.4,.35),T-o.b,.85); add(G,rev(bl,1.4,.35),T-o.b*.5,.6); add(G,rev(SWISH,1.2,.4),T-o.b*.42,.4); add(G,BOOM,T,.7); add(G,cy,T,.5,.2); add(G,spl,T,.3,-.3); add(G,roar(4,.08),T,.3)
    def end(o,name,lev=(.8,.62,.55,1),depth=.6,intro_lp=700,low=1.0,pre=1.25,open_at=None):
        L=o.L; T=o.t(o.dr); D=duck(L,o.ks,depth,.17); mu=o.m
        pts=[(0,.12),(o.t(o.I),.12),(T-o.b,.9),(T-.001,1),(T,1)]; q=auto(L,pts); mu=lp(mu,intro_lp)*(1-q)*pre+mu*q
        mute=auto(L,[(0,1),(T-o.b,1),(T-o.b+.02,0),(T-.004,0),(T,1)]); X=(o.d*lev[0]+mu*lev[2]*D+o.v*lev[3])*mute+o.lo*lev[1]*low*duck(L,o.ks,.45,.06)*mute+o.gap
        n=int(round((HEAD+o.N*o.bar)*SR)); Y=Z(HEAD+o.N*o.bar+.25+TAIL); i=int(HEAD*SR); k=min(len(X),n-i+int(.05*SR)); Y[i:i+k]=X[:k]
        e=HEAD+o.N*o.bar+.25; add(Y,K,e,1); add(Y,rev(CL,1.6,.5),e,.6); add(Y,BOOM,e,.7); add(Y,cy,e,.35); add(Y,hey,e,.45); q=int(.5*SR); Y[-q:]*=np.linspace(1,0,q)[:,None]
        Y=master(Y); Y[:int(.3*SR)]=0; Y[int(MARK*SR)]=Y[int(MARK*SR)+1]=.9; save(Y,f'{ROOT}/web/public/music/{name}.m4a'); print(name,'mesures',o.I,o.bu,o.post,'durée',round(len(Y)/SR,2))
RIM=nz(env(hp(smp('elec_wood'),500),.0003,.04)); SQK=nz(env(hp(pitch(SQ[:int(.17*SR)],3),900),.002,.05)); LOWK=Z(.5); add(LOWK,smp('bd_haus'),0,.9); add(LOWK,smp('drum_heavy_kick'),0,.7); add(LOWK,smp('bd_808')[:int(.3*SR)],0,.5); LOWK=nz(sat(LOWK,2))
TRSN=Z(.6); add(TRSN,CL,0,.8); add(TRSN,smp('sn_dolf'),0,.5); add(TRSN,smp('elec_hi_snare'),0,.35); TRSN=nz(TRSN)
def voxchop(n,d,vow='a'): return nz(crowd(vow,d,n=5,bend=0,noise=.12,note=n,seed=n,a=.012,r=.05))*.9
# ————— 1. TRAP : cloches sombres, 808 qui glissent, charleys en rafale
def trap(intro,drop,name):
    o=Song(144,intro,drop,1); dr,N,I=o.dr,o.N,o.I
    M=[(0,3,73),(3,3,72),(6,2,68),(8,3,73),(11,3,72),(14,2,65),(16,3,73),(19,3,72),(22,2,68),(24,6,67,1),(30,2,68), (32,3,73),(35,3,72),(38,2,68),(40,3,73),(43,3,75),(46,2,77),(48,3,76),(51,3,73),(54,2,72),(56,6,70),(62,2,68)]
    o.mel(bell,M,0,N,.55); o.mel(bell,M,dr,N,.3,tr=12,idx=1.2); o.mel(pluck,[(a,d,n-12,*q) for a,d,n,*q in M],dr,N,.5)
    P=[(0,30,53),(0,30,56),(0,30,60),(32,30,49),(32,30,53),(32,30,56),(48,16,48),(48,16,52),(48,16,55)]
    for a,d,n in P:
        for r in range(0,N,4):
            if r+a/16<N: m=int(d*o.b/4*SR); s=np.arange(m)/SR; y=np.stack([asaw(np.full(m,f_(n+x)),np.full(m,1400.),0,14,ph=x*3) for x in (-.1,.12)],1); add(o.m,env(y,.2,.3),o.t(r,a),.13)
    o.m=rev(o.m,2,.28)
    B=[(0,5,29),(6,3,29),(10,5,29,41),(16,5,29),(22,4,29),(27,4,32,27), (32,5,25),(38,3,25),(42,5,25,37),(48,5,24),(54,4,24),(58,3,24),(61,3,31,24)]
    o.b8(B,dr,N); o.b8([(0,14,29),(32,14,25),(48,12,24)],max(0,I),dr-1,1.6,1.6,.45)
    o.pat(LOWK,'9.....7...9..... 9.....7....7.... 9.....7...9..... 9.....7...7..7..',dr,N,1,kick=True); o.pat(TRSN,'........9.......',dr,N,1); o.pat(RIM,'...4......4..4..',dr,N,.35,-.4)
    o.pat(HH,'9.6.9.6.9.6.9.69 9.6.9669.6.9.6.6',dr,N,.4,.2)
    for r in range(dr,N): o.roll(HH,r,[12,6,14,4][r%4],[6,3,8,6][r%4],[4,2,2,4][r%4],.12,.42,.5,up=[0,0,5,-4][r%4])
    o.pat(OH,'......6.........',dr,N,.3,-.3)
    o.pat(rev(bl,1.2,.25),'9.....7...9.....',0,I,.9); o.pat(rev(bl,1.2,.2),'9.....7...9..7..',I,dr-1,.95); o.pat(RIM,'........9.......',min(1,I),dr-1,.6); o.pat(HH,'6.3.6.3.6.3.6.36',max(1,I//2),dr-1,.2,.2); o.pat(SQK,'..............5.',1,dr-1,.18,.4)
    o.chant(hey,(4,12),dr,N,.36); o.chant(hey,(12,),I,dr-1,.2); o.lift(); o.end(name,(.85,.6,.62,1))
# ————— 2. DRILL : 808 qui glissent partout, caisse décalée, notes froides
def drill(intro,drop,name):
    o=Song(142,intro,drop,2); dr,N,I=o.dr,o.N,o.I
    M=[(0,3,74),(3,3,70),(6,2,69),(8,3,74),(11,3,70),(14,2,67),(16,3,75),(19,3,70),(22,2,67),(24,3,75),(27,3,74),(30,2,70), (32,3,72),(35,3,69),(38,2,66),(40,3,72),(43,3,69),(46,2,66),(48,3,74),(51,3,72),(54,2,69),(56,4,66),(60,4,69)]
    def pn(n,d,**k): x=bell(n,d,.35,.8,2); y=pluck(n,d,c0=2600,c1=350,det=.05,res=.2)*.8; x[:len(y)]+=y; return x
    o.mel(pn,M,0,N,.62); o.mel(pn,[(a,d,n-12) for a,d,n in M[::3]],I,N,.4); o.mel(bell,[(a,d,n) for a,d,n in M[::2]],dr,N,.22,tr=12)
    o.m=rev(o.m,2.2,.32)
    B=[(0,3,31),(3,3,31),(6,6,31,43),(13,3,29,31),(16,3,27),(19,3,27),(22,5,27,39),(28,4,34,27), (32,3,24),(35,3,24),(38,6,24,36),(45,3,29,26),(48,3,26),(51,3,26),(54,6,26,38),(60,4,33,26)]
    o.b8(B,dr,N,3,.8); o.b8([(0,15,31),(16,15,27),(32,15,24),(48,15,26)],I,dr-1,1.5,1.4,.4)
    o.pat(LOWK,'9..7..9......... 9..7..9.....7... 9..7..9......7.. 9..7..9...7.....',dr,N,1,kick=True); o.pat(TRSN,'......9.......9. ......9......9..',dr,N,.95); o.pat(HH,'9..9..9.9..9..9.',dr,N,.4,.2); o.pat(RIM,'..5....5..5..5.5',dr,N,.4,-.4)
    for r in range(dr,N): o.roll(HH,r,[10,4,13,7][r%4],3,[1,2,3,1][r%4],.2,.4,.5)
    o.pat(STOMP,'9...............',0,dr-1,.55); o.pat(rev(bl,1.2,.3),'...7..7.........',0,dr-1,.8); o.pat(CL,'......5.......5.',I,dr-1,.6); o.pat(HH,'6..6..6.6..6..6.',max(0,I-1),dr-1,.2,.2); o.pat(SQK,'.............5..',0,N,.17,.45)
    o.chant(oh,(0,),dr,dr+1,.35); o.chant(hey,(14,),dr,N,.26); o.lift(.5); o.end(name,(.85,.62,.62,1))
# ————— 3. JERSEY CLUB : cinq grosses caisses, crissements de baskets, voix hachée
def jersey(intro,drop,name):
    o=Song(140,intro,drop,3); dr,N,I=o.dr,o.N,o.I
    ch=[(57,60,64,67),(53,57,60,64),(55,59,62,67),(52,55,59,64)]
    for r in range(N):
        q=ch[r//2%4]; hits=(0,3,6,10,12) if r>=dr else (0,6,12)
        for h in hits:
            m=int(2.2*o.b/4*SR); s=np.arange(m)/SR; cut=(900 if r<I else 1800 if r<dr else 6500)*np.exp(-s*7)+300
            for k,n in enumerate(q): y=np.stack([asaw(np.full(m,f_(n+x)),cut,.5,30,ph=k*.2+x) for x in (-.12,.13)],1); add(o.m,env(y,.002,.05),o.t(r,h),.26)
    V=[(0,2,69),(2,1,69),(3,2,72),(6,2,69),(8,1,67),(10,2,69),(14,2,64), (16,2,69),(18,1,69),(19,2,72),(22,2,76),(24,1,74),(26,2,72),(30,2,69)]
    o.mel(lambda n,d,**k: voxchop(n,d*.8),V,max(0,I-2),N,.34,bus=o.wet); o.m=rev(o.m,1,.16)+rev(o.wet,1.1,.3)*auto(o.L,[(0,.5),(o.t(dr),.6),(o.t(dr)+.01,1)])
    o.b8([(0,3,33),(4,3,33),(8,2.5,33),(11,2.5,33),(14,2,33),(32,3,29),(36,3,29),(40,2.5,29),(43,2.5,29),(46,2,29),(64,3,31),(68,3,31),(72,2.5,31),(75,2.5,31),(78,2,31),(96,3,28),(100,3,28),(104,2.5,28),(107,2.5,28),(110,2,28)]+[(a+16,d,n) for a,d,n in [(0,3,33),(4,3,33),(8,2.5,33),(11,2.5,33),(14,2,33),(32,3,29),(36,3,29),(40,2.5,29),(43,2.5,29),(46,2,29),(64,3,31),(68,3,31),(72,2.5,31),(75,2.5,31),(78,2,31),(96,3,28),(100,3,28),(104,2.5,28),(107,2.5,28),(110,2,28)]],dr,N,2.6,2.5)
    o.pat(LOWK,'9...9...9..9..9.',dr,N,1,kick=True); o.pat(CL,'....9.......9...',dr,N,.7); o.pat(CL,'..............6. ...........5.65.',dr,N,.5,.2); o.pat(HH,'..8...8...8...8.',dr,N,.4,.2); o.pat(SQK,'..7..7....7..7.. ..7..7...7.7..7.',dr,N,.36,-.35)
    o.pat(rev(bl,1,.2),'9...9...9..9..9.',I,dr-1,.9); o.pat(rev(bl,1,.2),'9.......9.......',0,I,.9); o.pat(CL,'....7.......7...',min(1,I),dr-1,.4); o.pat(SQK,'..5..5....5..5..',I,dr-1,.22,-.35); o.pat(HH,'..6...6...6...6.',max(0,I-1),dr-1,.22,.2)
    o.chant(hey,(4,12),dr+o.post//2,N,.32); o.lift(.45); o.end(name,(.85,.5,.6,1))
# ————— 4. PLAYGROUND : rap new-yorkais, grosse batterie, basse ronde, scratch
def play(intro,drop,name):
    o=Song(92,intro,drop,4); dr,N,I=o.dr,o.N,o.I; SG=.28
    R0=[(0,2,45),(3,1,45),(6,2,48),(10,1,43),(11,2,45),(14,2,40), (16,2,45),(19,1,45),(22,2,48),(26,2,50),(29,3,51)]
    def rb(n,d,**k):
        m=int((d+.05)*SR); s=np.arange(m)/SR; y=asaw(np.full(m,f_(n)),500+1700*np.exp(-s*12),.4,24)+.8*np.sin(2*np.pi*f_(n)*s); y=np.tanh(1.8*y)*np.minimum(1,s/.004)*np.minimum(1,(s[-1]-s)/.04); return np.stack([y,y],1)*.6
    o.mel(rb,[(a+(SG if a%2 else 0),d,n) for a,d,n in R0],0,N,.72)
    st=lambda n,d,**k: sum(pluck(n+x,.16,c0=4200,c1=900,det=.08,res=.3) for x in (0,3,7,10))*.5
    o.mel(st,[(4,1,69),(7.28,1,69),(20,1,69),(23.28,1,72),(28,1,67)],dr,N,.6); org=lambda n,d,**k: env(np.stack([sum(np.sin(2*np.pi*f_(n)*h*np.arange(int(d*SR))/SR)*a for h,a in ((1,1),(2,.6),(3,.4),(4,.25)))]*2,1),.01,.05)*.25
    o.mel(org,[(0,14,69),(0,14,72),(0,14,76),(16,14,67),(16,14,72),(16,14,74)],I,N,.32); o.m=rev(o.m,.9,.14)
    BK=Z(.5); add(BK,smp('drum_heavy_kick'),0,1); add(BK,smp('bd_ada'),0,.5); add(BK,smp('bd_808')[:int(.2*SR)],0,.4); BK=nz(sat(BK,2.4)); BS=Z(.5); add(BS,smp('drum_snare_hard'),0,1); add(BS,smp('sn_dub'),0,.5); add(BS,CL,0,.4); BS=nz(sat(BS,2))
    o.pat(BK,'9......7..9..... 9..7...7..9.....',dr,N,1,kick=True,swing=SG); o.pat(BS,'....9..3.3..9... ....9..3.3..9..5',dr,N,1,swing=SG); o.pat(HH,'9.7.9.7.9.7.9.7.',dr,N,.42,.2); o.pat(HH,'...4...4...4...4',dr,N,.3,.2,swing=SG); o.pat(OH,'..............6.',dr,N,.4,-.2)
    o.pat(rev(bl,.9,.2),'9......7..9.....',0,dr-1,.7,swing=SG); o.pat(RIM,'....8.......8...',0,I,.5); o.pat(CL,'....8.......8...',I,dr-1,.6); o.pat(HH,'6.4.6.4.6.4.6.4.',max(0,I-1),dr-1,.24,.2); o.pat(SQK,'......5.........',0,N,.2,.4)
    vh=nz(smp('vinyl_hiss')[:int(1.5*SR)]); [add(o.d,vh,k*1.4,.02) for k in range(int(o.L/1.4))]
    # scratch : souffle de voix « ah » joué en avant/en arrière
    a0=nz(crowd('a',.3,n=6,bend=-1,note=57,seed=3)); 
    def scr(pt): 
        out=[]; 
        for d,a,b in pt: m=int(d*SR); s=np.linspace(0,1,m); i=(a+(b-a)*(3*s*s-2*s**3))*.28*SR; out.append(np.stack([np.interp(i,np.arange(len(a0)),a0[:,c]) for c in (0,1)],1)*np.minimum(1,np.minimum(s,1-s)*14)[:,None])
        return nz(hp(np.concatenate(out),350))
    q=o.b/4; s1=scr([(q,0,.8),(q*.5,.8,.2),(q*.5,.2,.7),(q,.7,0)]); s2=scr([(q*.5,0,.6),(q*.5,.6,0),(q*.5,0,.6),(q*.5,.6,0),(q*2,0,1)])
    for r in range(I,N): 
        if r!=dr-1: add(o.v,[s1,s2][r%2],o.t(r,[12,8][r%2]),.24 if r>=dr else .15,.25)
    o.chant(hey,(4,12),dr,N,.3); o.chant(hey,(4,12),I,dr-1,.15); o.lift(.4); o.end(name,(.9,.6,.62,1),depth=.35,intro_lp=1100,pre=.6)
# ————— 5. ARÈNE ÉLECTRO : trap de festival, accords énormes, basse qui grogne
def elec(intro,drop,name):
    o=Song(150,intro,drop,5); dr,N,I=o.dr,o.N,o.I
    ch=[(52,59,64,67,71),(48,55,64,67,72),(55,59,62,67,74),(50,57,62,66,69)]
    A=[(0,2,76),(3,2,79),(6,2,83),(8,2,81),(11,2,79),(14,2,74), (16,2,76),(19,2,79),(22,2,84),(24,2,83),(27,2,79),(30,2,78)]
    o.mel(pluck,A,0,N,.5)
    for r in range(0,N):
        q=ch[r//2%4]; m=int(o.bar*SR); s=np.arange(m)/SR; pr=r/dr; c0=350+(4500*max(0,(r-I)/o.bu)**1.5 if r>=I else 0); c1=350+(4500*max(0,(r+1-I)/o.bu)**1.5 if r>=I else 0); cut=np.linspace(c0,c1,m) if r<dr else np.full(m,9000.)
        if r<dr or (r-dr)%2==0 or True:
            for k,n in enumerate(q):
                y=np.stack([sum(asaw(np.full(m,f_(n+x)),cut,.2 if r<dr else 0,26,ph=x*7+k*.3) for x in xs) for xs in ((-.17,.05),(-.06,.18))],1)
                if r>=dr: gt=np.zeros(m); [gt.__setitem__(slice(int(a*o.b/4*SR),int((a+w)*o.b/4*SR)),1) for a,w in ((0,3.2),(6,1.6),(10,2.6),(14,1.6))]; gt=np.convolve(gt,np.ones(200)/200,'same'); y*=gt[:,None]
                add(o.m,env(y,.004,.02),o.t(r),.15 if r>=dr else .11)
    o.m=rev(o.m,1.4,.2)
    # grognement : filtre qui bat au rythme, deux dents de scie désaccordées, saturé
    root=[28,24,31,26]
    for r in range(dr,N):
        m=int(o.bar*SR); s=np.arange(m)/SR; n=root[(r-dr)//2%4]+12; st=s/(o.b/4); rate=np.where(st<8,1/3,np.where(st<12,1/2,1)); lfo=.5-.5*np.cos(2*np.pi*np.cumsum(rate/(o.b/4))/SR); cut=140+2600*lfo**1.8; f=np.full(m,f_(n)); y=asaw(f,cut,1.4,50)+asaw(f*1.006,cut,1.4,50,ph=.3); y=np.tanh(2.6*y)
        on=((st%16)>=4)&~((st%16>=8)&(st%16<8.6)); g=np.convolve(on.astype(float),np.ones(300)/300,'same'); y=np.stack([y,np.roll(y,int(.009*SR))],1)*g[:,None]; add(o.m,hp(y,120),o.t(r),.34)
    B=[(0,5,28),(6,4,28),(10,5,28),(16,5,28),(22,4,28),(26,6,28,31)]; o.b8([(a+32*k,d,q[0]+root[k]-28,*([q[1]+root[k]-28] if len(q)>1 else [])) for k in range(4) for a,d,*q in B],dr,N,2.6)
    o.pat(LOWK,'9.....7...9..... 9.....7...7..7..',dr,N,1,kick=True); o.pat(TRSN,'........9.......',dr,N,1.05); o.pat(SN,'........9.......',dr,N,.5); o.pat(HH,'9.7.9.7.9.7.9777',dr,N,.36,.2); o.pat(OH,'....6.......6...',dr,N,.3,-.3)
    o.pat(rev(bl,1.2,.25),'9.....7...9.....',0,I,.9); o.pat(LOWK,'9...9...9...9...',I,dr-1,.6,kick=True); o.pat(CL,'....7.......7...',I,dr-1,.5); o.pat(CL,'........7.......',min(1,I),I,.4); o.pat(HH,'..6...6...6...6.',max(0,I-1),dr-1,.24,.2)
    o.chant(hey,(8,),dr,N,.36); o.chant(hey,(4,12),I,dr-1,.2); o.lift(.55); o.end(name,(.9,.52,.6,1),depth=.7)
ALL=dict(trap=(trap,8,16),drill=(drill,8,16),jersey=(jersey,8,16),playground=(play,4,12),electro=(elec,8,16))
if __name__=='__main__':
    for n in sys.argv[1:] or ALL: f,i,d=ALL[n]; f(i,d,n)
