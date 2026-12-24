import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  arms, BOX, BUILDINGS, control, CORNER, DIRS, GRID, HALF_ROAD, lightState, roadLimit, seeded, SPACING, TOWN_SIZE, turnDir,
  type Dir, type Light,
} from './town';

const lambert = (color: THREE.ColorRepresentation, more: THREE.MeshLambertMaterialParameters = {}) =>
  new THREE.MeshLambertMaterial({ color, ...more });

function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** A flat block with rounded corners, from the ground up to `top`. */
function slab(x0: number, z0: number, x1: number, z1: number, r: number, top: number) {
  const s = new THREE.Shape();
  s.moveTo(x0 + r, z0);
  s.lineTo(x1 - r, z0);
  if (r) s.absarc(x1 - r, z0 + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x1, z1 - r);
  if (r) s.absarc(x1 - r, z1 - r, r, 0, Math.PI / 2, false);
  s.lineTo(x0 + r, z1);
  if (r) s.absarc(x0 + r, z1 - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x0, z0 + r);
  if (r) s.absarc(x0 + r, z0 + r, r, Math.PI, Math.PI * 1.5, false);
  return new THREE.ExtrudeGeometry(s, { depth: top, bevelEnabled: false, curveSegments: 10 }).rotateX(Math.PI / 2).translate(0, top, 0);
}

function ground(scene: THREE.Scene) {
  const asphalt = canvasTexture(256, 256, (c) => {
    c.fillStyle = '#54575b';
    c.fillRect(0, 0, 256, 256);
    const random = seeded(3);
    for (let k = 0; k < 9000; k++) {
      const v = 60 + random() * 60;
      c.fillStyle = `rgba(${v},${v},${v + 3},.35)`;
      c.fillRect(random() * 256, random() * 256, 1.5, 1.5);
    }
  });
  asphalt.wrapS = asphalt.wrapT = THREE.RepeatWrapping;
  asphalt.repeat.set(80, 80);
  const road = new THREE.Mesh(new THREE.PlaneGeometry(320, 320), lambert('#ffffff', { map: asphalt }));
  road.rotation.x = -Math.PI / 2;
  road.position.set(TOWN_SIZE / 2, 0, TOWN_SIZE / 2);
  road.receiveShadow = true;
  scene.add(road);

  const kerbs: THREE.BufferGeometry[] = [];
  const paving: THREE.BufferGeometry[] = [];
  const grass: THREE.BufferGeometry[] = [];
  const area = (x0: number, z0: number, x1: number, z1: number, r: number, inner: [number, number, number, number]) => {
    kerbs.push(slab(x0, z0, x1, z1, r, 0.12));
    paving.push(slab(x0 + 0.2, z0 + 0.2, x1 - 0.2, z1 - 0.2, Math.max(0, r - 0.2), 0.125));
    grass.push(slab(...inner, 0, 0.14));
  };
  for (let a = 0; a < GRID - 1; a++)
    for (let b = 0; b < GRID - 1; b++) {
      const [x0, z0] = [a * SPACING + HALF_ROAD, b * SPACING + HALF_ROAD];
      const [x1, z1] = [x0 + SPACING - 2 * HALF_ROAD, z0 + SPACING - 2 * HALF_ROAD];
      area(x0, z0, x1, z1, CORNER, [x0 + 3.5, z0 + 3.5, x1 - 3.5, z1 - 3.5]);
    }
  const [lo, hi, far, end] = [-HALF_ROAD, TOWN_SIZE + HALF_ROAD, -500, TOWN_SIZE + 500];
  area(far, far, end, lo, 0, [far, far, end, lo - 3.5]);
  area(far, hi, end, end, 0, [far, hi + 3.5, end, end]);
  area(far, lo, lo, hi, 0, [far, lo - 3.5, lo - 3.5, hi + 3.5]);
  area(hi, lo, end, hi, 0, [hi + 3.5, lo - 3.5, end, hi + 3.5]);
  for (const [list, color] of [[kerbs, '#b9b7b0'], [paving, '#96938c'], [grass, '#7d9a5a']] as const) {
    const mesh = new THREE.Mesh(mergeGeometries([...list]), lambert(color));
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
}

/** Calls back for each road that reaches a junction, with a helper that places things beside it. */
function eachApproach(visit: (i: number, j: number, heading: Dir, at: (along: number, right: number) => THREE.Vector3) => void) {
  for (let i = 0; i < GRID; i++)
    for (let j = 0; j < GRID; j++)
      for (const arm of arms(i, j)) {
        const heading = turnDir(arm, 2);
        const d = DIRS[heading];
        visit(i, j, heading, (along, right) =>
          new THREE.Vector3(i * SPACING + d.x * along - d.z * right, 0, j * SPACING + d.z * along + d.x * right));
      }
}

function markings(scene: THREE.Scene) {
  const places: THREE.Matrix4[] = [];
  const paint = (x: number, z: number, w: number, d: number) =>
    places.push(new THREE.Matrix4().makeScale(w, 1, d).setPosition(x, 0.012, z));
  for (let line = 0; line < GRID; line++)
    for (let part = 0; part < GRID - 1; part++)
      for (let s = BOX + 2; s < SPACING - BOX - 1; s += 6) {
        paint(line * SPACING, part * SPACING + s + 1.5, 0.14, 3);
        paint(part * SPACING + s + 1.5, line * SPACING, 3, 0.14);
      }
  eachApproach((i, j, heading, at) => {
    if (!['stop', 'light'].includes(control(i, j, heading))) return;
    const p = at(-BOX - 0.4, HALF_ROAD / 2);
    if (heading % 2) paint(p.x, p.z, 0.5, HALF_ROAD - 0.3);
    else paint(p.x, p.z, HALF_ROAD - 0.3, 0.5);
  });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), lambert('#eceae4'), places.length);
  places.forEach((m, n) => mesh.setMatrixAt(n, m));
  mesh.receiveShadow = true;
  scene.add(mesh);
}

