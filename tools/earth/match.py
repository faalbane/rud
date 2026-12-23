"""Close-ups colour-matched to the Blue Marble, so that they add detail without a visible seam: day (sRGB), distance to the shore, city lights.
Run: python match.py <earth folder> <work folder> <key>:<km> ...   reads <work folder>/reg/<key>_<km>.npz (region.py), writes <work folder>/regions/*.webp and extra_bounds.json"""
import numpy as np, cv2, sys, os, time, math
from PIL import Image
cv2.setNumThreads(2); Image.MAX_IMAGE_PIXELS=None
B,WORK=sys.argv[1].rstrip('/')+'/',sys.argv[2].rstrip('/')+'/'
def lin(a): a=a.astype(np.float32)/255; return np.where(a<=0.04045,a/12.92,((a+0.055)/1.055)**2.4).astype(np.float32)
def srgb(x): x=np.clip(x,0,1); return np.where(x<=0.0031308,x*12.92,1.055*np.power(np.maximum(x,1e-9),1/2.4)-0.055)
_g={}
CLEAR={'male'}
def glob(name,w):
    if name not in _g: _g[name]=np.load(B+f'raw/{name}_{w}.npy',mmap_mode='r') if os.path.exists(B+f'raw/{name}_{w}.npy') else None
    return _g[name]
def cut(im,b,N,W):
    w,s,e,n=b; H=W//2; x0=(w+180)/360*W; x1=(e+180)/360*W; y0=(90-n)/180*H; y1=(90-s)/180*H; m=4
    ix0,ix1,iy0,iy1=math.floor(x0)-m,math.ceil(x1)+m,max(0,math.floor(y0)-m),min(H,math.ceil(y1)+m); xs=np.arange(ix0,ix1)%W; p=np.asarray(im[iy0:iy1])[:,xs]
    X=(np.arange(N)+0.5)/N*(x1-x0)+x0-ix0-0.5; Y=(np.arange(N)+0.5)/N*(y1-y0)+y0-iy0-0.5; mx,my=np.meshgrid(X.astype(np.float32),Y.astype(np.float32)); return cv2.remap(p,mx,my,cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE)
