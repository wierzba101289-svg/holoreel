import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const cli = fileURLToPath(new URL('../../bin/holoreel.js', import.meta.url));

export async function withFixture(run) {
  const dir = await mkdtemp(path.join(tmpdir(), 'holoreel-e2e-'));
  try {
    const image = path.join(dir, 'input.png');
    await writePng(image);
    await run(dir, image);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(data.length);
  header.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([header.subarray(4), data])));
  return Buffer.concat([header, data, crc]);
}

async function writePng(file) {
  const width = 128;
  const height = 192;
  const stride = 1 + width * 3;
  const pixels = Buffer.alloc(height * stride);
  // Keep the source hue count low so the frame check measures the foil.
  const navy = [19, 29, 55];
  const gray = [80, 80, 80];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = y * stride + 1 + x * 3;
      const inCircle = (x - (width - 1) / 2) ** 2 + (y - (height - 1) / 2) ** 2 < 43 ** 2;
      pixels.set(inCircle ? navy : gray, offset);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  await writeFile(file, Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(pixels)),
    pngChunk('IEND', Buffer.alloc(0))
  ]));
}

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export function runCli(cwd, args, env = {}) {
  const started = performance.now();
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], {
      cwd,
      env: { ...process.env, HOLOREEL_TEST_FAIL_CHUNK: '', ...env },
      windowsHide: true
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', (code, signal) => {
      if (signal) reject(Error(`Holoreel exited on ${signal}: ${stderr.trim()}`));
      else resolve({ code, stdout, stderr, elapsedMs: performance.now() - started });
    });
  });
}
