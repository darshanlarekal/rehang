import { $, esc, frame, icon, picture } from './view.js';

const galleryNotes = {
  '1942.635': ['The little window', 'Look at the far left, just above the angel’s wing. A thin strip of countryside shows through the window.'],
  '1973.185': ['A merchant’s daughter', 'Both portraits show lace and jewels. Only the shortlist chose the woman the museum connects to a London merchant.'],
  '1949.33': ['Two Saint Jeromes', 'The prints have almost identical titles. Both runs quoted real passages from the same wrong print.'],
  '2022.41': ['Water and stone', 'All three sculptures are alabaster. The material alone cannot tell you which record owns the note.'],
  '2018.164': ['The prince’s journey', 'The two alternatives are pages from the same manuscript. The museum’s note goes with a separate portrait.'],
  '1952.480': ['Polished jade', 'The shortlist found a white jade vessel, but missed the animal sculpture.'],
  '2012.300': ['A gathering of singers', 'Look for musicians seated before a figure in white. The museum describes the beads in front of his knees.'],
  '1923.1096': ['A wedding gift', 'The two plates look plausible. The museum links the gift tradition to a portrait plate, not the coat of arms.'],
  '2018.194': ['Flowers of paradise', 'Look below the figure’s feet. The artist painted individual flowers on the ground.'],
};

const descriptions = {
  '1942.635': 'A winged figure and a woman in blue in a room with a red bed',
  '1931.449': 'A crucifixion on a gold ground, with a monk kneeling in white',
  '1973.185': 'Oval portrait of a woman with a lace collar, a feather and a rose-colored gown',
  '1944.93': 'Full-length portrait of a woman in black and silver beside a red chair',
  '1949.33': 'A horizontal print with a kneeling saint, a tree and a man on the left',
  '1966.175': 'A vertical print with a saint and a lion below a rocky outcrop',
  '2022.41': 'Two standing figures with deeply folded robes',
  '1946.82': 'A seated figure bending over a lion’s paw',
  '1958.67': 'A solitary mourner with hands crossed and a hood over the face',
  '2018.164': 'A man on a rearing blue horse with an attendant behind him',
  '1962.279.226.a': 'A figure in red against a steep rocky landscape under lines of script',
  '1962.279.227.a': 'A courtyard scene with a domed pavilion under lines of script',
  '1952.480': 'A smooth pale carving of a reclining animal with long legs',
  '1964.238': 'A pale oval vessel with an animal head on one side',
  '2012.300': 'A group seated on a terrace, two figures with instruments on the left',
  '1977.127': 'A dark oil painting of a gathering of men in hats',
  '1971.79': 'Several figures beneath trees framed by a broad gold border',
  '1923.1096': 'Blue and yellow plate with a woman in profile',
  '1943.56': 'Cobalt blue plate with a central coat of arms',
  '1981.217': 'Horizontal textile with bands of red, gold and black',
  '2018.194': 'A woman dressed in pink and orange standing in a meadow',
  '1962.23': 'A vaulted recess with intricate blue tilework',
  '1962.263': 'A long red floral carpet with a wide border',
};

export function makeQuiz(run) {
  const rounds = [];
  for (const c of run.rooms[0].cases) {
    const choices = new Map([[c.record, c.source]]);
    for (const p of [c.savant, c.control]) {
      if (p.accession && !p.exact) choices.set(p.record, p);
    }
    if (choices.size < 2) continue;
    // ID order is independent of which run made a proposal. A shared miss appears only once.
    const works = [...choices.keys()].sort((a,b) => a - b).map(id => {
      const { accession } = choices.get(id);
      return { id, accession, alt: descriptions[accession] || choices.get(id).title };
    });
    const [name, detail] = galleryNotes[c.source.accession] ?? ['The loose note', 'Open the evidence to compare the recorded answers.'];
    rounds.push({ c, works, name, detail });
  }
  const order = Object.keys(galleryNotes);
  rounds.sort((a,b) => order.indexOf(a.c.source.accession) - order.indexOf(b.c.source.accession));
  const key = `rehang:quiz:${run.full.request_sha256}:${run.control.request_sha256}`;
  const picks = new Map();
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    for (const {c, works} of rounds) {
      if (works.some(w => w.id === saved?.[c.id])) picks.set(c.id, saved[c.id]);
    }
  } catch { /* Progress is optional. */ }
  function remember() {
    try { localStorage.setItem(key, JSON.stringify(Object.fromEntries(picks))); }
    catch { /* Keep the current game in memory. */ }
  }
  function choose(i, slot) {
    const {c, works} = rounds[i];
    if (works[slot] && !picks.has(c.id)) {
      picks.set(c.id, works[slot].id);
      remember();
    }
  }
  function reset() { picks.clear(); remember(); }
  const complete = () => picks.size === rounds.length;
  const score = () => rounds.filter(({c}) => picks.get(c.id) === c.record).length;
  const pending = (after = -1) => {
    for (let k = 1; k <= rounds.length; k++) {
      const i = (after + k) % rounds.length;
      if (!picks.has(rounds[i].c.id)) return i;
    }
    return rounds.length - 1;
  };
  return { rounds, picks, choose, complete, score, pending, reset };
}

