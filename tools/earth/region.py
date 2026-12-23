"""Reads one place out of the ESA WorldCover 2021 composite and land cover (public buckets, CC BY 4.0, credit required) in the same longitude and latitude space as the global maps.
Run: python region.py <earth folder with raw/tiles.json> <work folder> <key> <lon> <lat> 205x2048 41x2048   -> <work folder>/reg/<key>_<km>.npz"""
import os,sys,json,time,math
os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif',GDAL_HTTP_TIMEOUT='25',GDAL_HTTP_MAX_RETRY='3',GDAL_HTTP_RETRY_DELAY='0.5',GDAL_CACHEMAX='512',CURL_CA_BUNDLE='/root/.ccr/ca-bundle.crt',VSI_CACHE='FALSE',GDAL_NUM_THREADS='1')
import numpy as np, rasterio, cv2
from rasterio.windows import from_bounds
from rasterio.enums import Resampling
from concurrent.futures import ThreadPoolExecutor
cv2.setNumThreads(2)
B,WORK=sys.argv[1].rstrip('/')+'/',sys.argv[2].rstrip('/')+'/'
def nm(la,lo): return ('N%02d'%la if la>=0 else 'S%02d'%-la)+('E%03d'%lo if lo>=0 else 'W%03d'%-lo)
def s2url(la,lo): t=nm(la,lo); return f'/vsicurl/https://esa-worldcover-s2.s3.eu-central-1.amazonaws.com/rgbnir/2021/{t[:3]}/ESA_WorldCover_10m_2021_v200_{t}_S2RGBNIR.tif'
def lcurl(la,lo): return f'/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{nm(la,lo)}_Map.tif'
T=json.load(open(B+'raw/tiles.json')); T={k:set(v) for k,v in T.items()}
def read(url,box,shape,bands,out,ofs,resamp):
    """box: (w,s,e,n) in the tile; writes into out[:,y0:y1,x0:x1]"""
    import re
    if re.search(r'v200_([NS]\d\d[EW]\d\d\d)_',url).group(1) not in T['s2' if 'S2RGBNIR' in url else 'lc']: return 0
    for k in range(8):
        try:
            with rasterio.open(url) as d:
                win=from_bounds(*box,transform=d.transform); a=d.read(bands,window=win,out_shape=(len(bands),)+shape,resampling=resamp,boundless=False)
            y,x=ofs; out[:,y:y+shape[0],x:x+shape[1]]=a; return 1
        except rasterio.errors.RasterioIOError as e:
            time.sleep(0.3+0.4*k)
    return -1
def grid(w,s,e,n,step,N):
    """split a lon/lat window into source tiles with matching pixel ranges"""
    px=(e-w)/N; py=(n-s)/N; J=[]
    for la in range(int(math.floor(s/step)*step),int(math.ceil(n/step)*step),step):
        for lo in range(int(math.floor(w/step)*step),int(math.ceil(e/step)*step),step):
            x0=max(0,round((lo-w)/px)); x1=min(N,round((lo+step-w)/px)); y0=max(0,round((n-(la+step))/py)); y1=min(N,round((n-la)/py))
            if x1<=x0 or y1<=y0: continue
            box=(max(lo,w+x0*px),max(la,n-y1*py),min(lo+step,w+x1*px),min(la+step,n-y0*py)); LO=(lo+180)%360-180
            J.append((la,LO,(box[0]-lo+LO,box[1],box[2]-lo+LO,box[3]),(y1-y0,x1-x0),(y0,x0)))
    return J
def window(lon,lat,km,N):
    dlat=km/111.195; dlon=km/(111.195*math.cos(math.radians(lat))); w,s,e,n=lon-dlon/2,lat-dlat/2,lon+dlon/2,lat+dlat/2
    a=np.zeros((4,N,N),np.uint16); c=np.zeros((1,N,N),np.uint8); jobs=[(s2url(j[0],j[1]),j[2],j[3],[1,2,3,4],a,j[4],Resampling.average) for j in grid(w,s,e,n,1,N)]+[(lcurl(j[0],j[1]),j[2],j[3],[1],c,j[4],Resampling.nearest) for j in grid(w,s,e,n,3,N)]
    with ThreadPoolExecutor(20) as ex: r=list(ex.map(lambda q:read(*q),jobs))
    return a,c[0],(w,s,e,n),(len(jobs),r.count(0),r.count(-1))
if __name__=='__main__':
    key,lon,lat=sys.argv[3],float(sys.argv[4]),float(sys.argv[5]); os.makedirs(WORK+'reg',exist_ok=True)
    for km,N in [tuple(map(float,z.split('x'))) for z in sys.argv[6:]]:
        t=time.time(); a,c,b,info=window(lon,lat,km,int(N)); np.savez(WORK+f'reg/{key}_{int(km)}.npz',a=a,c=c,b=np.array(b)); print(key,int(km),'km',int(N),'px',info,round(time.time()-t,1),'s',flush=True)
