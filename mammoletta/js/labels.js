// Labels drawn around the design: text on an arc, a round badge, a ribbon, or straight lines.
// They are painted onto the picture before it is traced, so they become part of the design:
// cut on the Cricut and stitched on the Skitch like everything else.

const ALPHA = 40;   // a pixel counts as part of the design above this opacity

function contentBox(data, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (data[(y * w + x) * 4 + 3] <= ALPHA) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1 };
}

// how far the design reaches from (cx, cy), so a round label clears it without a big empty ring
function reach(data, w, h, cx, cy) {
  let r2 = 0;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    if (data[(y * w + x) * 4 + 3] <= ALPHA) continue;
    const d = (x - cx) ** 2 + (y - cy) ** 2;
    if (d > r2) r2 = d;
  }
  return Math.sqrt(r2) + 2;
}

const fontSpec = (font, px) => `700 ${px}px "${font}", system-ui, sans-serif`;
const SPACING = 0.06;   // extra room between letters on a curve, as a share of the font size

// Text along a circle. top: reads along the top, letters standing outward.
// Otherwise along the bottom, letters standing toward the centre, still read left to right.
function arcText(ctx, text, cx, cy, r, px, font, top) {
  const maxAngle = Math.PI * 0.92;
  ctx.font = fontSpec(font, px);
  const chars = [...text];
  let widths = chars.map((ch) => ctx.measureText(ch).width + px * SPACING);
  let total = widths.reduce((a, b) => a + b, 0) / r;
  if (total > maxAngle) {
    // too long for the curve: shrink the letters until it fits
    px *= maxAngle / total;
    ctx.font = fontSpec(font, px);
    widths = chars.map((ch) => ctx.measureText(ch).width + px * SPACING);
    total = widths.reduce((a, b) => a + b, 0) / r;
  }
  const rr = top ? r : r + px * 0.72;   // bottom letters hang inward, so their baseline sits further out
  let a = top ? -Math.PI / 2 - total / 2 : Math.PI / 2 + total / 2;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  chars.forEach((ch, i) => {
    const half = widths[i] / 2 / r;
    a += top ? half : -half;
    ctx.save();
    ctx.translate(cx + rr * Math.cos(a), cy + rr * Math.sin(a));
    ctx.rotate(top ? a + Math.PI / 2 : a - Math.PI / 2);
    ctx.fillText(ch, 0, 0);
    ctx.restore();
    a += top ? half : -half;
  });
}

function ribbon(ctx, text, cx, y, px, font, minW) {
  ctx.font = fontSpec(font, px);
  const tw = ctx.measureText(text).width;
  const bandW = Math.max(tw + px * 1.6, minW), bandH = px * 1.5;
  const x0 = cx - bandW / 2, tailW = px * 1.1, drop = px * 0.38, notch = px * 0.45;
  // the two tails, folded behind the band
  for (const side of [-1, 1]) {
    const inner = side < 0 ? x0 + px * 0.6 : x0 + bandW - px * 0.6;
    const outer = side < 0 ? x0 - tailW : x0 + bandW + tailW;
    ctx.beginPath();
    ctx.moveTo(inner, y + drop);
    ctx.lineTo(outer, y + drop);
    ctx.lineTo(outer + side * -notch, y + drop + bandH / 2);
    ctx.lineTo(outer, y + drop + bandH);
    ctx.lineTo(inner, y + drop + bandH);
    ctx.closePath();
    ctx.fill();
  }
  // a thin gap keeps the band and the tails as separate shapes
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.lineWidth = Math.max(2, px * 0.12);
  ctx.strokeRect(x0, y, bandW, bandH);
  ctx.restore();
  ctx.fillRect(x0, y, bandW, bandH);
  // the words are cut out of the band
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, y + bandH / 2 + px * 0.05);
  ctx.restore();
  return y + drop + bandH;
}

const SIZES = [0, 0.09, 0.12, 0.15, 0.19, 0.24];

function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// A small picture is enlarged first, so the letters are big enough to trace cleanly.
const TARGET = 1000;   // about how big, in pixels, the finished design with its label should be

function enlarge(data, w, h, s) {
  const src = document.createElement('canvas');
  src.width = w; src.height = h;
  src.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0);
  const c = document.createElement('canvas');
  c.width = Math.round(w * s); c.height = Math.round(h * s);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return ctx.getImageData(0, 0, c.width, c.height);
}

