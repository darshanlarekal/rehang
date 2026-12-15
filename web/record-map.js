import { $, esc, icon, link, sourceURL } from './view.js';
import { catalog } from './catalog.js';
import { suppliedText } from './proof.js';

// Fixed row-major order keeps the location of every record stationary as the pool grows.
export function recordMap(canvas, count, source, inspect) {
  const columns = Math.ceil(Math.sqrt(count * 3.4));
  const rows = Math.ceil(count / columns);
  const step = 6;
  canvas.width = columns * step;
  canvas.height = rows * step;
  const context = canvas.getContext('2d');
  const style = getComputedStyle(canvas);
  const color = key => style.getPropertyValue('--' + key);
  const x = id => (id - 1) % columns;
  const y = id => Math.floor((id - 1) / columns);
  const choose = event => {
    const bounds = canvas.getBoundingClientRect();
    const col = Math.floor((event.clientX - bounds.left) / bounds.width * columns);
    const row = Math.floor((event.clientY - bounds.top) / bounds.height * rows);
    const id = 1 + col + columns * row;
    const dx = (event.clientX - bounds.left) * canvas.width / bounds.width - (x(source)*step + step/2);
    const dy = (event.clientY - bounds.top) * canvas.height / bounds.height - (y(source)*step + step/2);
    if (dx*dx + dy*dy <= 24*24) inspect(source);
    else if (id > 0 && id <= count) inspect(id);
  };
  canvas.addEventListener('click', choose);
  canvas.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      inspect(source);
    }
  });
  // Paint the unlit field once. All subsequent frames change only membership and the target.
  context.fillStyle = color('unseen');
  for (let id = 1; id <= count; id++) context.fillRect(x(id)*step+1, y(id)*step+1, 3, 3);
  const base = context.getImageData(0, 0, canvas.width, canvas.height);
  return has => {
    context.putImageData(base, 0, 0);
    context.fillStyle = color('gold');
    for (let id = 1; id <= count; id++) {
      if (has(id)) context.fillRect(x(id)*step, y(id)*step, 5, 5);
    }
    const cx = x(source)*step+step/2, cy = y(source)*step+step/2;
    context.beginPath();
    context.arc(cx, cy, 20, 0, Math.PI*2);
    context.lineWidth = 12;
    context.strokeStyle = color('dark');
    context.stroke();
    context.lineWidth = 6;
    context.strokeStyle = color(has(source) ? 'mint' : 'coral');
    context.stroke();
    context.fillStyle = color('dark');
    context.fillRect(cx-6, cy-6, 12, 12);
    context.fillStyle = has(source) ? color('gold') : color('unseen');
    context.fillRect(cx-4, cy-4, 8, 8);
  };
}

// Show any row, not just the curated examples. Reconstruct only the selected record,
// excluding every other target's hidden text the same way as in the request verifier.
export async function inspectRecord(showDialog, run, focus, id, selected) {
  const heldOut = !!run.coverage.semantic;
  const byId = new Map(run.rooms.flatMap(room => room.cases).map(c => [c.record,c]));
  showDialog('Inside the catalog', `<div id="record-content" role="status">Opening the local catalog…</div>`, 'evidence');
  const content = $('#record-content');
  let rows;
  try {
    rows = await catalog();
    if (rows.length !== run.full.records || rows[focus.record-1]?.accession !== focus.source.accession) {
      throw new Error('The supplied catalog differs from this recording.');
    }
  } catch {
    content.textContent = 'The matching catalog could not open. Use the offline edition or serve the catalog from the same release.';
    return;
  }
  if (!content.isConnected) return;
  content.removeAttribute('role');
  content.innerHTML = `<form class="record-controls">
    <label for="record-position">Record</label><input id="record-position" type="number" inputmode="numeric" required min="1" max="${rows.length}" step="1">
    <button class="quiet" type="submit">Go</button>
    <button class="round back" type="button" data-delta="-1" aria-label="Previous record">${icon('arrow')}</button>
    <button class="round" type="button" data-delta="1" aria-label="Next record">${icon('arrow')}</button>
    </form><div id="record-entry" aria-live="polite"></div>
    <div class="record-shortcuts"><button class="quiet" data-record="${focus.record}">Museum source</button>
      ${selected.pick && selected.pick.record !== focus.record ? `<button class="quiet" data-record="${selected.pick.record}">Savant’s choice</button>` : ''}
      <button class="quiet" data-action="dismiss">${selected.back ?? 'Back to the map'}</button></div>`;
  const position = $('#record-position');
  const previous = content.querySelector('[data-delta="-1"]');
  const next = content.querySelector('[data-delta="1"]');
  function render(n) {
    id = n;
    const row = rows[n-1];
    const original = byId.get(n);
    const text = suppliedText(row, original, heldOut);
    const quote = selected.pick?.record === n ? selected.pick.quote.trim() : '';
    const pos = quote ? text.indexOf(quote) : -1;
    const marked = pos < 0 ? esc(text) : `${esc(text.slice(0,pos))}<mark>${esc(quote)}</mark>${esc(text.slice(pos+quote.length))}`;
    const status = selected.has(n) ? 'Included in' : 'Outside';
    position.value = String(n);
    previous.disabled = n === 1;
    next.disabled = n === rows.length;
    $('#record-entry').innerHTML = `<p class="${selected.has(n) ? 'hit' : 'miss'}">${status} ${selected.name}${original === focus ? ' · Museum source' : ''}${selected.pick?.record === n ? ' · Savant’s choice' : ''}</p>
      <p class="catalog-text">[${n}] ${marked}</p>
      ${quote ? `<p class="${pos < 0 ? 'miss' : 'hit'}">${pos < 0 ? 'Savant’s quote does not occur verbatim in this record.' : 'Highlighted: the exact passage Savant quoted.'}</p>` : ''}
      ${original ? `<details><summary>What was removed for ${original.id}?</summary><p>${esc(original.fragment)}</p></details>` : ''}
      <p class="caption">${heldOut ? 'All “Did you know?” fields were withheld.' : 'The 15 loose sentences were removed from the catalog.'} ${link(sourceURL(row.accession), `Museum record ${row.accession}`)}</p>`;
    for (const shortcut of content.querySelectorAll('[data-record]')) shortcut.disabled = +shortcut.dataset.record === n;
  }
  content.querySelector('form').addEventListener('submit', event => {
    event.preventDefault();
    render(position.valueAsNumber);
  });
  content.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (button?.dataset.delta) render(id + Number(button.dataset.delta));
    if (button?.dataset.record) render(Number(button.dataset.record));
  });
  render(id);
}
