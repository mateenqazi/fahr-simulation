import math
import tempfile
import unittest
from pathlib import Path
from PIL import Image
from survey_frame import grid, scene
from validate_twin import report
from citygml import extract
from opendrive import export
from dgm import profile
import numpy as np


class Twin(unittest.TestCase):
    def test_controls(self):
        e, n = grid(0, 0)
        self.assertLess(math.dist((e, n), (475907.636, 5551860.581)), .002)
        self.assertLess(math.dist(scene(e, n, 92), [0, 92, 0]), 1e-6)
        ref = dict(id='a', kind='sign', sign='206', source='fixture', status='surveyed',
                   easting=e+3, northing=n+4, height=101)
        stats = report(dict(reference=[ref, dict(ref, id='b'), dict(ref, id='c', status='estimated')],
                            simulation=[dict(id='a', kind='sign', sign='205', x=0, z=0, height=100)]))
        self.assertEqual(stats['missing'], ['b'])
        self.assertEqual(stats['skipped'], ['c'])
        self.assertEqual(stats['classificationErrors'], ['a'])
        self.assertAlmostEqual(stats['largestDisplacementsFirst'][0]['horizontalMetres'], 5)
        self.assertEqual(stats['largestDisplacementsFirst'][0]['verticalMetres'], 1)
        self.assertEqual(report({})['controlStatus'], 'unassessed')

    def test_images(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            for name, value in [('a', 50), ('b', 60)]:
                Image.new('L', (8, 8), value).save(folder / (name + '.png'))
            a = dict(xyz=[475908, 5551861, 100], yaw=0, pitch=0, roll=0, fov=50,
                     source='fixture', file='a.png', status='surveyed')
            pair = dict(reference=a, simulation=dict(a, file='b.png'))
            self.assertEqual(report(dict(cameras=[pair]), folder)['cameras'][0]['meanAbsoluteRGB'], 10)
            pair['simulation']['yaw'] = 1
            self.assertEqual(report(dict(cameras=[pair]), folder)['cameras'][0]['status'], 'camera mismatch')

    def test_surfaces(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'fixture.gml'
            path.write_text("""<Building srsName="EPSG:25832"><RoofSurface><lod2MultiSurface>
              <Polygon><exterior><LinearRing><posList>475908 5551861 110 475910 5551861 112
              475910 5551864 110 475908 5551861 110</posList></LinearRing></exterior></Polygon>
              </lod2MultiSurface></RoofSurface></Building>""")
            self.assertEqual(next(extract(str(path)))['surfaces'][0][1][0][1][1], 112)

    def test_roads_and_heights(self):
        data = dict(junctions=[dict(x=0,z=0), dict(x=3,z=4)], roads=[dict(name='A&B', **{'from':0,'to':1})])
        road = export(data).find('road')
        self.assertEqual(float(road.get('length')), 5)
        self.assertEqual(len(road.findall('.//width')), 2)

        class Raster:
            def sample(self, points, masked):
                return [np.ma.array([100+i]) for i in range(len(points))]
        self.assertEqual(profile(Raster(), [(0, 0), (8, 0)]), [[0, 100], [.5, 101], [1, 102]])


if __name__ == '__main__':
    unittest.main()
