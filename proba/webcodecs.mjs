import http from 'node:http';
import { access, mkdir, open, realpath, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const root = path.dirname(fileURLToPath(import.meta.url));
const project = path.dirname(root);
const options = { out: 'out/proba.mp4', frames: 90, fps: 30, width: 1080, height: 1920, headful: false, gl: 'default' };
let server, browser, file;
const timeout = setTimeout(() => { console.error('Timed out after 180 seconds'); process.exit(4); }, 180_000);
try {
  const args = process.argv.slice(2);
  while (args.length) {
    const arg = args.shift();
    if (arg === '--headful') { options.headful = true; continue; }
    const key = arg.startsWith('--') ? arg.slice(2) : '';
    if (!['out', 'frames', 'fps', 'width', 'height', 'gl'].includes(key) || !args.length) throw Error(`Invalid option: ${arg}`);
    const value = args.shift();
    if (['frames', 'fps', 'width', 'height'].includes(key)) { const n = Number(value); if (!Number.isSafeInteger(n) || n <= 0) throw Error(`Invalid ${key}`); options[key] = n; }
    else options[key] = value;
  }
  if (!['angle', 'swiftshader', 'default'].includes(options.gl)) throw Error('Invalid --gl');
  const candidates = [process.env.HOLOREEL_BROWSER,
    'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Microsoft/Edge/Application/msedge.exe'),
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable'];
  let executablePath;
  for (const candidate of candidates.filter(Boolean)) { try { await access(candidate); executablePath = candidate; break; } catch {} }
  if (!executablePath) { console.error('Chrome or Edge not found. Set HOLOREEL_BROWSER to the browser executable.'); process.exitCode = 2; }
  else {
    const mounts = { '/three/': path.join(project, 'node_modules/three'), '/mediabunny/': path.join(project, 'node_modules/mediabunny'), '/': root };
    server = http.createServer(async (req, res) => {
      try {
        const raw = req.url.split('?')[0]; const decoded = decodeURIComponent(raw);
        if (decoded.includes('\\') || decoded.split('/').includes('..')) throw Error('Invalid path');
        const prefix = Object.keys(mounts).find(p => decoded.startsWith(p)); const base = await realpath(mounts[prefix]);
        const relative = decoded.slice(prefix.length) || 'page.html'; const resolved = await realpath(path.resolve(base, relative));
        if (!resolved.startsWith(base + path.sep)) throw Error('Invalid path');
        const data = await readFile(resolved); res.writeHead(200, { 'Content-Type': resolved.endsWith('.html') ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8' }); res.end(data);
      } catch { res.writeHead(404); res.end(); }
    });
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const flags = options.gl === 'angle' ? ['--use-gl=angle'] : options.gl === 'swiftshader' ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [];
    const started = performance.now(); browser = await puppeteer.launch({ executablePath, headless: !options.headful, args: flags });
    const version = await browser.version(); const page = await browser.newPage();
    const out = path.resolve(options.out); await mkdir(path.dirname(out), { recursive: true }); file = await open(out, 'w');
    let bytes = 0;
    await page.exposeFunction('writeChunk', async (base64, position) => {
      const data = Buffer.from(base64, 'base64'); if (data.length > 1024 * 1024 || !Number.isSafeInteger(position) || position < 0) throw Error('Invalid output chunk');
      let written = 0; while (written < data.length) { const result = await file.write(data, written, data.length - written, position + written); if (!result.bytesWritten) throw Error('Output write failed'); written += result.bytesWritten; }
      bytes = Math.max(bytes, position + data.length);
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/page.html`, { waitUntil: 'load' });
    await page.waitForFunction('typeof window.run === "function"');
    const result = await page.evaluate(opts => window.run(opts), options);
    if (!result.ok) { console.log(JSON.stringify(result)); process.exitCode = 3; }
    else console.log(JSON.stringify({ ok: true, browser: executablePath, browserVersion: version, ...result, totalMs: performance.now() - started, bytes, out }));
  }
} catch (error) { console.error(error.stack || String(error)); process.exitCode = 1; }
finally { clearTimeout(timeout); if (browser) await browser.close(); if (server) await new Promise(resolve => server.close(resolve)); if (file) await file.close(); }
