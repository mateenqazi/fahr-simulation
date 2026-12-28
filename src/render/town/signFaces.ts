import type * as THREE from 'three/webgpu';
import { canvasTexture } from '../materials';
import { drawBicycle } from './cycleways';

const SIGN_SIZE = 256;

/** Speed limits that have a sign, in km/h */
export const LIMITS = [10, 20, 30, 40, 50, 60, 70, 80, 100] as const;
/** Limits of zones that have a sign */
const ZONES = [20, 30] as const;
/** The round sign with a number, `size` as a share of the whole face */
function drawLimit(c: CanvasRenderingContext2D, limit: number, y = 128, size = 1, ring = '#c1121c', ink = '#111111') {
  for (const [r, color] of [[126, '#ffffff'], [122, ring], [96, '#ffffff']] as const) {
    c.beginPath();
    c.arc(128, y, r * size, 0, 7);
    c.fillStyle = color;
    c.fill();
  }
  c.fillStyle = ink;
  c.font = `bold ${118 * size}px Arial`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(String(limit), 128, y + 8 * size, 164 * size);
}
const limitSign = (limit: number) => () => canvasTexture(SIGN_SIZE, SIGN_SIZE, (c) => drawLimit(c, limit));

/** Zeichen 274.1 at the start of a zone; at its end (274.2), the same in grey with black lines across */
const zoneSign = (limit: number, isEnd = false) => () =>
  canvasTexture(SIGN_SIZE, SIGN_SIZE, (c) => {
    c.fillStyle = '#111111';
    c.fillRect(4, 4, 248, 248);
    c.fillStyle = '#ffffff';
    c.fillRect(8, 8, 240, 240);
    const [ring, ink] = isEnd ? ['#a3a6a8', '#8b8e90'] : ['#c1121c', '#111111'];
    drawLimit(c, limit, 96, 0.66, ring, ink);
    c.font = 'bold 52px Arial';
    c.fillText('ZONE', 128, 216);
    if (!isEnd) return;
    c.strokeStyle = '#111111';
    c.lineWidth = 6;
    c.beginPath();
    for (const off of [-32, -16, 0, 16, 32]) {
      c.moveTo(40 + off, 216 + off);
      c.lineTo(216 + off, 40 + off);
    }
    c.stroke();
  });
const zoneFaces = (kind: 'zone' | 'zoneEnd') => ZONES.map((limit) => [`${kind}${limit}`, zoneSign(limit, kind === 'zoneEnd')]);

