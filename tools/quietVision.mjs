// Takes the statistics out of the face library of MediaPipe (Apache 2.0, @mediapipe/tasks-vision) and serves its files from our own website.
// The package has no switch for them. Each change has to fit exactly once: with another version of the package, the build stops here.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { gzipSync } from 'node:zlib';

const folder = dirname(createRequire(import.meta.url).resolve('@mediapipe/tasks-vision'));
const FILES = ['vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm'];
const CHANGES = [
  // The timer that sends once in a minute
  ['this.h=setInterval(()=>{this.flush()},6e4)', 'this.h=void 0'],
  // The sending itself
  ['flush(t,e){if(this.error)', 'flush(t,e){return this.j=[],void t?.();if(this.error)'],
  ['https://odml.pa.googleapis.com/v1/log', ''],
  // Where the library would load its parts without our own address
  ['https://www.gstatic.com/mediapipe/tasks-{task}/1.5.0', ''],
];

/** The code of the library without its statistics */
export function quiet(code) {
  for (const [from, to] of CHANGES) {
    if (code.split(from).length !== 2) throw Error(`The face library has changed: "${from.slice(0, 40)}" is not there exactly once. Check what this version sends before using it.`);
    code = code.replace(from, () => to);
  }
  return code;
}

export function quietVision() {
  const read = (name) => readFileSync(join(folder, 'wasm', name));
  const plugin = {
    name: 'quiet-vision',
    enforce: 'pre',
    transform(code, id) {
      if (/@mediapipe\/tasks-vision\/vision_bundle\.mjs/.test(id)) return { code: quiet(code), map: null };
    },
  };
  return {
    ...plugin,
    // The library is only in the worker, and the worker has its own list of plugins.
    config: () => ({ worker: { format: 'es', plugins: () => [plugin] }, optimizeDeps: { exclude: ['@mediapipe/tasks-vision'] } }),
    configureServer(server) {
      server.middlewares.use(`${server.config.base}vision/`, (request, response, next) => {
        const name = request.url.slice(1).split('?')[0];
        if (!FILES.includes(name)) return next();
        response.setHeader('Content-Type', name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
        response.end(read(name));
      });
    },
    generateBundle(_options, bundle) {
      // Also the worker is in this list. No finished file may know the address of the statistics or load code from elsewhere.
      for (const file of Object.values(bundle)) {
        const text = file.type === 'chunk' ? file.code : typeof file.source === 'string' ? file.source : '';
        // `type.googleapis.com` is only the name of a kind of data and no address.
        const found = /(?!type\.)\b[\w-]+(?:\.[\w-]+)*\.(?:googleapis|gstatic)\.com[\w./-]*/.exec(text.replaceAll('type.googleapis.com', ''));
        if (found) throw Error(`${file.fileName} knows the address ${found[0]}`);
      }
      // The large one is packed; src/app/webcam/worker.ts unpacks it. That makes 14 MB to 4.
      for (const name of FILES) this.emitFile(name.endsWith('.wasm') ? { type: 'asset', fileName: `vision/${name}.gz`, source: gzipSync(read(name), { level: 9 }) } : { type: 'asset', fileName: `vision/${name}`, source: read(name) });
      this.emitFile({ type: 'asset', fileName: 'licenses/mediapipe-NOTICE.txt', source: readFileSync(join(folder, 'NOTICE')) });
    },
  };
}
