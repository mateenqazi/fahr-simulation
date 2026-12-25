import type * as THREE from 'three/webgpu';
import { canvasTexture } from '../materials';

const SIGN_SIZE = 256;

/** Speed limits that have a sign, in km/h */
export const LIMITS = [10, 20, 30, 40, 50, 60, 70] as const;
const limitSign = (limit: number) => () =>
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
    c.fillText(String(limit), 128, 136);
  });

/** Draws the face of each traffic sign. */
export const signFaces = {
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
  zebra: () =>
    canvasTexture(SIGN_SIZE, SIGN_SIZE, (c) => {
      c.fillStyle = '#ffffff';
      c.fillRect(4, 4, 248, 248);
      c.fillStyle = '#14559c';
      c.fillRect(10, 10, 236, 236);
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.moveTo(128, 26);
      c.lineTo(232, 222);
      c.lineTo(24, 222);
      c.fill();
      // A walking person above the stripes
      c.fillStyle = c.strokeStyle = '#111111';
      c.beginPath();
      c.arc(130, 84, 11, 0, 7);
      c.fill();
      c.lineWidth = 13;
      c.lineCap = 'round';
      c.beginPath();
      for (const [x0, y0, x1, y1] of [[129, 106, 126, 146], [126, 146, 106, 184], [126, 146, 148, 184], [129, 112, 106, 134], [129, 112, 152, 132]]) {
        c.moveTo(x0, y0);
        c.lineTo(x1, y1);
      }
      c.stroke();
      for (let x = 50; x < 200; x += 34) c.fillRect(x, 198, 20, 14);
    }),
  yield: () =>
    canvasTexture(SIGN_SIZE, SIGN_SIZE, (c) => {
      for (const [r, color] of [[126, '#ffffff'], [119, '#c1121c'], [76, '#ffffff']] as const) {
        c.fillStyle = color;
        c.beginPath();
        for (const [x, y] of [[-1, -0.78], [1, -0.78], [0, 0.95]]) c.lineTo(128 + x * r, 118 + y * r);
        c.fill();
      }
    }),
  oneWay: () =>
    canvasTexture(SIGN_SIZE, SIGN_SIZE, (c) => {
      c.fillStyle = '#ffffff';
      c.fillRect(0, 74, 256, 104);
      c.fillStyle = '#14559c';
      c.fillRect(5, 79, 246, 94);
      c.fillStyle = '#ffffff';
      c.beginPath();
      for (const [x, y] of [[14, 110], [186, 110], [186, 88], [244, 126], [186, 164], [186, 142], [14, 142]]) c.lineTo(x, y);
      c.fill();
      c.fillStyle = '#14559c';
      c.font = 'bold 24px Arial';
      c.textBaseline = 'middle';
      c.fillText('Einbahnstraße', 20, 127, 176);
    }),
  noEntry: () =>
    canvasTexture(SIGN_SIZE, SIGN_SIZE, (c) => {
      for (const [r, color] of [[126, '#ffffff'], [120, '#c1121c']] as const) {
        c.beginPath();
        c.arc(128, 128, r, 0, 7);
        c.fillStyle = color;
        c.fill();
      }
      c.fillStyle = '#ffffff';
      c.fillRect(38, 106, 180, 44);
    }),
  /** Closed for all vehicles */
  closed: () =>
    canvasTexture(SIGN_SIZE, SIGN_SIZE, (c) => {
      for (const [r, color] of [[126, '#ffffff'], [122, '#c1121c'], [92, '#ffffff']] as const) {
        c.beginPath();
        c.arc(128, 128, r, 0, 7);
        c.fillStyle = color;
        c.fill();
      }
    }),
  /** A white T with a red end: no way through */
  deadEnd: () =>
    canvasTexture(SIGN_SIZE, SIGN_SIZE, (c) => {
      c.fillStyle = '#ffffff';
      c.fillRect(4, 4, 248, 248);
      c.fillStyle = '#14559c';
      c.fillRect(10, 10, 236, 236);
      c.fillStyle = '#ffffff';
      c.fillRect(108, 84, 40, 150);
      c.fillStyle = '#c1121c';
      c.fillRect(56, 44, 144, 44);
    }),
  ...(Object.fromEntries(LIMITS.map((limit) => [`limit${limit}`, limitSign(limit)])) as Record<`limit${(typeof LIMITS)[number]}`, () => THREE.CanvasTexture>),
};

export type SignKind = keyof typeof signFaces;
