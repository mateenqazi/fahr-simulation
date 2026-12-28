import { FONT } from './info';

type Draw = (c: CanvasRenderingContext2D) => void;

/** Symbols around the point 0, 0 with a height of 40, as they are used in all cars */
const circleWith = (text: string, brackets = true): Draw => (c) => {
  c.beginPath();
  c.arc(0, 0, 14, 0, 7);
  c.stroke();
  if (brackets)
    for (const middle of [0, Math.PI]) {
      c.beginPath();
      c.arc(0, 0, 20, middle - 0.75, middle + 0.75);
      c.stroke();
    }
  c.font = `800 ${text.length > 1 ? 12 : 21}px ${FONT}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, 0, 1.5);
};

const lowBeam: Draw = (c) => {
  c.beginPath();
  c.moveTo(3, -13);
  c.bezierCurveTo(24, -13, 24, 13, 3, 13);
  c.closePath();
  c.stroke();
  for (let k = 0; k < 4; k++) {
    c.beginPath();
    c.moveTo(-4, -11 + k * 7);
    c.lineTo(-20, -6 + k * 7);
    c.stroke();
  }
};

/** Like the low beam, with level rays */
const mainBeam: Draw = (c) => {
  c.beginPath();
  c.moveTo(3, -13);
  c.bezierCurveTo(24, -13, 24, 13, 3, 13);
  c.closePath();
  c.stroke();
  for (let k = 0; k < 4; k++) {
    c.beginPath();
    c.moveTo(-4, -10 + k * 6.7);
    c.lineTo(-20, -10 + k * 6.7);
    c.stroke();
  }
};

const wiper: Draw = (c) => {
  c.beginPath();
  c.moveTo(-20, -4);
  c.quadraticCurveTo(0, -22, 20, -4);
  c.lineTo(12, 13);
  c.quadraticCurveTo(0, 4, -12, 13);
  c.closePath();
  c.stroke();
  c.beginPath();
  c.moveTo(6, 15);
  c.lineTo(-6, -9);
  c.stroke();
};

export const WARNINGS = {
  handbrake: { draw: circleWith('P'), color: '#ff3b30' },
  abs: { draw: circleWith('ABS'), color: '#ffb52e' },
  lights: { draw: lowBeam, color: '#3be477' },
  mainBeam: { draw: mainBeam, color: '#3f8cff' },
  wipers: { draw: wiper, color: '#6fc3ff' },
} satisfies Record<string, { draw: Draw; color: string }>;
export type Warning = keyof typeof WARNINGS;

/** A lamp behind the glass: hardly visible while it is off. */
export function drawWarning(c: CanvasRenderingContext2D, name: Warning, x: number, y: number, size: number, on: boolean) {
  const { draw, color } = WARNINGS[name];
  c.save();
  c.translate(x, y);
  c.scale(size / 40, size / 40);
  c.strokeStyle = c.fillStyle = on ? color : '#20252a';
  c.lineWidth = 3;
  c.lineCap = c.lineJoin = 'round';
  draw(c);
  c.restore();
}

/** The green arrow of the turn signal. `side` is -1 for left. */
export function drawArrow(c: CanvasRenderingContext2D, x: number, y: number, side: number, lit: boolean) {
  c.fillStyle = lit ? '#37e06f' : '#1a2320';
  c.beginPath();
  c.moveTo(x + side * 24, y);
  for (const [dx, dy] of [[0, -19], [0, -8], [-18, -8], [-18, 8], [0, 8], [0, 19]]) c.lineTo(x + side * dx, y + dy);
  c.fill();
}
