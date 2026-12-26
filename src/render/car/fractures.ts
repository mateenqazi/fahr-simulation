import * as THREE from 'three/webgpu';
import { seeded } from '../../core/random';

/** A laminated fracture pattern on the glass, in cabin coordinates. */
export function fractures(geometry: THREE.BufferGeometry) {
  const canvas = document.createElement('canvas');
  canvas.width = 1536;
  canvas.height = 960;
  const c = canvas.getContext('2d')!;
  const map = new THREE.CanvasTexture(canvas);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, fog: false }));
  mesh.position.z = 0.002;
  mesh.renderOrder = 6;
  mesh.visible = false;
  let previous = 0;
  return { mesh, update(level: number) {
    if (level === previous) return;
    previous = level;
    mesh.visible = level > 0;
    if (!level) return;
    c.clearRect(0, 0, canvas.width, canvas.height);
    const rand = seeded(193);
    const star = (x: number, y: number, scale: number) => {
      const rays = 15;
      const angles = Array.from({ length: rays }, (_, i) => (i + rand() * 0.58) * 2 * Math.PI / rays);
      c.beginPath();
      for (const a of angles) {
        c.moveTo(x, y);
        const length = (90 + rand() ** 2 * 610) * scale;
        for (let r = 5; r < length; r += 6 + rand() * 14) {
          const px = x + r * Math.cos(a) + rand() * 5, py = y + r * Math.sin(a) + rand() * 5;
          c.lineTo(px, py);
          if (rand() < 0.12) {
            c.lineTo(px + Math.cos(a + 0.5) * 42, py + Math.sin(a + 0.5) * 42);
            c.moveTo(px, py);
          }
        }
      }
      for (const r of [12, 24, 48, 80, 127]) {
        angles.forEach((a, i) => {
          const d = r * scale * (0.8 + rand() * 0.35);
          const px = x + d * Math.cos(a), py = y + d * Math.sin(a);
          if (!i || rand() < 0.22) c.moveTo(px, py);
          else c.lineTo(px, py);
        });
      }
      c.lineWidth = 3.4;
      c.strokeStyle = 'rgba(20,35,45,.55)';
      c.stroke();
      c.lineWidth = 1.65;
      c.strokeStyle = 'rgba(235,249,255,.92)';
      c.stroke();
    };
    star(640, 590, level === 1 ? 0.65 : 1);
    if (level > 1) star(235, 320, 0.86);
    map.needsUpdate = true;
  } };
}
