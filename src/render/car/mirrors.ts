import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { MirrorAngle, MirrorName } from '../../core/vehicle/preparation';
import { REAR_CAMERA } from '../../core/car';
import { roundedShape } from '../geometry';
import { nextPicture } from '../compile';
import { seeNight } from '../layers';
import { matt } from '../materials';

export type MirrorChoice = 'auto' | 'always' | 'off';

// Glass dimensions in metres. The render target and the optional inset use the same aperture.
export const SIDE = { w: 0.188, h: 0.112 };
export const REAR = { w: 0.254, h: 0.072 };
export const REAR_CENTRE = new THREE.Vector3(-0.035, 1.348, -0.404);
/**
 * Degrees from top to bottom, and the usual direction in radians. The side mirrors are slightly curved: 28 degrees from left
 * to right, so a car in the next lane leaves them before one sees it beside. The flat mirror in the cabin makes things hardly smaller.
 */
export const FIELD = { rear: { fov: 7, pitch: -0.02, yaw: 0 }, side: { fov: 17, pitch: -0.062, yaw: 0.194 } };
/** The farthest that one can turn a mirror in the preparation, in radians: about the whole height and width of its picture */
const TURN = { inside: { yaw: 0.2, pitch: 0.1 }, left: { yaw: 0.27, pitch: 0.14 }, right: { yaw: 0.27, pitch: 0.14 } };
type Side = -1 | 0 | 1;

function outline(side: Side, extra = 0) {
  if (!side) return roundedShape(REAR.w + 2 * extra, REAR.h + 2 * extra, 0.017 + extra);
  const x = side * (SIDE.w / 2 + extra), y = SIDE.h / 2 + extra;
  // A soft outer shoulder and a narrower lower corner next to the window.
  const s = new THREE.Shape();
  s.moveTo(-x, -0.39 * y);
  s.bezierCurveTo(-x, -0.77 * y, -0.92 * x, -0.89 * y, -0.68 * x, -0.91 * y);
  s.lineTo(0.52 * x, -y);
  s.bezierCurveTo(0.9 * x, -y, x, -0.79 * y, x, -0.3 * y);
  s.lineTo(x, 0.24 * y);
  s.bezierCurveTo(x, 0.81 * y, 0.87 * x, y, 0.42 * x, y);
  s.lineTo(-0.55 * x, 0.94 * y);
  s.bezierCurveTo(-0.95 * x, 0.91 * y, -x, 0.78 * y, -x, 0.39 * y);
  s.closePath();
  return s;
}

export function mirrorGlass(side: Side) {
  const { w, h } = side ? SIDE : REAR;
  const g = new THREE.ShapeGeometry(outline(side), 12);
  const { position, uv } = g.attributes;
  for (let i = 0; i < position.count; i++) uv.setXY(i, position.getX(i) / w + 0.5, position.getY(i) / h + 0.5);
  g.computeBoundingBox();
  return g;
}

/** Full perimeter seal, return lip and solid back. Glass sits just inside the front lip. */
function housing(side: Side, glass: THREE.Mesh, rubber: THREE.Material, paint: THREE.Material) {
  const rim = outline(side, 0.006);
  rim.holes.push(new THREE.Path(outline(side, -0.0007).getPoints(12)));
  const lip = new THREE.ExtrudeGeometry(rim, {
    depth: 0.012, bevelSize: 0.0007, bevelThickness: 0.0009, bevelSegments: 3, curveSegments: 12,
  }).translate(0, 0, -0.0105);
  const depth = side ? 0.067 : 0.024;
  const shell = new THREE.ExtrudeGeometry(outline(side, 0.004), {
    depth, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 4, curveSegments: 12,
  }).translate(0, 0, -depth - 0.012);
  // Taper the cap away from the aperture, leaving the full glass supported.
  const p = shell.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = Math.max(0, (-p.getZ(i) - 0.012) / depth);
    const scale = 1 - (side ? 0.37 : 0.1) * t ** 2;
    p.setXY(i, p.getX(i) * scale, p.getY(i) * scale);
  }
  shell.computeVertexNormals();
  glass.add(new THREE.Mesh(lip, rubber), new THREE.Mesh(shell, side ? paint : rubber));
}

