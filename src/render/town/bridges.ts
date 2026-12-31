import * as THREE from 'three/webgpu';
import type { Bridge } from '../../core/town/bridges';
import { matt } from '../materials';

/** One mesh per crossing. Use the same longitudinal samples as the tyre and camera model. */
export function bridgeMesh(span: Bridge) {
  const vertices: number[] = [], colours: number[] = [];
  const asphalt = new THREE.Color('#505256'), concrete = new THREE.Color('#92938d');
  const paint = new THREE.Color('#eeeede'), steel = new THREE.Color('#596165');
  const w = span.half;
  const count = Math.ceil((span.end - span.start) / 1.5);
  for (let i = 0; i < count; i++) {
    const s = (k: number) => span.start + (span.end - span.start) * k / count;
    const corner = (k: number, x: number, y: number) => {
      const p = span.path.beside(s(k), x);
      return [p.x, span.height(s(k)) + y, p.z];
    };
    const strip = (x: number, y: number, u: number, v: number, colour: THREE.Color) => {
      const a = corner(i, x, y), b = corner(i, u, v), c = corner(i + 1, u, v), d = corner(i + 1, x, y);
      vertices.push(...a, ...b, ...c, ...a, ...c, ...d);
      for (let j = 0; j < 6; j++) colours.push(colour.r, colour.g, colour.b);
    };
    strip(-w, 0, w, 0, asphalt);
    strip(w, -.45, -w, -.45, concrete);
    if (!span.left.road.oneway && !span.right.road.oneway) strip(-.07, .018, .07, .018, paint);
    for (const side of [-1, 1]) {
      const edge = side * w, outside = edge + side * .32;
      strip(edge, 0, edge, .78, concrete);
      strip(edge, .78, outside, .78, steel);
      strip(outside, .78, outside, -.45, concrete);
      strip(edge, -.45, outside, -.45, concrete);
      strip(edge - side * .35, .018, edge - side * .2, .018, paint);
      if (w > 5 && i % 6 < 2) strip(edge / 2 - .07, .018, edge / 2 + .07, .018, paint);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, matt(0xffffff, { vertexColors: true, side: THREE.DoubleSide }));
  mesh.receiveShadow = mesh.castShadow = true;
  return mesh;
}
