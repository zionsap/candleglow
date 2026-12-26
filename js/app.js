import { zip } from './zip.js';
import { phone, lanes, RATIO, run, canvas, pixels, paint, jpeg, cropBox, finish } from './photos.js';

const $ = id => document.getElementById(id);
const plural = (n, word = 'photo') => `${n} ${word}${n === 1 ? '' : 's'}`;
const PREVIEW = 1100;

const BASE = { warm: 1, glow: 1, light: 1, sharp: 1, tint: 0 };
const LOOKS = [
  ['Candleglow', BASE],
  ['Softer', { warm: .5, glow: .4, light: 1, sharp: .8, tint: 0 }],
  ['Golden', { warm: 1.3, glow: 1.6, light: 1.1, sharp: 1, tint: -.7 }],
  ['Pinker', { warm: 1.2, glow: 1, light: 1.1, sharp: 1, tint: .8 }],
  ['Brighter', { warm: 1, glow: 1.1, light: 2, sharp: 1, tint: 0 }],
];
const SLIDERS = [
  ['light', 'Brightness', 0, 2.2], ['warm', 'Warmth', 0, 2], ['glow', 'Candle glow', 0, 2],
  ['tint', 'Orange or pink', -1, 1], ['sharp', 'Sharpness', 0, 1.8],
];

let photos = [], current = null, tab = 'look', shape = 'post', saved = true, busy = false;
let look = { ...BASE };
try {
  const s = JSON.parse(localStorage.getItem('candleglow'));
  for (const k in BASE) if (Number.isFinite(s?.[k])) look[k] = s[k];
} catch { /* first visit, or storage is off */ }

const options = (p, crop) => ({ p: p.look, flames: p.flames, above: p.above, crop });

/* ---------- adding photos and making previews ---------- */
let waiting = [], going = 0;
const feed = () => {
  while (going < lanes && waiting.length) {
    going++;
    preview(waiting.shift()).finally(() => { going--; feed(); });
  }
};

function thumb(c) {
  const k = 640 / Math.max(c.width, c.height), t = canvas(Math.round(c.width * k), Math.round(c.height * k)), g = t.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(c, 0, 0, t.width, t.height);
  return t;
}
async function preview(p, first) {
  const turn = p.turn = (p.turn || 0) + 1, stale = () => turn !== p.turn || !photos.includes(p);
  try {
    const { data, w, h } = await pixels(p.file, PREVIEW);
    if (stale()) return;
    const W = data.width, H = data.height, r = await run(data, options(p, true), first);
    if (stale()) return;
    Object.assign(p, { w, h, W, H });
    p.flames ??= r.flames.map(f => [f[0], f[1]]);
    p.crop ??= {
      post: w / h > RATIO.post ? r.crop45 : .5,
      tall: w / h > RATIO.tall ? r.crop916 : .5,
    };
    const c = paint(r.out, W, H), blob = await jpeg(c, .9), small = await jpeg(thumb(c), .85);
    if (stale()) { c.width = 0; return; }
    if (p.url) URL.revokeObjectURL(p.url);
    if (p.small) URL.revokeObjectURL(p.small);
    p.url = URL.createObjectURL(blob);
    p.small = URL.createObjectURL(small);
    p.ready = true;
    if (current === p) { showAfter(c); drawTool(); }
    c.width = 0;
  } catch { if (!stale()) p.failed = true; }
  tile(p);
  status();
}

function add(files) {
  const good = files.filter(f => f.type.startsWith('image/') || /\.(jpe?g|png|webp|hei[cf]|avif)$/i.test(f.name));
  for (const file of good) {
    const p = { file, look: { ...look }, flames: null, above: true, crop: null, el: document.createElement('li') };
    photos.push(p);
    waiting.push(p);
    $('grid').append(p.el);
    tile(p);
  }
  if (good.length) { saved = false; screen(); feed(); }
  if (good.length < files.length) toast(`${plural(files.length - good.length, 'file')} skipped. Only photos can be added.`);
  status();
}

