import sys,glob,os
import numpy as np, OpenEXR
from PIL import Image
BG=np.array([1.,.9911,.9559],np.float32)   # #FFFEFA linear
def comp(f):
    c=OpenEXR.File(f).channels(); a=c["RGBA"].pixels if "RGBA" in c else np.stack([c[k].pixels for k in "RGBA"],-1)
    a=np.nan_to_num(a.astype(np.float32)); al=np.clip(a[...,3:],0,1); sh=(1-al)
    x=np.maximum(a[...,:3],0)+BG*sh**np.array([.90,.97,1.03],np.float32)   # slightly warm shadows
    k=.86; x=np.where(x>k,k+(1-k)*np.tanh((x-k)/(1-k))*1.0,x) if False else x
    x=np.clip(x,0,1); return np.where(x<=.0031308,x*12.92,1.055*x**(1/2.4)-.055)
if __name__=="__main__":
    o,h=sys.argv[1],int(sys.argv[2]); ims=[Image.fromarray((comp(f)*255+.5).astype(np.uint8)) for f in sys.argv[3:]]
    ims=[i.resize((h*9//16,h),Image.LANCZOS) for i in ims]; s=Image.new("RGB",(sum(i.width+6 for i in ims)-6,h),(120,)*3); x=0
    for i in ims: s.paste(i,(x,0)); x+=i.width+6
    s.save(o)
