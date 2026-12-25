/** The tests read the map files from the disk. */
declare module 'node:fs' {
  export function readFileSync(path: string, encoding: 'utf8'): string;
}
