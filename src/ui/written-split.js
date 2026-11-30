const modes = ['body', 'split', 'questions'];
const wideScreen = '(min-width: 650px)';
const paneKeys = ['bodyScroll', 'questionScroll'];

export function writtenSplitControls(mode) {
 return `<div class="written-mobile-tabs written-split-modes" role="group" aria-label="問題の表示">
  ${modes.map((value, index) => `<button class="button secondary" data-action="written-pane" data-pane="${value}" aria-pressed="${value === mode}">${['本文のみ', '分割', '解答のみ'][index]}</button>`).join('')}
 </div>`;
}

export function writtenSplitPosition(run, saved) {
 return {
  mode: modes.includes(saved?.mode) ? saved.mode : 'split',
  itemId: run.progress.currentItemId,
  bodyScroll: validOffset(saved?.bodyScroll, run.progress.bodyScroll),
  questionScroll: saved?.itemId === run.progress.currentItemId
   ? validOffset(saved.questionScroll, 0) : saved ? 0 : run.progress.questionScroll
 };
}

function validOffset(value, fallback) {
 return Number.isFinite(value) && value >= 0 ? value : fallback;
}

export function mountWrittenSplit(layout, position, storageKey, onPosition) {
 const [body, divider, answers] = layout.children;
 const panes = [body, answers];
 const workspace = layout.closest('.workspace');
 const main = layout.parentElement;
 const viewport = window.visualViewport;
 const wide = matchMedia(wideScreen);
 const events = new AbortController();
 const {signal} = events;
 const ratios = {};
 try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  for (const key of ['horizontal', 'vertical']) {
   if (Number.isFinite(saved?.[key]) && saved[key] >= 0 && saved[key] <= 1) ratios[key] = saved[key];
  }
 } catch {}
 let drag = null, frame = 0, saveTimer = 0, lastWidth = 0, lastEditor = null;
 let bounds = {size: 0, min: 0, max: 0, snap: 0, value: 0};
 const displayedOffsets = new Map(panes.map(pane => [pane, pane.scrollTop]));

 function rememberScroll() {
  let changed = false;
  panes.forEach((pane, index) => {
   if (pane.hidden || pane.scrollTop === displayedOffsets.get(pane)) return;
   displayedOffsets.set(pane, pane.scrollTop);
   position[paneKeys[index]] = pane.scrollTop;
   changed = true;
  });
  if (changed) {
   clearTimeout(saveTimer);
   saveTimer = setTimeout(onPosition, 150);
  }
 }

 function restorePane(pane, key) {
  if (pane.hidden) return;
  pane.scrollTop = position[key];
  displayedOffsets.set(pane, pane.scrollTop);
 }

 function restoreScroll() {
  panes.forEach((pane, index) => restorePane(pane, paneKeys[index]));
 }

 function setRatio(value, persist = false) {
  const {size, min, max, snap} = bounds;
  if (!size) return;
  let pixels = Math.max(min, Math.min(max, value));
  if (min === 0 && pixels < snap) pixels = 0;
  if (max === size && size - pixels < snap) pixels = size;
  bounds.value = pixels;
  body.hidden = pixels === 0;
  answers.hidden = pixels === size;
  layout.style.setProperty(`--written-${layout.dataset.axis}-ratio`, pixels / size);
  divider.setAttribute('aria-valuemin', Math.round(min / size * 100));
  divider.setAttribute('aria-valuemax', Math.round(max / size * 100));
  const percent = Math.round(pixels / size * 100);
  divider.setAttribute('aria-valuenow', percent);
  divider.setAttribute('aria-valuetext', body.hidden ? '解答のみ' : answers.hidden ? '本文のみ' : `本文 ${percent}%`);
  if (persist) {
   ratios[layout.dataset.axis] = pixels / size;
   try {localStorage.setItem(storageKey, JSON.stringify(ratios));} catch {}
  }
 }

 function measureDivider(editor = lastEditor) {
  const horizontal = wide.matches;
  layout.dataset.axis = horizontal ? 'horizontal' : 'vertical';
  divider.setAttribute('aria-orientation', horizontal ? 'vertical' : 'horizontal');
  if (divider.hidden) return;
  const size = Math.max(0, horizontal ? layout.clientWidth - divider.offsetWidth : layout.clientHeight - divider.offsetHeight);
  const preferred = ratios[layout.dataset.axis] ?? 0.6;
  const typingInStack = !horizontal && editor;
  const min = typingInStack && preferred > 0 ? Math.min(40, Math.floor(size * 0.24)) : 0;
  const answerMin = typingInStack ? Math.min(editor.offsetHeight + 20, size - min) : 0;
  // Snap shut before a pane gets narrower than its padding and borders.
  const snap = Math.min(horizontal ? 48 : 32, Math.floor(size / 3));
  bounds = {size, min, max: size - answerMin, snap, value: 0};
  setRatio(preferred * size);
 }

 function focusedEditor() {
  const editor = document.activeElement;
  return answers.contains(editor) && editor.matches('textarea, input[type="text"], select') ? editor : null;
 }

 function keepEditorVisible(editor) {
  const panel = answers.getBoundingClientRect();
  const field = editor.getBoundingClientRect();
  const top = panel.top + 8;
  const bottom = panel.bottom - 12;
  if (field.bottom > bottom) answers.scrollTop += Math.min(field.top - top, field.bottom - bottom);
  else if (field.top < top) answers.scrollTop += field.top - top;
 }

 function resize() {
  frame = 0;
  // Safari can pan the visual viewport while Chrome typically only shrinks it.
  const unzoomed = viewport && viewport.scale <= 1.01;
  const height = unzoomed ? viewport.height : window.innerHeight;
  const top = unzoomed ? Math.max(0, viewport.offsetTop) : 0;
  const compact = height < 500 || height < window.innerHeight - 80 || top > 0;
  const editor = compact ? focusedEditor() : null;
  layout.toggleAttribute('data-compact', compact);
  layout.toggleAttribute('data-typing', Boolean(editor));
  workspace.style.setProperty('--written-top', `${top}px`);
  const available = Math.max(0, Math.floor(top + height - layout.getBoundingClientRect().top - 8));
  const sizeChanged = layout.style.getPropertyValue('--written-height') !== `${available}px`;
  const axisChanged = (layout.dataset.axis === 'horizontal') !== wide.matches;
  const width = layout.clientWidth;
  if (sizeChanged || axisChanged || width !== lastWidth || editor !== lastEditor) {
   layout.style.setProperty('--written-height', `${available}px`);
   lastWidth = width;
   lastEditor = editor;
   measureDivider(editor);
   restoreScroll();
  }
  if (editor) keepEditorVisible(editor);
 }

 function scheduleResize() {
  if (!frame) frame = requestAnimationFrame(resize);
 }

 function show(mode) {
  rememberScroll();
  position.mode = mode;
  layout.dataset.pane = mode;
  body.hidden = mode === 'questions';
  answers.hidden = mode === 'body';
  divider.hidden = mode !== 'split';
  main.querySelectorAll('.written-split-modes button').forEach(button => {
   button.setAttribute('aria-pressed', String(button.dataset.pane === mode));
  });
  resize();
  measureDivider();
  restoreScroll();
  onPosition();
 }

 function reopenSplit() {
  setRatio(bounds.size * 0.6, true);
  restoreScroll();
 }

 function finishDrag(event, persist) {
  if (drag?.id !== event.pointerId) return;
  if (persist) setRatio(bounds.value, true);
  drag = null;
  layout.removeAttribute('data-resizing');
  if (divider.hasPointerCapture(event.pointerId)) divider.releasePointerCapture(event.pointerId);
  if (!persist) measureDivider();
  restoreScroll();
 }

 divider.addEventListener('pointerdown', event => {
  if (drag || event.button !== 0 || !event.isPrimary) return;
  event.preventDefault();
  rememberScroll();
  divider.focus({preventScroll: true});
  divider.setPointerCapture(event.pointerId);
  const horizontal = wide.matches;
  drag = {id: event.pointerId, horizontal, start: horizontal ? event.clientX : event.clientY, value: bounds.value};
  layout.setAttribute('data-resizing', '');
 }, {signal});
 divider.addEventListener('pointermove', event => {
  if (drag?.id !== event.pointerId) return;
  const coord = drag.horizontal ? event.clientX : event.clientY;
  setRatio(drag.value + coord - drag.start);
  restoreScroll();
 }, {signal});
 divider.addEventListener('pointerup', event => finishDrag(event, true), {signal});
 divider.addEventListener('pointercancel', event => finishDrag(event, false), {signal});
 divider.addEventListener('lostpointercapture', event => finishDrag(event, false), {signal});
 divider.addEventListener('keydown', event => {
  const [decrease, increase] = wide.matches ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
  const step = body.hidden || answers.hidden ? Math.max(20, bounds.snap) : 20;
  const values = {Home: bounds.min, End: bounds.max, [decrease]: bounds.value - step, [increase]: bounds.value + step};
  if (!Object.hasOwn(values, event.key)) return;
  event.preventDefault();
  rememberScroll();
  setRatio(values[event.key], true);
  restoreScroll();
 }, {signal});

 for (const pane of panes) pane.addEventListener('scroll', rememberScroll, {signal, passive: true});
 answers.addEventListener('focusin', scheduleResize, {signal});
 answers.addEventListener('focusout', scheduleResize, {signal});
 body.addEventListener('load', () => {
  if (position.bodyScroll > displayedOffsets.get(body)) restorePane(body, 'bodyScroll');
 }, {signal, capture: true});
 window.addEventListener('resize', scheduleResize, {signal});
 viewport?.addEventListener('resize', scheduleResize, {signal});
 viewport?.addEventListener('scroll', scheduleResize, {signal});
 const observer = new ResizeObserver(scheduleResize);
 for (const sibling of [...main.children, ...main.parentElement.children].filter(el => el !== main && el !== layout)) {
  observer.observe(sibling);
 }
 show(position.mode);
 const itemNav = answers.querySelector('.written-item-nav');
 const activeItem = itemNav?.querySelector('[aria-current="step"]');
 if (activeItem) itemNav.scrollLeft = Math.max(0, activeItem.getBoundingClientRect().right - itemNav.getBoundingClientRect().right + 4);
 return {
  show(mode) {
   show(mode);
   if (mode === 'split' && (body.hidden || answers.hidden)) reopenSplit();
  },
  reveal(pane) {
   if (layout.dataset.pane !== 'split') {
    if (layout.dataset.pane !== pane) show(pane);
   } else if ((pane === 'body' ? body : answers).hidden) {
    reopenSplit();
   }
  },
  capture() {
   rememberScroll();
   clearTimeout(saveTimer);
   onPosition();
  },
  destroy() {
   events.abort();
   observer.disconnect();
   cancelAnimationFrame(frame);
   clearTimeout(saveTimer);
   workspace.style.removeProperty('--written-top');
  }
 };
}
