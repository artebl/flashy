import bpy, sys, json, re, math, os, time
import numpy as np
from mathutils import Matrix, Vector, Euler
from skimage.measure import marching_cubes
from skimage.morphology import medial_axis
from skimage.draw import polygon2mask
from scipy.ndimage import gaussian_filter
from scipy.interpolate import CubicSpline, PchipInterpolator, RegularGridInterpolator
from PIL import Image
import argparse
ap=argparse.ArgumentParser()
ap.add_argument('--frames',default='0'); ap.add_argument('--w',type=int,default=540); ap.add_argument('--spp',type=int,default=24)
ap.add_argument('--out',default='out'); ap.add_argument('--fur',type=float,default=1.0); ap.add_argument('--th',type=int,default=2); ap.add_argument('--noblur',action='store_true')
A=ap.parse_args()
HERE=os.path.dirname(os.path.abspath(__file__)); REPO=os.path.join(HERE,'..','..')
FPS=60; N=600; rng=np.random.default_rng(7)
def lin(h):
    c=np.array([int(h[i:i+2],16) for i in (1,3,5)])/255.; return np.where(c<=.04045,c/12.92,((c+.055)/1.055)**2.4)
ORANGE,DARK,BROWN,CREAM,GOLD,JACKET,INK=[lin(x) for x in ('#DE6B2A','#B34A12','#5A2A10','#FFF3DC','#F0B232','#A30A04','#2E1300')]
def ss(a,b,x): x=np.clip((x-a)/(b-a),0,1); return x*x*x*(x*(6*x-15)+10)
def sm(a,b,x): x=np.clip((x-a)/(b-a),0,1); return x*x*(3-2*x)
def pulse(t,a,b): return math.sin(math.pi*min(max((t-a)/(b-a),0),1))
def lerp(a,b,k): return a+(b-a)*k

# ------------------------------------------------------------ scene
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene; col=sc.collection
sc.render.engine='CYCLES'; sc.cycles.device='CPU'; cy=sc.cycles
cy.samples=A.spp; cy.use_adaptive_sampling=True; cy.adaptive_threshold=.03; cy.adaptive_min_samples=6
cy.use_denoising=True; cy.denoiser='OPENIMAGEDENOISE'; cy.denoising_input_passes='RGB_ALBEDO_NORMAL'
cy.max_bounces=4; cy.diffuse_bounces=2; cy.glossy_bounces=2; cy.transmission_bounces=0; cy.sample_clamp_indirect=4; cy.seed=1
cy.caustics_reflective=False; cy.caustics_refractive=False
sc.render.resolution_x=A.w; sc.render.resolution_y=A.w*16//9; sc.render.fps=FPS; sc.render.film_transparent=True
sc.render.use_motion_blur=not A.noblur; sc.render.motion_blur_shutter=.5
sc.render.use_persistent_data=False
sc.view_settings.view_transform='Standard'; sc.render.image_settings.file_format='OPEN_EXR'; sc.render.image_settings.color_mode='RGBA'; sc.render.image_settings.color_depth='16'
sc.render.threads_mode='FIXED'; sc.render.threads=A.th; sc.frame_start=0; sc.frame_end=N-1

def mat(name,color=None,attr=None,rough=.5,spec=.5,coat=0,sheen=0,emis=0,bump=None,hair=False):
    m=bpy.data.materials.new(name); m.use_nodes=True; nt=m.node_tree; b=nt.nodes['Principled BSDF']
    b.inputs['Roughness'].default_value=rough; b.inputs['Specular IOR Level'].default_value=spec
    b.inputs['Coat Weight'].default_value=coat; b.inputs['Coat Roughness'].default_value=.12
    b.inputs['Sheen Weight'].default_value=sheen; b.inputs['Sheen Roughness'].default_value=.45
    if color is not None:
        c=(*map(float,color),1); b.inputs['Base Color'].default_value=c
        if emis: b.inputs['Emission Color'].default_value=c
    if attr:
        a=nt.nodes.new('ShaderNodeAttribute'); a.attribute_name=attr; nt.links.new(a.outputs['Color'],b.inputs['Base Color'])
        if emis: nt.links.new(a.outputs['Color'],b.inputs['Emission Color'])
    b.inputs['Emission Strength'].default_value=emis
    if bump=='cloth':
        tc=nt.nodes.new('ShaderNodeTexCoord'); mx=None; hs=[]
        for d in ('X','Z'):
            w=nt.nodes.new('ShaderNodeTexWave'); w.bands_direction=d; w.inputs['Scale'].default_value=26; w.inputs['Distortion'].default_value=.6
            nt.links.new(tc.outputs['Object'],w.inputs['Vector']); hs.append(w)
        ad=nt.nodes.new('ShaderNodeMath'); nt.links.new(hs[0].outputs[1],ad.inputs[0]); nt.links.new(hs[1].outputs[1],ad.inputs[1])
        bp=nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value=.35; bp.inputs['Distance'].default_value=.006
        nt.links.new(ad.outputs[0],bp.inputs['Height'])
        ns=nt.nodes.new('ShaderNodeTexNoise'); ns.inputs['Scale'].default_value=3.2; nt.links.new(tc.outputs['Object'],ns.inputs['Vector'])
        b2=nt.nodes.new('ShaderNodeBump'); b2.inputs['Strength'].default_value=.5; b2.inputs['Distance'].default_value=.06
        nt.links.new(ns.outputs[0],b2.inputs['Height']); nt.links.new(bp.outputs[0],b2.inputs['Normal']); nt.links.new(b2.outputs[0],b.inputs['Normal'])
    return m
M_FUR=mat('fur',attr='Col',rough=.55,spec=.25); M_SKIN=mat('skin',attr='Col',rough=.8,spec=.1)
M_CLOTH=mat('cloth',JACKET,rough=.7,spec=.25,sheen=.35,bump='cloth'); M_GOLD=mat('gold',GOLD,rough=.38,spec=.6,sheen=.1)
M_WHITE=mat('eyew',lin('#FFFEF8'),rough=.2,spec=.4,coat=.3); M_INK=mat('ink',INK*.6,rough=.16,spec=.35); M_LID=mat('lid',INK,rough=.45)
M_HI=mat('hi',(1,1,1),emis=1.0); M_MOUTH=mat('mouth',attr='Col',rough=.35)
M_FLAME=mat('flame',attr='Col',rough=.38,spec=.35,emis=.55); M_GLYPH=mat('glyph',lin('#A80C04'),rough=.5,spec=.2)
def cardmat(n,h): return mat(n,lin(h),rough=.36,spec=.32)

def empty(name,parent=None):
    o=bpy.data.objects.new(name,None); col.objects.link(o); o.parent=parent; o.rotation_mode='XYZ'; return o
def fill(me,v,f,smooth=True):
    v=np.asarray(v,np.float32); f=np.asarray(f,np.int32); me.clear_geometry()
    me.vertices.add(len(v)); me.vertices.foreach_set('co',v.ravel()); k=f.shape[1]
    me.loops.add(f.size); me.loops.foreach_set('vertex_index',f.ravel()); me.polygons.add(len(f))
    me.polygons.foreach_set('loop_start',np.arange(0,f.size,k,dtype=np.int32))
    me.polygons.foreach_set('use_smooth',np.full(len(f),smooth)); me.update(calc_edges=True)
def setcol(me,c,dom='POINT'):
    a=me.attributes.get('Col') or me.attributes.new('Col','FLOAT_COLOR',dom)
    a.data.foreach_set('color',np.c_[c,np.ones(len(c))].astype(np.float32).ravel())