export function renderQuiz(quiz, index) {
  const { c, works, detail } = quiz.rounds[index];
  const picked = quiz.picks.get(c.id);
  const correct = picked === c.record;
  const letter = id => 'ABC'[works.findIndex(w => w.id === id)] ?? 'outside catalog';
  $('#wall').classList.toggle('pair', works.length === 2);
  $('#wall').innerHTML = works.map(({id, accession, alt}, i) => {
    const key = letter(id);
    const source = id === c.record;
    const status = source ? 'Original' : 'Other work';
    const action = picked ? `Inspect ${key}, ${status}${id === picked ? ', your choice' : ''}` : `Choose ${key}`;
    const label = picked ? `<span class="answer ${source ? 'hit' : id === picked ? 'miss' : ''}">
      ${source ? icon('check') : id === picked ? icon('close') : ''}<span>${key}${source ? ' · Original' : ''}${id === picked ? ' · You' : ''}</span></span>` : `<span class="letter">${key}</span>`;
    return picture(i, accession, alt, action, !!picked, label);
  }).join('');
  if (picked) {
    const advance = quiz.complete() ? '<button class="primary" id="quiz-score">See scorecard</button>' :
      `<button class="primary" data-room="${quiz.pending(index)}">Next case ${icon('arrow')}</button>`;
    $('#desk').innerHTML = `<div class="summary quiz-result">
      ${c.source.accession === '1942.635' ? `<button class="window-detail" data-zoom="${works.findIndex(w => w.id === c.record)}" aria-label="Enlarge the original to examine the window"><img src="${frame(c.source.accession)}" alt="A sliver of green landscape beyond a window"></button>` : ''}
      <div><h2>${correct ? 'Correct' : `It was ${letter(c.record)}`} · ${esc(c.source.title)}</h2><p>${esc(detail)}</p></div>${advance}</div>
      <div class="quiz-trace"><span>Full catalog: <b>${letter(c.savant.record)}</b></span><span>Hybrid: <b>${letter(c.control.record)}</b></span>
      <a class="quiet" href="#trace/sample/${c.id}">Trace the match ${icon('arrow')}</a>
      <button class="quiet" data-case="${c.id}">See evidence ${icon('arrow')}</button></div>`;
  } else {
    $('#desk').innerHTML = `<div class="slip"><div class="stub">Note<strong>${c.id.slice(1)}</strong></div>
      <blockquote>${esc(c.fragment)}</blockquote></div><div class="hint">${icon('hand')} Which work did the museum write this about?</div>`;
  }
  $('#note').innerHTML = `<span>${quiz.picks.size ? `<b>${quiz.score()}/${quiz.picks.size} correct.</b> ` : ''}One original. The other ${works.length === 2 ? 'work is a real Savant mistake' : 'works are real Savant mistakes'}.</span>
    <a href="#sample">All 20 notes ${icon('arrow')}</a>`;
}

export function scorecard(quiz) {
  const missed = quiz.rounds.filter(({c}) => !c.savant.exact && !c.control.exact);
  const found = missed.filter(({c}) => quiz.picks.get(c.id) === c.record);
  return `<p>You found <b>${found.length} of ${missed.length}</b> originals that both Savant runs missed. You saw pictures and a short list of choices. Savant worked from catalog text only.</p>
    <div class="tally">${quiz.rounds.map(({name,c}, i) => {
      const hit = quiz.picks.get(c.id) === c.record;
      return `<button data-room="${i}"><span class="${hit ? 'hit' : 'miss'}">${icon(hit ? 'check' : 'close')} ${hit ? 'Match' : 'Miss'}</span> ${esc(name)} ${icon('arrow')}</button>`;
    }).join('')}</div>
    <div class="evidence-actions"><button class="quiet" id="again">${icon('undo')} Play again</button><button class="primary" id="postcard">${icon('save')} Save scorecard</button></div>
    <p class="caption" role="status" id="card-status"></p><a href="#sample">See the full 20-note experiment</a>`;
}
