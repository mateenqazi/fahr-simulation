"""Sample a 1 m DGM GeoTIFF along reviewed at-grade road IDs. Exclude decks and tunnels."""
import json
import math
import sys
import rasterio
from survey_frame import grid


def profile(dem, points):
    samples = []
    length = 0
    for a, b in zip(points, points[1:]):
        d = math.dist(a, b)
        count = math.ceil(d / 4)
        for k in range(count):
            samples.append((length + k*d/count, grid(*(p+(q-p)*k/count for p,q in zip(a,b)))))
        length += d
    samples.append((length, grid(*points[-1])))
    result = []
    for (s, _), value in zip(samples, dem.sample([p for _, p in samples], masked=True)):
        if value.mask.any() or not math.isfinite(value[0]):
            raise ValueError('Missing terrain sample')
        result.append([s / length, round(float(value[0]), 3)])
    return result


if __name__ == '__main__':
    data = json.load(open('public/maps/frankfurt/streets.json'))
    profiles = {}
    with rasterio.open(sys.argv[1]) as dem:
        if dem.crs.to_epsg() != 25832 or dem.res != (1, 1):
            raise ValueError('Expected EPSG:25832 at 1 m')
        for road_id in map(int, sys.argv[2:]):
            road = data['roads'][road_id]
            points = [data['junctions'][road['from']], *road.get('via', []), data['junctions'][road['to']]]
            profiles[road_id] = profile(dem, [(p['x'], p['z']) for p in points])
    print(json.dumps(profiles))
