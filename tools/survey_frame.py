"""Shared EPSG:25832 import frame. Heights remain in source datum, metres."""
import math
from pyproj import Transformer

to_geo = Transformer.from_crs(25832, 4258, always_xy=True)
to_grid = Transformer.from_crs(4258, 25832, always_xy=True)
lat, lon = 50.1185, 8.663
phi = math.radians(lat)
north = 111132.92 - 559.82 * math.cos(2 * phi) + 1.175 * math.cos(4 * phi)
east = 111412.84 * math.cos(phi) - 93.5 * math.cos(3 * phi)


def scene(easting, northing, height):
    lng, latitude = to_geo.transform(easting, northing, errcheck=True)
    if not (8 < lng < 9.5 and 49.7 < latitude < 50.5 and math.isfinite(height)):
        raise ValueError("Check Frankfurt CRS, axis order and height")
    return [(lng - lon) * east, height, (lat - latitude) * north]


def grid(x, z):
    return to_grid.transform(lon + x / east, lat - z / north, errcheck=True)
