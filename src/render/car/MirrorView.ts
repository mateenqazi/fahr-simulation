import * as THREE from 'three/webgpu';
import { SIDE, mirrorGlass, type MirrorChoice } from './mirrors';

/** Width of the picture as a part of the window, and its space to the edge in the same unit */
const WIDTH = 0.129;
const SPACE = 0.0125;
const SHAPE = SIDE.w / SIDE.h;
const FAR = 0.2;

/** The right mirror once more, as a small picture in the lower right corner. It needs no camera of its own. */
export class MirrorView {
  readonly group = new THREE.Group();
  choice: MirrorChoice = 'auto';

  constructor(private readonly mirror: THREE.Mesh) {
    const front = (geometry: THREE.BufferGeometry, material: THREE.Material, order: number) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.renderOrder = order;
      mesh.frustumCulled = false;
      // It belongs to the picture and not to the hill.
      material.userData.staysFlat = true;
      this.group.add(mesh);
    };
    // It lies on top of everything else.
    const flat = { depthTest: false, depthWrite: false, transparent: true, fog: false, toneMapped: true };
    const { map, color } = mirror.material as THREE.MeshBasicMaterial;
    front(mirrorGlass(1).scale(1.068 / SIDE.w, 1.108 / SIDE.w, 1), new THREE.MeshBasicMaterial({ color: '#050607', ...flat }), 20);
    front(mirrorGlass(1).scale(1 / SIDE.w, 1 / SIDE.w, 1), new THREE.MeshBasicMaterial({ map, color, ...flat }), 21);
  }

  /** Is the real mirror in the picture? */
  private isSeen(camera: THREE.PerspectiveCamera) {
    this.mirror.updateWorldMatrix(true, false);
    const p = new THREE.Vector3();
    for (const x of [-1, 1]) for (const y of [-1, 1]) {
      p.set(x * SIDE.w / 2, y * SIDE.h / 2, 0).applyMatrix4(this.mirror.matrixWorld).project(camera);
      if (p.z < -1 || p.z > 1 || Math.abs(p.x) > 0.985 || Math.abs(p.y) > 0.985) return false;
    }
    return true;
  }

  /** Moves the picture with the camera. `isInside` says whether the driver looks out of the car. */
  update(camera: THREE.PerspectiveCamera, isInside: boolean) {
    camera.updateMatrixWorld();
    this.group.visible = isInside && this.choice !== 'off' && (this.choice === 'always' || !this.isSeen(camera));
    if (!this.group.visible) return;
    const height = 2 * FAR * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const width = height * camera.aspect;
    const size = width * Math.max(WIDTH, Math.min(0.3, 0.1 / camera.aspect));
    const edge = width * SPACE;
    this.group.scale.setScalar(size);
    this.group.position.set(width / 2 - edge - size / 2, -height / 2 + edge + size / SHAPE / 2, -FAR).applyMatrix4(camera.matrixWorld);
    this.group.quaternion.copy(camera.quaternion);
  }
}