def mesh(name,v,f,m,parent=None,c=None):
    me=bpy.data.meshes.new(name); fill(me,v,f); me.materials.append(m)
    if c is not None: setcol(me,c)
    o=bpy.data.objects.new(name,me); col.objects.link(o); o.parent=parent; o.rotation_mode='XYZ'; return o
def curves(name,parent):
    c=bpy.data.hair_curves.new(name); c.materials.append(M_FUR); o=bpy.data.objects.new(name,c); col.objects.link(o); o.parent=parent; return o
def fillcurves(c,P,R,C):   # P: n,k,3
    n,k,_=P.shape
    if len(c.curves)!=n: c.add_curves([k]*n)
    c.attributes['position'].data.foreach_set('vector',P.astype(np.float32).ravel())
    r=c.attributes.get('radius') or c.attributes.new('radius','FLOAT','POINT'); r.data.foreach_set('value',R.astype(np.float32).ravel())
    a=c.attributes.get('Col') or c.attributes.new('Col','FLOAT_COLOR','CURVE'); a.data.foreach_set('color',np.c_[C,np.ones(n)].astype(np.float32).ravel()); c.update_tag()
def sphere(nu=48,nv=24):
    u=np.linspace(0,2*np.pi,nu,endpoint=False); v=np.linspace(0,np.pi,nv+1)
    V=np.array([[np.sin(b)*np.cos(a),np.sin(b)*np.sin(a),np.cos(b)] for b in v for a in u])
    F=[[j*nu+i,(j+1)*nu+i,(j+1)*nu+(i+1)%nu,j*nu+(i+1)%nu] for j in range(nv) for i in range(nu)]; return V,np.array(F)
SV,SF=sphere()
def ellipsoid(name,c,r,m,parent): return mesh(name,SV*np.array(r)+np.array(c),SF,m,parent)
def tube(P,R,nu=16):   # swept tube with rounded ends; P k,3
    P=np.asarray(P,float); R=np.broadcast_to(np.asarray(R,float),(len(P),)).copy()
    T=np.gradient(P,axis=0); T/=np.linalg.norm(T,axis=1,keepdims=True)+1e-9
    a=np.linspace(0,np.pi/2,6)[:-1]
    P=np.r_[[P[0]-T[0]*R[0]*np.cos(x) for x in a],P,[P[-1]+T[-1]*R[-1]*np.cos(x) for x in a[::-1]]]
    T=np.r_[[T[0]]*5,T,[T[-1]]*5]; R=np.r_[[R[0]*np.sin(x)+1e-4 for x in a],R,[R[-1]*np.sin(x)+1e-4 for x in a[::-1]]]
    u=np.cross(T[0],[0.13,1,.21]); u/=np.linalg.norm(u); U=[]
    for t in T: u=u-t*np.dot(u,t); u/=np.linalg.norm(u); U.append(u)
    U=np.array(U); W=np.cross(T,U); an=np.linspace(0,2*np.pi,nu,endpoint=False)
    V=P[:,None]+R[:,None,None]*(np.cos(an)[None,:,None]*U[:,None]+np.sin(an)[None,:,None]*W[:,None])
    k=len(P); F=[[j*nu+i,j*nu+(i+1)%nu,(j+1)*nu+(i+1)%nu,(j+1)*nu+i] for j in range(k-1) for i in range(nu)]
    return V.reshape(-1,3),np.array(F)
def smin(a,b,k): h=np.clip(.5+.5*(b-a)/k,0,1); return b*(1-h)+a*h-k*h*(1-h)
def ell(p,c,r): q=(p-np.array(c))/np.array(r); l=np.linalg.norm(q,axis=-1); g=np.linalg.norm(q/np.array(r),axis=-1)+1e-9; return l*(l-1)/g
def cone(p,a,b,ra,rb):
    a=np.array(a);b=np.array(b); h=np.clip(((p-a)@(b-a))/np.dot(b-a,b-a),0,1); return np.linalg.norm(p-a-h[...,None]*(b-a),axis=-1)-(ra+(rb-ra)*h)
def grid(lo,hi,h):
    ax=[np.arange(a,b+h,h) for a,b in zip(lo,hi)]; return np.stack(np.meshgrid(*ax,indexing='ij'),-1)
def iso(sdf,lo,hi,h):
    d=sdf(grid(lo,hi,h)); v,f,_,_=marching_cubes(d,0,spacing=(h,)*3); return v+np.array(lo),f[:,::-1]
def grad(sdf,p,e=2e-3):
    g=np.stack([sdf(p+np.eye(3)[i]*e)-sdf(p-np.eye(3)[i]*e) for i in range(3)],-1); return g/(np.linalg.norm(g,axis=-1,keepdims=True)+1e-9)
def sample(v,f,n):
    a,b,c=v[f[:,0]],v[f[:,1]],v[f[:,2]]; ar=np.linalg.norm(np.cross(b-a,c-a),axis=1); i=rng.choice(len(f),n,p=ar/ar.sum())
    r=rng.random((n,2)); s=np.sqrt(r[:,:1]); return a[i]*(1-s)+b[i]*s*(1-r[:,1:])+c[i]*s*r[:,1:]
def groom(p,n,flow,L,C,name,parent,lie=.8,rad=.0042,k=5):
    t=flow-n*np.sum(flow*n,-1,keepdims=True); t/=np.linalg.norm(t,axis=-1,keepdims=True)+1e-6
    m=len(p); t+=rng.normal(0,.15,(m,3)); L=(L*rng.uniform(.7,1.15,m))[:,None]
    s=np.linspace(0,1,k); P=np.stack([p-n*.006+L*x*(n*(1-lie*.75*x)*.75+t*lie*(.45+.75*x)) for x in s],1)
    R=np.outer(np.ones(m),rad*(1-s**2*.85)); C=np.clip(C*np.minimum(1.2,1/C.max(1,keepdims=True))*rng.normal(1,.09,(m,1)),0,1)
    o=curves(name,parent); fillcurves(o.data,P,R,C); return o
def nf(n): return int(n*A.fur)

# ------------------------------------------------------------ panda (units: SVG * 0.02, faces -Y)
U=.02
def X(x): return (x-60)*U
def Z(y): return (109-y)*U
tex={k:np.asarray(Image.open(f'{HERE}/{k}.png').convert('RGB'))/255. for k in ('face','ear')}
for k in tex: c=tex[k]; tex[k]=np.where(c<=.04045,c/12.92,((c+.055)/1.055)**2.4)
def texat(k,x,z):
    j=np.clip((x/U+60)*10,0,1199).astype(int); i=np.clip((109-z/U)*10,0,1199).astype(int); return tex[k][i,j]
root=empty('root'); PIV=np.array([0,.02,.74]); head=empty('head',root); H0=-PIV
def headsdf(p):
    q=p.copy(); q[...,0]=np.abs(q[...,0])
    d=ell(q,(0,0,1.29),(.79,.64,.60)); d=smin(d,ell(q,(.36,-.12,1.03),(.42,.42,.30)),.14)
    d=smin(d,ell(q,(0,-.48,.97),(.30,.27,.22)),.10)
    d=smin(d,cone(q,(.62,-.12,1.20),(.94,-.08,1.21),.17,.02),.07); d=smin(d,cone(q,(.55,-.14,1.04),(.87,-.10,.97),.17,.02),.07)
    return d
