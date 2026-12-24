import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BUILDINGS, DIRS, type Building } from '../../core/town';
import { canvasTexture, lambert } from '../materials';

const frontsAlongX = (b: Building) => b.front % 2 === 0;

/** A wall with one window; it repeats for each floor and each window. */
function facade(wall: string, frame: string) {
  const texture = canvasTexture(128, 128, (c) => {
    c.fillStyle = wall;
    c.fillRect(0, 0, 128, 128);
    c.fillStyle = frame;
    c.fillRect(38, 26, 52, 70);
    const glass = c.createLinearGradient(0, 30, 0, 92);
    glass.addColorStop(0, '#8fa9b8');
    glass.addColorStop(1, '#3e5260');
    c.fillStyle = glass;
    c.fillRect(42, 30, 21, 62);
    c.fillRect(65, 30, 21, 62);
    c.fillStyle = 'rgba(0,0,0,.18)';
    c.fillRect(34, 96, 60, 4);
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return lambert('#ffffff', { map: texture });
}

function wallGeometry(b: Building) {
  const box = new THREE.BoxGeometry(b.w, b.h, b.d);
  const uv = box.attributes.uv;
  for (let k = 0; k < uv.count; k++) {
    const face = Math.floor(k / 4);
    const across = Math.max(1, Math.round((face < 2 ? b.d : b.w) / 3.2));
    uv.setXY(k, uv.getX(k) * across, uv.getY(k) * Math.round(b.h / 3));
  }
  return box.translate(b.x, b.h / 2, b.z);
}

function roofGeometry(b: Building) {
  const alongX = frontsAlongX(b);
  const long = (alongX ? b.w : b.d) / 2;
  const deep = (alongX ? b.d : b.w) / 2 + 0.4;
  const top = 3.6;
  // Two slopes and two gables, first along x, then turned if needed.
  const [A, B, C, D] = [[-long, 0, -deep], [long, 0, -deep], [long, 0, deep], [-long, 0, deep]];
  const [E, F] = [[-long, top, 0], [long, top, 0]];
  const roof = new THREE.BufferGeometry();
  roof.setAttribute('position', new THREE.Float32BufferAttribute([D, C, F, D, F, E, B, A, E, B, E, F, A, D, E, C, B, F].flat(), 3));
  roof.computeVertexNormals();
  if (!alongX) roof.rotateY(Math.PI / 2);
  return roof.translate(b.x, b.h, b.z);
}

function doorGeometry(b: Building) {
  const f = DIRS[b.front];
  const alongX = frontsAlongX(b);
  return new THREE.BoxGeometry(alongX ? 1.1 : 0.16, 2.2, alongX ? 0.16 : 1.1)
    .translate(b.x + (f.x * b.w) / 2, 1.1, b.z + (f.z * b.d) / 2);
}

/** All houses of one colour become one mesh, so that the picture stays fast. */
export function addHouses(scene: THREE.Scene) {
  const walls = [
    facade('#e8dcc3', '#ffffff'), facade('#d9b48f', '#f7f2e8'), facade('#cfd6d2', '#ffffff'),
    facade('#e6c77f', '#ffffff'), facade('#b9705a', '#efe6da'), facade('#f0ede6', '#6d7a70'),
  ];
  const roofs = ['#8e4632', '#7a3d30', '#4c4f55'].map((c) => lambert(c, { side: THREE.DoubleSide }));
  const doors = lambert('#4a3427');
  const wallParts: THREE.BufferGeometry[][] = walls.map(() => []);
  const roofParts: THREE.BufferGeometry[][] = roofs.map(() => []);
  const doorParts: THREE.BufferGeometry[] = [];
  for (const b of BUILDINGS) {
    wallParts[b.style % walls.length].push(wallGeometry(b));
    roofParts[b.style % roofs.length].push(roofGeometry(b));
    doorParts.push(doorGeometry(b));
  }
  const add = (parts: THREE.BufferGeometry[], material: THREE.Material) => {
    if (!parts.length) return;
    const mesh = new THREE.Mesh(mergeGeometries(parts), material);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
  };
  walls.forEach((m, n) => add(wallParts[n], m));
  roofs.forEach((m, n) => add(roofParts[n], m));
  add(doorParts, doors);
}