// img: { data, w, h } with the background already removed.
// o: { style: 'none'|'arc'|'seal'|'ribbon'|'straight'|'patch'|'patch-round', top, bottom, font, color, size: 1..5,
//      fill: whether a patch is filled, fillColor }
// Returns the picture with its label, and where the original now sits inside it:
// a point (x, y) of the original lands at (ox + x * s, oy + y * s).
export function addLabels(img, o) {
  let { data, w, h } = img;
  const same = { data, w, h, ox: 0, oy: 0, s: 1 };
  const top = (o.top || '').trim(), bottom = (o.bottom || '').trim();
  const patch = o.style === 'patch' || o.style === 'patch-round';
  // a patch makes sense even with no words: it is just the frame
  if (!o.style || o.style === 'none' || (!patch && !top && !bottom)) return same;
  let box = contentBox(data, w, h);
  if (!box) return same;
  const round0 = o.style === 'arc' || o.style === 'seal';
  const long0 = Math.max(box.x1 - box.x0, box.y1 - box.y0);
  const extent = long0 * (round0 ? 2.2 : 1.6);   // rough size of the design once the label is round it
  const s = Math.min(4, TARGET / extent);
  if (s > 1.1) {
    ({ data, width: w, height: h } = enlarge(data, w, h, s));
    box = contentBox(data, w, h);
  }
  const scale = s > 1.1 ? s : 1;
  const bw = box.x1 - box.x0, bh = box.y1 - box.y0;
  const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2;
  const px = Math.max(16, Math.round(Math.max(bw, bh) * (SIZES[o.size] || SIZES[3])));
  const round = o.style === 'arc' || o.style === 'seal';
  const R = round ? reach(data, w, h, cx, cy) + px * 0.45 : 0;

  // a generous canvas first, trimmed to what was drawn at the end
  const m = document.createElement('canvas').getContext('2d');
  m.font = fontSpec(o.font, px);
  const longest = Math.max(m.measureText(top).width, m.measureText(bottom).width);
  const P = Math.ceil(Math.max(round ? R + px * 1.8 : px * 4, longest / 2 + px * 3));
  const c = document.createElement('canvas');
  c.width = w + 2 * P; c.height = h + 2 * P;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const X = cx + P, Y = cy + P;

  // a patch: a rectangle round the design and its words, with straight or rounded corners
  let frame = null;
  if (patch) {
    const pad = px * 0.45, line = px * 1.25;
    const iw = Math.max(bw, longest) + 2 * pad;
    const x0 = X - iw / 2, y0 = box.y0 + P - pad - (top ? line : 0);
    const ih = box.y1 + P + pad + (bottom ? line : 0) - y0;
    const lw = Math.max(6, px * 0.22);
    const r = o.style === 'patch-round' ? Math.min(iw, ih) * 0.16 + lw : lw * 0.15;
    frame = { x0, y0, iw, ih, lw, r };
    if (o.fill) { ctx.fillStyle = o.fillColor; roundRect(ctx, x0, y0, iw, ih, Math.max(0, r - lw / 2)); ctx.fill(); }
  }
  const pic = document.createElement('canvas');
  pic.width = w; pic.height = h;
  pic.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0);
  ctx.drawImage(pic, P, P);
  ctx.fillStyle = ctx.strokeStyle = o.color;
  if (frame) {
    const { x0, y0, iw, ih, lw, r } = frame;
    ctx.lineWidth = lw;
    roundRect(ctx, x0 - lw / 2, y0 - lw / 2, iw + lw, ih + lw, r);
    ctx.stroke();
  }

  if (round) {
    if (top) arcText(ctx, top, X, Y, R, px, o.font, true);
    if (bottom) arcText(ctx, bottom, X, Y, R, px, o.font, false);
    if (o.style === 'seal') {
      ctx.lineWidth = Math.max(5, px * 0.14);   // thinner rings would be dropped as specks
      for (const r of [R - px * 0.35, R + px * 1.1]) { ctx.beginPath(); ctx.arc(X, Y, r, 0, Math.PI * 2); ctx.stroke(); }
      // a dot each side, between the top and bottom words
      for (const a of [0, Math.PI]) {
        ctx.beginPath();
        ctx.arc(X + (R + px * 0.37) * Math.cos(a), Y + (R + px * 0.37) * Math.sin(a), px * 0.16, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else {
    ctx.font = fontSpec(o.font, px);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const gap = px * 0.35, cap = px * 0.75;
    if (top) ctx.fillText(top, X, box.y0 + P - gap);
    if (bottom) {
      if (o.style === 'ribbon') ribbon(ctx, bottom, X, box.y1 + P + gap, px, o.font, bw * 0.7);
      else ctx.fillText(bottom, X, box.y1 + P + gap + cap);
    }
  }

  // trim to what was drawn
  const full = ctx.getImageData(0, 0, c.width, c.height);
  const b = contentBox(full.data, c.width, c.height);
  const x0 = Math.max(0, b.x0 - 4), y0 = Math.max(0, b.y0 - 4);
  const x1 = Math.min(c.width, b.x1 + 4), y1 = Math.min(c.height, b.y1 + 4);
  const out = ctx.getImageData(x0, y0, x1 - x0, y1 - y0);
  return { data: out.data, w: out.width, h: out.height, ox: P - x0, oy: P - y0, s: scale };
}

export const fontReady = (font, text) =>
  document.fonts.load(fontSpec(font, 40), text || 'Aa').catch(() => {});
