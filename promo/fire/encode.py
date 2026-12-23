# encode.py dir fps step outW out.mp4 : linear composite over #FFFEFA -> H.264 + sound
import sys,subprocess,os,numpy as np
from concurrent.futures import ThreadPoolExecutor
from sheet import comp
d,fps,step,W,out=sys.argv[1],sys.argv[2],int(sys.argv[3]),int(sys.argv[4]),sys.argv[5]
fs=[f'{d}/{f:04d}.exr' for f in range(0,600,step)]; miss=[f for f in fs if not os.path.exists(f)]; assert not miss,(len(miss),miss[:5])
x=comp(fs[0]); h,w=x.shape[:2]; rng=np.random.default_rng(0)
def fr(f): x=comp(f); return np.clip(x*255+rng.random(x.shape[:2]+(1,),dtype=np.float32),0,255).astype(np.uint8).tobytes()
p=subprocess.Popen(['ffmpeg','-y','-v','error','-f','rawvideo','-pix_fmt','rgb24','-s',f'{w}x{h}','-r',fps,'-i','-','-i','sound.wav','-vf',f'scale={W}:{W*16//9}:flags=lanczos:out_color_matrix=bt709:out_range=tv,format=yuv420p','-c:v','libx264','-preset','medium','-crf','15','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-c:a','aac','-b:a','256k','-t','10','-movflags','+faststart',out],stdin=subprocess.PIPE)
for i in range(0,len(fs),16):
    with ThreadPoolExecutor(4) as e:
        for b in e.map(fr,fs[i:i+16]): p.stdin.write(b)
p.stdin.close(); sys.exit(p.wait())
