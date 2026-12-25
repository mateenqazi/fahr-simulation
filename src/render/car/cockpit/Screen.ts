import * as THREE from 'three/webgpu';

/** A plate with its own picture that shines. */
export class Screen {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  readonly context: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;

  /** `bright` is the strength of the light behind the picture. */
  constructor(readonly width: number, readonly height: number, plate: THREE.BufferGeometry, bright: number, transparent = false) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    // Drawn in normal memory: a picture from the graphics card is sometimes copied before it is ready, and the screen flickers.
    this.context = canvas.getContext('2d', { willReadFrequently: true })!;
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.mesh = new THREE.Mesh(plate, new THREE.MeshBasicMaterial({
      map: this.texture, color: new THREE.Color().setScalar(bright), fog: false, transparent, depthWrite: !transparent,
    }));
  }

  set brightness(value: number) {
    this.mesh.material.color.setScalar(value);
  }

  /** Sends the picture to the graphics card. */
  show() {
    this.texture.needsUpdate = true;
  }
}
