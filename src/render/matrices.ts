import * as THREE from 'three/webgpu';

const usual = THREE.Object3D.prototype.updateMatrixWorld;

/**
 * Nothing below `root` moves any more: its places in the world are calculated once and then never again, unless something
 * above it moves. Without this, three.js goes through thousands of walls, signs and trees in every picture.
 */
export function standStill(root: THREE.Object3D) {
  let isPlaced = false;
  root.updateMatrixWorld = function (force) {
    if (isPlaced && !force) return;
    isPlaced = true;
    usual.call(this, true);
  };
}

/** While `root` is hidden, its parts keep their old places. They are right again in the picture in which it comes back. */
export function restWhileHidden(root: THREE.Object3D) {
  root.updateMatrixWorld = function (force) {
    if (this.visible) usual.call(this, force);
  };
}
