import { canvasTexture } from '../materials';

const SIGN_SIZE = 256;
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

export type SignKind = keyof typeof signFaces;