hv,hf=iso(headsdf,(-1.1,-.95,.55),(1.1,.8,2.0),.03)
gx=np.linspace(-1,1,81); gz=np.linspace(.6,1.95,61); G=np.stack(np.meshgrid(gx,gz,indexing='ij'),-1)
lo=np.full(G.shape[:2],-1.2); hi=np.zeros(G.shape[:2])
for _ in range(20):
    mid=(lo+hi)/2; ins=headsdf(np.stack([G[...,0],mid,G[...,1]],-1))<0; hi=np.where(ins,mid,hi); lo=np.where(ins,lo,mid)
_fy=RegularGridInterpolator((gx,gz),hi,bounds_error=False,fill_value=0)
def fy(x,z): b=np.broadcast_arrays(x,z); return _fy(np.stack(b,-1)).reshape(b[0].shape)
def facecol(p):
    back=sm(-.02,.16,p[:,1])[:,None]; c=texat('face',p[:,0],p[:,2]); under=(p[:,2]<.84)&(p[:,1]>-.25)
    return np.where(under[:,None],DARK,c*(1-back)+ORANGE*back)
mesh('headskin',hv+H0,hf,M_SKIN,head,facecol(hv)*.8)
EX,EZ=.33,Z(43)
p=sample(hv,hf,nf(230000)); n=grad(headsdf,p); ax=np.abs(p[:,0]); front=p[:,1]<0
ed=np.sqrt(((ax-EX)/.20)**2+((p[:,2]-EZ)/.235)**2); nose=np.sqrt((p[:,0]/.12)**2+((p[:,2]-1.095)/.08)**2)
LM=front&(ed<1.0)&(p[:,1]<-.2); lp,ln=p[LM],n[LM]; lf=lp-np.array([0,-.85,1.12])
LIDFUR=groom(lp+H0,ln,lf,np.full(len(lp),.036),facecol(lp),'lidfur',head,lie=1.0)
keep=~(front&((ed<.93)|(nose<.8))); p,n,ax,ed,front=p[keep],n[keep],ax[keep],ed[keep],front[keep]
L=np.full(len(p),.075); L=np.where(front,.06,L); mz=np.sqrt((p[:,0]/.42)**2+((p[:,2]-.93)/.27)**2); L=np.where(front,L*(.38+.62*sm(.6,1.3,mz)),L)
L=np.where(front,L*(.35+.65*sm(1.,1.6,ed)),L); L+=.045*sm(.62,.9,ax); L=np.where(front&(ax<.19)&(p[:,2]>.72)&(p[:,2]<1.02),L*.55,L)
flow=p-np.array([0,-.85,1.12]); flow[:,2]-=.25*sm(.3,.8,ax); flow[:,0]+=np.sign(p[:,0])*.5*sm(.5,.9,ax)
L*=.92; groom(p+H0,n,flow,L,facecol(p),'headfur',head,lie=.97)
# ears
EARP=[]
def earsdf(p):
    d=ell(p,(0,0,0),(.29,.13,.29)); return -smin(-d,ell(p,(0,-.20,-.01),(.22,.16,.22)),.04)
ev,ef=iso(earsdf,(-.35,-.2,-.35),(.35,.2,.35),.02); en=grad(earsdf,ev)
for s in (-1,1):
    c=np.array([s*.62,.06,Z(22)]); pv=np.array([s*.50,.08,Z(32)])
    e=empty(f'ear{s}',head); EARP.append((e,pv+H0)); off=c-pv
    def ecol(q,nn):
        m=(nn[:,1]<.15)[:,None]&((q[:,0]**2+q[:,2]**2)<.235**2)[:,None]
        return np.where(m,texat('ear',(29-60)*U+q[:,0]*(-s),Z(22)+q[:,2]),DARK)
    mesh('earskin',ev+off,ef,M_SKIN,e,ecol(ev,en)*.8)
    q=sample(ev,ef,nf(24000)); qn=grad(earsdf,q); inner=(qn[:,1]<.15)&(q[:,0]**2+q[:,2]**2<.235**2)
    fl=q*np.array([1,.2,1])+np.array([0,0,.05]); fl=np.where(inner[:,None],q*np.array([1,0,1])*.6+np.array([-s*.1,-.08,.1]),fl)
    groom(q+off,qn,fl,np.where(inner,.045,.05),ecol(q,qn),'earfur',e,lie=.8)
# eyes
EYES=[]
for s in (-1,1):
    y=float(fy(np.array(s*EX),np.array(EZ))); e=empty(f'eye{s}',head); loc=np.array([s*EX,y+.035,EZ])+H0; e.rotation_euler=(math.radians(-6),0,math.radians(s*17))
    ellipsoid('sclera',(0,0,0),(.19,.085,.22),M_WHITE,e); pu=empty('pupil',e)
    ellipsoid('iris',(0,0,0),(.135,.075,.165),M_INK,pu); ellipsoid('hi1',(-.045,-.066,.07),(.050,.02,.052),M_HI,pu); ellipsoid('hi2',(.05,-.07,-.055),(.024,.012,.024),M_HI,pu)
    a=np.linspace(-1,1,24); lx=s*EX+a*.16; lz=EZ-.05+(1-a**2)*.13; lid=mesh('lid',*tube(np.c_[lx,fy(lx,lz)-.03,lz]+H0,.036),M_LID,head)
    EYES.append((e,loc,pu,lid,s))
v,f=tube(np.array([[-.075,0,.0],[-.03,-.012,.004],[.03,-.012,.004],[.075,0,0]]),[.045,.055,.055,.045],20)
nv=SV*np.array([.12,.075,.062]); nv[:,0]*=1+.28*np.clip(nv[:,2]/.062,-1,1); ny=float(fy(np.array(0.),np.array(1.09)))
mesh('nose',nv+np.array([0,ny-.02,1.095])+H0,SF,M_INK,head)
mouth=mesh('mouth',SV[:4],[[0,1,2,3]],M_MOUTH,head)
def setmouth(o):
    nu,nw=40,14; a=np.linspace(-1,1,nu); w=.155+.045*o; top=.985-(.075*(1-o)+.018*o)*(1-a**2)+.015*o; hh=(.032+.012*0)*(1-.55*np.abs(a)**6)+.225*o*np.sqrt(np.clip(1-np.abs(a)**2.6,0,1))
    b=np.linspace(0,1,nw)[:,None]; zz=top+.016-b*hh; xx=np.broadcast_to(a*w,zz.shape); yy=fy(xx,zz)-.050+.03*np.clip(np.abs(b-.5)*2,0,1)**8*1.0
    V=np.stack([xx,yy,zz],-1).reshape(-1,3)+H0; F=[[j*nu+i,(j+1)*nu+i,(j+1)*nu+i+1,j*nu+i+1] for j in range(nw-1) for i in range(nu-1)]
    c=INK*(1-min(o*3,1))+lin('#6B140C')*min(o*3,1); C=np.tile(c,(len(V),1)); tz=.985-.225*o*.98
    tg=((xx/(w*.62))**2+((zz-tz)/(.085*o+1e-6))**2<1).ravel()&(o>.25); C[tg]=lin('#EE7563'); fill(mouth.data,V,F); setcol(mouth.data,C)
