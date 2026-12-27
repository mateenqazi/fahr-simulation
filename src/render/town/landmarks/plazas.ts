import * as THREE from 'three/webgpu';
import { once } from '../../once';
import { groundMaterial } from '../../surfaces/groundMaterial';
import { surface } from '../../surfaces/library';

/** A paved square of the old town. Its line stays behind the pavements; buildings may stand on it. */
export interface Plaza {
  name: string;
  tint: string;
  line: readonly (readonly [number, number])[];
}

export const PLAZAS: readonly Plaza[] = [
  { name: 'Römerberg', tint: '#c9b5a4', line: [[1352, 866], [1374, 869], [1400, 874], [1401, 878], [1404, 920], [1398, 932], [1370, 940], [1350, 945], [1342, 930], [1336, 912], [1344, 887]] },
  { name: 'Paulsplatz', tint: '#cfc4b6', line: [[1293, 790], [1338, 778], [1352, 818], [1310, 834], [1284, 841], [1262, 845], [1246, 832], [1240, 815], [1244, 800]] },
  { name: 'Opernplatz', tint: '#d6cfc2', line: [[600, 312], [612, 325], [640, 330], [662, 318], [692, 318], [676, 350], [660, 384], [630, 398], [584, 398], [580, 330]] },
  { name: 'An der Hauptwache', tint: '#cbc6bd', line: [[1104, 546], [1180, 528], [1206, 526], [1210, 545], [1226, 564], [1212, 592], [1160, 590], [1140, 580], [1118, 594], [1096, 594], [1098, 560]] },
  { name: 'Bahnhofsvorplatz', tint: '#c6c3bd', line: [[0, 1174], [30, 1162], [56, 1168], [92, 1192], [108, 1215], [112, 1250], [108, 1300], [104, 1336], [70, 1290], [95, 1270], [62, 1222], [40, 1230]] },
];

/** Just above the lawn (0.14 m), which would otherwise grow here */
export const plazaShape = ({ line }: Plaza) => new THREE.ExtrudeGeometry(new THREE.Shape(line.map(([x, z]) => new THREE.Vector2(x, z))), { depth: 0.03, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, 0.165, 0);

export const plazaMaterial = (tint: string) => once('plaza ' + tint, () => groundMaterial(surface('paving'), { tint, puddles: 0.6 }));
