"""Compare independently surveyed controls with simulator exports. Never infer verification."""
import json
import math
import sys
from pathlib import Path
from PIL import Image, ImageChops, ImageStat
from survey_frame import grid


def compare_images(pair, folder):
    real, sim = pair['reference'], pair['simulation']
    if real.get('status') != 'surveyed' or not real.get('source'):
        return {'status': 'unassessed'}
    # Camera positions use the same ETRS89 grid, elevations in the same datum.
    if len(real['xyz']) != 3 or math.dist(real['xyz'], sim['xyz']) > 0.25 or any(
        abs(math.remainder(real[k] - sim[k], 360)) > 0.5 for k in ('yaw', 'pitch', 'roll', 'fov')
    ):
        return {'status': 'camera mismatch'}
    with Image.open(folder / real['file']) as a, Image.open(folder / sim['file']) as b:
        if a.size != b.size:
            return {'status': 'resolution mismatch'}
        diff = ImageChops.difference(a.convert('RGB'), b.convert('RGB'))
        return {'status': 'compared', 'meanAbsoluteRGB': sum(ImageStat.Stat(diff).mean) / 3}


def report(data, folder=Path('.')):
    scene = {item['id']: item for item in data.get('simulation', [])}
    if len(scene) != len(data.get('simulation', [])):
        raise ValueError('Duplicate simulation ID')
    errors, skipped, missing, mismatches = [], [], [], []
    for ref in data.get('reference', []):
        key = ref['id']
        if ref.get('status') != 'surveyed' or not ref.get('source'):
            skipped.append(key)
            continue
        if key not in scene:
            missing.append(key)
            continue
        item = scene[key]
        horizontal = math.dist(grid(item['x'], item['z']), (ref['easting'], ref['northing']))
        vertical = None
        if 'height' in ref and 'height' in item:
            vertical = abs(ref['height'] - item['height'])
        if ref['kind'] != item['kind'] or ('sign' in ref and ref['sign'] != item.get('sign')):
            mismatches.append(key)
        errors.append(dict(id=key, kind=ref['kind'], horizontalMetres=horizontal, verticalMetres=vertical,
                           simulationSource=item.get('source', 'unknown')))
    errors.sort(key=lambda e: max(e['horizontalMetres'], e['verticalMetres'] or 0), reverse=True)
    return dict(controlStatus='compared' if errors else 'unassessed', missing=missing,
                classificationErrors=mismatches, skipped=skipped, largestDisplacementsFirst=errors,
                cameras=[compare_images(p, folder) for p in data.get('cameras', [])])


if __name__ == '__main__':
    path = Path(sys.argv[1])
    print(json.dumps(report(json.loads(path.read_text()), path.parent), allow_nan=False, indent=2))
