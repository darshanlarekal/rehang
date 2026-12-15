import { $, esc, frame } from './view.js';

// The lens stays clipped to the photograph, even at the narrow window on its edge.
export function enlarge(showDialog, accession, description, title, controls) {
  const image = `<img src="${frame(accession)}" draggable="false" alt="${esc(description)}">`;
  showDialog(title, `<button id="inspection" aria-pressed="false" aria-describedby="lens-tip" aria-label="Magnify: ${esc(description)}">
    ${image}<span id="lens" aria-hidden="true" hidden>${image}</span></button>
    <div class="lightbox-tools"><p class="caption" id="lens-tip">Tap a detail to magnify it.</p>
    ${controls}</div>`, 'lightbox');
  const surface = $('#inspection'), lens = $('#lens');
  let x = .5, y = .5;
  function position() {
    const w = surface.clientWidth, h = surface.clientHeight;
    const size = Math.min(194, w * .63, h * .76);
    const left = Math.max(0, Math.min(w-size, x*w-size/2));
    const top = Math.max(0, Math.min(h-size, y*h-size/2));
    lens.style.width = `${size}px`;
    lens.style.height = `${size}px`;
    lens.style.transform = `translate(${left}px,${top}px)`;
    const detail = lens.firstElementChild;
    detail.style.width = `${3*w}px`;
    detail.style.transform = `translate(${-left-2*x*w}px,${-top-2*y*h}px)`;
  }
  function point(e) {
    const box = surface.getBoundingClientRect();
    x = (e.clientX-box.x)/box.width;
    y = (e.clientY-box.y)/box.height;
    position();
  }
  surface.addEventListener('click', e => {
    lens.hidden = !lens.hidden;
    surface.setAttribute('aria-pressed', String(!lens.hidden));
    $('#lens-tip').textContent = lens.hidden ? 'Tap a detail to magnify it.' : 'Move or use arrow keys. Tap to reset.';
    if (!lens.hidden) e.detail ? point(e) : position();
  });
  surface.addEventListener('pointermove', e => {
    if (!lens.hidden && e.pointerType !== 'touch') point(e);
  });
  surface.addEventListener('keydown', e => {
    if (lens.hidden || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const step = e.shiftKey ? .15 : .035;
    x = Math.max(0, Math.min(1, x + (e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0)));
    y = Math.max(0, Math.min(1, y + (e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0)));
    position();
  });
  const observer = new ResizeObserver(() => { if (!lens.hidden) position(); });
  observer.observe(surface);
  $('#viewer').addEventListener('close', () => observer.disconnect(), {once:true});
}
