// Everything that turns files into pixels and pixels into files.
export const phone = matchMedia('(pointer: coarse)').matches;
export const RATIO = { post: 4 / 5, tall: 9 / 16 };
const SIZE = { post: [1080, 1350], tall: [1080, 1920] };

/* ---- background workers ---- */
const count = phone ? 1 : Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1));
export const lanes = count;
let workers = [], queue = [], local = null, nextId = 0;

function retire(w) {
  workers = workers.filter(x => x !== w);
  if (w.job) w.job.bad(new Error('worker stopped'));
  w.job = null;
  w.terminate();
  pump();
}
try {
  for (let i = 0; i < count; i++) {
    const w = new Worker('js/engine.js');
    w.onmessage = ({ data }) => {
      const job = w.job;
      w.job = null;
      if (data.err) job.bad(new Error(data.err));
      else job.ok({ ...data, out: new Uint8ClampedArray(data.buf) });
      pump();
    };
    w.onerror = e => { e.preventDefault(); retire(w); };
    workers.push(w);
  }
} catch { workers = []; }

function pump() {
  while (queue.length) {
    if (!workers.length) {
      local ||= window.createEngine();
      const j = queue.shift();
      setTimeout(() => {
        try { j.ok(local(new Uint8ClampedArray(j.buf), j.W, j.H, j.o)); } catch (e) { j.bad(e); }
        pump();
      }, 20);
      return;
    }
    const w = workers.find(x => !x.job);
    if (!w) return;
    const j = w.job = queue.shift();
    w.postMessage({ id: j.id, buf: j.buf, W: j.W, H: j.H, o: j.o }, [j.buf]);
  }
}
export const run = (image, o, first) => new Promise((ok, bad) => {
  const job = { id: ++nextId, buf: image.data.buffer, W: image.width, H: image.height, o, ok, bad };
  first ? queue.unshift(job) : queue.push(job);
  pump();
});

/* ---- canvas helpers ---- */
export const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

function resize(src, sx, sy, sw, sh, w, h) {
  let c = src;
  const step = (tw, th) => {
    const t = canvas(tw, th), g = t.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(c, sx, sy, sw, sh, 0, 0, tw, th);
    if (c !== src) c.width = 0;
    c = t; sx = sy = 0; sw = tw; sh = th;
  };
  while (sw > w * 2) step(Math.ceil(sw / 2), Math.ceil(sh / 2));
  step(w, h);
  return c;
}

async function decode(file) {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch {
    const url = URL.createObjectURL(file), img = new Image();
    try { img.src = url; await img.decode(); return img; }
    finally { setTimeout(() => URL.revokeObjectURL(url), 4000); }
  }
}

/** Reads a file at a longest side of `max`. */
export async function pixels(file, max) {
  const b = await decode(file), w = b.naturalWidth || b.width, h = b.naturalHeight || b.height;
  const k = Math.min(1, max / Math.max(w, h));
  const c = resize(b, 0, 0, w, h, Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
  b.close?.();
  const data = c.getContext('2d').getImageData(0, 0, c.width, c.height);
  c.width = 0;
  return { data, w, h };
}
export const paint = (out, W, H) => {
  const c = canvas(W, H);
  c.getContext('2d').putImageData(new ImageData(out, W, H), 0, 0);
  return c;
};
export const jpeg = (c, q) => new Promise((ok, bad) =>
  c.toBlob(b => b ? ok(b) : bad(new Error('too large')), 'image/jpeg', q));

/** Crop box for a shape, at position p (0..1) along whichever side has spare room. */
export const cropBox = (w, h, ratio, p) => w / h > ratio
  ? [(w - h * ratio) * p, 0, h * ratio, h]
  : [0, (h - w / ratio) * p, w, w / ratio];

// Light output sharpening, so posts stay crisp after resizing.
function crisp(c) {
  const g = c.getContext('2d', { willReadFrequently: true }), W = c.width, H = c.height;
  const a = g.getImageData(0, 0, W, H).data, o = new Uint8ClampedArray(a), r = W * 4;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = (y * W + x) * 4;
    for (let k = i; k < i + 3; k++) {
      const m = (a[k - 4] + a[k + 4] + a[k - r] + a[k + r]) * .125
        + (a[k - r - 4] + a[k - r + 4] + a[k + r - 4] + a[k + r + 4]) * .0451 + a[k] * .3196;
      o[k] = a[k] + (a[k] - m) * .3 + .5;
    }
  }
  g.putImageData(new ImageData(o, W, H), 0, 0);
  return c;
}

/** Finished JPEG for one photo in one shape: post, tall or full. */
export async function finish(photo, shape, options) {
  const { data } = await pixels(photo.file, phone ? 2400 : 3600), W = data.width, H = data.height;
  const { out } = await run(data, options), whole = paint(out, W, H);
  if (shape === 'full') return jpeg(whole, .95);
  const [x, y, w, h] = cropBox(W, H, RATIO[shape], photo.crop[shape]), [tw, th] = SIZE[shape];
  const k = Math.min(1, w / tw), c = resize(whole, x, y, w, h, Math.round(tw * k), Math.round(th * k));
  whole.width = 0;
  const blob = await jpeg(crisp(c), .95);
  c.width = 0;
  return blob;
}
