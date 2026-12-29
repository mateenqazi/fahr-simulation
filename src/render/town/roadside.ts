import * as THREE from 'three/webgpu';
import type { RoadObject } from '../../core/car/roadside';

/** Things that do not move when a car touches them, such as a post box or the wall around some stairs */
export function addSolids(objects: RoadObject[] | undefined, places: readonly { x: number; z: number }[], radius: number) {
  for (const { x, z } of places) objects?.push({ kind: 'post', x, z, radius, tilt: () => {} });
}

/** Register the exact matrices used for rendering. Move the trunk and crown, or pole and all three lenses, as a unit. */
export function roadsideInstances(objects: RoadObject[], kind: RoadObject['kind'], places: THREE.Matrix4[],
  parts: [THREE.InstancedMesh, THREE.Matrix4[]][], radii?: ReadonlyMap<THREE.Matrix4, number>) {
  places.forEach((place, i) => {
    const base = new THREE.Vector3().setFromMatrixPosition(place);
    const radius = kind !== 'tree' ? 0.06 : radii?.get(place) ?? 0.19 * place.getMaxScaleOnAxis();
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
