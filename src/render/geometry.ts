import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Paints all points of a geometry in one colour. */
export function painted(geometry: THREE.BufferGeometry, color: THREE.ColorRepresentation) {
  const { r, g, b } = new THREE.Color(color);
  const count = geometry.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let k = 0; k < count; k++) colors.set([r, g, b], k * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

/** A box whose texture places are in metres, so that bricks have the same size on every wall. */
export function boxInMetres(w: number, h: number, d: number) {
  const box = new THREE.BoxGeometry(w, h, d);
  const { uv, normal, position } = box.attributes;
  for (let k = 0; k < uv.count; k++) {
    const [x, y, z] = [position.getX(k), position.getY(k), position.getZ(k)];
    if (Math.abs(normal.getX(k)) > 0.5) uv.setXY(k, z * Math.sign(normal.getX(k)) * -1, y);
    else if (Math.abs(normal.getY(k)) > 0.5) uv.setXY(k, x, z);
    else uv.setXY(k, x * Math.sign(normal.getZ(k)), y);
  }
  return box;
}

/** One mesh from many parts; each mesh costs the computer one drawing call. */
export function merged(parts: THREE.BufferGeometry[], material: THREE.Material, shadow = true) {
  const same = parts.some((p) => !p.index) ? parts.map((p) => (p.index ? p.toNonIndexed() : p)) : parts;
  const mesh = new THREE.Mesh(mergeGeometries(same), material);
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  return mesh;
}

export function instanced(geometry: THREE.BufferGeometry, material: THREE.Material, places: THREE.Matrix4[], shadow = true) {
  const mesh = new THREE.InstancedMesh(geometry, material, places.length);
  places.forEach((m, n) => mesh.setMatrixAt(n, m));
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

/** The same for many places in a large town: one mesh for each square of 250 metres, so that those behind the driver are left out. */
export function inSquares(geometry: THREE.BufferGeometry, material: THREE.Material, places: THREE.Matrix4[], shadow = true) {
  const squares = new Map<string, THREE.Matrix4[]>();
  for (const place of places) {
    const key = `${Math.floor(place.elements[12] / 250)},${Math.floor(place.elements[14] / 250)}`;
    squares.set(key, [...(squares.get(key) ?? []), place]);
  }
  return [...squares.values()].map((list) => {
    const mesh = instanced(geometry, material, list, shadow);
    mesh.computeBoundingSphere();
    mesh.frustumCulled = true;
    return mesh;
  });
}

export type Point = [number, number, number];

/** A net of points becomes a smooth surface. `skip` leaves holes. */
export function net(rows: Point[][], skip: (row: number, column: number) => boolean = () => false) {
  const columns = rows[0].length;
  const index: number[] = [];
  for (let r = 0; r < rows.length - 1; r++)
    for (let c = 0; c < columns - 1; c++) {
      if (skip(r, c)) continue;
      const a = r * columns + c;
      index.push(a, a + 1, a + columns, a + 1, a + columns + 1, a + columns);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(rows.flat(2), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** A flat plate with round corners; its picture covers it once. */
export function plate(w: number, h: number, r: number) {
  const g = new THREE.ShapeGeometry(roundedShape(w, h, r), 6);
  const { position, uv } = g.attributes;
  for (let k = 0; k < uv.count; k++) uv.setXY(k, position.getX(k) / w + 0.5, position.getY(k) / h + 0.5);
  g.computeBoundingBox();
  return g;
}

/** The outline of a rectangle with round corners around the middle */
export function roundedShape(w: number, h: number, r: number) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2 + r, -h / 2);
  s.lineTo(w / 2 - r, -h / 2).absarc(w / 2 - r, -h / 2 + r, r, -Math.PI / 2, 0, false);
  s.lineTo(w / 2, h / 2 - r).absarc(w / 2 - r, h / 2 - r, r, 0, Math.PI / 2, false);
  s.lineTo(-w / 2 + r, h / 2).absarc(-w / 2 + r, h / 2 - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-w / 2, -h / 2 + r).absarc(-w / 2 + r, -h / 2 + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}
