# Outils de son : échantillons Sonic Pi (domaine public, CC0) et synthèse. Paquets : numpy, ffmpeg, sonic-pi-samples
import numpy as np, subprocess, os, functools
SR=44100; SP='/usr/share/sonic-pi/samples/'; ROOT=os.path.abspath(os.path.dirname(__file__)+'/../..'); BH=ROOT+'/web/public/sfx/'
R=np.random.default_rng(7)
def dec(p):
    r=subprocess.run(['ffmpeg','-v','error','-i',p,'-f','f32le','-ac','2','-ar',str(SR),'-'],capture_output=True,check=True).stdout
    return np.frombuffer(r,np.float32).reshape(-1,2).astype(np.float64)
@functools.lru_cache(None)
def smp(n):
    x=dec(n if '/' in n else SP+n+'.flac').copy(); return x/np.abs(x).max()
def Z(t): return np.zeros((int(t*SR),2))
def add(d,s,t,g=1,pan=0):
    i=int(round(t*SR)); 
    if i<0 or i>=len(d): return d
    n=min(len(s),len(d)-i); d[i:i+n]+=s[:n]*g*np.array([min(1,1-pan),min(1,1+pan)]); return d
def eq(x,f):
    """filtre par une courbe de gain f(freq)"""
    n=len(x)+SR//4; X=np.fft.rfft(x,n,axis=0); fr=np.fft.rfftfreq(n,1/SR); return np.fft.irfft(X*f(fr)[:,None],n,axis=0)[:len(x)]
lp=lambda x,c,o=2: eq(x,lambda f:1/np.sqrt(1+(f/c)**(2*o)))
hp=lambda x,c,o=2: eq(x,lambda f:1/np.sqrt(1+(c/np.maximum(f,1))**(2*o)))
def shelf(x,c,db): return eq(x,lambda f:1+(10**(db/20)-1)/(1+(c/np.maximum(f,1))**4))
def env(x,a,r):
    n=len(x); t=np.arange(n)/SR; e=np.minimum(1,t/max(a,1e-4))*np.minimum(1,(n/SR-t)/max(r,1e-4)); return x*e[:,None]
def pitch(x,s):
    k=2**(s/12); i=np.arange(0,len(x)-1,k); return np.stack([np.interp(i,np.arange(len(x)),x[:,c]) for c in (0,1)],1)
@functools.lru_cache(None)
def ir(sec,bright):
    n=int(sec*1.3*SR); t=np.arange(n)/SR; x=np.random.default_rng(3).normal(size=(n,2))*np.exp(-6.9*t/sec)[:,None]; x=hp(lp(x,bright,1),220,2); x[:int(.012*SR)]*=.2; return x/np.sqrt((x**2).sum(0).mean())
def rev(x,sec=1.8,wet=.25,bright=5000):
    h=ir(sec,bright); n=len(x)+len(h); y=np.fft.irfft(np.fft.rfft(x,n,axis=0)*np.fft.rfft(h,n,axis=0),n,axis=0)[:len(x)]; return x+y*wet
def sat(x,g): return np.tanh(x*g)/np.tanh(g)
FO={'e':[(560,1,90),(1750,.55,140),(2500,.3,200),(3400,.12,260)],'o':[(480,1,80),(880,.6,110),(2500,.14,220),(3300,.07,260)],'a':[(760,1,110),(1250,.7,130),(2600,.3,220),(3500,.12,280)]}
def crowd(vow,dur,f0=(105,235),n=40,bend=-3,noise=.5,seed=5,note=None,a=.03,r=.18):
    """foule synthétisée : n voix désaccordées à travers des formants"""
    g=np.random.default_rng(seed); m=int((dur+.35)*SR); y=np.zeros((m,2)); s=np.arange(m)/SR
    for k in range(n):
        f=(g.uniform(*f0) if note is None else 440*2**((note+g.choice([-12,0,0,0,12],p=[.35,.2,.2,.15,.1])-69+g.normal(0,.22))/12)); t0=abs(g.normal(0,.022)); d=dur*g.uniform(.85,1.15)
        q=np.clip((s-t0)/d,0,1); ff=f*2**((bend*q**1.6+.25*np.sin(2*np.pi*g.uniform(4.5,6.5)*s+g.random()*6)*q)/12)*(1+.012*np.interp(s,np.arange(0,dur+1,.02),g.normal(size=len(np.arange(0,dur+1,.02)))))
        p=np.cumsum(ff)/SR+g.random(); w=(2*(p%1)-1)+noise*g.normal(size=m)*.6; e=np.clip((s-t0)/a,0,1)*np.clip((t0+d-s)/r+1,0,1)*(s>t0); pan=g.uniform(-.8,.8); y+=(w*e)[:,None]*np.array([1-pan,1+pan])
    sh=1+g.normal(0,.0); y=eq(y,lambda f:sum(A*np.exp(-.5*((f-c)/(b*1.3))**2) for c,A,b in FO[vow])+.012); return y/np.abs(y).max()
