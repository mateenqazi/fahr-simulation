"""Preserve municipal measurements, leaving missing values unset."""
from geo import *
from collections import defaultdict
import csv

def measure(raw, maximum):
    try:
        n = float(raw.replace(',', '.'))
        return n if 0 < n <= maximum else None
    except ValueError:
        return None

tiles = defaultdict(list)
seen = set()
with (cache/'trees.csv').open(encoding='utf-8-sig') as file:
    rows = csv.reader(file, delimiter=';')
    next(rows)
    for row in rows:
        ident, _, north, east, species, width, circumference, street, height, diameter, year = row[:11]
        if not east or not north or ident in seen:
            continue
        x,z = point(east,north)
        if f'{math.floor(x/400)}_{math.floor(z/400)}' not in keys:
            continue
        seen.add(ident)
        tile = f'trees{math.floor(x/2000)}_{math.floor(z/2000)}'
        tiles[tile].append([x,z,ident,species.split(',')[0],measure(height,60),measure(width,45),measure(diameter,300)])
def packed(rows):
    # Short distances from tree to tree and a list of the species: half the size of whole rows. Read in src/core/town/inventory.ts.
    species = sorted({row[3] for row in rows})
    place = {name:n for n,name in enumerate(species)}
    short = lambda v: int(v) if v is not None and v == int(v) else v
    values,east,south = [],0,0
    for x,z,ident,name,height,width,diameter in rows:
        a,b = round(x*10),round(z*10)
        values += [a-east,b-south,ident,place[name],short(height),short(width),short(diameter)]
        east,south = a,b
    return {'species':species,'trees':values}

for key,rows in tiles.items():
    save(key,packed(rows))
save('inventory', {key:len(rows) for key,rows in tiles.items()})
print(len(seen),len(tiles))
