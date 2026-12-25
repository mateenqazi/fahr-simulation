import * as THREE from 'three/webgpu';
import { net, type Point } from '../../geometry';
import { CHARCOAL } from './Cabin';
import { Parts } from './InteriorMaterials';
import { rimSections } from './WheelGrip';
import { buildSteeringButtons } from './SteeringButtons';

const LEATHER = '#9b542f';
const SATIN = '#60696d';

/** One continuous leather grip. The centreline and cross section are in metres. */
function rim() {
  const rows: Point[][] = [];
  for (const { p, t } of rimSections) {
    const palm = Math.exp(-((p.y / 0.061) ** 2));
    const thumb = Math.exp(-(((p.y - 0.055) / 0.022) ** 2));
    rows.push(Array.from({ length: 25 }, (_, j): Point => {
      const a = 2 * Math.PI * j / 24;
      const out = Math.cos(a);
      const width = 0.016 + 0.003 * palm + 0.009 * thumb * Math.max(0, -out);
      const z = (0.018 + 0.003 * palm + 0.002 * thumb) * Math.sin(a);
      return [p.x + t.y * width * out, p.y - t.x * width * out, z];
    }));
  }
  return net(rows);
}

function mould(shape: THREE.Shape, depth: number, radius: number) {
  return new THREE.ExtrudeGeometry(shape, {
    depth, bevelSize: radius, bevelThickness: radius, bevelSegments: 4, curveSegments: 12,
  }).translate(0, 0, -depth / 2);
}

function spoke(side: number) {
  const s = new THREE.Shape();
  s.moveTo(side * 0.035, 0.016);
  s.bezierCurveTo(side * 0.078, 0.03, side * 0.117, 0.018, side * 0.157, 0.035);
  s.lineTo(side * 0.154, -0.023);
  s.bezierCurveTo(side * 0.102, -0.019, side * 0.089, -0.027, side * 0.042, -0.05);
  s.closePath();
  return mould(s, 0.014, 0.004).translate(0, 0, -0.005);
}

/** Two curved blades leave an opening between the horn pad and the flat base. */
function blade(side: number) {
  const s = new THREE.Shape();
  s.moveTo(side * 0.028, -0.035);
  s.bezierCurveTo(side * 0.029, -0.066, side * 0.011, -0.086, side * 0.009, -0.12);
  s.lineTo(side * 0.032, -0.12);
  s.bezierCurveTo(side * 0.035, -0.08, side * 0.049, -0.054, side * 0.074, -0.025);
  s.closePath();
  const blade = mould(s, 0.012, 0.0035);
  // Roll the outer edge away from the driver so the metal catches the light as the wheel turns.
  const p = blade.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const across = (side * p.getX(i) - 0.023 - 0.34 * (p.getY(i) + 0.12)) / 0.024;
    p.setZ(i, p.getZ(i) - 0.003 - 0.009 * across ** 2);
  }
  blade.computeVertexNormals();
  return blade;
}

/** Give both the leather and its backing a broad crown and a tapered lower edge. */
function hub(profile: [number, number][]) {
  const curve = new THREE.SplineCurve(profile.map(([r, z]) => new THREE.Vector2(r, z)));
  const g = new THREE.LatheGeometry(curve.getPoints(24), 64).rotateX(Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    p.setXY(i, x * (1.13 + 4 * y), y * 0.92 - 0.006);
  }
  g.computeVertexNormals();
  return g;
}

export function buildSteeringWheel() {
  const parts = new Parts();
  parts.add('leather', LEATHER, rim(), hub([
    [0, 0.03], [0.034, 0.028], [0.047, 0.023], [0.052, 0.015], [0.053, 0.004],
  ]));
  parts.add('rubber', '#101316', hub([[0.057, 0.004], [0.058, -0.008], [0.047, -0.034], [0, -0.034]]));
  parts.add('aluminium', SATIN, hub([[0.05, 0.01], [0.055, 0.009], [0.058, 0.004], [0.058, 0]]));
  for (const side of [-1, 1]) {
    parts.add('plastic', CHARCOAL, spoke(side));
    parts.add('aluminium', SATIN, blade(side));
  }
  const group = parts.build();
  group.add(buildSteeringButtons(0.007));
  return group;
}
