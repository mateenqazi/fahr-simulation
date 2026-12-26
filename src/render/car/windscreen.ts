import * as THREE from 'three/webgpu';
import { acos, atan, clamp, color, float, min, mix, mod, positionLocal, smoothstep, texture, uniform, uv, vec2 } from 'three/tsl';
import { fractures } from './fractures';
import { seeded } from '../../core/random';
import { LIVE } from '../conditions';
import { matt } from '../materials';

/** Seconds for one movement to and fro */
const PERIOD = 1.5;
const SWEEP = 1.75;
const WIDTH = 1.42;
const HEIGHT = 0.9;
const WIPERS = [{ x: -0.6, long: 0.62 }, { x: 0.02, long: 0.56 }];

/** Drops of water. Red: a random number for each drop. Alpha: its shape. */
function dropPicture() {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!;
  const random = seeded(63);
  for (let k = 0; k < 2600; k++) {
    const r = 1.6 + random() ** 4 * 8;
    const [x, y] = [random() * size, random() * size];
    const number = Math.floor(random() * 255);
    // Bright below and dark above, as the world is upside down in a drop.
    const g = c.createLinearGradient(x, y - r, x, y + r);
    g.addColorStop(0, `rgba(${number},40,0,.75)`);
    g.addColorStop(0.55, `rgba(${number},120,0,.4)`);
    g.addColorStop(1, `rgba(${number},255,0,.85)`);
    c.fillStyle = g;
    c.beginPath();
    c.ellipse(x, y, r * (0.8 + random() * 0.3), r * (1 + random() * 0.4), 0, 0, 7);
    c.fill();
  }
  return new THREE.CanvasTexture(canvas);
}

/** Rain on the glass and two wipers that clean it. */
export function buildWindscreen() {
  const group = new THREE.Group();
  // Local y runs up the glass, local z looks to the driver.
  // A little in front of the mirror in the cabin
  group.position.set(0, 0.96, -1.09);
  group.rotation.x = 1.0;

  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  const picture = texture(dropPicture(), uv());
  let since = float(99) as unknown as ReturnType<typeof min>;
  for (const w of WIPERS) {
    const from = positionLocal.xy.sub(vec2(w.x, -0.03));
    const angle = atan(from.y, from.x);
    const inside = smoothstep(w.long, w.long - 0.02, from.length()).mul(smoothstep(SWEEP, SWEEP - 0.03, angle)).mul(smoothstep(0.02, 0.05, angle));
    // The wiper passes each place twice in one movement.
    const pass = acos(clamp(float(1).sub(angle.div(SWEEP).mul(2)), -1, 1)).div(Math.PI * 2).mul(PERIOD);
    const one = mod(LIVE.time.sub(pass), PERIOD);
    const two = mod(LIVE.time.add(pass), PERIOD);
    since = min(since, min(one, two).add(inside.oneMinus().mul(99)));
  }
  // Without the wipers, no place has been cleaned for a long time.
  const wiping = uniform(0);
  const shown = smoothstep(picture.r, picture.r.add(0.08), mix(float(99), since, wiping).div(PERIOD * 0.8));
  material.colorNode = color('#c8d3dc').mul(picture.g.mul(1.1).add(0.06)).mul(LIVE.lamps.mul(-0.55).add(1));
  material.opacityNode = picture.a.mul(shown).mul(mix(float(0.9), float(0.62), wiping));
  const drops = new THREE.Mesh(new THREE.PlaneGeometry(WIDTH, HEIGHT).translate(0, HEIGHT / 2, 0), material);
  drops.renderOrder = 5;
  const damage = fractures(drops.geometry);
  group.add(drops, damage.mesh);

  const black = matt('#0b0c0d', { roughness: 0.6 });
  const arms = WIPERS.map((w) => {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(w.long, 0.012, 0.012).translate(w.long / 2, 0, -0.02), black);
    arm.position.set(w.x, -0.06, 0);
    group.add(arm);
    return arm;
  });

  return {
    group,
    update(rain: boolean, wipers: boolean, glass = 0) {
      damage.update(glass);
      drops.visible = rain;
      wiping.value = wipers ? 1 : 0;
      const angle = wipers ? SWEEP * (0.5 - 0.5 * Math.cos((LIVE.time.value / PERIOD) * Math.PI * 2)) : 0.02;
      arms.forEach((arm) => (arm.rotation.z = angle));
    },
  };
}
