import * as THREE from 'three/webgpu';
import { plate } from '../geometry';
import { matt } from '../materials';

/** When the small picture of the right mirror is shown: only while the real one is out of sight, always, or never */
export type MirrorChoice = 'auto' | 'always' | 'off';

interface Mirror {
  glass: THREE.Mesh;
  target: THREE.RenderTarget;
  camera: THREE.PerspectiveCamera;
  shape: number;
}

/** The mirror in the cabin twice, because the driver needs it most. */
const ORDER = [0, 1, 0, 2];

/** Rear mirror and two side mirrors: three cameras look back and draw onto small plates. */
export function buildMirrors(eye: THREE.Vector3, paint: THREE.Material) {
  const inside = new THREE.Group();
  const cameras = new THREE.Group();
  const black = matt('#0e1011', { roughness: 0.5 });
  let turn = 0;

  const make = (glass: THREE.BufferGeometry, shape: number, at: [number, number, number], from: [number, number, number], angle: number, width: number, housing: THREE.Material): Mirror => {
    const target = new THREE.RenderTarget(512, Math.round(512 / shape), { samples: 4, type: THREE.HalfFloatType });
    const { texture } = target;
    // A mirror swaps left and right.
    texture.wrapS = THREE.RepeatWrapping;
    texture.repeat.x = -1;
    texture.offset.x = 1;
    // Drawn pictures start at the top, loaded ones at the bottom.
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.y = -1;
    texture.offset.y = 1;
    const mesh = new THREE.Mesh(glass, new THREE.MeshBasicMaterial({ map: texture, color: '#dfe3e6', fog: false }));
    mesh.position.set(...at);
    mesh.lookAt(eye);
    inside.add(mesh);
    // The housing lies behind the glass, seen from the driver.
    const { max } = glass.boundingBox!;
    const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 16), housing);
    shell.scale.set(max.x * 1.14, max.y * 1.2, housing === black ? 0.022 : 0.07);
    shell.position.set(0, 0, -shell.scale.z * 1.04);
    mesh.add(shell);
    const camera = new THREE.PerspectiveCamera(width, shape, 0.3, 260);
    camera.position.set(...from);
    camera.rotation.y = Math.PI + angle;
    cameras.add(camera);
    return { glass: mesh, target, camera, shape };
  };

  const mirrors = [
    make(plate(0.235, 0.066, 0.02), 3.55, [-0.03, 1.375, -0.4], [0, 1.35, 1.6], 0, 18, black),
    make(plate(0.175, 0.118, 0.03), 1.48, [-0.995, 1.035, -0.545], [-0.98, 1.05, -0.4], -0.13, 26, paint),
    make(plate(0.175, 0.118, 0.03), 1.48, [0.995, 1.035, -0.545], [0.98, 1.05, -0.4], 0.13, 26, paint),
  ];

  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.08, 8).rotateX(0.5), black);
  foot.position.set(-0.03, 1.425, -0.43);
  inside.add(foot);

  return {
    inside,
    cameras,
    /** The glass of the right mirror */
    right: mirrors[2].glass,
    resize(width: number) {
      for (const m of mirrors) m.target.setSize(width, Math.round(width / m.shape));
    },
    async prepare(renderer: THREE.WebGPURenderer, scene: THREE.Scene) {
      for (const m of mirrors) {
        renderer.setRenderTarget(m.target);
        const ready = renderer.compileAsync(scene, m.camera);
        renderer.setRenderTarget(null);
        await ready;
      }
      // A mirror must not show itself.
      inside.visible = false;
      for (let k = 0; k < ORDER.length; k++) this.renderNext(renderer, scene);
      inside.visible = true;
    },
    /** Draws one mirror; the others follow in the next pictures. */
    renderNext(renderer: THREE.WebGPURenderer, scene: THREE.Scene) {
      const m = mirrors[ORDER[turn++ % ORDER.length]];
      renderer.setRenderTarget(m.target);
      renderer.render(scene, m.camera);
      renderer.setRenderTarget(null);
    },
  };
}
