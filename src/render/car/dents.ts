import type * as THREE from 'three/webgpu';
import type { Dent } from '../../core/car/damage';

/** Where the dents move one point of the body to */
export function crush(x: number, y: number, z: number, dents: readonly Dent[]): [number, number, number] {
  let dx = 0, dy = 0, dz = 0;
  for (const d of dents) {
    const across = (x - d.x) * d.nz - (z - d.z) * d.nx;
    const inward = (x - d.x) * d.nx + (z - d.z) * d.nz;
    const radius = 0.55 + d.depth * 1.65;
    const r2 = (across / radius) ** 2 + (inward / (radius * 0.94)) ** 2 + ((y - 0.61) / 0.77) ** 2;
    if (r2 >= 1) continue;
    const crush = d.depth * (1 - r2) ** 2;
    const fold = Math.sin(19 * across + 7 * y + 4 * inward);
    dx -= d.nx * crush * (1 + 0.14 * fold);
    dz -= d.nz * crush * (1 + 0.14 * fold);
    dy += crush * (0.28 * fold + Math.max(0, y - 0.55) * 1.7);
  }
  return [x + dx, y + dy, z + dz];
}

/** Deform a private copy. All body parts use the same field so trim follows the paint. */
export function dented(source: THREE.BufferGeometry, dents: readonly Dent[]) {
  const shape = source.clone();
  const p = shape.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setXYZ(i, ...crush(p.getX(i), p.getY(i), p.getZ(i), dents));
  shape.computeVertexNormals();
  shape.computeBoundingSphere();
  shape.computeBoundingBox();
  return shape;
}

/** Render slots are recycled. Returning to an intact car restores the shared geometry. */
export function panelDamage(meshes: THREE.Mesh[]) {
  const originals = meshes.map(mesh => mesh.geometry);
  let shown: readonly Dent[] | undefined;
  return (dents?: readonly Dent[]) => {
    if (shown === dents) return;
    shown = dents;
    meshes.forEach((mesh, i) => {
      if (mesh.geometry !== originals[i]) mesh.geometry.dispose();
      mesh.geometry = dents ? dented(originals[i], dents) : originals[i];
    });
  };
}