function support(inside: THREE.Group, side: Side, glass: THREE.Mesh, black: THREE.Material) {
  const join = new THREE.Vector3(-side * 0.057, side ? -0.035 : 0, side ? -0.044 : -0.028)
    .applyQuaternion(glass.quaternion).add(glass.position);
  const foot = side ? new THREE.Vector3(side * 0.824, 0.954, -0.514) : new THREE.Vector3(-0.035, 1.421, -0.333);
  const bend = side ? new THREE.Vector3(side * 0.914, 0.974, -0.547) : new THREE.Vector3(-0.035, 1.403, -0.425);
  const stem = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([foot, bend, join]), 14, side ? 0.018 : 0.009, 12);
  const base = new THREE.Mesh(side
    ? new RoundedBoxGeometry(0.103, 0.052, 0.17, 4, 0.02)
    : new RoundedBoxGeometry(0.074, 0.026, 0.078, 4, 0.012), black);
  base.position.copy(foot);
  inside.add(base, new THREE.Mesh(stem, black));
}

/** The centre ray reflects towards the eye. Side lenses have a wider field than the central mirror. */
export function buildMirrors(eye: THREE.Vector3, paint: THREE.Material) {
  const inside = new THREE.Group(), cameras = new THREE.Group();
  const black = matt('#10151a', { roughness: 0.46 });
  const mirrors = ([0, -1, 1] as const).map((side) => {
    const { w, h } = side ? SIDE : REAR;
    const shape = w / h;
    const target = new THREE.RenderTarget(512, Math.round(512 / shape), { type: THREE.HalfFloatType, depthBuffer: false });
    const { texture } = target;
    texture.repeat.set(-1, -1);
    texture.offset.set(1, 1);
    const glass = new THREE.Mesh(mirrorGlass(side), new THREE.MeshBasicMaterial({ map: texture, color: '#edf5fa', fog: false }));
    if (side) glass.position.set(side * 1.006, 1.058, -0.53);
    else glass.position.copy(REAR_CENTRE);
    const camera = new THREE.PerspectiveCamera(FIELD[side ? 'side' : 'rear'].fov, shape, 0.18, 320);
    camera.position.copy(glass.position);
    // The rear view starts at the back window, clear of the headrests and tailgate.
    if (!side) camera.position.set(0, 1.32, 2.11);
    const { pitch, yaw } = FIELD[side ? 'side' : 'rear'];
    const usual = { pitch, yaw: Math.PI + side * yaw };
    camera.rotation.set(usual.pitch, usual.yaw, 0, 'YXZ');
    const normal = eye.clone().sub(glass.position).normalize().add(camera.getWorldDirection(new THREE.Vector3())).normalize();
    glass.lookAt(normal.add(glass.position));
    housing(side, glass, black, paint);
    support(inside, side, glass, black);
    inside.add(glass);
    cameras.add(camera);
    return { glass, camera, shape, target, usual };
  });
  /** The rear camera is no mirror, but it uses the same way to its picture. */
  const reverse = (() => {
    const shape = REAR_CAMERA.aspect;
    const target = new THREE.RenderTarget(512, Math.round(512 / shape), { type: THREE.HalfFloatType, depthBuffer: false });
    // Turned round like a mirror: the right side of the car is on the right.
    target.texture.repeat.set(-1, -1);
    target.texture.offset.set(1, 1);
    const camera = new THREE.PerspectiveCamera(REAR_CAMERA.fov, shape, 0.05, 90);
    camera.position.set(0, REAR_CAMERA.height, REAR_CAMERA.back);
    camera.rotation.set(-REAR_CAMERA.tilt, Math.PI, 0, 'YXZ');
    const behind = new THREE.Group();
    behind.add(camera);
    return { camera, shape, target, behind };
  })();
  /**
   * All mirrors are drawn here, in the upper left corner, and then copied to their own picture. three.js prepares every
   * object anew when the target changes; with one target for all, nothing has to be done for a street that stands still.
   */
  const pictures: { camera: THREE.PerspectiveCamera; shape: number; target: THREE.RenderTarget }[] = [...mirrors, reverse];
  const tallest = () => Math.max(...pictures.map((m) => m.target.height));
  const easel = new THREE.RenderTarget(512, tallest(), { samples: 4, type: THREE.HalfFloatType });
  let isSized = false;
  const onEasel = <T>(renderer: THREE.WebGPURenderer, { target }: (typeof pictures)[number], work: () => T) => {
    easel.viewport.set(0, 0, target.width, target.height);
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(easel);
    try {
      return work();
    } finally {
      renderer.setRenderTarget(before);
    }
  };
  const drawInto = (renderer: THREE.WebGPURenderer, scene: THREE.Scene, m: (typeof pictures)[number]) => {
    if (!isSized) for (const { target } of pictures) renderer.initRenderTarget(target);
    isSized = true;
    onEasel(renderer, m, () => renderer.render(scene, m.camera));
    const { width, height, texture } = m.target;
    // WebGL counts the rows of a picture from below.
    const top = 'isWebGLBackend' in renderer.backend ? easel.height - height : 0;
    renderer.copyTextureToTexture(easel.texture, texture, new THREE.Box2(new THREE.Vector2(0, top), new THREE.Vector2(width, top + height)));
  };
  const set = mirrors.map(({ usual }) => ({ ...usual }));
  let turn = 0;
  return {
    inside, cameras, right: mirrors[2].glass, reverse: reverse.target.texture, behind: reverse.behind,
    /** Draws the picture of the rear camera. */
    renderReverse(renderer: THREE.WebGPURenderer, scene: THREE.Scene, before: (camera: THREE.PerspectiveCamera) => void = () => {}) {
      seeNight(reverse.camera);
      before(reverse.camera);
      drawInto(renderer, scene, reverse);
    },
    resize(width: number) {
      if (mirrors[0].target.width === width) return false;
      for (const m of pictures) m.target.setSize(width, Math.round(width / m.shape));
      easel.setSize(width, tallest());
      isSized = false;
      return true;
    },
    /** Turns the mirrors away from their best position; without angles, all are right. */
    turn(angles: Record<MirrorName, MirrorAngle> | null) {
      (['inside', 'left', 'right'] as const).forEach((name, n) => {
        const { camera, usual } = mirrors[n];
        const { yaw, pitch } = angles?.[name] ?? { yaw: 0, pitch: 0 };
        set[n] = { pitch: usual.pitch + pitch * TURN[name].pitch, yaw: usual.yaw - yaw * TURN[name].yaw };
        camera.rotation.set(set[n].pitch, set[n].yaw, 0, 'YXZ');
      });
    },
    /** The mirrors lean with the car on a hill: uphill, they look down behind it. */
    lean(pitch: number, roll: number) {
      mirrors.forEach(({ camera }, n) => camera.rotation.set(set[n].pitch + pitch * Math.cos(set[n].yaw), set[n].yaw, roll * Math.cos(set[n].yaw), 'YXZ'));
    },
    /** Prepares what the mirrors show. Other pictures may be drawn in between. `seeAll` also counts what lies outside of the view. */
    async prepare(renderer: THREE.WebGPURenderer, scene: THREE.Scene, seeAll: <T>(work: () => T) => T) {
      // The mirrors must not be in the picture that they show.
      const hidden = <T>(work: () => T) => {
        const { visible } = inside;
        inside.visible = false;
        try {
          return work();
        } finally {
          inside.visible = visible;
        }
      };
      for (const { camera } of mirrors) seeNight(camera, true);
      // They share their target, so what is ready for one is ready for all.
      const [first] = mirrors;
      await hidden(() => onEasel(renderer, first, () => seeAll(() => renderer.compileAsync(scene, first.camera))));
      seeNight(reverse.camera, true);
      for (const m of pictures) {
        // One in each picture of the menu, so that it does not stop
        await nextPicture();
        hidden(() => drawInto(renderer, scene, m));
      }
    },
    /** Draws the view of another camera where nobody sees it. */
    drawUnseen(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera) {
      onEasel(renderer, mirrors[0], () => renderer.render(scene, camera));
    },
    renderNext(renderer: THREE.WebGPURenderer, scene: THREE.Scene, all: boolean, before: (camera: THREE.PerspectiveCamera) => void = () => {}) {
      for (let n = 0; n < (all ? mirrors.length : 1); n++) {
        const m = mirrors[turn++ % mirrors.length];
        seeNight(m.camera);
        before(m.camera);
        drawInto(renderer, scene, m);
      }
    },
  };
}