# body, jacket, feet
body=empty('body',root)
def bodysdf(p): return ell(p,(0,.03,.45),(.46,.40,.40))
bv,bf=iso(bodysdf,(-.6,-.5,0),(.6,.55,.95),.03); mesh('bodyskin',bv,bf,M_SKIN,body,np.tile(ORANGE*.8,(len(bv),1)))
p=sample(bv,bf,nf(26000)); p=p[p[:,2]<.42]; groom(p,grad(bodysdf,p),np.tile([0,0,-1.],(len(p),1)),np.full(len(p),.07),np.where((p[:,2]<.14)[:,None],DARK,ORANGE),'bodyfur',body)
JR=np.array([.50,.445,.44]); JC=np.array([0,.03,.45])
def jac(a,z,o=0):   # jacket surface at angle a (0=front), height z; slight flare at the hem
    s=np.sqrt(np.clip(1-((z-JC[2])/JR[2])**2,.02,1)); fl=1+.10*sm(.45,.28,z); return np.stack(np.broadcast_arrays(JC[0]+np.sin(a)*(JR[0]*s*fl+o),JC[1]-np.cos(a)*(JR[1]*s*fl+o),z),-1)
na=96; an=np.linspace(0,2*np.pi,na,endpoint=False); hz=lambda a:.31-.05*np.cos(a)
rows=[]
for q in np.r_[np.linspace(0,1,28)]:
    z=lerp(hz(an),.86,q); rows.append(jac(an,z,.012*np.sin(an*7+q*5)*(1-q)))
rows=[rows[0]*np.array([.93,.93,1])+np.array([0,0,.01])]+rows; V=np.concatenate(rows); F=[[j*na+i,j*na+(i+1)%na,(j+1)*na+(i+1)%na,(j+1)*na+i] for j in range(len(rows)-1) for i in range(na)]
mesh('jacket',V,F,M_CLOTH,body)
c=jac(an,hz(an)+.012,.010); c=np.r_[c,c[:1]]; mesh('hem',*tube(c,.028),M_GOLD,body)
z=np.linspace(.27,.80,20); mesh('placket',*tube(jac(np.zeros(20),z,.008),.024),M_GOLD,body)
for zz in (.385,.505,.625):
    a=np.linspace(-.27,.27,14); mesh('frog',*tube(jac(a,np.full(14,zz),.016),.026),M_GOLD,body); q=jac(np.array(0.),np.array(zz),.035); ellipsoid('knot',q,(.04,.03,.04),M_GOLD,body)
    for s in (-1,1): q=jac(np.array(s*.27),np.array(zz),.018); ellipsoid('loop',q,(.036,.025,.036),M_GOLD,body)
v,f=tube(np.array([[.24*np.sin(x),.02-.24*np.cos(x),.80] for x in np.linspace(0,2*np.pi,40)]),.05); mesh('collar',v,f,M_CLOTH,body)
def furball(name,r,n,flow,parent,L=.045):
    r=np.array(r); sd=lambda p:ell(p,(0,0,0),r); mesh(name+'skin',SV*r,SF,M_SKIN,parent,np.tile(BROWN*.8,(len(SV),1)))
    q=sample(SV*r,np.r_[SF[:,:3],SF[:,[0,2,3]]],nf(n)); groom(q,grad(sd,q),np.tile(np.array(flow,float),(len(q),1)),np.full(len(q),L),np.tile(BROWN*1.15,(len(q),1)),name+'fur',parent,lie=.85)
FEET=[]
for s in (-1,1): e=empty(f'foot{s}',root); furball('foot',(.175,.235,.105),14000,(0,-1,-.1),e); FEET.append((e,s))
PAWS=[];SLV=[]
for s in (-1,1):
    e=empty(f'paw{s}',root); furball('paw',(.15,.15,.155),13000,(0,-.4,-1),e); PAWS.append(e)
    SLV.append(mesh(f'sleeve{s}',SV,SF,M_CLOTH,root))
def bez(a,b,c,d,n):
    t=np.linspace(0,1,n)[:,None]; return (1-t)**3*a+3*(1-t)**2*t*b+3*(1-t)*t*t*c+t**3*d
def setsleeve(i,s,hand,over=0,rt=None,cling=0):
    sh=np.array([s*.33,-.02,.67]); d=hand-sh; l=np.linalg.norm(d); out=np.array([s*.16,-.02,-.10])*max(0,1.1-l)
    c1=sh+d*.33+out; c2=sh+d*.7+out*.8
    if over>0: c1=lerp(c1,np.array([s*.60,.02-rt[1],CH+.30-rt[2]]),over); c2=lerp(c2,np.array([hand[0]+.02,-.26-rt[1],CH+.34-rt[2]]),over)
    e=sh+d*.95
    if cling>0: c2=lerp(c2,np.array([hand[0],.42-rt[1],CH-.30-rt[2]]),cling); e=lerp(e,hand+np.array([0,.13,-.01]),cling)
    P=bez(sh,c1,c2,e,22); u=np.linspace(0,1,22); R=.150-.02*u+.012*np.sin(u*21)*sm(.15,.5,u)
    R[-1]+=.012; v,f=tube(P,R,24); fill(SLV[i].data,v,f)
    if not SLV[i].data.materials: SLV[i].data.materials.append(M_CLOTH)
    return d/(l+1e-6)
# tail
nT=nf(46000); Tu=np.sort(rng.random(nT)**.95); Ta=rng.random(nT)*2*np.pi; TL=.10*rng.uniform(.75,1.2,nT); Tj=rng.normal(0,.2,(nT,2)); Tn=rng.normal(1,.09,(nT,1))
def tcol(u):
    k=np.where(u>.80,1,(np.floor(u*9.4)%2==1)).astype(float)[:,None]; return ORANGE*(1-k)+DARK*.92*k
tailskin=mesh('tailskin',SV,SF,M_SKIN,root); tailfur=curves('tailfur',root)
def settail(sx,sz,sy):
    u=np.linspace(0,1,40); B=bez(*[np.array(q,float) for q in ((-.20,.34,.24),(-.80,.42,.08),(-1.10,.42,.42),(-.94,.40,.92))],40)
    B=B+np.outer(u**1.7,[sx,sy,sz]); B[:,2]=np.maximum(B[:,2],.17)
    r=.115+.075*sm(0,.35,u); r[-6:]*=np.array([1,.99,.95,.86,.70,.45])
    v,f=tube(B,r,20); fill(tailskin.data,v,f)
    if not tailskin.data.materials: tailskin.data.materials.append(M_SKIN)
    d=np.linalg.norm(v[:,None]-B[None],axis=-1).argmin(1); setcol(tailskin.data,tcol(d/39.)*.8)
    T=np.gradient(B,axis=0); T/=np.linalg.norm(T,axis=1,keepdims=True); up=np.array([0,1.,0]); W=np.cross(T,up); W/=np.linalg.norm(W,axis=1,keepdims=True); Q=np.cross(W,T)
    I=lambda M:np.stack([np.interp(Tu,u,M[:,i]) for i in range(3)],-1); rr=np.interp(Tu,u,r)[:,None]
    cap=np.clip((Tu-.88)/.12,0,1)[:,None]; t=I(T); nn=I(W)*np.cos(Ta)[:,None]+I(Q)*np.sin(Ta)[:,None]; nn=nn*(1-cap*.8)+t*cap*.9; nn/=np.linalg.norm(nn,axis=1,keepdims=True)
    base=I(B)+(I(W)*np.cos(Ta)[:,None]+I(Q)*np.sin(Ta)[:,None])*rr*.96; tt=t+I(W)*Tj[:,:1]+I(Q)*Tj[:,1:]
    s=np.linspace(0,1,5); LL=TL[:,None]; P=np.stack([base+LL*x*(nn*(.75-.3*x)+tt*(.4+.5*x)) for x in s],1); P[...,2]=np.maximum(P[...,2],.012)
    fillcurves(tailfur.data,P,np.outer(np.ones(nT),.0045*(1-s**2*.85)),np.clip(tcol(Tu)*Tn*1.2,0,1))

