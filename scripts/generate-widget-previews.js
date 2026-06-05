'use strict';
const zlib = require('zlib');
const fs = require('fs');

const W = 1024, H = 1024;
const px = new Uint8Array(W * H * 4);

// ── Pixel ops ─────────────────────────────────────────────────────────────────

function set(x, y, r, g, b, a = 255) {
  x = x | 0; y = y | 0;
  if (x < 0 || x >= W || y < 0 || y >= H) return;
  const i = (y * W + x) * 4;
  if (a === 255) {
    px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = 255;
  } else {
    const sa = a / 255, da = px[i + 3] / 255, oa = sa + da * (1 - sa);
    if (oa < 0.004) return;
    px[i]     = (r * sa + px[i]     * da * (1 - sa)) / oa;
    px[i + 1] = (g * sa + px[i + 1] * da * (1 - sa)) / oa;
    px[i + 2] = (b * sa + px[i + 2] * da * (1 - sa)) / oa;
    px[i + 3] = oa * 255;
  }
}

function rect(x, y, w, h, r, g, b, a = 255) {
  const x2 = Math.min(W, (x + w) | 0), y2 = Math.min(H, (y + h) | 0);
  for (let yy = Math.max(0, y | 0); yy < y2; yy++)
    for (let xx = Math.max(0, x | 0); xx < x2; xx++)
      set(xx, yy, r, g, b, a);
}

function roundRect(x, y, w, h, rad, r, g, b, a = 255) {
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      let ok = true;
      if      (dx < rad && dy < rad)           ok = Math.hypot(dx - rad + .5,   dy - rad + .5)   < rad;
      else if (dx >= w - rad && dy < rad)      ok = Math.hypot(dx - w + rad + .5, dy - rad + .5) < rad;
      else if (dx < rad && dy >= h - rad)      ok = Math.hypot(dx - rad + .5,   dy - h + rad + .5) < rad;
      else if (dx >= w - rad && dy >= h - rad) ok = Math.hypot(dx - w + rad + .5, dy - h + rad + .5) < rad;
      if (ok) set((x | 0) + dx, (y | 0) + dy, r, g, b, a);
    }
  }
}

// ── PNG encoder ───────────────────────────────────────────────────────────────

function savePNG(path) {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  const crc32 = (buf) => { let c = 0xFFFFFFFF; for (const b of buf) c = table[(c ^ b) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const chunk = (type, data) => {
    const t = Buffer.from(type, 'ascii'), d = Buffer.from(data);
    const len = Buffer.allocUnsafe(4); len.writeUInt32BE(d.length);
    const crcBuf = Buffer.allocUnsafe(4); crcBuf.writeUInt32BE(crc32(Buffer.concat([t, d])));
    return Buffer.concat([len, t, d, crcBuf]);
  };
  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  const raw = Buffer.allocUnsafe(H * (1 + W * 4));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 4)] = 0;
    for (let x = 0; x < W; x++) {
      const si = (y * W + x) * 4, di = y * (1 + W * 4) + 1 + x * 4;
      raw[di] = px[si]; raw[di + 1] = px[si + 1]; raw[di + 2] = px[si + 2]; raw[di + 3] = px[si + 3];
    }
  }
  const comp = zlib.deflateSync(raw, { level: 6 });
  fs.writeFileSync(path, Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', comp), chunk('IEND', Buffer.alloc(0)),
  ]));
  console.log(`Saved: ${path}`);
}

// ── Widget design ─────────────────────────────────────────────────────────────

function draw(isDark) {
  px.fill(0);

  const bg    = isDark ? [20,  22,  26 ] : [232, 238, 246];
  const card  = isDark ? [36,  38,  43 ] : [255, 255, 255];
  const pill  = isDark ? [54,  58,  65 ] : [215, 221, 231];
  const blue  = [0, 130, 255];
  const green = [0, 180, 100];

  // Background
  rect(0, 0, W, H, ...bg);

  // Card (centered)
  const cX = 92, cY = 248, cW = 840, cH = 528;
  roundRect(cX, cY, cW, cH, 36, ...card);

  const iX = cX + 56, iW = cW - 112;
  let iY = cY + 52;

  // ── Device name bar ──────────────────────────────────────────────────────────
  roundRect(iX, iY, 210, 22, 11, ...pill);
  iY += 22 + 22;

  // ── Chart ────────────────────────────────────────────────────────────────────
  const chartX = iX, chartY = iY, chartW = iW, chartH = 262;
  const chartBottom = chartY + chartH;

  // Subtle baseline
  rect(chartX, chartBottom - 1, chartW, 1, ...pill);

  // Generate a realistic boiler power curve
  const N = 30;
  const vals = [];
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    vals.push(Math.max(0, Math.min(3500,
      400 + 1700 * (1 - Math.exp(-t * 3.8)) +
      190 * Math.sin(t * 12 + 0.9) +
      95  * Math.sin(t * 24 + 1.6),
    )));
  }

  function yAt(xi) {
    const t = xi / chartW;
    const seg = t * (N - 1);
    const i0 = Math.min(Math.floor(seg), N - 2);
    const v = vals[i0] * (1 - (seg - i0)) + vals[i0 + 1] * (seg - i0);
    return chartBottom - (v / 3500) * chartH * 0.88;
  }

  // Area gradient fill
  for (let xi = 0; xi <= chartW; xi++) {
    const yLine = yAt(xi);
    for (let y = Math.floor(yLine); y < chartBottom; y++) {
      const a = Math.round(48 * (1 - (y - yLine) / (chartBottom - yLine)));
      if (a > 0) set(chartX + xi, y, ...blue, a);
    }
  }

  // Anti-aliased line
  for (let xi = 0; xi <= chartW; xi++) {
    const yLine = yAt(xi);
    for (let y = Math.floor(yLine) - 5; y <= Math.ceil(yLine) + 5; y++) {
      const a = Math.round(255 * Math.max(0, 1 - Math.abs(y - yLine) / 2.6));
      if (a > 0) set(chartX + xi, y, ...blue, a);
    }
  }

  // ── Bottom row ───────────────────────────────────────────────────────────────
  iY = chartBottom + 34;

  // Temperature block (left)
  roundRect(iX, iY, 148, 58, 14, ...pill);

  // Power pill (middle-ish)
  const pwX = iX + 164;
  roundRect(pwX, iY + 18, 88, 22, 11, ...pill);

  // Mode badge "Auto" (right, green)
  const bdX = iX + iW - 138;
  roundRect(bdX, iY + 10, 138, 38, 19, ...green, 32);
  roundRect(bdX + 8, iY + 17, 122, 24, 12, ...green);
}

// ── Run ───────────────────────────────────────────────────────────────────────

const OUT = '/Users/reinos/Sites/Projects/boiler-controller-homey/widgets/boilercontroller/';

draw(false);
savePNG(OUT + 'preview-light.png');

draw(true);
savePNG(OUT + 'preview-dark.png');
