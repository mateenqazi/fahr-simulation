import * as THREE from 'three/webgpu';
import { vi } from 'vitest';
import { EYE } from '../../src/render/car';
import { buildCockpit } from '../../src/render/car/cockpit';
import { buildMirrors } from '../../src/render/car/mirrors';

/** A canvas that takes every command and draws nothing */
const nothing: unknown = new Proxy(() => {}, {
  get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : key === 'data' ? new Uint8ClampedArray(4) : key === 'width' ? 10 : nothing),
  apply: () => nothing, set: () => true,
});

/** All triangles in front of the driver, in the axes of the car */
function trianglesOf(group: THREE.Object3D) {
  const list: number[] = [], p = new THREE.Vector3();
  group.updateMatrixWorld(true);
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.visible || (o.material as THREE.Material).transparent) return;
    const { index, attributes: { position } } = o.geometry as THREE.BufferGeometry;
    for (let i = 0, n = index?.count ?? position.count; i < n; i += 3) {
      const corners: number[] = [];
      let ahead = false;
      for (let k = 0; k < 3; k++) {
        p.fromBufferAttribute(position as THREE.BufferAttribute, index ? index.getX(i + k) : i + k).applyMatrix4(o.matrixWorld);
        ahead ||= p.z < 0.4;
        corners.push(p.x, p.y, p.z);
      }
      if (ahead) list.push(...corners);
    }
  });
  return new Float64Array(list);
}

/** Does a ray hit one of the triangles within three metres? Möller and Trumbore, both sides. */
function hits(o: THREE.Vector3, d: THREE.Vector3, T: Float64Array) {
  for (let i = 0; i < T.length; i += 9) {
    const ax = T[i + 3] - T[i], ay = T[i + 4] - T[i + 1], az = T[i + 5] - T[i + 2];
    const bx = T[i + 6] - T[i], by = T[i + 7] - T[i + 1], bz = T[i + 8] - T[i + 2];
    const px = d.y * bz - d.z * by, py = d.z * bx - d.x * bz, pz = d.x * by - d.y * bx;
    const det = ax * px + ay * py + az * pz;
    if (Math.abs(det) < 1e-12) continue;
    const tx = o.x - T[i], ty = o.y - T[i + 1], tz = o.z - T[i + 2];
    const u = (tx * px + ty * py + tz * pz) / det;
    if (u < 0 || u > 1) continue;
    const qx = ty * az - tz * ay, qy = tz * ax - tx * az, qz = tx * ay - ty * ax;
    const v = (d.x * qx + d.y * qy + d.z * qz) / det;
    if (v < 0 || u + v > 1) continue;
    const t = (bx * qx + by * qy + bz * qz) / det;
    if (t > 0.05 && t < 3) return true;
  }
  return false;
}

/** The real cabin and mirrors. Tells what is between an eye and a place, both in the axes of the car: '' when the view is free. */
export function cabin() {
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => nothing }), createElementNS: () => nothing });
  vi.stubGlobal('Path2D', class { constructor() { return nothing as object; } });
  const body = trianglesOf(buildCockpit().group);
  const glass = trianglesOf(buildMirrors(EYE, new THREE.MeshBasicMaterial()).inside);
  return (eye: THREE.Vector3, place: THREE.Vector3): '' | 'cabin' | 'mirror' => {
    const d = place.clone().sub(eye).normalize();
    return hits(eye, d, glass) ? 'mirror' : hits(eye, d, body) ? 'cabin' : '';
  };
}
