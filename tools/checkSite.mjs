// Opens the finished website as a server would and checks that everything it names is there, with a usable type:
//   node tools/checkSite.mjs dist /
// With an address instead of a folder, it only reads from there: node tools/checkSite.mjs https://example.org/folder/
import { spawn } from 'node:child_process';
import { gunzipSync } from 'node:zlib';

const [target = 'dist', base = '/'] = process.argv.slice(2);
const isRemote = /^https?:/.test(target);
let server;
let site = target;
if (!isRemote) {
  const port = 4870 + (process.pid % 100);
  site = `http://localhost:${port}${base}`;
  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--outDir', target, '--base', base, '--port', String(port), '--strictPort'], { stdio: ['ignore', 'ignore', 'inherit'] });
  let isGone = false;
  server.on('exit', () => (isGone = true));
  for (let n = 0; ; n++) {
    if (await fetch(site).then((r) => r.ok, () => false)) break;
    if (isGone || n > 60) {
      server.kill();
      console.log('The preview did not start.');
      process.exit(1);
    }
    await new Promise((done) => setTimeout(done, 250));
  }
}

const problems = [];
let checked = 0;
async function get(path, type) {
  const response = await fetch(new URL(path, site));
  const body = new Uint8Array(await response.arrayBuffer());
  const kind = response.headers.get('content-type') ?? '';
  checked++;
  if (!response.ok || !body.length) problems.push(`${path}: ${response.status}, ${body.length} bytes`);
  // A server that sends the page for everything it does not have hides a missing file.
  else if (!/^text\/html/.test(type) && /^text\/html/.test(kind)) problems.push(`${path}: the server sent a page instead of a file`);
  else if (type && !new RegExp(type).test(kind)) problems.push(`${path}: type ${kind || 'missing'}`);
  return body;
}
/** Packed files come as they are, or already unpacked by the server. */
const json = (body) => JSON.parse(new TextDecoder().decode(body[0] === 0x1f && body[1] === 0x8b ? gunzipSync(body) : body));

try {
  const html = new TextDecoder().decode(await get('', 'text/html'));
  const scripts = new Set();
  const visit = async (path) => {
    if (scripts.has(path)) return;
    scripts.add(path);
    const text = new TextDecoder().decode(await get(path, 'javascript'));
    for (const [, name] of text.matchAll(/["'`](?:\.\/|assets\/)([\w.-]+\.js)["'`]/g)) await visit(`assets/${name}`);
  };
  for (const [, url] of html.matchAll(/<script[^>]+src="([^"]+)"/g)) await visit(new URL(url, site).href.slice(new URL(site).href.length));
  for (const [, url] of html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)) await get(url, 'text/css');
  if (/%BASE_URL%/.test(html)) problems.push('the page still has %BASE_URL% in it');
  await get('credits.html', 'text/html');
  for (const light of ['day', 'evening', 'night']) for (const n of [1, 2, 3]) await get(`start/${light}-${n}.webp`, 'image/webp');
  await get('audio/frankfurt.m4a', 'audio/');
  const streets = json(await get('maps/frankfurt/streets.json.gz', ''));
  if (json(await get('maps/frankfurt/districts.json.gz', '')).length !== 46) problems.push('not 46 districts');
  // A few squares from the whole list stand for the others; the build stops when one is missing.
  for (const key of streets.squares.filter((_, n) => n % 150 === 0)) if (!json(await get(`maps/frankfurt/${key}.json.gz`, '')).blocks) problems.push(`${key}: no houses`);
} catch (error) {
  problems.push(String(error));
} finally {
  server?.kill();
}
console.log(problems.length ? problems.join('\n') : `${checked} files are fine at ${site}`);
process.exit(problems.length ? 1 : 0);
