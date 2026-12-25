import * as THREE from 'three/webgpu';
import { float, mix, output, positionView, positionWorld, smoothstep, texture, uv, vec4 } from 'three/tsl';
import { seeded } from '../../../core/random';
import type { Point, Tower } from '../../../core/town';
import { LIVE } from '../../conditions';
import { canvasTexture } from '../../materials';
import { once } from '../../once';
import { Surfaces } from './surfaces';

const GLASS = ['#749db7', '#b9c9d0', '#548396', '#d2bdab', '#889eaa', '#738594'];
/** No camera is ever this high, in metres. The menu shows the town from 66 metres. */
export const ABOVE_ALL_CAMERAS = 80;
const metal = new THREE.Color('#bec6c7');
const slate = new THREE.Color('#49555e');

function circle(p: Point, radius: number, count = 24): Point[] {
  return Array.from({ length: count }, (_, n) => {
    const a = n * 2 * Math.PI / count;
    return { x: p.x + radius * Math.cos(a), z: p.z + radius * Math.sin(a) };
  });
}

/** One continuous curtain wall per side, regardless of the number of storeys. */
function shell(batch: Surfaces, ring: Point[], bottom: number, top: number, paint: THREE.Color) {
  let u = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    if (d < 0.01) return;
    const end = u + Math.max(1, Math.round(d / 2.15)) / 8;
    const v = Math.max(1, Math.round((top - bottom) / 3.65)) / 8;
    batch.quad([[b.x, bottom, b.z], [a.x, bottom, a.z], [a.x, top, a.z], [b.x, top, b.z]],
      [[end, 0], [u, 0], [u, v], [end, v]], [(b.z - a.z) / d, 0, (a.x - b.x) / d], paint);
    u = end;
  });
}

/** Stylised crowns on the mapped footprints. The long-distance model is also the near model. */
export function towerGeometry(towers: Tower[]) {
  const glass = new Surfaces(), trim = new Surfaces();
  for (const { outline, style, height, crown } of towers) {
    const centre = outline.reduce((p, q) => ({ x: p.x + q.x / outline.length, z: p.z + q.z / outline.length }), { x: 0, z: 0 });
    const scaled = (k: number) => outline.map(p => ({ x: centre.x + (p.x - centre.x) * k, z: centre.z + (p.z - centre.z) * k }));
    const cap = (ring: Point[], bottom: number, top: number, tint = metal) => {
      shell(trim, ring, bottom, top, tint);
      // Nobody can look down on a higher roof.
      if (top < ABOVE_ALL_CAMERAS) trim.flat(ring, top, tint);
    };
    const mast = (from: number, to: number) => {
      cap(circle(centre, 1.15, 8), from, from + (to - from) * 0.4);
      cap(circle(centre, 0.54, 8), from + (to - from) * 0.4, to);
    };
    if (crown === 'europa') {
      cap(outline, 0, 7);
      cap(circle(centre, 7), 7, height * 0.76);
      for (let n = 0; n < 6; n++) {
        const y = height * 0.62 + n * 4.1;
        cap(circle(centre, [15, 23, 28, 29, 27, 24][n]), y, y + 4.1, n === 3 || n === 4 ? slate : metal);
      }
      mast(height * 0.76, height);
      continue;
    }
    const messe = crown === 'messe';
    const top = messe ? height - 46 : height;
    const tint = new THREE.Color(messe ? '#ca9280' : GLASS[style % GLASS.length]);
    shell(glass, outline, 0, top, tint);
    cap(scaled(1.006), top - 0.9, top + 0.15, slate);
    if (crown === 'office') {
      // Recessed service floors and metal mullions break up the large glass elevations.
      const band = scaled(1.012);
      if (style % 3 === 0) {
        for (let y = 12; y < top - 4; y += 14.6) shell(trim, band, y, y + 0.85, metal);
      } else if (style % 3 === 1) {
        for (const p of outline) cap(circle(p, 0.52, 4), 0, top, metal);
      }
    } else if (messe) {
      const ring = scaled(0.82);
      shell(glass, ring, top, top + 11, tint);
      const apex = new THREE.Vector3(centre.x, height, centre.z);
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length];
        trim.slope(new THREE.Vector3(a.x, top + 11, a.z), new THREE.Vector3(b.x, top + 11, b.z), apex, metal);
        cap(circle(outline[i], 1.55, 6), 0, top + 0.6, tint);
      });
    } else if (crown === 'commerzbank') {
      for (const n of [0, 8, 15]) if (outline[n]) cap(circle(outline[n], 3.1, 8), 0, top + 4);
      mast(top, top + 41);
    } else if (crown === 'westend') {
      const halo = circle(centre, 23, 36);
      halo.forEach((p, i) => {
        if (i < 19) cap(circle(p, 0.65, 6), top - 4, top + 6);
      });
      const arc = halo.slice(0, 20).concat(circle(centre, 19, 36).slice(0, 20).reverse());
      cap(arc, top + 6, top + 8);
    } else if (crown === 'main') {
      shell(glass, circle(centre, 12), top, top + 27, tint);
      cap(circle(centre, 12.4), top + 27, top + 29);
      mast(top + 29, top + 68);
    }
  }
  return { glass, trim };
}

