import { digits, esc, frame, icon, number, sourceURL } from './view.js';

const letters = 'ABC';

function banner(section, name, points) {
  return `<header class="plate-head"><span class="plate-brand">Rehang</span><h2>${esc(name)}</h2>
    <div>${section}<span class="tally">Score &nbsp;_____ / ${points}</span></div></header>`;
}

function plate(title, content, i, total) {
  return `<article class="plate" aria-label="${esc(title)}">${content}
    <footer><span>Art and catalog: The Cleveland Museum of Art, CC0</span><span>Rehang &nbsp; / &nbsp; ${digits(i+1)} of ${digits(total)}</span></footer></article>`;
}

function work(accession, i, caption) {
  return `<figure><div><img src="${frame(accession)}" alt="Work ${letters[i]}"></div>
    <figcaption><b>${letters[i]}</b>${caption}</figcaption></figure>`;
}

function wall(room, i) {
  return `${banner(`Room ${digits(i+1)}`, room.name, room.works.length)}
    <p class="plate-rule">Write a letter on each slip, or cut along the dotted lines and place one slip under each picture. Use every picture once.</p>
    <div class="plate-wall">${room.works.map((a, j) => work(a, j, '')).join('')}</div>
    <p class="plate-clue"><b>Room clue</b> ${esc(room.note)}</p>
    <div class="cutouts">${room.cases.map((c, j) => `<section><header>Room ${digits(i+1)} &nbsp; / &nbsp; Slip ${digits(j+1)}<span>Work _____</span></header>
      <p>${esc(c.fragment)}</p></section>`).join('')}</div>`;
}

function challenge(c, options) {
  return `${banner('Archive', `The loose note · ${c.id}`, 1)}
    <p class="plate-rule">Two Savant runs picked different works. Each quote is from the record under its picture. Circle the work this note belongs to.</p>
    <blockquote>${esc(c.fragment)}</blockquote>
    <div class="plate-wall pair-wall">${options.map((p, i) => work(p.accession, i,
      `<div><p>“${esc(p.quote)}”</p><small>Record #${number(p.record)}</small></div>`)).join('')}</div>`;
}

function answer(label, letter, source) {
  return `<p><b>${label} &nbsp; ${letter}</b><a href="${sourceURL(source.accession)}" target="_blank" rel="noopener">${esc(source.title)} <small>· ${esc(source.accession)}</small></a></p>`;
}

function keyPage(gallery, drawer, pairs, points) {
  const {rooms, full, control} = gallery;
  const slips = rooms.flatMap(room => room.cases).length;
  const notes = drawer.rooms[0].cases.length;
  return `${banner('Keep separate', 'Curator’s key', points)}
    <p class="plate-rule">One point per correct letter. The museum’s accession numbers link to the original records in the digital edition.</p>
    <div class="plate-key">${rooms.map((room, i) => `<section><h3>${digits(i+1)} &nbsp; ${esc(room.name)}</h3>
      ${room.cases.map((c, j) => answer(digits(j+1), letters[room.works.indexOf(c.source.accession)], c.source)).join('')}</section>`).join('')}
      ${pairs.length ? `<section><h3>Archive · Disputed notes</h3>${pairs.map(({c,options}) =>
        `${answer(c.id, letters[options.findIndex(p => p.exact)], c.source)}<small>${c.savant.exact ? 'Full catalog' : 'Hybrid shortlist'} chose the original.</small>`).join('')}</section>` : ''}
    </div>
    <div class="plate-findings"><h3>What did Savant see?</h3>
      <p>In each test, SubQ Savant 1.4 received text, not pictures. One request contained all ${number(full.records)} records. The other contained a search shortlist. You had different clues, so the scores are not directly comparable.</p>
      <p><b>Gallery with room clues</b> &nbsp; Full ${full.correct}/${slips} · Keyword shortlist ${control.correct}/${slips} &nbsp; &nbsp; <b>Archive without clues</b> &nbsp; Full ${drawer.full.correct}/${notes} · Hybrid shortlist ${drawer.control.correct}/${notes}</p>
      <p>These are four recorded requests. The bonus sheets deliberately show disagreements. Exact quotes can still point to the wrong object.</p>
    </div>`;
}

export function paperGame(root, gallery, drawer) {
  if (root.childElementCount) return;
  const cases = drawer.rooms[0].cases.filter(c => c.savant.exact !== c.control.exact && c.savant.accession
    && c.control.accession && c.savant.verified && c.control.verified);
  const pairs = [cases.find(c => c.savant.exact), cases.find(c => c.control.exact)].filter(Boolean).map(c => ({c,
    options:[c.savant, c.control].sort((a,b) => a.title.localeCompare(b.title, 'en'))}));
  const sheets = gallery.rooms.map((room, i) => [room.name, wall(room,i)]);
  for (const {c, options} of pairs) sheets.push([`Archive · ${c.id}`, challenge(c, options)]);
  const points = gallery.rooms.reduce((n, room) => n + room.cases.length, pairs.length);
  sheets.push(['Curator’s key', keyPage(gallery, drawer, pairs, points)]);
  root.innerHTML = `<div class="paper-intro">
    <div class="result-head"><h1>Rehang on paper</h1><a class="quiet" href="#gallery">Back to the gallery ${icon('arrow')}</a></div>
    <p>Give each group a room. Match the loose labels, then try the archive challenge together. Set the last sheet aside until you’re ready to score.</p>
    <div class="paper-actions"><label>Preview <select id="paper-page">${sheets.map(([name], i) => `<option value="${i}">${digits(i+1)} · ${esc(name)}</option>`).join('')}</select></label>
      <button class="primary" id="print-paper" disabled>Print all ${sheets.length} sheets</button></div>
    <p class="caption" role="status">Preparing the artworks…</p></div>
    <div class="paper-stack">${sheets.map(([name, html], i) => plate(name, html, i, sheets.length)).join('')}</div>`;
  const pages = root.querySelectorAll('.plate');
  const chooser = root.querySelector('#paper-page');
  const select = () => pages.forEach((page, i) => page.classList.toggle('previewing', i === Number(chooser.value)));
  chooser.addEventListener('change', select);
  select();
  const print = root.querySelector('#print-paper');
  const status = root.querySelector('[role=status]');
  print.addEventListener('click', () => window.print());
  Promise.all([document.fonts.ready, ...Array.from(root.querySelectorAll('img'), image => image.decode())]).then(() => {
    status.textContent = 'Print single-sided in landscape, or choose Save as PDF. On smaller paper, select Fit to page.';
    print.disabled = false;
  }).catch(() => { status.textContent = 'An artwork could not load. Reload before printing.'; });
}