# ------------------------------------------------------------ cards
def card(name,w,h,t,m,parent=None,r=.16,b=.022):   # centred, lies in XZ, thickness along Y
    def ring(w,h,r,y):
        P=[]
        for cx,cz,a0 in ((w/2-r,h/2-r,0),(-w/2+r,h/2-r,90),(-w/2+r,-h/2+r,180),(w/2-r,-h/2+r,270)):
            for a in np.radians(np.linspace(a0,a0+90,14)): P.append((cx+r*np.cos(a),y,cz+r*np.sin(a)))
        return np.array(P)
    R=[]; a=np.linspace(0,np.pi/2,6)
    for x in a: i=b*(1-np.sin(x)); R.append(ring(w-2*i,h-2*i,r-i,-t/2+b*(1-np.cos(x))))
    for x in a[::-1]: i=b*(1-np.sin(x)); R.append(ring(w-2*i,h-2*i,r-i,t/2-b*(1-np.cos(x))))
    k=len(R[0]); V=np.concatenate(R); F=[[j*k+i,j*k+(i+1)%k,(j+1)*k+(i+1)%k,(j+1)*k+i] for j in range(len(R)-1) for i in range(k)]
    me=bpy.data.meshes.new(name); me.from_pydata(V.tolist(),[],F+[list(range(k))[::-1],list(range((len(R)-1)*k,len(R)*k))]); me.update()
    me.polygons.foreach_set('use_smooth',[True]*(len(F))+[False]*2); me.materials.append(m)
    o=bpy.data.objects.new(name,me); col.objects.link(o); o.parent=parent; o.rotation_mode='XYZ'; return o
CW,CH,CT=2.0,2.5,.10; hinge=empty('hinge'); hero=card('hero',CW,CH,CT,cardmat('white','#EFEBE2'),hinge,r=.2); hero.location=(0,-CT/2,CH/2)
COLS=['#00A8FF','#FFB845','#D92000']; cm=[cardmat(c,c) for c in COLS]
PX=[.5,1.15,1.5,1.3,.45,-.5,0]; PW,PD,GAP=1.62,1.34,1.47
CPOS=[np.array([PX[k],-CH-.10-PD/2-k*GAP,0]) for k in range(7)]; CROT=[.14,.12,.04,-.10,-.20,-.10,0]
cards=[card(f'c{k}',PW,PD,CT,cm[k%3],r=.15) for k in range(7)]
# glyph
st=json.load(open(f'{REPO}/public/course/strokes/706b.json')); GS=1.62/1024
def flat(d,n=14):
    tk=re.findall(r'[MLQCZ]|-?[\d.]+',d); P=[];i=0;cur=None
    while i<len(tk):
        c=tk[i]; i+=1; k={'M':1,'L':1,'Q':2,'C':3,'Z':0}[c]
        q=[np.array([float(tk[i+2*j]),float(tk[i+2*j+1])]) for j in range(k)]; i+=2*k
        if k==1: P.append(q[0])
        elif k:
            for t in np.linspace(0,1,n)[1:]: P.append((1-t)**2*cur+2*t*(1-t)*q[0]+t*t*q[1] if k==2 else (1-t)**3*cur+3*t*(1-t)**2*q[0]+3*t*t*(1-t)*q[1]+t**3*q[2])
        if k: cur=q[-1]
    return np.array(P)
OUT=[flat(s) for s in st['strokes']]; allp=np.concatenate(OUT); gc=(allp.min(0)+allp.max(0))/2
G2=lambda q:(q-gc)*GS
gobj=[]
for i,q in enumerate(OUT):
    q=G2(q); q=q[np.r_[True,np.linalg.norm(np.diff(q,axis=0),axis=1)>1e-5]]; q=q[:-1] if np.linalg.norm(q[0]-q[-1])<1e-5 else q
    from mathutils.geometry import delaunay_2d_cdt
    vv,_,ff,*_=delaunay_2d_cdt([Vector(map(float,x)) for x in q],[],[list(range(len(q)))],1,1e-6)
    me=bpy.data.meshes.new('glyph'); me.from_pydata([(x[0],-.0004*i,x[1]) for x in vv],[],[list(x) for x in ff]); me.materials.append(M_GLYPH)
    o=bpy.data.objects.new('glyph',me); col.objects.link(o); o.parent=hinge; o.location=(0,-CT-.003,CH/2-.03); gobj.append(o)
BALL=[]
for i,q in enumerate(OUT):
    k=.5; m=polygon2mask((520,520),(q*k+5)); sk,d=medial_axis(m,return_distance=True); ij=np.argwhere(sk); r=d[sk]
    sel=rng.permutation(len(ij))[:420]; ij,r=ij[sel],r[sel]; c=G2((ij+.5-5)/k); med=np.array(st['medians'][i],float); dn=[med[0]]
    for a,b in zip(med[:-1],med[1:]): dn+=list(a+(b-a)*np.linspace(0,1,20)[1:,None])
    dn=np.array(dn); s=np.r_[0,np.cumsum(np.linalg.norm(np.diff(dn,axis=0),axis=1))]; s/=s[-1]
    u=s[np.linalg.norm(G2(dn)[None]-c[:,None],axis=-1).argmin(1)]; BALL.append((c,r/k*GS,u))

# ------------------------------------------------------------ flame
flame=empty('flame'); fl=mesh('flamemesh',SV,SF,M_FLAME,flame); fl.visible_shadow=False
ld=bpy.data.lights.new('glow','POINT'); ld.color=(1,.50,.17); ld.shadow_soft_size=.16; glow=bpy.data.objects.new('glow',ld); col.objects.link(glow); glow.parent=flame; glow.location=(0,-.02,.36)
def chains(t,bend):
    """flame target balls for stroke i with params u, flame-local"""
    def sp(z): return np.stack([.05*np.sin(z*7-t*7)*np.clip(z*1.5,0,1)+.10*np.sin(z*3.6)*z*1.3+bend[0]*z**2,bend[1]*z**2,z],-1)
    def f(i,u):
        if i==2: h=1-u; r=.245*np.clip(1-h,0,1)**.72*(1+.25*h)+.010; return sp(.235+.66*h),r
        if i==3: a=u*2*np.pi; return np.stack([.055*np.cos(a),.05*np.sin(a),.215+.04*u],-1),np.full(len(u),.20)
        s=-1 if i==0 else 1; h=1-u if i==0 else 1-u; w=.03*math.sin(t*8+s)
        top=.34 if i==0 else .26; z=.22+top*h; c=sp(z)*np.array([.6,1,1]); c[:,0]+=s*(.115+.115*np.sin(h*1.9))+w*h; return c,.115*np.clip(1-h,0,1)**.7+.010
    return f