const SIGN_SIZE = 256;
const signs = {
  stop: () =>
    canvasTexture(SIGN_SIZE, SIGN_SIZE, (c) => {
      const octagon = (r: number, color: string) => {
        c.beginPath();
        for (let k = 0; k < 8; k++) c.lineTo(128 + r * Math.cos(((k + 0.5) * Math.PI) / 4), 128 + r * Math.sin(((k + 0.5) * Math.PI) / 4));
        c.closePath();
        c.fillStyle = color;
        c.fill();
      };
      octagon(126, '#ffffff');
      octagon(116, '#c1121c');
      c.fillStyle = '#ffffff';
      c.font = 'bold 84px Arial';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('STOP', 128, 134, 200);
    }),
  priority: () =>
    canvasTexture(SIGN_SIZE, SIGN_SIZE, (c) => {
      c.translate(128, 128);
      c.rotate(Math.PI / 4);
      for (const [r, color] of [[88, '#222222'], [85, '#ffffff'], [58, '#222222'], [56, '#f7b500']] as const) {
        c.fillStyle = color;
        c.fillRect(-r, -r, 2 * r, 2 * r);
      }
    }),
  thirty: () =>
    canvasTexture(SIGN_SIZE, SIGN_SIZE, (c) => {
      for (const [r, color] of [[126, '#ffffff'], [122, '#c1121c'], [96, '#ffffff']] as const) {
        c.beginPath();
        c.arc(128, 128, r, 0, 7);
        c.fillStyle = color;
        c.fill();
      }
      c.fillStyle = '#111111';
      c.font = 'bold 118px Arial';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('30', 128, 136);
    }),
};

function addSigns(scene: THREE.Scene) {
  const metal = lambert('#8d9296');
  const pole = new THREE.CylinderGeometry(0.035, 0.035, 2.6, 8).translate(0, 1.3, 0);
  const plate = new THREE.PlaneGeometry(0.75, 0.75);
  const back = new THREE.CircleGeometry(0.33, 8);
  const faces = Object.fromEntries(
    Object.entries(signs).map(([name, make]) => [name, new THREE.MeshLambertMaterial({ map: make(), alphaTest: 0.5 })]),
  ) as unknown as Record<keyof typeof signs, THREE.Material>;
  const put = (kind: keyof typeof signs, p: THREE.Vector3, heading: Dir) => {
    const g = new THREE.Group();
    const post = new THREE.Mesh(pole, metal);
    post.castShadow = true;
    const front = new THREE.Mesh(plate, faces[kind]);
    front.position.set(0, 2.35, 0.05);
    const rear = new THREE.Mesh(back, metal);
    rear.position.set(0, 2.35, 0.03);
    rear.rotation.y = Math.PI;
    g.add(post, front, rear);
    g.position.copy(p);
    g.rotation.y = (-heading * Math.PI) / 2;
    scene.add(g);
  };
  eachApproach((i, j, heading, at) => {
    const rule = control(i, j, heading);
    if (rule === 'stop') put('stop', at(-BOX - 0.6, HALF_ROAD + 0.7), heading);
    if (rule === 'priority') put('priority', at(-BOX - 8, HALF_ROAD + 0.7), heading);
    // The start of this road, just after the junction before.
    const vertical = heading % 2 === 0;
    if (roadLimit(vertical, vertical ? i : j) === 30) put('thirty', at(-SPACING + BOX + 5, HALF_ROAD + 0.7), heading);
  });
}

type Lamps = { i: number; j: number; heading: Dir; lamps: THREE.Mesh[] };
const LAMP_ON = ['#ff2a1f', '#ffb000', '#19e36b'].map((color) => new THREE.MeshBasicMaterial({ color }));
const LAMP_OFF = ['#3a1210', '#3a2c0c', '#0c3019'].map((color) => new THREE.MeshBasicMaterial({ color }));
const SHOWS: Record<Light, boolean[]> = {
  red: [true, false, false],
  redyellow: [true, true, false],
  yellow: [false, true, false],
  green: [false, false, true],
};

