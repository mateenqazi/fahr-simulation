import * as THREE from 'three';
import { MATERIALS } from './parts';

const WIDTH = 640;
const HEIGHT = 180;

/** The mirror in the cabin: a second camera looks back and draws onto a small plate. */
export function buildMirror(eye: THREE.Vector3) {
  const target = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, { samples: 2 });
  // A mirror swaps left and right.
  target.texture.wrapS = THREE.RepeatWrapping;
  target.texture.repeat.x = -1;
  target.texture.offset.x = 1;

  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.24, 0.0675),
    new THREE.MeshBasicMaterial({ map: target.texture, toneMapped: false }),
  );
  plate.position.z = 0.012;
  const mirror = new THREE.Group();
  mirror.position.set(-0.03, 1.4, -0.46);
  mirror.add(new THREE.Mesh(new THREE.BoxGeometry(0.252, 0.08, 0.02), MATERIALS.black), plate);
  mirror.lookAt(eye);

  const camera = new THREE.PerspectiveCamera(17, WIDTH / HEIGHT, 0.3, 300);
  camera.position.set(0, 1.35, 1.2);
  camera.rotation.y = Math.PI;

  return {
    mirror,
    camera,
    render(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
    },
  };
}
