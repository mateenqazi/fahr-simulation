"""Screen one Frankfurt survey window for possible discrepancies. No verified matches."""
import json
import math
import statistics
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path
from frankfurtSurvey import read_square


def check(records, x, z, radius):
    folder = Path('public/maps/frankfurt')
    streets = json.loads((folder / 'streets.json').read_text())
    size = streets['square']
    blocks = {}
    for key in streets['squares']:
        i, j = map(int, key.split('_'))
        if abs(i * size - x) > radius + size * 2 or abs(j * size - z) > radius + size * 2:
            continue
        for index, (_, height, _, *points) in enumerate(json.loads((folder / (key + '.json')).read_text())['blocks']):
            xs, zs = points[::2], points[1::2]
            bounds = [v / 10 for v in (min(xs), min(zs), max(xs), max(zs))]
            meta = streets['architecture'].get(key, {}).get(str(index), {})
            if not meta.get('tower'):
                blocks[f'{key}/{index}'] = (bounds, meta.get('total', height))
    candidates = {}
    for identifier, (west, north, east, south, _, height, _) in records:
        matches = []
        for key, (bounds, total) in blocks.items():
            a, b, c, d = bounds
            overlap = max(0, min(east, c) - max(west, a)) * max(0, min(south, d) - max(north, b))
            union = (east-west)*(south-north) + (c-a)*(d-b) - overlap
            if union > 0 and overlap / union >= 0.75:
                offset = math.hypot(west+east-a-c, north+south-b-d) / 2
                matches.append(dict(block=key, survey=identifier, offsetM=round(offset, 2),
                                    heightDeltaM=round(total-height, 2)))
        if len(matches) == 1:
            candidates.setdefault(matches[0]['block'], []).append(matches[0])
    rows = [items[0] for items in candidates.values() if len(items) == 1]
    rows.sort(key=lambda r: max(abs(r['heightDeltaM']), r['offsetM']), reverse=True)
    return dict(status='approximate matches only', centreXZ=[x, z], radiusM=radius,
                surveyRecords=len(records), candidates=len(rows), unresolved=len(records)-len(rows),
                medianBoxCentreOffsetM=statistics.median(r['offsetM'] for r in rows) if rows else None,
                medianAbsoluteHeightDeltaM=statistics.median(abs(r['heightDeltaM']) for r in rows) if rows else None,
                inspectFirst=rows[:10])


def districts():
    streets = json.loads(Path('public/maps/frankfurt/streets.json').read_text())
    for district in streets['districts']:
        point = streets['junctions'][district['from']]
        x, z = point['x'], point['z']
        try:
            records = list(read_square(x, z, 100))
            result = check(records, x, z, 100)
            result['inspectFirst'] = result['inspectFirst'][:2]
        except (OSError, ET.ParseError, ValueError) as error:
            result = dict(status='unassessed', reason=type(error).__name__)
        yield dict(district=district['name'], **result)
        time.sleep(0.5)


if __name__ == '__main__':
    if sys.argv[1:] == ['--districts']:
        for entry in districts():
            print(json.dumps(entry, ensure_ascii=False), flush=True)
        sys.exit()
    x, z, radius = map(float, sys.argv[1:4])
    records = json.loads(Path(sys.argv[4]).read_text()) if len(sys.argv) > 4 else list(read_square(x, z, radius))
    print(json.dumps(check(records, x, z, radius), indent=2))
