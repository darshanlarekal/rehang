import { $, download, frame, number } from './view.js';

// Render from the recorded pair, never the hypothetical pool on the slider.
async function saveImage(button, status, filename, accessions, height, draw, success) {
  button.disabled = true;
  status.textContent = 'Preparing image…';
  try {
    const pictures = await Promise.all(accessions.map(async accession => {
      const img = new Image();
      img.src = frame(accession);
      await img.decode();
      return img;
    }));
    await document.fonts.ready;
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    const colors = getComputedStyle(document.documentElement);
    const color = token => colors.getPropertyValue('--' + token);
    ctx.fillStyle = color('wall');
    ctx.fillRect(0, 0, canvas.width, height);
    function hang(img, x, y, width, height) {
      const scale = Math.min(width / img.width, height / img.height);
      const w = img.width * scale, h = img.height * scale;
      x += (width - w) / 2;
      y += (height - h) / 2;
      ctx.fillStyle = color('gold');
      ctx.fillRect(x-3, y-3, w+6, h+6);
      ctx.drawImage(img, x, y, w, h);
    }
    draw(ctx, color, pictures, hang);
    const blob = await new Promise(resolve => canvas.toBlob(resolve));
    if (!blob) throw new Error('Image encoding failed');
    download(blob, filename);
    status.textContent = success;
  } catch {
    status.textContent = 'Could not create the image. Check that the exhibit artwork is available and try again.';
  } finally { button.disabled = false; }
}

export function saveCard(quiz, button) {
  const works = quiz.rounds[0].works.map(work => work.accession);
  return saveImage(button, $('#card-status'), 'rehang-score.png', works, 630, (ctx, color, pictures, hang) => {
    function line(text, font, y, ink = 'paper') {
      ctx.font = font;
      ctx.fillStyle = color(ink);
      ctx.fillText(text, 60, y, 410);
    }
    line('Rehang', '500 54px Literata', 111, 'gold');
    line('Blind quiz', '550 32px Karla', 171);
    line(`${quiz.score()} / ${quiz.rounds.length}`, '500 124px Literata', 353);
    line('Can you find the originals', '500 30px Karla', 439);
    line('that fooled Savant?', '500 30px Karla', 480);
    line('Cleveland Museum of Art, CC0', '400 23px Karla', 577, 'dim');
    const step = 660 / pictures.length;
    pictures.forEach((img, i) => hang(img, 495 + i * step + 17.5, 80, step - 35, 470));
  }, 'Scorecard ready. The image leaves the answer hidden.');
}

// Fit complete museum sentences on the slip. Title lengths vary from one word to a paragraph.
function paragraph(ctx, text, x, y, width, height, size, font, centered = false) {
  const words = text.split(/\s+/);
  let lines, leading;
  do {
    ctx.font = `450 ${size}px ${font}`;
    leading = Math.ceil(size * 1.37);
    lines = [];
    let line = '';
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > width) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
    size--;
  } while (leading * lines.length > height && size >= 16);
  const top = y - (lines.length - 1) * leading / 2;
  ctx.textAlign = centered ? 'center' : 'left';
  lines.forEach((line, i) => ctx.fillText(line, x, top + i * leading, width));
}

export function saveCase(button, run, c, tab, experiment) {
  const filename = `rehang-${tab}-${c.id}.png`;
  return saveImage(button, $('#case-status'), filename, [c.source.accession], 1200, (ctx, color, [art], hang) => {
    ctx.textBaseline = 'middle';
    function text(value, x, y, font, ink, align = 'left') {
      ctx.textAlign = align;
      ctx.font = font;
      ctx.fillStyle = color(ink);
      ctx.fillText(value, x, y);
    }
    function rule(x, y, w) {
      ctx.fillStyle = color('line');
      ctx.fillRect(x, y, w, 2);
    }
    text('Rehang', 56, 68, '500 52px Literata', 'gold');
    text(experiment, 1144, 72, '550 31px Karla', 'dim', 'right');
    ctx.fillStyle = color('paper');
    ctx.fillRect(56, 136, 1088, 222);
    text(tab === 'sample' ? 'NOTE' : 'LABEL', 132, 209, '600 23px Karla', 'ink', 'center');
    text(c.id.slice(1), 132, 272, '500 57px Literata', 'ink', 'center');
    ctx.save();
    ctx.strokeStyle = '#baac92';
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(207, 136); ctx.lineTo(207, 358); ctx.stroke();
    ctx.restore();
    paragraph(ctx, c.fragment, 247, 247, 858, 194, 32, 'Literata');
    hang(art, 60, 409, 444, 482);
    text(`Museum original · #${c.record}`, 282, 953, '650 27px Karla', 'gold', 'center');
    ctx.fillStyle = color('paper');
    paragraph(ctx, c.source.title, 282, 1037, 456, 106, 30, 'Literata', true);
    function answer(name, receipt, pick, top, available) {
      const x = 562, width = 582;
      text(name, x, top, '500 35px Literata', 'paper');
      text(`${number(receipt.records)} records · ${number(receipt.usage.prompt_tokens)} input tokens`, x, top+55, '480 26px Karla', 'dim');
      const result = pick.exact ? 'Right object' : 'Wrong object';
      text(`${result} · #${pick.record}`, x, top+107, '700 30px Karla', pick.exact ? 'mint' : 'coral');
      ctx.fillStyle = color('paper');
      paragraph(ctx, `“${pick.quote}”`, x, top+189, width, 108, 27, 'Karla');
      const provenance = `${pick.verified ? 'Exact quote' : 'Unverified quote'} · Source ${available ? 'included' : 'missing'}`;
      text(provenance, x, top+273, '500 25px Karla', 'dim');
    }
    answer(tab === 'sample' ? 'Hybrid shortlist' : 'Keyword shortlist', run.control, c.control, 420, c.pooled);
    rule(562, 741, 582);
    answer('Full catalog', run.full, c.savant, 787, true);
    rule(56, 1110, 1088);
    text('SubQ Savant 1.4 · Two text-only requests', 56, 1153, '500 23px Karla', 'dim');
    text(`Cleveland Museum of Art · ${c.source.accession} · CC0`, 1144, 1153, '500 23px Karla', 'dim', 'right');
  }, 'Case image ready. It shows both recorded answers and the museum original.');
}