function tile(p) {
  const b = document.createElement('button');
  if (p.ready) {
    const img = new Image();
    img.src = p.small;
    img.alt = `Photo ${photos.indexOf(p) + 1}`;
    const at = p.crop.post * 100;
    img.style.objectPosition = p.w / p.h > RATIO.post ? `${at}% 50%` : `50% ${at}%`;
    b.append(img);
    b.onclick = () => edit(p);
    if (Math.min(p.w, p.h) < 900) b.append(label('Small photo, may look blurry'));
  } else if (p.failed) {
    b.append(label('This photo won’t open. Tap to remove it, then try a JPEG copy.'));
    b.onclick = () => remove(p);
  } else {
    const s = label('');
    s.className = 'wait';
    b.append(s);
    b.setAttribute('aria-label', 'Adding the glow');
  }
  p.el.replaceChildren(b);
}
const label = text => Object.assign(document.createElement('span'), { textContent: text });

function status() {
  const ok = photos.filter(p => p.ready).length, left = photos.filter(p => !p.ready && !p.failed).length;
  $('count').textContent = left ? `Lighting ${photos.length - left + 1} of ${photos.length}` : plural(ok);
  $('hint').textContent = left ? 'You can open the finished ones while you wait.' : 'Tap a photo to change it.';
  $('save-open').disabled = left > 0 || !ok;
  $('save-open').textContent = left ? 'Getting them ready' : ok > 1 ? `Save all ${ok} photos` : 'Save photo';
}
function screen() {
  $('home').hidden = photos.length > 0;
  $('photos').hidden = !photos.length;
}

function remove(p) {
  const at = photos.indexOf(p), after = p.el.nextSibling;
  photos.splice(at, 1);
  waiting = waiting.filter(x => x !== p);
  p.el.remove();
  screen(); status();
  toast('Photo removed', () => {
    photos.splice(at, 0, p);
    $('grid').insertBefore(p.el, after?.isConnected ? after : null);
    if (!p.ready && !p.failed) { waiting.push(p); feed(); }
    screen(); status();
  });
}

let toastTimer;
function toast(text, undo) {
  const [span, btn] = $('toast').children;
  // an open dialog covers the page, so the message goes inside it
  (document.querySelector('dialog[open]') || document.body).append($('toast'));
  span.textContent = text;
  btn.hidden = !undo;
  btn.onclick = () => { $('toast').hidden = true; undo(); };
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, undo ? 6000 : 3500);
}

/* ---------- dialogs work with the phone's Back button ---------- */
function openDialog(d) {
  if (d.open) return;
  d.showModal();
  history.pushState({ dialog: d.id }, '');
}
const closeDialog = d => { if (d.open) history.back(); };
addEventListener('popstate', () => {
  const d = [...document.querySelectorAll('dialog[open]')].pop();
  if (!d) return;
  if (d.id === 'save' && busy) { history.pushState({ dialog: 'save' }, ''); return; }
  d.close();
});
for (const d of document.querySelectorAll('dialog')) {
  d.addEventListener('cancel', e => { e.preventDefault(); closeDialog(d); });
  if (d.id !== 'editor') d.addEventListener('click', e => { if (e.target === d) closeDialog(d); });
}

/* ---------- editor ---------- */
const slide = (box, input, v) => { input.value = v; box.style.setProperty('--x', v + '%'); };
$('demo-x').oninput = e => { slide($('demo'), e.target, e.target.value); $('tip').classList.add('seen'); };
$('view-x').oninput = e => slide($('view'), e.target, e.target.value);

$('looks').innerHTML = LOOKS.map(([name], i) =>
  `<button data-look="${i}" aria-pressed="false"><canvas width="164" height="184"></canvas>${name}</button>`).join('');
