import * as THREE from 'three/webgpu';
import type { RoadObject } from '../../core/car/roadside';

/** Register the exact matrices used for rendering. Move the trunk and crown, or pole and all three lenses, as a unit. */
export function roadsideInstances(objects: RoadObject[], kind: RoadObject['kind'], places: THREE.Matrix4[],
  parts: [THREE.InstancedMesh, THREE.Matrix4[]][]) {
  places.forEach((place, i) => {
    const base = new THREE.Vector3().setFromMatrixPosition(place);
    const radius = kind === 'signal' ? 0.06 : 0.19 * place.getMaxScaleOnAxis();
    objects.push({
      kind, x: base.x, z: base.z, radius,
      tilt(direction, angle) {
        const axis = new THREE.Vector3(direction.z, 0, -direction.x);
        const turn = new THREE.Matrix4().makeRotationAxis(axis, angle);
        const transform = new THREE.Matrix4();
        for (const [mesh, originals] of parts) {
          const count = originals.length / places.length;
          for (let k = i * count; k < (i + 1) * count; k++) {
            transform.copy(originals[k]);
            transform.elements[12] -= base.x;
            transform.elements[13] -= base.y;
            transform.elements[14] -= base.z;
            transform.premultiply(turn);
            transform.elements[12] += base.x;
            transform.elements[13] += base.y;
            transform.elements[14] += base.z;
            mesh.setMatrixAt(k, transform);
          }
          mesh.instanceMatrix.needsUpdate = true;
        }
      },
    });
  });
}