def blur(a,s):
    if s<8: return cv2.GaussianBlur(a,(0,0),s,borderType=cv2.BORDER_REFLECT)
    k=max(1,int(s/4)); h,w=a.shape[:2]; q=cv2.resize(a,(max(8,w//k),max(8,h//k)),interpolation=cv2.INTER_AREA); q=cv2.GaussianBlur(q,(0,0),s/k,borderType=cv2.BORDER_REFLECT); return cv2.resize(q,(w,h),interpolation=cv2.INTER_CUBIC)
def run(key,km,W=16384):
    z=np.load(WORK+f'reg/{key}_{km}.npz'); a=z['a']; c=z['c']; b=z['b']; N=a.shape[1]; px=km/N
    s2=np.moveaxis(a[:3],0,-1).astype(np.float32)/10000; valid=(a[:3].min(0)>0); water=(c==80)|(c==0); sea0=c==0
    dl=cv2.distanceTransform((~water).astype(np.uint8),cv2.DIST_L2,5); dw=cv2.distanceTransform(water.astype(np.uint8),cv2.DIST_L2,5); sd=cv2.GaussianBlur(np.where(water,0.5-dw,dl-0.5).astype(np.float32),(0,0),0.6)
    bm=lin(np.clip(cut(glob('day',W),b,N,W),0,255)); L=(~water).astype(np.float32)
    # Blue Marble mixes land and water within ~2 km of a shore: trust it only away from the coast
    deep_l=np.clip(sd*px/2.5-0.4,0.02,1)*L; deep_s=np.clip(-sd*px/2.5-0.4,0.001,1)*(1-L); vl=L*valid
    s=max(3.0,12/px); sr=min(s,N/5)
    def nb(im,w,s): d=blur(w,s); return np.dstack([blur(im[...,i]*w,s) for i in range(3)])/np.maximum(d,1e-5)[...,None],d
    tgt,_=nb(bm,deep_l+1e-4*L,sr); own,_=nb(s2,vl+1e-6,sr); ratio=np.clip(tgt/np.maximum(own,1e-4),0.15,1.9)
    y=(ratio@np.array([0.3,0.55,0.15],np.float32))[...,None]; cs={1024:0.9,205:0.6,41:0.35}.get(km,0.6); ratio=y+(ratio-y)*cs; ratio=ratio*{1024:1.0,205:1.06,41:1.15}.get(km,1.0)
    land=np.where(valid[...,None],s2,own)*ratio
    y=(land@np.array([0.2126,0.7152,0.0722],np.float32))[...,None]; land=np.maximum(y+(land-y)*1.10,0); hi=np.maximum(land-0.45,0); land=land-hi+hi/(1+hi*2)
    # water: the global map's own sea colour, with the composite's pattern (silt, shallows, rivers) laid over it where it exists
    sg=max(3.0,min(6/px,N/6)); dws=blur(deep_s,sg); PR=np.array([0.0030,0.0085,0.0170],np.float32); ssea=(np.dstack([blur(bm[...,i]*deep_s,sg) for i in range(3)])+PR*0.10)/(dws+0.10)[...,None]; lum=ssea@np.array([0.2126,0.7152,0.0722],np.float32); ssea=ssea*np.minimum(1,0.035/np.maximum(lum,1e-5))[...,None]; gm=ssea[...,1]; cap=np.maximum(ssea[...,0],ssea[...,2])*1.25+0.0015; ex=np.maximum(gm-cap,0)*0.8; ssea=ssea+np.stack([ex*0.30,-ex,ex*0.55],-1); vw=(valid&water).astype(np.float32); near,_=nb(s2,vw+1e-6,max(1.2,0.12/px)); low,cov=nb(s2,vw+1e-6,sr*1.0)
    edge=cv2.distanceTransform(np.pad(valid.astype(np.uint8),1,constant_values=1),cv2.DIST_L2,5)[1:-1,1:-1]; keep=blur(np.clip(edge*px/(6 if km>300 else 2.5),0,1).astype(np.float32),max(2.0,1.2/px)); keep=(keep*keep*(3-2*keep))[...,None]
    pat=np.clip(near/np.maximum(low,1e-4),0.35,3.0); inland=np.clip(1-dw*px/8,0,1)[...,None]; sea=ssea*(1+(pat-1)*keep*0.9); 
    if key in CLEAR and vw.sum()>500:   # clear tropical water: bring the reefs back, measured against the dark open sea in the same picture
        base=np.percentile(near[vw>0],30,axis=0).astype(np.float32); add=np.maximum(near-base*1.05,0); g=np.maximum(np.minimum(add[...,1],add[...,2])-0.006,0); add=np.dstack([np.minimum(add[...,0],g*0.7),np.minimum(add[...,1],g*1.5),np.minimum(add[...,2],g*1.35)]); sea=sea+add*0.6*keep
    m=np.clip(sd+0.5,0,1)[...,None]; o=sea*(1-m)+land*m
    built=(c==50).astype(np.float32); bn=cut(glob('nightlin',8192),b,N,8192); bn=np.maximum(bn,0); bs=blur(built,max(2.0,2.4/px)); hp=np.clip((s2.mean(-1)/np.maximum(blur(s2.mean(-1),max(1.5,0.35/px)),1e-3)),0.3,2.2)**({1024:1.0,205:1.4,41:2.2}.get(km,1.0))
    li=bn*(0.10*(np.clip(sd*px/0.12+0.5,0.05,1) if km<1000 else 1.0)+0.90*np.clip(built*hp/np.maximum(bs,0.10),0,5)); lights=li/(1+li*{1024:0.35,205:0.9,41:1.6}.get(km,0.5))*{1024:1.1,205:1.3,41:1.5}.get(km,1.1)
    return (srgb(o)*255+0.5).astype(np.uint8),np.round(np.clip(128+sd*16,0,255)).astype(np.uint8),(np.clip(lights,0,1)**(1/2.2)*255+0.5).astype(np.uint8),b
def prep():
    if not os.path.exists(B+'raw/day_16384.npy'): np.save(B+'raw/day_16384.npy',np.asarray(Image.open(B+'raw/day_16384.png')))
    if not os.path.exists(B+'raw/nightlin_8192.npy'): n=np.asarray(Image.open(B+'raw/night_8192.png')).astype(np.float32)/255; np.save(B+'raw/nightlin_8192.npy',(n**2.2).astype(np.float32))
def save(key,km,qd=74):
    d,co,li,b=run(key,km); o=WORK+'regions/'; os.makedirs(o,exist_ok=True); r=[]
    for t,im,q in (('day',d,qd),('coast',co,50),('night',li,55)):
        p=o+f'{key}_{km}_{t}.webp'; im=cv2.resize(im,(1024,1024),interpolation=cv2.INTER_AREA) if t=='night' and km<1000 else im; Image.fromarray(im).save(p,'WEBP',quality=q,method=4); r.append(os.path.getsize(p))
    return r,b,d,co,li
if __name__=='__main__':
    prep(); import json; J=WORK+'extra_bounds.json'; box=json.load(open(J)) if os.path.exists(J) else {}
    for a in sys.argv[3:]:
        key,km=a.split(':'); t=time.time(); r,b,*_=save(key,int(km)); box[f'{key}_{km}']=[round(float(v),6) for v in b]; print(key,km,*r,'bounds',*box[f'{key}_{km}'],round(time.time()-t,1),flush=True)
    json.dump(box,open(J,'w'))
