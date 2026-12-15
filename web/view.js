export const $ = selector => document.querySelector(selector);
export const digits = n => String(n).padStart(2, '0');
export const number = n => n.toLocaleString('en-US');
export const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
export const icon = name => `<svg aria-hidden="true"><use href="#${name}"/></svg>`;
export const asset = path => document.getElementById(`asset:${path}`)?.textContent ?? path;
export const frame = accession => asset(`art/${encodeURIComponent(accession)}.webp`);
export const sourceURL = accession => `https://www.clevelandart.org/art/${encodeURIComponent(accession)}`;
export const link = (url, title) => `<a target="_blank" rel="noopener" href="${url}">${esc(title)} ${icon('external')}</a>`;

export function picture(i, accession, alt, action, placed, slot) {
  return `<div class="exhibit">
    <button class="work${placed ? ' placed' : ''}" data-work="${i}" aria-label="${esc(action)}: ${esc(alt)}">
      <span class="mount"><span class="frame"><img src="${frame(accession)}" alt="${esc(alt)}" draggable="false"></span></span>
      <span class="slot">${slot}</span>
    </button>
    <button class="zoom" data-zoom="${i}" aria-label="Enlarge artwork ${'ABC'[i]}">${icon('expand')}</button>
  </div>`;
}

export function showDialog(title, body, kind = '') {
  const viewer = $('#viewer');
  $('#dialog-heading').textContent = title;
  $('#detail').innerHTML = body;
  viewer.className = kind;
  viewer.showModal();
  viewer.scrollTop = 0;
}

export function download(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
