export type Mode = 'exam' | 'free';
export type Turn = 'straight' | 'right' | 'left';
/** -1 left, 0 none, 1 right */
export type Side = -1 | 0 | 1;

export interface Text {
  de: string;
  en: string;
}

/** What the person at the wheel does besides steering and pedals. */
export interface Driver {
  signal: Side;
  look: Side;
}