/** A repeating eight-storey section with transoms, blinds and a separate night light mask. */
function facade(lights: boolean) {
  const random = seeded(449);
  const map = canvasTexture(512, 512, c => {
    c.fillStyle = lights ? '#000000' : '#afb8bb';
    c.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y += 64) for (let x = 0; x < 512; x += 64) {
      const light = random(), blind = random(), tone = Math.round(147 + random() * 44);
      c.fillStyle = lights ? (light > 0.83 ? '#ffda99' : light > 0.73 ? '#b2cfee' : '#000000') : `rgb(${tone - 22},${tone - 5},${tone})`;
      c.fillRect(x + 2, y + 4, 60, 48);
      if (blind > 0.65) {
        c.fillStyle = lights ? '#2b241d' : '#bcc6c7';
        c.fillRect(x + 2, y + 4, 60, 24 * blind);
      }
      c.fillStyle = lights ? '#000000' : '#46515c';
      c.fillRect(x + 31, y + 4, 2, 48);
      c.fillRect(x, y + 52, 64, 3);
    }
  });
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return map;
}

function towerMaterial(windows: boolean) {
  const material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, fog: false, roughness: windows ? 0.22 : 0.61, metalness: windows ? 0.38 : 0.12 });
  if (windows) {
    material.map = facade(false);
    material.emissiveNode = texture(facade(true), uv()).rgb.mul(LIVE.lamps).mul(0.65);
  }
  // A gradual falloff keeps the tower bases connected to the lower city in clear weather.
  // Rain and fog use the same visibility as the street, including in the mirrors.
  const clearWeather = float(1).sub(smoothstep(0.003, 0.007, LIVE.haze));
  const density = positionWorld.y.div(-56).exp().mul(0.73).add(0.27);
  const depth = positionView.z.negate().mul(LIVE.haze).mul(mix(float(1), density, clearWeather));
  const clear = depth.mul(depth).negate().exp().mul(float(1).sub(smoothstep(2500, 3100, positionView.z.negate())));
  material.outputNode = vec4(mix(LIVE.horizon, output.rgb, clear), 1);
  return material;
}

export function addSkyline(scene: THREE.Scene, towers: Tower[]) {
  if (!towers.length) return;
  const { glass, trim } = towerGeometry(towers);
  for (const batch of [glass, trim]) {
    if (batch.empty) continue;
    const mesh = new THREE.Mesh(batch.build(), once(batch === glass ? 'tower glazing' : 'tower metal', () => towerMaterial(batch === glass)));
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
  }
}
