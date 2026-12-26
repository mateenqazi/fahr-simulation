import type * as THREE from 'three/webgpu';

const made = new Map<string, unknown>();

/** Makes something only the first time. All squares of a city share their materials and models. */
export function once<T>(name: string, make: () => T): T {
  if (!made.has(name)) made.set(name, make());
  return made.get(name) as T;
}

const shared = new WeakSet<THREE.BufferGeometry>();
/** The same for a geometry; it stays when a square is thrown away. */
export const onceShape = <T extends THREE.BufferGeometry>(name: string, make: () => T) =>
  once(name, () => {
    const geometry = make();
    shared.add(geometry);
    return geometry;
  });

/** Gives the memory of a group back, besides what others still use. */
export function discard(group: THREE.Object3D) {
  group.traverse((o) => {
    const { geometry, userData } = o as THREE.Mesh;
    // The renderer releases its per-object record separately from the geometry.
    o.dispose();
    // Pictures and materials that only this group has
    for (const own of (userData.own ?? []) as { dispose(): void }[]) own.dispose();
    if (geometry && !shared.has(geometry)) geometry.dispose();
  });
  group.removeFromParent();
}