$('sliders').innerHTML = SLIDERS.map(([k, name, lo, hi]) =>
  `<label>${name}<output id="o-${k}"></output><input type="range" id="s-${k}" min="${lo}" max="${hi}" step="0.05"></label>`).join('');

async function edit(p) {
  current = p;
  openDialog($('editor'));
  const list = photos.filter(x => x.ready);
  $('where').textContent = `${list.indexOf(p) + 1} of ${list.length}`;
  $('prev').disabled = $('next').disabled = list.length < 2;
  $('view').style.setProperty('--r', p.W / p.H);
  slide($('view'), $('view-x'), 100);
  drawTool();
  const img = new Image();
  img.src = p.url;
  await img.decode().catch(() => {});
  if (current !== p) return;
  showAfter(img, p.W, p.H);
  const { data } = await pixels(p.file, PREVIEW);
  if (current !== p) return;
  const c = $('c-before');
  c.width = data.width; c.height = data.height;
  c.getContext('2d').putImageData(data, 0, 0);
  drawLooks(p, c);
}
function showAfter(src, w = src.width, h = src.height) {
  const c = $('c-after');
  c.width = w; c.height = h;
  c.getContext('2d').drawImage(src, 0, 0, w, h);
}

// Small versions of this photo in each look.
async function drawLooks(p, source) {
  const k = 260 / Math.max(source.width, source.height), W = Math.round(source.width * k), H = Math.round(source.height * k);
  const small = canvas(W, H), g = small.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(source, 0, 0, W, H);
  for (const [i, [, values]] of LOOKS.entries()) {
    const r = await run(g.getImageData(0, 0, W, H), { ...options(p), p: values }, true).catch(() => null);
    if (current !== p || !r) return;
    const c = $('looks').children[i].firstChild, [x, y, w, h] = cropBox(W, H, 164 / 184, p.crop.post);
    c.getContext('2d').drawImage(paint(r.out, W, H), x, y, w, h, 0, 0, 164, 184);
  }
}

let timer;
const redo = () => {
  const p = current;
  saved = false;
  clearTimeout(timer);
  timer = setTimeout(() => preview(p, true), 140);
};

function drawTool() {
  const p = current;
  if (!p) return;
  for (const b of $('panel').querySelectorAll('[role=tab]')) b.setAttribute('aria-selected', b.dataset.tab === tab);
  for (const page of $('panel').querySelectorAll('.page')) page.hidden = page.id !== 'p-' + tab;
  $('view').classList.toggle('plain', tab === 'candle' || tab === 'crop');
  if (tab === 'candle' || tab === 'crop') slide($('view'), $('view-x'), 100);

  for (const b of $('looks').children)
    b.setAttribute('aria-pressed', Object.entries(LOOKS[b.dataset.look][1]).every(([k, v]) => Math.abs(p.look[k] - v) < .03));
  for (const [k] of SLIDERS) {
    const v = p.look[k];
    $('s-' + k).value = v;
    $('o-' + k).textContent = k !== 'tint' ? Math.round(v * 100) + '%' : Math.abs(v) < .03 ? 'Even' : v < 0 ? 'More orange' : 'More pink';
  }

  $('touch').hidden = tab !== 'candle' && tab !== 'crop';
  $('touch').classList.toggle('slide', tab === 'crop');
  $('view').querySelectorAll('.flame').forEach(e => e.remove());
  if (tab === 'candle') {
    const n = p.flames?.length || 0;
    $('candle-text').textContent = n
      ? `The glow spreads from ${plural(n, 'candle')}. Tap a flame we missed to add it, or tap a circle to remove it.`
      : p.above ? 'No flames in this photo, so the glow comes from just above it. Tap a flame if we missed one.'
        : 'No candle glow on this photo. Tap a flame to add one.';
    p.flames?.forEach(([x, y], i) => {
      const b = Object.assign(document.createElement('button'), { className: 'flame', onclick: () => setFlames(p.flames.filter((_, j) => j !== i)) });
      b.style.cssText = `left:${x * 100}%;top:${y * 100}%`;
      b.setAttribute('aria-label', `Remove candle ${i + 1}`);
      $('view').append(b);
    });
  }
  $('crop-frame').hidden = tab !== 'crop';
  if (tab === 'crop') {
    const [x, y, w, h] = cropBox(p.w, p.h, RATIO[shape], p.crop[shape]), pc = (a, b) => a / b * 100 + '%';
    Object.assign($('crop-frame').style, { left: pc(x, p.w), top: pc(y, p.h), width: pc(w, p.w), height: pc(h, p.h) });
    $('crop-x').value = p.crop[shape] * 100;
    for (const b of document.querySelectorAll('[data-shape]')) b.setAttribute('aria-pressed', b.dataset.shape === shape);
  }
}

