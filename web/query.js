import { esc, icon, number } from './view.js';
import { catalog } from './catalog.js';
import { reconstruct } from './proof.js';
import { keywordIndex } from './bm25.js';
import { inspectRecord } from './record-map.js';

// A local, open-book counterexample, not a new experiment or a recorded response.
export function queryLab(root, run, c, showDialog) {
  const depth = run.depth;
  root.innerHTML = `<summary>Try your own keyword search</summary>
    <p>Could you get the original into the top ${depth}? This is open book: you know the answer. Search the same ${number(run.full.records)} records with the loose text removed.</p>
    <form class="probe-form" autocomplete="off">
      <label for="probe-query">Your search for record #${number(c.record)}</label>
      <input type="search" id="probe-query" spellcheck="false" maxlength="512" required placeholder="Try a subject, artist or material">
      <div><button class="primary" type="submit">${icon('lookup-icon')} Search catalog</button>
      <button class="quiet" id="probe-slip" type="button">Use the loose text</button></div>
    </form>
    <p class="caption">Local BM25 only. Your query is not saved or sent to Savant. The recorded scores stay unchanged.</p>
    <div class="probe-status" role="status" aria-atomic="true"></div>
    <div class="probe-hits"></div>`;
  const form = root.querySelector('form');
  const field = form.querySelector('input');
  const status = root.querySelector('.probe-status');
  const hits = root.querySelector('.probe-hits');
  let rows, search, ids;
  const clear = () => {
    status.replaceChildren();
    hits.replaceChildren();
    ids = null;
  };
  field.addEventListener('input', clear);
  form.querySelector('#probe-slip').addEventListener('click', () => {
    field.value = c.fragment;
    form.requestSubmit();
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (field.readOnly) return;
    clear();
    if (!search) {
      status.textContent = 'Building a local index of the redacted catalog…';
      field.readOnly = true;
      for (const button of form.querySelectorAll('button')) button.disabled = true;
      try {
        rows = await catalog();
        if (!root.isConnected) return;
        const cases = run.rooms.flatMap(r => r.cases);
        const { documents } = reconstruct(rows, cases, !!run.coverage.semantic);
        search = await keywordIndex(documents);
      } catch (error) {
        status.textContent = `Could not index this catalog. ${error.message}`;
        return;
      } finally {
        field.readOnly = false;
        for (const button of form.querySelectorAll('button')) button.disabled = false;
      }
      if (!root.isConnected) return;
    }
    const result = search(field.value, c.record, depth);
    if (!result) {
      status.textContent = 'No searchable words matched the catalog. Try a more specific name, place or material.';
      return;
    }
    ids = result.ids;
    const visible = ids.includes(c.record);
    const name = result.shared.length ? `Shared with the original: ${esc(result.shared.join(', '))}.`
      : 'No shared terms. The original scored zero; its rank comes only from catalog order.';
    status.innerHTML = `<p class="${visible ? 'hit' : 'miss'}"><strong>${icon(visible ? 'check' : 'close')} Rank #${number(result.rank)} · ${visible ? 'Inside' : 'Outside'} the top ${depth}</strong></p>
      <p>The loose text alone ranked it #${number(c.rank)}. ${name}</p>`;
    hits.innerHTML = `<details><summary>Inspect the top ${ids.length} records</summary>
      <p class="caption">${number(result.positive)} records shared a search term. Ties, including zero scores, follow catalog order.</p>
      <ol>${ids.map(id => `<li><button type="button" data-probe="${id}"><span>${esc(rows[id-1].title)}
        <small>${id === c.record ? 'Museum original · ' : ''}#${number(id)}</small></span>${icon('arrow')}</button></li>`).join('')}</ol></details>`;
  });
  hits.addEventListener('click', event => {
    const button = event.target.closest('[data-probe]');
    if (!button) return;
    inspectRecord(showDialog, run, c, Number(button.dataset.probe), {
      has:id => ids.includes(id), name:`your top ${depth}`, pick:null, back:'Back to search',
    });
  });
}
