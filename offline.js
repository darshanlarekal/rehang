// Optional release step: bun offline.js Rehang.html. No packages or network access needed.
import { createHash } from 'node:crypto';
import { readdir } from 'node:fs/promises';

const output = Bun.argv[2];
if (!output || await Bun.file(output).exists()) throw new Error('Choose a new output file, e.g. bun offline.js Rehang.html');
const base = `${import.meta.dir}/web/`;
const source = path => Bun.file(base + path);
const uri = async (path, type) => `data:${type};base64,${Buffer.from(await source(path).arrayBuffer()).toString('base64')}`;
const hash = text => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
const build = await Bun.build({entrypoints: [base + 'app.js'], target: 'browser', format: 'iife', minify: true});
if (!build.success || build.outputs.length !== 1) throw new AggregateError(build.logs, 'Could not bundle gallery scripts');
const script = (await build.outputs[0].text()).replaceAll('</script', '<\\/script');
const files = ['style.css', 'review.css', 'trace.css', 'paper.css'];
let styles = (await Promise.all(files.map(file => source(file).text()))).join('\n');
for (const name of ['literata', 'karla']) {
  const path = `fonts/${name}.woff2`;
  styles = styles.replaceAll(`url(${path})`, `url(${await uri(path, 'font/woff2')})`);
}
const embedded = [];
async function pack(path, mime) {
  embedded.push(`<script type="application/octet-stream" id="asset:${path}">${await uri(path, mime)}</script>`);
}
for (const file of ['run.json', 'ungrouped.json', 'drawer.json', 'traces.json', 'peers.json']) await pack(file, 'application/json');
await pack('catalog.json.gz', 'application/gzip');
for (const name of (await readdir(base + 'art')).sort()) {
  if (/^[a-zA-Z0-9.-]+\.webp$/.test(name)) await pack('art/' + name, 'image/webp');
}
const csp = `default-src 'none'; script-src ${hash(script)}; style-src ${hash(styles)}; img-src data:; font-src data:; connect-src data:; base-uri 'none'; form-action 'none'`;
const page = (await source('index.html').text())
  .replace(/(<meta http-equiv="Content-Security-Policy" content=")[^"]+/, `$1${csp}`)
  .replaceAll('"mark.svg"', `"${await uri('mark.svg', 'image/svg+xml')}"`)
  .replace(/  <link rel="(?:preload|stylesheet)"[^>]+>\n/g, '')
  .replace('<script type="module" src="app.js"></script>', () => `<style>${styles}</style>`)
  .replace(/<noscript>.*<\/noscript>/, '<noscript>Enable JavaScript to open the offline exhibit.</noscript>')
  .replace('</body>', () => `${embedded.join('\n')}\n<script>${script}</script></body>`);
await Bun.write(output, page);
console.log(`Saved ${output} with ${embedded.length} embedded assets.`);
