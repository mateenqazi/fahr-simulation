"""Stream 3D XYZ CityGML with a declared EPSG:25832 horizontal frame to NDJSON."""
import json
import sys
import xml.etree.ElementTree as ET
from survey_frame import scene

surfaces = {'RoofSurface', 'WallSurface', 'GroundSurface', 'Window', 'Door', 'OuterCeilingSurface'}


def extract(path):
    frame = False
    for event, elem in ET.iterparse(path, events=('start', 'end')):
        if event == 'start':
            if 'srsName' in elem.attrib:
                if not elem.get('srsName').endswith((':25832', '/25832')):
                    raise ValueError('Expected EPSG:25832')
                frame = True
            continue
        if elem.tag.split('}')[-1] != 'Building':
            continue
        if not frame:
            raise ValueError('Missing CRS')
        faces = []
        for surface in elem.iter():
            kind = surface.tag.split('}')[-1]
            if kind not in surfaces:
                continue
            for geometry in surface.findall('./{*}lod2MultiSurface'):
                for polygon in geometry.findall('.//{*}Polygon'):
                    rings = []
                    for ring in polygon.findall('./*/{*}LinearRing'):
                        coords = ring.find('./{*}posList')
                        if coords is None or coords.get('srsDimension', '3') != '3':
                            raise ValueError('Expected XYZ posList')
                        values = list(map(float, coords.text.split()))
                        if len(values) < 12 or len(values) % 3 or values[:3] != values[-3:]:
                            raise ValueError('Invalid polygon')
                        rings.append([scene(*values[i:i+3]) for i in range(0, len(values), 3)])
                    if rings:
                        faces.append([kind, rings])
        if faces:
            yield dict(source=path, id=elem.get('{http://www.opengis.net/gml}id'), surfaces=faces)
        elem.clear()


if __name__ == '__main__':
    for building in extract(sys.argv[1]):
        print(json.dumps(building, allow_nan=False))
