"""Classify DOP20 colour infrared into transparent, likely vegetation and likely hard surfaces."""
from geo import *
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
import numpy as np
import subprocess

def classify(tile):
    i,j = tile
    a,b = i*4000,j*4000
    e,n = forward(8.663+(a+2000)/dx, 50.1185-(b+2000)/dz)
    west,south = round(e)-2040,round(n)-2040
    url = ('https://www.gds-srv.hessen.de/cgi-bin/lika-services/ogc-free-images.ows?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap'
           f'&LAYERS=he_dop20_cir&STYLES=&SRS=EPSG:25832&BBOX={west},{south},{west+4080},{south+4080}&WIDTH=1632&HEIGHT=1632&FORMAT=image/png')
    path = cache / f'cir{i}_{j}.png'
    if not path.exists():
        subprocess.run(['curl','-fsSL','--retry','3',url,'-o',str(path)],check=True)
    photo = Image.open(path)
    assert photo.size == (1632,1632)
    axis = (np.arange(1600)+.5)*2.5
    x,z = np.meshgrid(axis+a, axis+b)
    u,v = forward(8.663+x/dx,50.1185-z/dz)
    rgb = np.asarray(photo.convert('RGB'))[((south+4080-v)/2.5).astype(int), ((u-west)/2.5).astype(int)]
    nir,red,green = rgb.astype('float32').transpose(2,0,1)
    ndvi = (nir-red)/(nir+red+1)
    valid = (red+nir>95) & (red+nir<490) & (green>20)
    mask = np.zeros(x.shape,dtype='uint8')
    mask[valid & (ndvi>.19)] = 1
    mask[valid & (abs(ndvi)<.065) & (red>85) & (abs(red-green)<35)] = 2
    image = Image.fromarray(mask,mode='P')
    image.putpalette([0,0,0,0,255,0,255,0,255])
    image.info['transparency'] = 0
    image.convert('RGBA').save(out/f'cover{i}_{j}.webp',lossless=True,quality=100,method=6,exact=True)
    print(tile, round((mask>0).mean(),3),flush=True)

tiles = sorted({tuple(int(c)//10 for c in key.split('_')) for key in keys})
with ThreadPoolExecutor(3) as pool:
    list(pool.map(classify,tiles))
save('cover', tiles)
