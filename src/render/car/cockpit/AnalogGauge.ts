import * as THREE from 'three/webgpu';
import { FONT } from './info';

interface Scale {
  /** Numbers at the large marks */
  marks: number[];
  /** Small steps between two of them */
  steps: number;
  unit: string;
  /** From this value on, the scale is red. */
  redFrom?: number;
}

/** The scale begins below on the left and ends below on the right. */
const [FROM, TO] = [Math.PI * 0.75, Math.PI * 2.25];

/** A round instrument: a scale that is drawn once, and a needle that turns. */
export class AnalogGauge {
  readonly needle = new THREE.Group();
  private value = 0;

  /** `radius` is in metres; `quick` says how fast the needle follows. */
  constructor(private readonly scale: Scale, radius: number, private readonly quick: number) {
    const shape = new THREE.Shape();
    const [long, tail] = [radius * 0.8, -radius * 0.2];
    shape.moveTo(tail, -radius * 0.03);
    shape.lineTo(long, -radius * 0.008).lineTo(long, radius * 0.008).lineTo(tail, radius * 0.03);
    const thin = new THREE.ShapeGeometry(shape);
    const shine = (color: string, more = {}) => new THREE.MeshBasicMaterial({ color, fog: false, ...more });
    const needle = new THREE.Mesh(thin, shine('#ff5a1f'));
    needle.position.z = 0.0016;
    // The needle floats above the scale.
    const shadow = new THREE.Mesh(thin, shine('#000000', { transparent: true, opacity: 0.55, depthWrite: false }));
    shadow.position.set(0, 0, 0.0006);
    shadow.scale.y = 2.6;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.115, radius * 0.135, 0.003, 32).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#1a1c1e', roughness: 0.35, metalness: 0.4 }));
    cap.position.z = 0.002;
    const ring = new THREE.Mesh(new THREE.RingGeometry(radius * 0.105, radius * 0.122, 32), shine('#6a7076'));
    ring.position.z = 0.0036;
    this.needle.add(shadow, needle, cap, ring);
    this.turn();
  }

  /** The needle follows with a little inertia, in every picture. */
  update(dt: number, value: number) {
    this.value += (value - this.value) * (1 - Math.exp(-dt * this.quick));
    this.turn();
  }

  private share(value: number) {
    const { marks } = this.scale;
    return Math.min(1, Math.max(0, value / marks[marks.length - 1]));
  }

  private turn() {
    // On the picture, angles go with the clock; in space, against it.
    this.needle.rotation.z = -(FROM + (TO - FROM) * this.share(this.value));
  }

  /** Draws the scale around a point; `r` is the radius in pixels. */
  draw(c: CanvasRenderingContext2D, x: number, y: number, r: number) {
    const { marks, steps, unit, redFrom = Infinity } = this.scale;
    const angle = (value: number) => FROM + (TO - FROM) * this.share(value);
    const face = c.createRadialGradient(x, y - r * 0.2, r * 0.1, x, y, r);
    face.addColorStop(0, '#15181b');
    face.addColorStop(0.75, '#08090b');
    face.addColorStop(1, '#020303');
    c.fillStyle = face;
    c.beginPath();
    c.arc(x, y, r, 0, 7);
    c.fill();
    // A metal ring with light from above, and a soft glow inside of it
    const metal = c.createLinearGradient(x, y - r, x, y + r);
    metal.addColorStop(0, '#8d949a');
    metal.addColorStop(0.45, '#33383c');
    metal.addColorStop(1, '#5c6267');
    c.strokeStyle = metal;
    c.lineWidth = r * 0.035;
    c.beginPath();
    c.arc(x, y, r * 0.985, 0, 7);
    c.stroke();
    const glow = c.createRadialGradient(x, y, r * 0.86, x, y, r * 0.965);
    glow.addColorStop(0, 'rgba(110,190,255,0)');
    glow.addColorStop(1, 'rgba(110,190,255,.3)');
    c.fillStyle = glow;
    c.beginPath();
    c.arc(x, y, r * 0.965, 0, 7);
    c.fill();

    if (redFrom < Infinity) {
      c.strokeStyle = '#d81f26';
      c.lineWidth = r * 0.05;
      c.beginPath();
      c.arc(x, y, r * 0.9, angle(redFrom), TO);
      c.stroke();
    }
    const tick = (value: number, long: number, wide: number) => {
      const a = angle(value);
      c.strokeStyle = value >= redFrom ? '#ff4a4a' : '#f2f5f7';
      c.lineWidth = wide;
      c.beginPath();
      c.moveTo(x + Math.cos(a) * r * 0.925, y + Math.sin(a) * r * 0.925);
      c.lineTo(x + Math.cos(a) * r * (0.925 - long), y + Math.sin(a) * r * (0.925 - long));
      c.stroke();
    };
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `600 ${r * (marks.length > 8 ? 0.155 : 0.2)}px ${FONT}`;
    marks.forEach((mark, k) => {
      tick(mark, 0.13, r * 0.025);
      const a = angle(mark);
      c.fillStyle = mark >= redFrom ? '#ff5a5a' : '#ffffff';
      c.fillText(String(mark), x + Math.cos(a) * r * 0.65, y + Math.sin(a) * r * 0.65);
      if (k === marks.length - 1) return;
      const step = (marks[k + 1] - mark) / steps;
      for (let n = 1; n < steps; n++) tick(mark + n * step, n * 2 === steps ? 0.09 : 0.055, r * (n * 2 === steps ? 0.014 : 0.01));
    });
    c.font = `500 ${r * 0.115}px ${FONT}`;
    c.fillStyle = '#9aa6b0';
    c.fillText(unit, x, y + r * 0.62);
  }
}
