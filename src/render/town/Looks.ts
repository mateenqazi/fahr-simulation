import * as THREE from 'three/webgpu';

/** What decides which program of the graphics card draws a mesh, as far as the town uses it */
const lookOf = (mesh: THREE.Mesh, material: THREE.Material) => {
  const { instanceColor } = mesh as Partial<THREE.InstancedMesh>;
  return [material.uuid, instanceColor === undefined ? 'one' : instanceColor ? 'coloured' : 'many', mesh.receiveShadow, ...Object.keys(mesh.geometry.attributes)].join();
};

/** Remembers which kinds of things there were already. */
export class Looks {
  private readonly known = new Set<string>();

  /**
   * Calls `work` with only those meshes visible that look like nothing before, and shows the others again after it.
   * Returns what `work` returns, or nothing when all of it is known.
   */
  onlyNew<T>(root: THREE.Object3D, work: (root: THREE.Object3D) => T): T | undefined {
    const before = new Map<THREE.Object3D, boolean>();
    let hasNew = false;
    root.traverse((o) => {
      before.set(o, o.visible);
      if (!(o instanceof THREE.Mesh)) return void (o.visible = true);
      const looks = [o.material].flat().map((m) => lookOf(o, m));
      const isNew = (o as Partial<THREE.InstancedMesh>).count !== 0 && looks.some((look) => !this.known.has(look));
      o.visible = isNew;
      if (!isNew) return;
      hasNew = true;
      for (const look of looks) this.known.add(look);
    });
    try {
      return hasNew ? work(root) : undefined;
    } finally {
      for (const [o, isVisible] of before) o.visible = isVisible;
    }
  }
}