/** A white plate below a sign. It fills only the upper part of its picture, so that the next one fits below it. */
export const PLATE = 100 / SIGN_SIZE;
const plate = (draw: (c: CanvasRenderingContext2D) => void) => () =>
  canvasTexture(SIGN_SIZE, SIGN_SIZE, (c) => {
    c.fillStyle = '#111111';
    c.fillRect(4, 2, 248, 96);
    c.fillStyle = '#ffffff';
    c.fillRect(8, 6, 240, 88);
    c.fillStyle = c.strokeStyle = '#111111';
    c.font = 'bold 50px Arial';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    draw(c);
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
  /** Three white arrows that follow each other against the clock */
  roundabout: () =>
    canvasTexture(SIGN_SIZE, SIGN_SIZE, (c) => {
      for (const [r, color] of [[126, '#ffffff'], [120, '#14559c']] as const) {
        c.beginPath();
        c.arc(128, 128, r, 0, 7);
        c.fillStyle = color;
        c.fill();
      }
      c.translate(128, 128);
      c.fillStyle = c.strokeStyle = '#ffffff';
      c.lineWidth = 22;
      for (let k = 0; k < 3; k++) {
        c.beginPath();
        c.arc(0, 0, 66, -0.35, -1.5, true);
        c.stroke();
        c.beginPath();
        const [cos, sin] = [Math.cos(-1.5), Math.sin(-1.5)];
        for (const [r, on] of [[38, 0], [94, 0], [64, 40]]) c.lineTo(cos * r + sin * on, sin * r - cos * on);
        c.fill();
        c.rotate((Math.PI * 2) / 3);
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
  /** Zeichen 260: closed for motor vehicles, with a motorcycle above a car */
  noMotor: () =>
    canvasTexture(SIGN_SIZE, SIGN_SIZE, (c) => {
      for (const [r, color] of [[126, '#ffffff'], [122, '#c1121c'], [92, '#ffffff']] as const) {
        c.beginPath();
        c.arc(128, 128, r, 0, 7);
        c.fillStyle = color;
        c.fill();
      }
      c.fillStyle = c.strokeStyle = '#111111';
      c.lineWidth = 7;
      const wheel = (x: number, y: number, r: number, isRing: boolean) => {
        c.beginPath();
        c.arc(x, y, r, 0, 7);
        if (isRing) c.stroke();
        else c.fill();
      };
      const shape = (...points: [number, number][]) => {
        c.beginPath();
        for (const [x, y] of points) c.lineTo(x, y);
        c.fill();
      };
      for (const x of [98, 158]) wheel(x, 106, 13, true);
      shape([98, 104], [104, 84], [128, 86], [144, 74], [148, 80], [158, 106], [150, 106], [142, 92], [134, 106], [112, 106]);
      wheel(120, 56, 9, false);
      shape([110, 84], [112, 66], [124, 66], [146, 78], [142, 84], [124, 80], [124, 88]);
      shape([66, 176], [68, 158], [92, 154], [106, 138], [150, 138], [166, 154], [188, 158], [190, 176]);
      for (const x of [94, 164]) wheel(x, 177, 12, false);
    }),
  /** Zeichen 244.1: the blue sign of a cycle lane in a white square */
  cycleStreet: () =>
    canvasTexture(SIGN_SIZE, SIGN_SIZE, (c) => {
      c.fillStyle = '#111111';
      c.fillRect(4, 4, 248, 248);
      c.fillStyle = '#ffffff';
      c.fillRect(8, 8, 240, 240);
      c.beginPath();
      c.arc(128, 104, 88, 0, 7);
      c.fillStyle = '#14559c';
      c.fill();
      c.fillStyle = '#111111';
      c.font = 'bold 36px Arial';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('Fahrradstraße', 128, 220, 224);
      c.strokeStyle = '#ffffff';
      c.translate(60, 54);
      drawBicycle(c, 136, 106);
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
  /** Zeichen 245: a white bus from the front on blue */
  busLane: () =>
    canvasTexture(SIGN_SIZE, SIGN_SIZE, (c) => {
      for (const [r, color] of [[126, '#ffffff'], [120, '#14559c']] as const) {
        c.beginPath();
        c.arc(128, 128, r, 0, 7);
        c.fillStyle = color;
        c.fill();
      }
      const box = (x: number, y: number, w: number, h: number, r: number, color: string) => {
        c.beginPath();
        c.roundRect(x, y, w, h, r);
        c.fillStyle = color;
        c.fill();
      };
      box(70, 52, 116, 138, 16, '#ffffff');
      for (const x of [80, 152]) box(x, 180, 24, 28, 5, '#ffffff');
      for (const x of [52, 192]) box(x, 88, 12, 34, 5, '#ffffff');
      box(94, 62, 68, 14, 4, '#14559c');
      box(82, 86, 92, 50, 7, '#14559c');
      for (const x of [94, 162]) {
        c.beginPath();
        c.arc(x, 163, 9, 0, 7);
        c.fill();
      }
    }),
  taxiFree: plate((c) => c.fillText('Taxi frei', 128, 52, 216)),
  cycleFree: plate((c) => {
    c.fillText('frei', 178, 52, 110);
    c.translate(22, 12);
    drawBicycle(c, 100, 78);
  }),
  residentsFree: plate((c) => c.fillText('Anlieger frei', 128, 52, 224)),
  motorFree: plate((c) => c.fillText('Kfz frei', 128, 52, 216)),
  /** Zusatzzeichen 1000-32: bicycles from both sides */
  cycleBoth: plate((c) => {
    for (const [tip, end] of [[18, 66], [238, 190]]) {
      const back = tip + Math.sign(end - tip) * 20;
      c.lineWidth = 8;
      c.beginPath();
      c.moveTo(back, 50);
      c.lineTo(end, 50);
      c.stroke();
      c.beginPath();
      for (const [x, y] of [[tip, 50], [back, 34], [back, 66]]) c.lineTo(x, y);
      c.fill();
    }
    c.translate(78, 12);
    drawBicycle(c, 100, 78);
  }),
  busHours: plate((c) => c.fillText('Mo-Sa 6-10 h', 128, 52, 224)),
  ...(Object.fromEntries([...zoneFaces('zone'), ...zoneFaces('zoneEnd')]) as Record<`${'zone' | 'zoneEnd'}${(typeof ZONES)[number]}`, () => THREE.CanvasTexture>),
  ...(Object.fromEntries(LIMITS.map((limit) => [`limit${limit}`, limitSign(limit)])) as Record<`limit${(typeof LIMITS)[number]}`, () => THREE.CanvasTexture>),
};

export type SignKind = keyof typeof signFaces;