def setflame(t,bend):
    f=chains(t,bend); T0,T1=2.20,3.40; k=.004+.055*sm(2.55,3.2,t); D=None; al=[]
    P=[];R=[];S=[]
    for i,(c,r,u) in enumerate(BALL):
        dl=[.10,.17,0,.06][i]+.10*u; m=ss(T0+dl,T1-.32+dl,t); lift=sm(T0+dl*.8,T0+dl*.8+.42,t)
        a=np.c_[c[:,0],np.zeros(len(c)),c[:,1]]; e,er=f(i,u); o=np.array(flamepos(t)); a=a+np.array([0,-CT-.004,CH/2-.03])-o
        ar=math.sin(math.pi*float(np.mean(m))); q=a*(1-m[:,None])+e*m[:,None]; w=np.sin(np.pi*m)
        q[:,1]-=lift*(1-m)*.16+w*.10; q[:,0]+=w*.08*np.sin(u*4+i*1.6)*[-1,1,1,-1][i]; q[:,2]+=w*.07*np.cos(u*5+i)
        P.append(q); mr=ss(T0+.45,T1+.02,t)**1.3; R.append(r*(1-mr)+er*mr); S.append(.10+.32*lift*(1-m)+.80*m)
    Pa=np.concatenate(P); Ra=np.concatenate(R); mm=float(np.mean(ss(T0+.15,T1-.2,t))); h=.0075+.0085*mm; sa=min(x.min() for x in S); hy=max(h*min(sa*1.6,1),.0025)
    lo=(Pa-Ra[:,None]).min(0)-.05; hi=(Pa+Ra[:,None]).max(0)+.05; g=[np.arange(a,b,s) for a,b,s in zip(lo,hi,(h,hy,h))]
    gg=[x.astype(np.float32) for x in g]; sh=tuple(map(len,g)); D=None
    for q,r,s in zip(P,R,S):
        d=np.full(sh,1e3,np.float32)
        for b in range(len(q)):
            rr=r[b]+.07+k; sl=[]
            for ax in range(3):
                w=rr*(1 if ax!=1 else max(s[b],.1)*1.0); i0=np.searchsorted(gg[ax],q[b,ax]-w); i1=np.searchsorted(gg[ax],q[b,ax]+w); sl.append(slice(i0,i1))
            x,y,z=gg[0][sl[0]]-q[b,0],(gg[1][sl[1]]-q[b,1])/s[b],gg[2][sl[2]]-q[b,2]
            e=np.sqrt(x[:,None,None]**2+y[None,:,None]**2+z[None,None,:]**2)-r[b]; np.minimum(d[tuple(sl)],e,out=d[tuple(sl)])
        d=np.minimum(d,.07); D=d if D is None else smin(D,d,k)
    if mm>.02: D=gaussian_filter(D,1.6*min(mm*2,1))
    v,fc,_,_=marching_cubes(D.astype(np.float32),0,spacing=(h,hy,h)); v=v+lo
    z=np.clip(v[:,2]/.9,0,1)[:,None]; a,b,c=lin('#FFC23D'),lin('#FF7A1C'),lin('#F2380C'); g=np.where(z<.42,a+(b-a)*sm(.10,.42,z),b+(c-b)*sm(.42,1.,z))
    core=np.exp(-((v[:,0]/.12)**2+((v[:,2]-.24)/.17)**2))[:,None]*(v[:,1]<0)[:,None]; g=g*(1-core*.65)+lin('#FFE48A')*core*.65
    w=ss(2.35,3.2,t); fill(fl.data,v,fc[:,::-1]); setcol(fl.data,lin('#A80C04')*(1-w)+g*w)
    if not fl.data.materials: fl.data.materials.append(M_FLAME)
    M_FLAME.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value=.62*w

# ------------------------------------------------------------ choreography
TOP=CT; HOP=.38; TF0=4.30; TP0=4.42      # flame lands on the white card / panda lands on the white card
FL=[(0,-1.75)]+[(CPOS[k][0],CPOS[k][1]-.18) for k in range(7)]
PL=[(0,-.55),(0,-1.75)]+[(CPOS[k][0],CPOS[k][1]+.05) for k in range(7)]
TFl=[TF0+HOP*k for k in range(8)]; TPl=[TP0+HOP*k for k in range(9)]; TEND=TPl[-1]; TCATCH=TEND+.24
TLEAP=3.66; HOLD=np.array([0,-.70,.34])
def arc(a,b,z0,z1,h,u): return np.array([lerp(a[0],b[0],u),lerp(a[1],b[1],u),lerp(z0,z1,u)+4*h*u*(1-u)])
def held(t):
    r=ss(TCATCH,TCATCH+.85,t); x,y=PL[-1]; return np.array([x+HOLD[0],y+HOLD[1]-.02*r,TOP+lerp(.12,.33,r)+.03*pulse(t,TCATCH+.5,TCATCH+1.3)])
def flamepos(t):
    base=np.array([0,-.55,.92])
    if t<TLEAP: return base+np.array([0,-.22*ss(2.5,3.4,t),.05*math.sin((t-3.0)*5)*sm(3.0,3.4,t)-.07*pulse(t,3.42,TLEAP)])
    if t<TF0: u=(t-TLEAP)/(TF0-TLEAP); q=arc((0,-.77),FL[0],flz,TOP,1.95,u); q[1]=lerp(-.77,FL[0][1],u**1.8); q[0]+=.98*math.sin(math.pi*u)**1.2; return q
    for k in range(7):
        if t<TFl[k+1]: u=(t-TFl[k])/HOP; return arc(FL[k],FL[k+1],TOP,TOP,.52,u)
    if t<TCATCH: u=(t-TFl[7])/(TCATCH-TFl[7]); return arc(FL[7],held(TCATCH)[:2],TOP,held(TCATCH)[2],1.2,u)+np.array([1.0*math.sin(math.pi*u)**1.3,0,0])
    return held(t)
flz=0; flz=flamepos(TLEAP-1e-4)[2]
RISE=1.74; HID=.15; YB=1.0; YF=.60
def rootpos(t):
    k=max(t-.25,0); z=lerp(HID,1.24,1-math.exp(-6.5*k)*math.cos(7*k)); g=ss(1.28,1.72,t); z=lerp(z,RISE,g)+.05*pulse(t,1.5,1.95)*0
    if t<3.98: return np.array([0.,lerp(YB,YF,g),z+.06*pulse(t,2.35,2.8)])
    if t<TP0: u=(t-3.98)/(TP0-3.98); return arc((0,YF),PL[0],RISE,TOP,.30,u)
    for k in range(8):
        if t<TPl[k+1]: u=(t-TPl[k])/HOP; return arc(PL[k],PL[k+1],TOP,TOP,.40 if k else .34,u)
    return np.array([*PL[-1],TOP])
def squash(t):
    s=1.
    for k,T in enumerate(TPl):
        d=t-T
        if k<8: s+=-.13*math.exp(-(d/.055)**2)+.055*math.exp(-((d-.12)/.05)**2)
        elif d>-.1: s+=-.13*math.exp(-max(d,0)*7)*math.cos(13*d) if d>0 else -.13*math.exp(-(d/.04)**2)
    s+=-.05*pulse(t,1.72,1.98)+.035*pulse(t,2.35,2.75)-.06*pulse(t,3.8,4.0)
    s+=.007*math.sin((t-8.6)*2*math.pi/1.7)*sm(8.4,9.,t); return s
# spring followers for ears/tail/head (secondary motion)
TT=np.arange(-30,N+2)/FPS; RP=np.array([rootpos(max(t,0)) for t in TT]); RP=np.array([gaussian_filter(RP[:,i],1.2) for i in range(3)]).T
ACC=np.gradient(np.gradient(RP,axis=0),axis=0)*FPS**2; ACC=np.clip(ACC,-45,45)
def spring(a,w,z):
    x=0;v=0;o=[]
    for q in a:
        for _ in range(4): v+=(-q-w*w*x-2*z*w*v)/(4*FPS); x+=v/(4*FPS)
        o.append(x)
    return np.array(o)
