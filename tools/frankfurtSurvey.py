"""Optional, offline preparation of open Hessen LoD2 measurements for importCity.mjs.

Run from the repository root with Python 3, using the existing district start list.
Only compact measurements go into the ignored source folder. No service is called by
the game or during a build. Source and licence are documented in CREDITS.md.
"""
import json
import math
import time
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

SERVICE = 'https://inspire-hessen.de/ows/services/org.2.ef07833e-78a6-4c2c-a895-e31de788aac3_wfs'
QUERY = '?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=bu-core3d:Building&SRSNAME=urn:ogc:def:crs:EPSG::7423'
# Same local east/south axes as the road importer. EPSG:7423 returns latitude, longitude, elevation.
LAT, LON = 50.1185, 8.663
PHI = math.radians(LAT)
NORTH = 111132.92 - 559.82 * math.cos(2 * PHI) + 1.175 * math.cos(4 * PHI)
EAST = 111412.84 * math.cos(PHI) - 93.5 * math.cos(3 * PHI)


def sample(building):
    faces = []
    for polygon in building.findall('.//{*}Polygon'):
        ring = polygon.find('./{*}exterior/{*}LinearRing/{*}posList')
        if ring is None or not ring.text:
            continue
        coords = list(map(float, ring.text.split()))
        if len(coords) % 3 or len(coords) < 12:
            continue
        x = [(lon - LON) * EAST for lon in coords[1::3]]
        z = [(LAT - lat) * NORTH for lat in coords[::3]]
        y = coords[2::3]
        area = abs(sum(x[i-1] * z[i] - x[i] * z[i-1] for i in range(len(x)))) / 2
        if area > 1:
            faces.append((area, min(y), max(y), min(x), min(z), max(x), max(z)))
    if not faces:
        return None
    base = min(f[1] for f in faces)
    top = max(f[2] for f in faces)
    ground = max((f for f in faces if f[2] < base + 0.25), default=None)
    if not ground or ground[0] < 15 or not 2.5 < top - base < 320:
        return None
    # Ignore vertical walls, small dormers, ground transitions and lower extensions.
    roof = [f for f in faces if f[1] > base + 2.1 and f[2] > top - 0.4 and f[0] > ground[0] * 0.06]
    if not roof:
        return None
    rise = top - min(f[1] for f in roof)
    # Bounds in the simulator's coordinate system, area, total height and roof rise.
    return [*[round(c, 1) for c in ground[3:]], round(ground[0]), round(top - base, 1), round(rise, 1)]


def read_square(x, z, radius):
    box = (LAT - (z + radius) / NORTH, LON + (x - radius) / EAST,
           LAT - (z - radius) / NORTH, LON + (x + radius) / EAST)
    url = SERVICE + QUERY + '&BBOX=' + ','.join(f'{c:.7f}' for c in box) + ',urn:ogc:def:crs:EPSG::4326'
    with urllib.request.urlopen(url, timeout=60) as response:
        for _, element in ET.iterparse(response, events=('end',)):
            if element.tag.endswith('ExceptionText'):
                raise ValueError(element.text)
            if element.tag.endswith('}Building'):
                record = sample(element)
                if record:
                    yield element.findtext('.//{*}localId'), record
                element.clear()


def main():
    streets = json.loads(Path('public/maps/frankfurt/streets.json').read_text())
    queries = [(a, b, 340) for a in (-680, 0, 680) for b in (230, 910)]
    for district in streets['districts']:
        p = streets['junctions'][district['from']]
        if not (-780 < p['x'] < 780 and 110 < p['z'] < 1030):
            queries.append((p['x'], p['z'], 220))
    records = {}
    for n, query in enumerate(queries):
        for attempt in range(3):
            try:
                records.update(read_square(*query))
                break
            except (OSError, ET.ParseError):
                if attempt == 2:
                    raise
                time.sleep(3 * (attempt + 1))
        print(f'{n+1}/{len(queries)}  {len(records)} measurements', flush=True)
        time.sleep(0.35)
    target = Path('data/city/layers/frankfurt-heights.json')
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(sorted(records.values()), separators=(',', ':')))


if __name__ == '__main__':
    main()
