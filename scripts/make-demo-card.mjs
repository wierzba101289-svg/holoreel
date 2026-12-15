// Renders demo/card.png (1080x1440), an original abstract collectible card used as the demo input.
// Usage: node scripts/make-demo-card.mjs
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { findBrowser } from '../src/browser.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'demo', 'card.png');

const rays = Array.from({ length: 24 }, (_, i) => {
  const a = (i * 15 * Math.PI) / 180;
  const r1 = i % 2 ? 150 : 120, r2 = i % 2 ? 330 : 400;
  return `<line x1="${(540 + r1 * Math.cos(a)).toFixed(1)}" y1="${(640 + r1 * Math.sin(a)).toFixed(1)}" x2="${(540 + r2 * Math.cos(a)).toFixed(1)}" y2="${(640 + r2 * Math.sin(a)).toFixed(1)}" stroke="url(#ray)" stroke-width="${i % 2 ? 3 : 6}" stroke-linecap="round"/>`;
}).join('\n');

const dots = Array.from({ length: 36 }, (_, i) => {
  const x = 120 + ((i * 197) % 840), y = 210 + ((i * 331) % 860);
  const r = 2 + (i % 4);
  return `<circle cx="${x}" cy="${y}" r="${r}" fill="#9ff3ff" opacity="${(0.25 + (i % 5) * 0.12).toFixed(2)}"/>`;
}).join('\n');

const html = `<!doctype html>
<html><head><meta charset="utf-8"><style>
html, body { margin: 0; background: #05060d; }
svg { display: block; }
text { font-family: "Segoe UI", "Helvetica Neue", Arial, sans-serif; }
</style></head><body>
<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1440" viewBox="0 0 1080 1440">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0b0f2a"/><stop offset="0.55" stop-color="#150a33"/><stop offset="1" stop-color="#04121f"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.95"/>
      <stop offset="0.25" stop-color="#7df9ff" stop-opacity="0.65"/>
      <stop offset="0.6" stop-color="#7a4dff" stop-opacity="0.25"/>
      <stop offset="1" stop-color="#7a4dff" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="ray" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#7df9ff"/><stop offset="1" stop-color="#ff6ad5"/>
    </linearGradient>
    <linearGradient id="frame" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#7df9ff"/><stop offset="0.5" stop-color="#b58cff"/><stop offset="1" stop-color="#ff6ad5"/>
    </linearGradient>
    <linearGradient id="gem" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#e9fdff"/><stop offset="0.5" stop-color="#6fe8ff"/><stop offset="1" stop-color="#6a3dff"/>
    </linearGradient>
    <clipPath id="inner"><rect x="60" y="60" width="960" height="1320" rx="40"/></clipPath>
  </defs>

  <rect width="1080" height="1440" fill="#05060d"/>
  <rect x="36" y="36" width="1008" height="1368" rx="64" fill="url(#frame)"/>
  <rect x="48" y="48" width="984" height="1344" rx="54" fill="#05060d"/>
  <rect x="60" y="60" width="960" height="1320" rx="40" fill="url(#bg)"/>

  <g clip-path="url(#inner)">
    <circle cx="540" cy="640" r="520" fill="url(#glow)"/>
    <g fill="none" stroke="#7df9ff" stroke-opacity="0.22" stroke-width="2">
      <circle cx="540" cy="640" r="470"/><circle cx="540" cy="640" r="400"/><circle cx="540" cy="640" r="330"/>
    </g>
    ${rays}
    ${dots}
    <polygon points="540,330 760,640 540,950 320,640" fill="url(#gem)" opacity="0.95"/>
    <polygon points="540,330 760,640 540,640" fill="#ffffff" opacity="0.35"/>
    <polygon points="540,950 320,640 540,640" fill="#2a1a8a" opacity="0.35"/>
    <polygon points="540,430 680,640 540,850 400,640" fill="none" stroke="#ffffff" stroke-opacity="0.8" stroke-width="3"/>
    <circle cx="540" cy="640" r="46" fill="#ffffff"/>
    <circle cx="540" cy="640" r="46" fill="none" stroke="#ff6ad5" stroke-width="6"/>
    <rect x="60" y="1040" width="960" height="340" fill="#05060d" opacity="0.72"/>
    <line x1="60" y1="1040" x2="1020" y2="1040" stroke="url(#frame)" stroke-width="4"/>
  </g>

  <text x="110" y="140" font-size="44" font-weight="700" letter-spacing="10" fill="#9ff3ff">CLASS  S</text>
  <text x="970" y="140" font-size="44" font-weight="700" letter-spacing="6" fill="#ff9be6" text-anchor="end">HP 120</text>

  <text x="540" y="1180" font-size="170" font-weight="800" letter-spacing="28" fill="#ffffff" text-anchor="middle">NOVA</text>
  <text x="540" y="1270" font-size="54" font-weight="600" letter-spacing="22" fill="#9ff3ff" text-anchor="middle">PRISM CORE</text>
  <text x="110" y="1340" font-size="38" letter-spacing="8" fill="#b58cff">SERIES 01</text>
  <text x="970" y="1340" font-size="38" letter-spacing="8" fill="#b58cff" text-anchor="end">001 / 100</text>
</svg>
</body></html>`;

const executablePath = await findBrowser();
if (!executablePath) {
  console.error('Chrome or Edge not found. Set HOLOREEL_BROWSER to the browser executable.');
  process.exit(3);
}

await mkdir(path.dirname(out), { recursive: true });
const browser = await puppeteer.launch({ executablePath, headless: true });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1080, height: 1440, deviceScaleFactor: 1 });
  await page.setRequestInterception(true);
  page.on('request', request => request.url().startsWith('data:') || request.url() === 'about:blank' ? request.continue() : request.abort());
  await page.setContent(html, { waitUntil: 'load' });
  await page.screenshot({ path: out, type: 'png', clip: { x: 0, y: 0, width: 1080, height: 1440 } });
  console.log(`Wrote ${out}`);
} finally {
  await browser.close();
}