SE=[spring(ACC[:,i],19,.30) for i in range(3)]; ST=[spring(ACC[:,i],11,.30) for i in range(3)]; SH=[spring(ACC[:,i],22,.42) for i in range(3)]; 
FP=np.array([flamepos(max(t,0)) for t in TT]); FP=np.array([gaussian_filter(FP[:,i],1.5) for i in range(3)]).T; FA=np.clip(np.gradient(np.gradient(FP,axis=0),axis=0)*FPS**2,-40,40); SF_=[spring(FA[:,i],16,.35) for i in range(3)]
def at(a,t): return float(np.interp(t,TT,a))
# camera: smooth keys (t, x, y, z, look-z offset pitch)
CK=np.array([[-.5,0,-4.75,2.05,0.0],[0,0,-4.75,2.05,0.0],[2.0,0,-4.75,2.12,0.0],[3.4,0,-4.85,2.15,.8],[4.2,.10,-6.7,2.75,7.5],[5.2,.95,-10.6,3.35,12.5],[5.9,.78,-13.4,3.42,13],[6.55,.10,-15.7,3.36,12.9],[7.3,.02,-17.3,3.08,11.9],[8.3,0,-17.62,2.85,10.6],[9.2,0,-17.55,2.80,10.4],[10.5,0,-17.55,2.80,10.4]])
CAMF=PchipInterpolator(CK[:,0],CK[:,1:]); CS=np.array([CAMF(max(t,-.5)) for t in TT]); CS=np.array([gaussian_filter(CS[:,i],11,mode='nearest') for i in range(4)]).T
cd=bpy.data.cameras.new('cam'); cam=bpy.data.objects.new('cam',cd); col.objects.link(cam); sc.camera=cam; cd.lens=35; cd.sensor_fit='VERTICAL'; cd.sensor_height=36; cd.dof.use_dof=True; cd.dof.aperture_fstop=.55
def blink(t,T,d=.09): return max(0,1-abs(t-T)/d)
def key(o,f,loc=None,rot=None,scl=None):
    if loc is not None: o.location=[float(x) for x in loc]; o.keyframe_insert('location',frame=f)
    if rot is not None: o.rotation_euler=[float(x) for x in rot]; o.keyframe_insert('rotation_euler',frame=f)
    if scl is not None: o.scale=[float(x) for x in scl]; o.keyframe_insert('scale',frame=f)
def pose(t):
    p={}; r=rootpos(t); s=squash(t); p['root']=(r,s)
    hop=sm(3.98,4.1,t)*(1-sm(TEND-.05,TEND+.2,t)); lean=.10*hop
    dx=float(np.interp(t,[TPl[0]]+TPl[1:],[0]+[PL[k+1][0]-PL[k][0] for k in range(8)])) if t<TEND+.3 else 0
    dx=dx*hop
    p['rrot']=(lean*.6,0,.35*dx)
    fw=np.array(flamepos(t))+np.array([0,0,.35]); hw=r+np.array([0,0,1.25]); d=fw-hw; yaw=math.atan2(d[0],-d[1]) ; pit=math.atan2(d[2],math.hypot(d[0],d[1]))
    look=sm(1.35,1.6,t)*(1-sm(8.55,8.95,t))
    curious=.16*math.sin((t-.7)*3.4)*sm(.6,.9,t)*(1-sm(1.4,1.7,t))
    hr=[math.radians(3)+(-.32*pit)*look*(.75 if t<4 else .55)-math.radians(6)*hop-math.radians(12)*sm(TCATCH,TCATCH+.8,t)+at(SH[2],t)*1.0, .12*math.sin((t-.55)*3.0)*sm(.5,.8,t)*(1-sm(1.5,1.9,t))+.07*pulse(t,2.6,3.5)-dx*.12+.06*ss(8.3,9.1,t), curious+yaw*.35*look]
    p['head']=(np.array([at(SH[0],t)*.4,at(SH[1],t)*.2,at(SH[2],t)*1.1]),hr)
    tw=lambda T:pulse(t,T,T+.10)-.55*pulse(t,T+.09,T+.21)
    p['ears']=[( .5*at(SE[2],t)*4.2-.2*sm(2.4,2.7,t)*(1-sm(3.4,4,t))*.5, s_*(-.30*(tw(.55) if s_<0 else tw(.80))-.30*(tw(1.18) if s_>0 else tw(1.42))+at(SE[2],t)*3.4+.08*pulse(t,2.4,3.2))+at(SE[0],t)*2, 0) for s_ in (-1,1)]
    op=1-max(blink(t,1.02),blink(t,1.98,.08),blink(t,3.62),blink(t,8.02,.09))
    happy=(1 if (4.62<t<6.75) else 0); hc=min(sm(4.54,4.59,t),1-sm(6.77,6.82,t)); hc=max(hc,sm(8.90,8.96,t)); op=min(op,1-hc)
    wide=ss(2.38,2.7,t)*(1-ss(3.7,4.1,t))+.55*pulse(t,6.9,8.2)
    p['eye']=(op,wide,hc)
    gx=np.clip(yaw*.9,-.8,.8)*look+math.sin((t-.62)*4.2)*.8*sm(.6,.85,t)*(1-sm(1.35,1.6,t)); gz=np.clip(pit*1.5,-.9,.7)*look
    p['gaze']=(gx*.05,gz*.05)
    p['mouth']=.0+.62*ss(2.45,2.75,t)*(1-.45*ss(3.3,3.7,t))*(1-ss(4.1,4.3,t))+.80*ss(4.2,4.45,t)*(1-.35*pulse(t,7.0,7.8))+.12*ss(8.8,9.1,t)
    # paws, root-local
    P=[]
    for i,s_ in enumerate((-1,1)):
        rest=np.array([s_*.50,-.10,.30]); up=np.array([s_*.80,-.22,.66+.12*math.sin(t*2*math.pi/HOP+s_*.5)])
        edge=np.array([s_*.52,-CT/2-.03,CH+.09])-r; edge[2]-=.05
        q=edge.copy(); g=ss(.30+.09*i,.52+.09*i,t); q=lerp(np.array([s_*.52,.35,1.95])-r,edge,g) if t<1 else edge
        if s_>0:   # tap
            a=ss(1.72,1.96,t); b=ss(1.98,2.12,t); c=ss(2.18,2.55,t)
            up2=np.array([.60,-.42,CH+.20])-r; tap=np.array([.42,-CT-.14,CH-.44])-r
            q=lerp(lerp(lerp(edge,up2,a),tap,b),edge+np.array([.02,-.06,.04]),c)
        joy=ss(2.55,2.85,t)*(1-ss(3.5,3.75,t)); q=q+np.array([s_*.03,-.02,.05])*joy
        q=lerp(q,up,ss(3.96,4.2,t)); 
        ready=np.array([s_*.42,-.62,.50]); q=lerp(q,ready,ss(TEND-.30,TEND+.10,t))
        h=held(max(t,TCATCH))-np.array([*PL[-1],TOP]); hq=np.array([s_*.265,h[1]+.05,h[2]+.13]); q=lerp(q,hq,ss(TEND+.08,TCATCH+.03,t)); P.append(q)
    p['paw']=P
    air=0
    if TP0<t<TEND: u=((t-TP0)/HOP)%1; air=math.sin(math.pi*u)
    elif 3.98<t<TP0: air=math.sin(math.pi*(t-3.98)/(TP0-3.98))
    p['air']=air
    p['tail']=(-at(ST[0],t)*1.0+.10*math.sin(t*3.1)+.05*math.sin(t*5.3),np.clip(at(ST[2],t)*1.6,-.35,.45)+.04*math.sin(t*2.7),at(ST[1],t)*.35)
    return p
