"""Match same-name roads to nearby, roughly parallel municipal counting sections."""
from geo import *
from collections import defaultdict
import re

def name(s):
    return re.sub(r'[\W_]', '', s.casefold().replace('straße','strasse').replace('strasse','str'))

def parts(points):
    for (x,z),(u,v) in zip(points,points[1:]):
        length = math.hypot(u-x,v-z)
        if length>0:
            yield x,z,(u-x)/length,(v-z)/length,length

counts = defaultdict(list)
features = json.loads((cache/'traffic').read_text())
assert len(features['features']) == int(features['totalFeatures'])
for f in features['features']:
    props = f['properties']
    line = list(parts([point(*p) for p in f['geometry']['coordinates']]))
    if props['mittl_bel']>0:
        counts[name(props['str_name'])].append((line,props['mittl_bel'],props['zaehldatum'],f['id']))

rows = []
for i,r in enumerate(streets['roads']):
    if not r.get('name') or not counts.get(name(r['name'])): continue
    a,b = [streets['junctions'][r[k]] for k in ('from','to')]
    path = list(parts([(p['x'],p['z']) for p in [a,*r.get('via',[]),b]]))
    # Require the centre of the road to fall within the counting section.
    left = sum(p[-1] for p in path)/2
    for x,z,u,v,length in path:
        if left<=length: break
        left -= length
    x,z = x+left*u,z+left*v
    matches = []
    for line,value,date,ident in counts[name(r['name'])]:
        for e,n,h,k,length in line:
            along = (x-e)*h+(z-n)*k
            d = abs((x-e)*k-(z-n)*h)
            if 0<=along<=length and d<23 and abs(u*h+v*k)>.85:
                matches.append((round(d,1),value,date,ident))
    if matches:
        rows.append([i,r['name'],a['x'],a['z'],*min(matches)])
save('traffic',rows)
print(len(rows),len(set(r[-1] for r in rows)))
