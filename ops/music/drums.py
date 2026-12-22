# Batterie, public et sons de salle communs aux styles
from kit import *
def bp(x): return hp(lp(x,3800,1),700,1)
def nz(x): return x/np.abs(x).max()
def clapm(n=5,sp=.011,g=1):
    y=Z(.5)
    for k in range(n): add(y,env(bp(smp('perc_snap')),.0003,.05),k*sp*R.uniform(.7,1.3),R.uniform(.6,1),R.uniform(-.7,.7))
    return nz(rev(y,.9,.3))
K=Z(.6); add(K,smp('drum_heavy_kick'),0,1); add(K,smp('bd_808'),0,.6); add(K,smp('bd_haus')[:int(.05*SR)],0,.4)
SN=Z(.7); add(SN,smp('sn_dolf'),0,.7); add(SN,smp('sn_generic'),0,.5); add(SN,smp('drum_snare_hard'),.001,.6)
CL=clapm(); BIGCL=clapm(16,.006)
HH=nz(env(hp(smp('drum_cymbal_closed')[:int(.09*SR)],6500),.0003,.03)); OH=nz(env(hp(smp('drum_cymbal_open')[:int(.35*SR)],5000),.0005,.2))
SQ=nz(dec(BH+'crissement.m4a')); SW=nz(dec(BH+'filet.m4a')); bl=ball(); cy=smp('drum_cymbal_hard'); spl=smp('drum_splash_hard')
_c=smp('misc_cineboom'); _p=int(np.abs(lp(_c,200)).max(1).argmax()); BOOM=nz(env(_c[max(0,_p-int(.004*SR)):],.002,.6)); PRE=nz(env(_c[max(0,_p-int(1.4*SR)):_p],.3,.01))
STOMP=Z(1); add(STOMP,smp('drum_tom_lo_hard'),0,.8); add(STOMP,smp('bd_boom')[:int(.8*SR)],0,.7); add(STOMP,smp('drum_heavy_kick'),0,.7); add(STOMP,bl,.006,.4); STOMP=nz(rev(STOMP,1.3,.3))
hey=nz(rev(crowd('e',.24,bend=-2,seed=4),1.3,.35)); oh=nz(rev(crowd('o',.5,bend=-4,seed=8),1.5,.35))
