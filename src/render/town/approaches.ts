import * as THREE from 'three/webgpu';
import { arms, DIRS, GRID, SPACING, turnDir, type Dir } from '../../core/town';

/** Gives a point `along` metres past the middle of the junction and `right` metres beside the centre line. */
type Place = (along: number, right: number) => THREE.Vector3;

/** Calls back for each road that reaches a junction, seen by a driver on this road. */
export function eachApproach(visit: (i: number, j: number, heading: Dir, at: Place) => void) {
  for (let i = 0; i < GRID; i++)
    for (let j = 0; j < GRID; j++)
      for (const arm of arms(i, j)) {
        const heading = turnDir(arm, 2);
        const d = DIRS[heading];
        visit(i, j, heading, (along, right) =>
          new THREE.Vector3(i * SPACING + d.x * along - d.z * right, 0, j * SPACING + d.z * along + d.x * right));
      }
}
