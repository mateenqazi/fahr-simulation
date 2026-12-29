/** Reads a FLAC file with one channel, so that a test can look at the sound itself. */
export function readFlac(bytes: Uint8Array): { rate: number; samples: number[] } {
  let at = 32;
  const bit = () => (bytes[at >> 3] >> (7 - (at++ & 7))) & 1;
  const take = (n: number) => { let v = 0; for (let k = 0; k < n; k++) v = v * 2 + bit(); return v; };
  const signed = (n: number) => { const v = take(n); return v >= 2 ** (n - 1) ? v - 2 ** n : v; };
  const zeros = () => { let n = 0; while (!bit()) n++; return n; };
  let [rate, total, isLast] = [0, 0, false];
  while (!isLast) {
    isLast = take(1) === 1;
    const [kind, length] = [take(7), take(24)];
    const next = at + length * 8;
    if (kind === 0) {
      take(80);
      rate = take(20);
      if (take(3) !== 0 || take(5) !== 15) throw new Error('Only one channel with 16 bits');
      total = take(36);
    }
    at = next;
  }
  const FIXED = [[], [1], [2, -1], [3, -3, 1], [4, -6, 4, -1]];
  const samples: number[] = [];
  while (samples.length < total) {
    if (take(14) !== 0x3ffe) throw new Error('No frame here');
    take(2);
    const [size, speed] = [take(4), take(4)];
    take(8);
    // The number of the frame, written like a letter in UTF-8
    let first = take(8);
    for (; first & 0x40 && first & 0x80; first = (first << 1) & 0xff) take(8);
    const count = size === 6 ? take(8) + 1 : size === 7 ? take(16) + 1 : size === 1 ? 192 : size < 6 ? 576 << (size - 2) : 256 << (size - 8);
    if (speed === 12) take(8);
    else if (speed > 12) take(16);
    take(9);
    const kind = take(6);
    const wasted = bit() ? zeros() + 1 : 0;
    const bits = 16 - wasted;
    const out: number[] = [];
    const rest = (order: number, factors: readonly number[], shift: number) => {
      const wide = take(2) ? 5 : 4;
      const parts = 1 << take(4);
      for (let p = 0; p < parts; p++) {
        const rice = take(wide);
        const raw = rice === 2 ** wide - 1 ? take(5) : -1;
        for (let k = count / parts - (p ? 0 : order); k > 0; k--) {
          const v = raw >= 0 ? 0 : zeros() * 2 ** rice + take(rice);
          const error = raw > 0 ? signed(raw) : raw === 0 ? 0 : v % 2 ? -(v + 1) / 2 : v / 2;
          out.push(error + Math.floor(factors.reduce((sum, f, n) => sum + f * out[out.length - 1 - n], 0) / 2 ** shift));
        }
      }
    };
    if (kind === 0) out.push(...Array(count).fill(signed(bits)));
    else if (kind === 1) for (let k = 0; k < count; k++) out.push(signed(bits));
    else {
      const order = kind >= 32 ? kind - 31 : kind - 8;
      for (let k = 0; k < order; k++) out.push(signed(bits));
      if (kind >= 32) {
        const precision = take(4) + 1;
        const shift = signed(5);
        const factors = Array.from({ length: order }, () => signed(precision));
        rest(order, factors, shift);
      } else rest(order, FIXED[order], 0);
    }
    for (const v of out) samples.push(v * 2 ** wasted);
    at = Math.ceil(at / 8) * 8 + 16;
  }
  return { rate, samples };
}
