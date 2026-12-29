import type * as THREE from 'three/webgpu';

/**
 * Promises that everything that changes in this material comes from `LIVE` and `BEAM`, which three.js writes once for the
 * whole picture, or from the usual properties such as `color`. Then it looks at an object again only when the object itself
 * has changed. Without the promise, each of the hundreds of walls and signs is prepared anew in every picture, because its
 * material has nodes. A material with values of its own, such as a lamp with `uniform(0)`, must not promise this.
 */
export function onlySharedChanges(material: THREE.Material) {
  const { isNodeMaterial, userData } = material as THREE.NodeMaterial;
  if (!isNodeMaterial || userData.hasOwnChanges || userData.hasOnlySharedChanges) return;
  userData.hasOnlySharedChanges = true;
  const target = material as THREE.NodeMaterial;
  const usual = target.setupObserver;
  target.setupObserver = function (builder) {
    const observer = usual.call(this, builder);
    observer.hasNode = false;
    return observer;
  };
}