function setFlames(list, above = true) {
  current.flames = list;
  current.above = above;
  drawTool(); redo();
}
function setCrop(v) {
  current.crop[shape] = Math.min(1, Math.max(0, v));
  saved = false;
  drawTool();
}

for (const [k] of SLIDERS) $('s-' + k).oninput = e => { current.look[k] = +e.target.value; drawTool(); redo(); };
$('looks').onclick = e => {
  const b = e.target.closest('[data-look]');
  if (!b) return;
  current.look = { ...LOOKS[b.dataset.look][1] };
  drawTool(); redo();
};
$('panel').querySelector('nav').onclick = e => {
  const b = e.target.closest('[data-tab]');
  if (b) { tab = b.dataset.tab; drawTool(); }
};
$('no-candles').onclick = () => setFlames([], false);
$('find-candles').onclick = () => setFlames(null);
$('crop-x').oninput = e => setCrop(e.target.value / 100);
for (const b of document.querySelectorAll('[data-shape]')) b.onclick = () => { shape = b.dataset.shape; drawTool(); };

// On the photo itself: tap to mark a flame, or slide to move the crop.
let grab = null;
$('touch').onpointerdown = e => {
  if (tab !== 'crop') return;
  $('touch').setPointerCapture(e.pointerId);
  grab = { x: e.clientX, y: e.clientY, at: current.crop[shape] };
};
$('touch').onpointermove = e => {
  if (!grab) return;
  const box = $('view').getBoundingClientRect(), p = current, wide = p.w / p.h > RATIO[shape];
  const spare = wide ? box.width - box.height * RATIO[shape] : box.height - box.width / RATIO[shape];
  if (spare > 1) setCrop(grab.at + (wide ? e.clientX - grab.x : e.clientY - grab.y) / spare);
};
$('touch').onpointerup = $('touch').onpointercancel = () => { grab = null; };
$('touch').onclick = e => {
  if (tab !== 'candle') return;
  const box = $('view').getBoundingClientRect();
  setFlames([...(current.flames || []), [(e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height]].slice(-12));
};

$('reset').onclick = () => { current.look = { ...BASE }; drawTool(); redo(); };
for (const b of document.querySelectorAll('[data-all]')) b.onclick = () => {
  const before = photos.map(p => [p, p.look]), old = look;
  const apply = () => {
    saved = false;
    for (const p of photos) if (p !== current && !p.failed) {
      p.ready = false; tile(p);
      if (!waiting.includes(p)) waiting.push(p);
    }
    status(); feed();
    try { localStorage.setItem('candleglow', JSON.stringify(look)); } catch { /* storage is off */ }
  };
  look = { ...current.look };
  for (const p of photos) p.look = { ...look };
  apply();
  toast('This look is now on every photo', () => {
    look = old;
    for (const [p, l] of before) p.look = l;
    apply(); drawTool();
    if (current) redo();
  });
};
document.querySelector('[data-remove]').onclick = () => { const p = current; $('editor').addEventListener('close', () => remove(p), { once: true }); closeDialog($('editor')); };
const step = d => {
  const list = photos.filter(p => p.ready);
  edit(list[(list.indexOf(current) + d + list.length) % list.length]);
};
$('prev').onclick = () => step(-1);
$('next').onclick = () => step(1);
$('editor-done').onclick = () => closeDialog($('editor'));
$('editor').addEventListener('close', () => { if (current) tile(current); current = null; tab = 'look'; });

/* ---------- saving ---------- */
const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const inApp = /Instagram|FBAN|FBAV|musical_ly|BytedanceWebview|TikTok/i.test(navigator.userAgent);
const SHAPES = [['post', 'w-post'], ['tall', 'w-tall'], ['full', 'w-full']];
const stage = name => { for (const s of ['choose', 'work', 'ready']) $('s-' + s).hidden = s !== name; };

function chooseLabel() {
  const n = photos.filter(p => p.ready).length * SHAPES.filter(([, id]) => $(id).checked).length;
  $('save-go').disabled = !n;
  $('save-go').textContent = n ? `Make ${plural(n)}` : 'Choose at least one';
}
$('save-open').onclick = () => { stage('choose'); chooseLabel(); openDialog($('save')); };
for (const [, id] of SHAPES) $(id).onchange = chooseLabel;
$('save-close').onclick = () => { if (busy) busy = 'stop'; else closeDialog($('save')); };

$('save-go').onclick = async () => {
  const shapes = SHAPES.filter(([, id]) => $(id).checked).map(([s]) => s);
  const jobs = photos.filter(p => p.ready).flatMap((p, i) => shapes.map(s => [p, s, `candleglow-${String(i + 1).padStart(2, '0')}-${s}.jpg`]));
  const files = [];
  let next = 0, done = 0, failed = 0, lock = null;
  busy = true;
  stage('work');
  const tell = () => {
    $('work-title').textContent = `Making ${Math.min(done + 1, jobs.length)} of ${jobs.length}`;
    $('taper').style.width = done / jobs.length * 100 + '%';
  };
  tell();
  try { lock = await navigator.wakeLock?.request('screen'); } catch { /* battery saver */ }
  await Promise.all(Array.from({ length: lanes }, async () => {
    while (next < jobs.length && busy !== 'stop') {
      const i = next++, [p, s, name] = jobs[i];
      try { files[i] = new File([await finish(p, s, options(p))], name, { type: 'image/jpeg' }); }
      catch { failed++; }
      done++; tell();
    }
  }));
  lock?.release();
  const stopped = busy === 'stop';
  busy = false;
  if (stopped) { closeDialog($('save')); return; }
  ready(files.filter(Boolean), failed);
};

const wait = ms => new Promise(r => setTimeout(r, ms));
function download(blob, name) {
  const url = URL.createObjectURL(blob), a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
const note = text => { $('ready-note').textContent = text; $('ready-note').hidden = !text; };

function ready(files, failed) {
  stage('ready');
  note('');
  $('ready-title').textContent = files.length ? `${plural(files.length)} ready` : 'Nothing could be made';
  $('ready-more').replaceChildren();
  $('ready-save').hidden = !files.length;
  $('ready-text').textContent = '';
  if (failed) note(`${plural(failed)} couldn’t be made. Try saving fewer at a time.`);
  if (inApp) note('Open this page in Chrome or Safari to save. This app’s built-in browser can’t.');
  if (!files.length) return;

  let canShare = false;
  try { canShare = phone && navigator.canShare?.({ files: files.slice(0, 1) }); } catch { /* not supported */ }
  const more = (text, run) => $('ready-more').append(Object.assign(document.createElement('button'), { className: 'quiet', textContent: text, onclick: run }));
  const asZip = async () => {
    const b = await zip(files.map(f => ({ path: f.name, blob: f })));
    download(b, 'candleglow-photos.zip');
    saved = true;
    note('Saved one ZIP with all your photos to Downloads.');
  };
  // Shares ten at a time, because phones refuse big groups.
  const share = after => {
    let at = 0;
    return async () => {
      const part = files.slice(at, at + 10);
      try {
        await navigator.share({ files: part });
        at += part.length; saved = true;
        if (at >= files.length) at = 0;
        after(at);
      } catch (e) { if (e.name !== 'AbortError') note('Your phone wouldn’t open sharing. Use the ZIP instead.'); }
    };
  };

  if (ios && canShare) {
    const name = at => files.length > 10 ? `Save photos ${at + 1} to ${Math.min(at + 10, files.length)}` : 'Save to my phone';
    $('ready-text').textContent = 'Tap the button, then choose “Save Images”.';
    $('ready-save').textContent = name(0);
    $('ready-save').onclick = share(at => { $('ready-save').textContent = at ? name(at) : 'Save again'; if (!at) note('All done. Your photos are in the Photos app.'); });
    more('Save as one ZIP', asZip);
  } else if (!phone && files.length > 3) {
    $('ready-text').textContent = 'They’re packed into one ZIP file. Open it to get your photos.';
    $('ready-save').textContent = 'Download ZIP';
    $('ready-save').onclick = asZip;
  } else {
    $('ready-text').textContent = files.length > 1 ? 'If your browser asks to download multiple files, choose Allow.' : 'It will be saved to your Downloads.';
    $('ready-save').textContent = phone ? 'Save to my phone' : 'Download';
    $('ready-save').onclick = async () => {
      $('ready-save').disabled = true;
      for (const [i, f] of files.entries()) {
        $('ready-save').textContent = `Saving ${i + 1} of ${files.length}`;
        download(f, f.name);
        await wait(450);
      }
      $('ready-save').disabled = false;
      $('ready-save').textContent = 'Save again';
      saved = true;
      note(phone ? 'Done. Look for them in your gallery, in the Download album.' : 'Done. They’re in your Downloads folder.');
    };
    if (canShare) more('Send to an app', share(at => { if (at) note(`Sent the first ${at}. Tap again for the next ones.`); }));
    if (files.length > 1) more('Save as one ZIP', asZip);
  }
}

/* ---------- page ---------- */
// iPhones convert photos (and fetch them from iCloud) after "Add" is tapped, and tell the page nothing
// until that's done. So: say what's happening, and also check the input in case its event never comes.
const inputs = [...document.querySelectorAll('.pick input')];
let polling;
function stopWaiting() { clearInterval(polling); $('waiting').hidden = true; }
function take(input) {
  const files = [...input.files];
  if (!files.length || input.taken) return;
  input.taken = true;
  stopWaiting();
  add(files);
}
for (const input of inputs) {
  input.addEventListener('click', () => {
    input.value = '';
    input.taken = false;
    clearInterval(polling);
    polling = setInterval(() => take(input), 700);
    setTimeout(() => { if (!input.taken && polling) $('waiting').hidden = false; }, 600);
  });
  for (const type of ['input', 'change']) input.addEventListener(type, () => take(input));
  input.addEventListener('cancel', stopWaiting);
}
$('waiting').querySelector('button').onclick = () => { $('waiting').hidden = true; };
addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('drop'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drop'); });
addEventListener('drop', e => {
  e.preventDefault();
  document.body.classList.remove('drop');
  if (!document.querySelector('dialog[open]')) add([...e.dataTransfer.files]);
});
addEventListener('beforeunload', e => { if (photos.length && !saved) e.preventDefault(); });

let prompt = null;
const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt = e; $('install').hidden = false; });
addEventListener('appinstalled', () => { $('install').hidden = true; });
if (ios && !installed) $('install').hidden = false;
$('install').onclick = () => { if (prompt) prompt.prompt(); else openDialog($('how')); };
$('how-close').onclick = () => closeDialog($('how'));

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
window.started = true;
