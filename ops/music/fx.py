# Bruitages basket → web/public/sfx/{id}.m4a : python3 ops/music/fx.py
from drums import *
def out(n,x): save(master(x),f'{BH}{n}.m4a','128k'); print(n,round(len(x)/SR,2))
rim=lambda f0=1: nz(rev(sum((lambda s:(np.sin(2*np.pi*f*f0*s)*np.exp(-s*q)*a)[:,None]*np.ones((1,2)))(np.arange(int(.9*SR))/SR) for f,a,q in ((412,1,9),(655,.8,11),(1120,.6,14),(1730,.45,18),(2480,.3,24),(3650,.2,30)))+np.pad(smp('perc_impact1')[:int(.12*SR)]*.8,((0,int(.9*SR)-int(.12*SR)),(0,0))),1.2,.3))
x=Z(3.2); add(x,PRE[-int(.45*SR):],0,.4); add(x,BOOM[:int(2.6*SR)],.45,.8); add(x,STOMP,.45,1); add(x,rim(),.45,.4); add(x,roar(2.6,.08),.5,.55); out('dunk',env(x,.001,.4))
x=Z(2.6); add(x,rev(SW,1,.3),0,.9); add(x,smp('bd_boom'),.12,.5); add(x,nz(rev(crowd('o',.9,n=60,bend=3,noise=.6,seed=3),1.6,.4)),.2,.7); add(x,roar(2.2,.2),.3,.3); out('trois-points',env(x,.001,.5))
x=Z(2.2); add(x,STOMP,0,.9); add(x,smp('perc_impact1'),0,.7); add(x,nz(rev(crowd('o',1.1,n=70,bend=-5,noise=.6,seed=12),1.6,.4)),.12,.8); out('contre',env(x,.001,.4))
x=Z(4.6)
for i,g in enumerate((0,1,2)): add(x,bl,i*.5,.7+.1*g); add(x,STOMP,i*.5,.3+.2*g)
s=np.arange(int(1.5*SR))/SR; bz=sum(np.sign(np.sin(2*np.pi*f*s))*a for f,a in ((233,.5),(294,.35),(349,.3)))[:,None]*np.ones((1,2)); add(x,nz(rev(lp(env(bz,.01,.08),2600),2,.5)),1.5,.7); add(x,roar(3,.15),1.6,.7); add(x,BOOM[:int(2*SR)],1.5,.4); out('buzzer-beater',env(x,.001,.5))
x=Z(2.6)
for i in range(2):
    for bt,q in ((0,STOMP),(.25,STOMP),(.5,BIGCL)): add(x,q,(i*1+bt)*1.25*.95,.9)
out('tribune',env(x,.001,.3))
x=Z(4); add(x,roar(3.9,.25),0,1); out('foule',env(x,.05,.6))
x=Z(2.4); add(x,riser(1.9,250,9500),0,.8); add(x,STOMP,1.9,1); add(x,BOOM[:int(.5*SR)],1.9,.6); out('montee-impact',env(x,.001,.2))
