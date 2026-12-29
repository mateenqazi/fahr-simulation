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
for key,rows in tiles.items():
    save(key,rows)
save('inventory', {key:len(rows) for key,rows in tiles.items()})
print(len(seen),len(tiles))
