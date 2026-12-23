# Sound design: paw tap, whoosh, card flips, soft landings, one chime. Times mirror film.py.
import numpy as np
from scipy.signal import butter,sosfilt,fftconvolve
from scipy.io import wavfile
SR=48000; N=SR*10; L=np.zeros(N+SR); R=np.zeros(N+SR); rng=np.random.default_rng(3)
def bp(x,a,b,o=2): return sosfilt(butter(o,[a,b],'band',fs=SR,output='sos'),x)
def put(x,t,g=1,pan=0):
    i=int(t*SR); x=x[:len(L)-i]; L[i:i+len(x)]+=x*g*np.sqrt((1-pan)/2); R[i:i+len(x)]+=x*g*np.sqrt((1+pan)/2)
def T(d): return np.arange(int(d*SR))/SR
def thud(f,d,n=.3):
    t=T(d*5); return np.sin(2*np.pi*(f*t+f*.35*.02*(1-np.exp(-t/.02))))*np.exp(-t/d)*np.minimum(t/.002,1)+n*bp(rng.normal(size=len(t)),300,1800)*np.exp(-t/(d*.35))
def flip(p):
    t=T(.30); n=rng.normal(size=len(t)); air=bp(n,900*p,3800*p)*np.exp(-((t-.10)/.05)**2)*.55
    s=np.zeros(len(t)); u=np.maximum(t-.17,0); on=t>=.17
    s+=on*bp(n,1800*p,7000)*np.exp(-u/.006)*1.3+on*np.sin(2*np.pi*620*p*u)*np.exp(-u/.018)*.45+on*np.sin(2*np.pi*210*p*u)*np.exp(-u/.03)*.4
    return air+s
HOP=.38; TF=[4.30+HOP*k for k in range(8)]; TP=[4.42+HOP*k for k in range(9)]; CATCH=TP[-1]+.24; PX=[0,.5,1.15,1.5,1.3,.45,-.5,0]
put(bp(rng.normal(size=int(.25*SR)),1200,4000)*np.hanning(int(.25*SR)),.33,.035)          # fur against the card
put(thud(190,.035,.5),2.12,.50,.12); put(thud(420,.018,.2),2.125,.16,.12)                    # paw tap
t=T(1.5); n=rng.normal(size=len(t)); w=np.zeros(len(t)); e=np.exp(-((t-.75)/.30)**2)          # warm whoosh
for a,b,c,s in ((140,420,.70,.32),(350,900,.80,.24),(800,2000,.88,.17)): w+=bp(n,a,b)*np.exp(-((t-c)/s)**2)
put(w,2.15,.34); u=T(.9); put(np.sin(2*np.pi*np.cumsum(220+180*np.minimum(u/.6,1))/SR)*np.sin(np.pi*u/.9)**2,2.45,.045)
put(flip(.62),4.26-.17,.42); put(thud(95,.07,.25),4.26,.45)                                   # big white card
sc=[1,1.06,1.12,1.19,1.26,1.33,1.41]
for k in range(7): put(flip(sc[k]),TF[k+1]-.17,.36,PX[k+1]*.22)
for k in range(9): put(thud(120,.045,.12),TP[k],.20+(.12 if k==8 else 0),(PX[k-1] if k>1 else 0)*.2)
for k in range(8): q=T(.10); put(np.sin(2*np.pi*(500+20*k+900*q)*q)*np.sin(np.pi*q/.1)**2,TF[k]+.01,.035,PX[k]*.2)
put(thud(230,.03,.3),CATCH,.16)
t=T(2.2); ch=sum(g*np.sin(2*np.pi*f*t)*np.exp(-t/d) for f,g,d in ((1318.5,1,.75),(1975.5,.45,.6),(2637,.35,.42),(3951,.12,.22),(5274,.06,.12)))*np.minimum(t/.003,1)
put(ch,8.0,.20)
ir=T(.9); irn=lambda:bp(rng.normal(size=len(ir)),250,6000)*np.exp(-ir/.20)*.012
out=[]
for x in (L,R): out.append((x+fftconvolve(x,irn())[:len(x)]*.55)[:N])
x=np.stack(out,1); x*=np.minimum(1,(N-np.arange(N))/(.25*SR))[:,None]; x*=10**(-3/20)/np.abs(x).max(); wavfile.write('sound.wav',SR,(x*32767).astype(np.int16))
