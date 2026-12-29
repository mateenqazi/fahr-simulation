"""Assign each injury crash to at most one simulated intersection within 35 m."""
from geo import *
import zipfile, csv, io
from scipy.spatial import cKDTree
from collections import defaultdict, Counter

nodes = streets['junctions']
degree = Counter(i for r in streets['roads'] for i in [r['from'],r['to']])
ids = [i for i,n in enumerate(nodes) if degree[i]>=3 and n['control']!='bend']
index = cKDTree([(nodes[i]['x'],nodes[i]['z']) for i in ids])
groups = defaultdict(Counter)
for year in range(2021,2026):
    with zipfile.ZipFile(cache/f'{year}.zip') as archive:
        path, = [p for p in archive.namelist() if p.lower().endswith(('.csv','.txt'))]
        stream = io.TextIOWrapper(archive.open(path),encoding='utf-8-sig')
        for r in csv.DictReader(stream,delimiter=';'):
            if int(r['ULAND'])!=6 or int(r['UREGBEZ'])!=4 or int(r['UKREIS'])!=12 or r['IstPKW']!='1':
                continue
            d,k = index.query(point(r['LINREFX'],r['LINREFY']))
            if d>35: continue
            g = groups[ids[k]]
            g['total'] += 1
            g['cycles'] += int(r['IstRad'])
            g['walkers'] += int(r['IstFuss'])
            g['turns'] += int(r['UTYP1'] in ('2','3'))
            g['dark'] += int(r['ULICHTVERH']=='2')
            g['wet'] += int(r['IstStrassenzustand']=='1')
            g[str(year)] += 1
rows = [dict(x=nodes[i]['x'],z=nodes[i]['z'],**g) for i,g in groups.items() if g['total']>=5]
save('crashes',sorted(rows,key=lambda g:-g['total']))
print(len(rows),sum(g['total'] for g in rows))