def cardpose(k,t):
    T=TFl[k+1]; a=(t-(T-.37))/.36; tgt=CPOS[k]; e=1 if a>=1 else (0 if a<=0 else a)
    if a<=0: return None
    e=e*e*(3-2*e); e=e**.9; hingey=tgt[1]+PD/2+.03; ang=math.pi*(1-e)      # opens like a page around its back edge
    b=t-T; wob=0 if b<0 else -.030*math.exp(-9*b)*math.sin(28*b); dip=sum(-.035*math.exp(-((t-x)/.045)**2) for x in (T,TPl[k+2]))
    sc_=lerp(.05,1,min(e*1.15,1)); y=hingey-math.cos(ang)*(PD/2+.03)*(sc_); z=CT/2+.004+math.sin(ang)*(PD/2+.03)*sc_+dip*.6+(.035 if e<.02 else 0)
    x=lerp(tgt[0] if k==0 else CPOS[k-1][0],tgt[0],min(e*1.4,1)); sc_=lerp(.05,1,min(e*1.15,1))
    return (x,y,max(z,CT/2-.03)),(-math.pi/2+ang+wob,0,CROT[k]*e),sc_
M4=lambda *a:None
for f in range(-1,N+1):
    t=max(f/FPS,0); p=pose(t); r,s=p['root']; q=1/math.sqrt(s)
    key(root,f,r,p['rrot'],(q,q,s)); hl,hr=p['head']; key(head,f,PIV+hl,hr)
    for (e,l),rr in zip(EARP,p['ears']): key(e,f,l,rr)
    op,wide,hc=p['eye']
    for e,l,pu,lid,s_ in EYES:
        w=1+.10*wide; o=max(op,.05); hid=op<.38 or hc>.5; key(e,f,l+(np.array([0,.25,0]) if hid else 0),None,(w*(1+.05*(1-o)),1,w*o)); key(pu,f,(p['gaze'][0]-s_*.022,-.034,p['gaze'][1]),None,(1-.10*wide,1,1-.10*wide))
        lid.hide_render=bool(not hid); lid.keyframe_insert('hide_render',frame=f)
    LIDFUR.hide_render=bool(op>.6); LIDFUR.keyframe_insert('hide_render',frame=f)
    for (e,s_),pp in zip(FEET,(0,1)): key(e,f,(s_*.245,-.12+.04*p['air'],.105-.03*p['air']),(.55*p['air'],0,s_*.22))
    # white card: recoil after the tap, then it falls forward and becomes the first tile
    d=t-2.12; rec=0 if d<0 else .035*math.exp(-6*d)*math.sin(17*d); u=min(max((t-3.80)/.46,0),1); fall=u**2.3*math.pi/2; b=t-4.26; 
    if b>0: fall=math.pi/2-.05*math.exp(-9*b)*abs(math.sin(16*b))
    key(hinge,f,(0,0,.002),(fall-rec if fall<1.5 else fall,0,0))
    for k,c in enumerate(cards):
        cp=cardpose(k,t); c.hide_render=cp is None; c.keyframe_insert('hide_render',frame=f)
        if cp: key(c,f,cp[0],cp[1],(cp[2],1,cp[2]))
        else:
            cp=cardpose(k,TFl[k+1]-.369); key(c,f,cp[0],cp[1],(.05,1,.05))
    fp=flamepos(t); sq=1.
    for T in TFl+[TCATCH]: sq+=-.24*math.exp(-((t-T)/.05)**2)+.12*math.exp(-((t-T-.12)/.05)**2)
    if t<TLEAP+.02: sq=1-.18*pulse(t,3.42,TLEAP+.02)+.10*pulse(t,3.05,3.35)
    g=1-.30*ss(TFl[7]+.05,TCATCH+.1,t); key(flame,f,fp,None,(g/math.sqrt(sq),g/math.sqrt(sq),g*sq))
    ld.energy=float(0 if t<2.4 else (11*ss(2.5,3.3,t)+4*sm(4.1,4.4,t)+24*ss(TCATCH-.1,TCATCH+.9,t))*(1+.03*math.sin(t*17)+.02*math.sin(t*29))); ld.keyframe_insert('energy',frame=f)
    i=f+30; x,y,z,pt=CS[min(max(i,0),len(CS)-1)]; key(cam,f,(x,y,z),(math.radians(90-pt),0,0))
    tgt=r[1]-.55 if t>4.2 else lerp(-.35,r[1]-.55,sm(3.6,4.2,t)); cd.dof.focus_distance=float(tgt-y); cd.dof.keyframe_insert('focus_distance',frame=f)
# ------------------------------------------------------------ light and floor
def sun(name,dirv,e,ang,c=(1,1,1)):
    l=bpy.data.lights.new(name,'SUN'); l.energy=e; l.angle=math.radians(ang); l.color=c; o=bpy.data.objects.new(name,l); col.objects.link(o); o.rotation_euler=Vector(dirv).to_track_quat('-Z','Y').to_euler(); return o
sun('key',(.55,.75,-1.0),1.75,38,(1,.975,.94)); rim=sun('rim',(-.35,-.55,-1.),1.35,42,(1,.97,.93))
w=bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=(1,.985,.96,1); w.node_tree.nodes['Background'].inputs[1].default_value=.44
fv=np.array([[-60,-60,0],[60,-60,0],[60,60,0],[-60,60,0]]); floor=mesh('floor',fv,[[0,1,2,3]],mat('floor',lin('#FFFEFA'),rough=1,spec=0)); floor.is_shadow_catcher=True

os.makedirs(A.out,exist_ok=True)
fr=[]
for q in A.frames.split(','):
    a=q.split(':'); fr+= [int(a[0])] if len(a)==1 else list(range(int(a[0]),int(a[1]),int(a[2]) if len(a)>2 else 1))
for f in fr:
    fn=f'{A.out}/{f:04d}.exr'
    if os.path.exists(fn) and os.path.getsize(fn)>0: continue
    t0=time.time(); t=f/FPS; p=pose(t); sc.frame_set(f)
    for i,s_ in enumerate((-1,1)):
        setsleeve(i,s_,p['paw'][i],(ss(1.72,1.96,t)*(1-ss(2.3,2.6,t)) if s_>0 else 0),p['root'][0],(1-ss(3.9,4.1,t))*((1-ss(1.72,1.9,t)+ss(2.4,2.6,t)) if s_>0 else 1))
    setmouth(float(np.clip(p['mouth'],0,1))); settail(*p['tail'])
    
    for o in gobj: o.hide_render=t>=2.2
    fl.hide_render=t<2.2
    if t>=2.2: setflame(t,(at(SF_[0],t)*3+.0,at(SF_[1],t)*2.0))
    for i in range(2):   # paw positions are keyed only here (neighbours give the blur)
        for g in (f-1,f,f+1): key(PAWS[i],g,pose(max(g/FPS,0))['paw'][i])
    sc.frame_set(f); t1=time.time()
    sc.render.filepath=os.path.abspath(fn+'.tmp.exr'); bpy.ops.render.render(write_still=True); os.replace(fn+'.tmp.exr',fn)
    print(f'FRAME {f} prep {t1-t0:.1f}s render {time.time()-t1:.1f}s',flush=True)