function addLights(scene: THREE.Scene) {
  const list: Lamps[] = [];
  const dark = lambert('#24282b');
  eachApproach((i, j, heading, at) => {
    if (control(i, j, heading) !== 'light') return;
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.4, 10).translate(0, 1.7, 0), dark);
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.36, 1, 0.25), dark);
    box.position.set(0, 2.75, 0.1);
    pole.castShadow = box.castShadow = true;
    g.add(pole, box);
    const lamps = [0, 1, 2].map((n) => {
      const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.12, 20), LAMP_OFF[n]);
      lamp.position.set(0, 3.07 - n * 0.32, 0.235);
      g.add(lamp);
      return lamp;
    });
    g.position.copy(at(-BOX + 0.3, HALF_ROAD + 0.75));
    g.rotation.y = (-heading * Math.PI) / 2;
    scene.add(g);
    list.push({ i, j, heading, lamps });
  });
  return (time: number) => {
    for (const l of list) {
      const shows = SHOWS[lightState(l.i, l.j, l.heading, time)];
      l.lamps.forEach((lamp, n) => (lamp.material = shows[n] ? LAMP_ON[n] : LAMP_OFF[n]));
    }
  };
}

function houses(scene: THREE.Scene) {
  const facade = (wall: string, frame: string) => {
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
  };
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
    const box = new THREE.BoxGeometry(b.w, b.h, b.d);
    const uv = box.attributes.uv;
    for (let k = 0; k < uv.count; k++) {
      const face = Math.floor(k / 4);
      const across = Math.max(1, Math.round((face < 2 ? b.d : b.w) / 3.2));
      uv.setXY(k, uv.getX(k) * across, uv.getY(k) * Math.round(b.h / 3));
    }
    wallParts[b.style % walls.length].push(box.translate(b.x, b.h / 2, b.z));

    const alongX = b.front % 2 === 0;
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
    roofParts[b.style % roofs.length].push(roof.translate(b.x, b.h, b.z));

    const f = DIRS[b.front];
    doorParts.push(
      new THREE.BoxGeometry(alongX ? 1.1 : 0.16, 2.2, alongX ? 0.16 : 1.1)
        .translate(b.x + (f.x * b.w) / 2, 1.1, b.z + (f.z * b.d) / 2),
    );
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

function trees(scene: THREE.Scene) {
  const random = seeded(21);
  const places: THREE.Matrix4[] = [];
  eachApproach((_i, _j, _heading, at) => {
    for (const along of [-30, -46, -62]) {
      if (random() < 0.3) continue;
      const size = 0.8 + random() * 0.5;
      const p = at(along + random() * 4, HALF_ROAD + 1.6);
      places.push(new THREE.Matrix4().makeRotationY(random() * 6).scale(new THREE.Vector3(size, size, size)).setPosition(p));
    }
  });
  const crown = mergeGeometries([
    new THREE.IcosahedronGeometry(1.25, 1).translate(0, 4.1, 0),
    new THREE.IcosahedronGeometry(0.95, 1).translate(0.6, 3.5, 0.4),
    new THREE.IcosahedronGeometry(0.9, 1).translate(-0.6, 3.6, -0.3),
  ]);
  const trunk = new THREE.CylinderGeometry(0.1, 0.15, 3.2, 7).translate(0, 1.6, 0);
  for (const [geometry, color] of [[crown, '#5f8a3f'], [trunk, '#5d4733']] as const) {
    const mesh = new THREE.InstancedMesh(geometry, lambert(color), places.length);
    places.forEach((m, n) => mesh.setMatrixAt(n, m));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
}

export function buildTown() {
  const scene = new THREE.Scene();
  const sky = canvasTexture(4, 256, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#3f7fc0');
    g.addColorStop(0.42, '#a9cbe4');
    g.addColorStop(0.52, '#dfe8ea');
    c.fillStyle = g;
    c.fillRect(0, 0, 4, 256);
  });
  sky.mapping = THREE.EquirectangularReflectionMapping;
  scene.background = sky;
  scene.fog = new THREE.Fog('#d6e2e8', 90, 380);
  scene.add(new THREE.HemisphereLight('#dcebfa', '#7f7a68', 1.9));
  const sun = new THREE.DirectionalLight('#fff0d6', 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -65, right: 65, top: 65, bottom: -65, near: 1, far: 220 });
  sun.shadow.normalBias = 0.06;
  scene.add(sun, sun.target);

  ground(scene);
  markings(scene);
  addSigns(scene);
  houses(scene);
  trees(scene);
  const showLights = addLights(scene);
  return {
    scene,
    update(time: number, x: number, z: number) {
      showLights(time);
      // Whole steps keep the shadow edges from flickering.
      const sx = Math.round(x / 4) * 4;
      const sz = Math.round(z / 4) * 4;
      sun.position.set(sx + 45, 90, sz + 60);
      sun.target.position.set(sx, 0, sz);
    },
  };
}
