// Reads single files out of a ZIP archive as a stream, without unpacking the archive to the disk. Also for archives above 4 GB.
import { closeSync, createReadStream, fstatSync, openSync, readSync } from 'node:fs';
import { createInflateRaw } from 'node:zlib';

const END = 0x06054b50, END64 = 0x06064b50, LOCATOR = 0x07064b50, ENTRY = 0x02014b50, LOCAL = 0x04034b50;

function bytes(fd, from, count) {
  const buffer = Buffer.alloc(count);
  let done = 0;
  while (done < count) {
    const n = readSync(fd, buffer, done, count - done, from + done);
    if (!n) throw Error('The archive ends too early');
    done += n;
  }
  return buffer;
}

/** The files of an archive: name → { size, stream() } */
export function openZip(path) {
  const fd = openSync(path, 'r');
  try {
    const { size } = fstatSync(fd);
    const tail = bytes(fd, Math.max(0, size - 65557), Math.min(size, 65557));
    let at = tail.length - 22;
    while (at >= 0 && tail.readUInt32LE(at) !== END) at--;
    if (at < 0) throw Error('This is no ZIP archive');
    let [count, long, start] = [tail.readUInt16LE(at + 10), tail.readUInt32LE(at + 12), tail.readUInt32LE(at + 16)];
    if (at >= 20 && tail.readUInt32LE(at - 20) === LOCATOR) {
      const end = bytes(fd, Number(tail.readBigUInt64LE(at - 12)), 56);
      if (end.readUInt32LE(0) !== END64) throw Error('The directory of the archive is broken');
      [count, long, start] = [end.readBigUInt64LE(32), end.readBigUInt64LE(40), end.readBigUInt64LE(48)].map(Number);
    }
    const list = bytes(fd, start, long);
    const files = new Map();
    for (let p = 0, k = 0; k < count; k++) {
      if (list.readUInt32LE(p) !== ENTRY) throw Error('The directory of the archive is broken');
      const [flags, method] = [list.readUInt16LE(p + 8), list.readUInt16LE(p + 10)];
      let [packed, full, offset] = [list.readUInt32LE(p + 20), list.readUInt32LE(p + 24), list.readUInt32LE(p + 42)];
      const [name, extra, comment] = [28, 30, 32].map((n) => list.readUInt16LE(p + n));
      const title = list.toString('utf8', p + 46, p + 46 + name);
      for (let e = p + 46 + name; e + 4 <= p + 46 + name + extra; e += 4 + list.readUInt16LE(e + 2)) {
        if (list.readUInt16LE(e) !== 1) continue;
        // The large numbers stand here in this order, but only those that did not fit.
        let v = e + 4;
        const next = () => (v += 8, Number(list.readBigUInt64LE(v - 8)));
        if (full === 0xffffffff) full = next();
        if (packed === 0xffffffff) packed = next();
        if (offset === 0xffffffff) offset = next();
      }
      p += 46 + name + extra + comment;
      if (title.endsWith('/')) continue;
      files.set(title, {
        size: full,
        stream() {
          if (flags & 1) throw Error(`${title} is encrypted`);
          if (method !== 0 && method !== 8) throw Error(`${title} is packed in an unknown way`);
          const handle = openSync(path, 'r');
          let from;
          try {
            const head = bytes(handle, offset, 30);
            if (head.readUInt32LE(0) !== LOCAL) throw Error(`${title} is broken`);
            from = offset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
          } finally {
            closeSync(handle);
          }
          if (!packed) return createReadStream(path, { start: from, end: from }).take(0);
          const raw = createReadStream(path, { start: from, end: from + packed - 1, highWaterMark: 1 << 20 });
          if (method === 0) return raw;
          const out = createInflateRaw({ chunkSize: 1 << 20 });
          raw.on('error', (error) => out.destroy(error));
          return raw.pipe(out);
        },
      });
    }
    return files;
  } finally {
    closeSync(fd);
  }
}
