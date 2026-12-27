"""Export unlinked reference lines. Lane dimensions are simulator estimates."""
import json
import math
import sys
import xml.etree.ElementTree as ET

add = ET.SubElement


def export(data):
    root = ET.Element('OpenDRIVE')
    add(root, 'header', revMajor='1', revMinor='6', name='Frankfurt local east/north, estimated lanes')
    nodes = data['junctions']
    for i, r in enumerate(data['roads']):
        points = [nodes[r['from']], *r.get('via', []), nodes[r['to']]]
        road = add(root, 'road', name=r.get('name', ''), id=str(i), junction='-1', rule='RHT')
        plan = add(road, 'planView')
        length = 0.
        for a, b in zip(points, points[1:]):
            dx, dy = b['x'] - a['x'], a['z'] - b['z']
            distance = math.hypot(dx, dy)
            if distance:
                line = add(plan, 'geometry', s=str(length), x=str(a['x']), y=str(-a['z']),
                           hdg=str(math.atan2(dy, dx)), length=str(distance))
                add(line, 'line')
                length += distance
        if not length:
            raise ValueError(f'Empty road {i}')
        road.set('length', str(length))
        count = r.get('lanes', 1)
        half = 7 if count == 2 and not r.get('oneway') else 4
        lanes = add(road, 'lanes')
        if r.get('oneway'):
            add(lanes, 'laneOffset', s='0', a=str(half), b='0', c='0', d='0')
        section = add(lanes, 'laneSection', s='0')
        for side, sign in [('left', 1), ('center', 0), ('right', -1)]:
            if sign == 1 and r.get('oneway'):
                continue
            group = add(section, side)
            if not sign:
                add(group, 'lane', id='0', type='none', level='false')
                continue
            width = half * (2 if r.get('oneway') else 1) / count
            for number in range(1, count + 1):
                lane = add(group, 'lane', id=str(sign * number), type='driving', level='false')
                add(lane, 'width', sOffset='0', a=str(width), b='0', c='0', d='0')
        add(road, 'userData', code='accuracy', value='estimated, unlinked, no surveyed lane widths')
    return ET.ElementTree(root)


if __name__ == '__main__':
    with open('public/maps/frankfurt/streets.json') as source:
        export(json.load(source)).write(sys.argv[1], encoding='utf-8', xml_declaration=True)
