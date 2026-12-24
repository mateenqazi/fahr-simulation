import * as THREE from 'three/webgpu';
import { plate } from '../geometry';
import type { MirrorChoice } from './mirrors';

/** Width of the picture as a part of the window, and its space to the edge in the same unit */
const WIDTH = 0.129;
const SPACE = 0.0125;
const SHAPE = 1.62;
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
      this.group.add(mesh);
    };
    // It lies on top of everything else.
    const flat = { depthTest: false, depthWrite: false, transparent: true, fog: false, toneMapped: true };
    const { map, color } = mirror.material as THREE.MeshBasicMaterial;
    front(plate(1.045, 1 / SHAPE + 0.045, 0.085), new THREE.MeshBasicMaterial({ color: '#050607', ...flat }), 20);
    front(plate(1, 1 / SHAPE, 0.065), new THREE.MeshBasicMaterial({ map, color, ...flat }), 21);
  }

  /** Is the real mirror in the picture? */
  private isSeen(camera: THREE.PerspectiveCamera) {
    const p = this.mirror.getWorldPosition(new THREE.Vector3()).applyMatrix4(camera.matrixWorldInverse);
    if (p.z >= 0) return false;
    p.applyMatrix4(camera.projectionMatrix);
    return Math.abs(p.x) < 0.97 && Math.abs(p.y) < 0.97;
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
