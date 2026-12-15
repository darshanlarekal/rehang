import { asset } from './view.js';

let pending;

async function readCatalog() {
  const response = await fetch(asset('catalog.json.gz'));
  if (!response.ok) throw new Error('Catalog not found');
  // Content-Encoding: gzip on some hosts means fetch has already inflated the file.
  const file = await response.blob();
  const [first] = new Uint8Array(await file.slice(0, 1).arrayBuffer());
  const stream = first === 31 ? file.stream().pipeThrough(new DecompressionStream('gzip')) : file.stream();
  return new Response(stream).json();
}

export function catalog() {
  pending ??= readCatalog().catch(error => {
    pending = undefined;
    throw error;
  });
  return pending;
}

export function recordText(row, description, note) {
  return [row.title, row.artist, row.date, row.culture, row.medium, description, note].filter(Boolean).join(' | ');
}
