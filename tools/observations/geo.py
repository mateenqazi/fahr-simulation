"""Frankfurt simulator metres, matching tools/coordinates.mjs."""
from pathlib import Path
import math, json, os
from pyproj import Transformer

cache = Path(os.environ['FRANKFURT_CACHE'])
root = Path('public/maps/frankfurt')
out = root / 'observations'
out.mkdir(exist_ok=True)
streets = json.loads((root / 'streets.json').read_text())
keys = set(streets['squares'])
phi = math.radians(50.1185)
dx = 111412.84 * math.cos(phi) - 93.5 * math.cos(3 * phi)
dz = 111132.92 - 559.82 * math.cos(2 * phi) + 1.175 * math.cos(4 * phi)
inverse = Transformer.from_crs(25832, 4326, always_xy=True).transform
forward = Transformer.from_crs(4326, 25832, always_xy=True).transform

def point(e, n):
    lon, lat = inverse(float(str(e).replace(',', '.')), float(str(n).replace(',', '.')))
    return round((lon - 8.663) * dx, 1), round((50.1185 - lat) * dz, 1)

def save(name, value):
    (out / (name + '.json')).write_text(json.dumps(value, separators=(',', ':'), ensure_ascii=False) + '\n')