def roar(dur,peak=.4,seed=9):
    g=np.random.default_rng(seed); m=int(dur*SR); s=np.arange(m)/m; x=g.normal(size=(m,2)); x=eq(x,lambda f:np.exp(-.5*((f-850)/420)**2)+.6*np.exp(-.5*((f-1700)/600)**2)+.25*np.exp(-.5*((f-3000)/900)**2)+.02)
    am=1+.25*np.stack([np.interp(np.arange(m)/SR,np.arange(0,dur+1,.06),g.normal(size=len(np.arange(0,dur+1,.06)))) for _ in (0,1)],1); e=np.where(s<peak,(s/peak)**1.5,np.maximum(0,np.cos(np.maximum(0,s-peak)/(1-peak)*np.pi/2))**1.2); x*=am*e[:,None]
    x/=np.abs(x).max(); v=Z(dur)
    for _ in range(int(dur*14)): t=g.beta(2,3)*dur*.85; q=crowd(g.choice(['o','a','e']),g.uniform(.3,.9),n=3,bend=g.uniform(-4,5),seed=int(g.integers(1e6)),f0=(140,380)); add(v,q,t,g.uniform(.05,.2),g.uniform(-.8,.8))
    v*=np.interp(np.linspace(0,1,len(v)),np.linspace(0,1,m),e)[:,None]; y=rev(x*.7+v,1.6,.3); return y/np.abs(y).max()
def riser(d,f0=300,f1=9000,seed=2):
    g=np.random.default_rng(seed); m=int(d*SR); x=g.normal(size=(m,2)); o=np.zeros((m,2)); K=12
    for k in range(K): c=f0*(f1/f0)**(k/(K-1)); q=np.linspace(0,1,m)*(K-1)-k; o+=eq(x,lambda f:np.exp(-.5*(np.log2(np.maximum(f,1)/c)/.45)**2))*np.clip(1-abs(q),0,1)[:,None]/np.sqrt(c/1000)
    s=np.linspace(0,1,m); ph=2*np.pi*np.cumsum(110*2**(s*3))/SR; o/=np.abs(o).max(); o=o+.22*np.tanh(3*np.sin(ph))[:,None]; return o*(s**2)[:,None]/np.abs(o).max()
def duck(L,times,depth=.6,rel=.22):
    g=np.ones(int(L*SR)); s=np.arange(int(rel*SR))/(rel*SR); c=1-depth*(1-s)**2
    for t in times: i=int(t*SR); n=min(len(c),len(g)-i); g[i:i+n]=np.minimum(g[i:i+n],c[:n]) if n>0 else 0
    return g[:,None]
def auto(L,pts):
    t=np.arange(int(L*SR))/SR; return np.interp(t,[p[0] for p in pts],[p[1] for p in pts])[:,None]
def ball(g=1):
    """rebond sur le parquet : grave + peau + salle"""
    x=dec(BH+'ballon.m4a')[:int(.36*SR)]; x=env(x/np.abs(x).max(),.0005,.12); y=Z(.5); add(y,x,0,.8); add(y,env(lp(smp('drum_tom_lo_hard'),900)[:int(.35*SR)],.0005,.2),0,.55); return y*g
def master(x):
    """niveau commun à tous les fichiers : saturation douce puis limiteur"""
    x=hp(x,28,3); x/=np.percentile(np.abs(x),99.9); x=np.tanh(x*.95)
    r=subprocess.run(['ffmpeg','-v','error','-f','f32le','-ac','2','-ar',str(SR),'-i','-','-af','alimiter=limit=0.89:attack=3:release=80:level=false','-f','f32le','-'],input=x.astype(np.float32).tobytes(),capture_output=True,check=True).stdout
    return np.frombuffer(r,np.float32).reshape(-1,2).copy()
def save(x,path,rate='160k'):
    subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ac','2','-ar',str(SR),'-i','-','-c:a','aac','-b:a',rate,'-map_metadata','-1','-movflags','+faststart',path],input=x.astype(np.float32).tobytes(),check=True)
