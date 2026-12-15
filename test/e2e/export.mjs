import assert from 'node:assert/strict';
import { access, copyFile, readFile, truncate, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { findBrowser } from '../../src/browser.js';
import { checkMp4 } from '../../src/mp4-check.js';
import { runCli, sha256, withFixture } from './helpers.mjs';

async function renderClip(dir, image, out, ...args) {
  const run = await runCli(dir, [image, '-o', out, '--json', ...args]);
  assert.equal(run.code, 0, run.stderr || run.stdout);
  assert.equal(run.stdout.trim().split(/\r?\n/).length, 1);
  const result = JSON.parse(run.stdout);
  assert.equal(result.ok, true);
  assert.equal(result.out, out);
  assert.equal(result.externalRequests, 0);
  return { ...result, elapsedMs: run.elapsedMs };
}

async function checkClip(out, frames) {
  const clip = checkMp4(await readFile(out), { width: 1080, height: 1920, frames, fps: 30 });
  assert.equal(clip.ok, true, JSON.stringify(clip));
}

async function checkPoster(file) {
  const png = await readFile(file);
  assert.deepEqual(png.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  assert.equal(png.readUInt32BE(8), 13);
  assert.equal(png.toString('ascii', 12, 16), 'IHDR');
  assert.equal(png.readUInt32BE(16), 1080);
  assert.equal(png.readUInt32BE(20), 1920);
  return sha256(png);
}

const cases = {
  async export(dir, image) {
    const out = path.join(dir, 'verified.mp4');
    const result = await renderClip(dir, image, out, '--seconds', '3', '--verify');
    await checkClip(out, 90);
    assert.equal(result.decodedFrames, 90);

    const software = path.join(dir, 'software.mp4');
    const swiftshader = await renderClip(dir, image, software, '--seconds', '8', '--gl', 'swiftshader');
    await checkClip(software, 240);
    assert.ok(swiftshader.elapsedMs < 120_000, `SwiftShader took ${swiftshader.elapsedMs} ms`);

    const unicodeInput = path.join(dir, 'image ż.png');
    const unicodeOutput = path.join(dir, 'output ż.mp4');
    await copyFile(image, unicodeInput);
    await writeFile(unicodeOutput, 'previous output');
    const unicode = await renderClip(dir, unicodeInput, unicodeOutput, '--seconds', '3', '--verify');
    await checkClip(unicodeOutput, 90);
    assert.equal(unicode.decodedFrames, 90);
  },
  async cli(dir, image) {
    for (const args of [
      [],
      ['missing.png'],
      ['unsupported.gif'],
      [image, '--seconds', '99'],
      [image, '-o', path.join(dir, 'missing-folder', 'out.mp4')]
    ]) {
      const run = await runCli(dir, args);
      assert.equal(run.code, 2, run.stderr);
      assert.equal(run.stdout, '');
      assert.match(run.stderr, /^[^\r\n]+\r?\n$/);
    }
    const oversized = path.join(dir, 'oversized.png');
    await writeFile(oversized, '');
    await truncate(oversized, 50 * 1024 * 1024 + 1);
    assert.equal((await runCli(dir, [oversized])).code, 2);
    assert.equal(await findBrowser([path.join(dir, 'missing-browser')]), null);

    const corrupt = path.join(dir, 'corrupt.png');
    await writeFile(corrupt, 'Invalid PNG');
    const run = await runCli(dir, [corrupt, '--seconds', '3']);
    assert.equal(run.code, 1, run.stderr);
    assert.match(run.stderr, /Could not decode image/);
    const out = path.join(dir, 'corrupt.holoreel.mp4');
    await assert.rejects(access(out), { code: 'ENOENT' });
    await assert.rejects(access(`${out}.part`), { code: 'ENOENT' });
  },
  async transfer(dir, image) {
    const out = path.join(dir, 'hash.mp4');
    const result = await renderClip(dir, image, out, '--seconds', '3');
    const bytes = await readFile(out);
    assert.equal(result.bytes, bytes.length);
    assert.equal(result.sha256, sha256(bytes));

    const failed = path.join(dir, 'failed.mp4');
    const poster = path.join(dir, 'failed.png');
    const run = await runCli(dir, [image, '-o', failed, '--seconds', '3', '--json', '--poster', poster], {
      HOLOREEL_TEST_FAIL_CHUNK: '2'
    });
    assert.equal(run.code, 1, run.stderr);
    assert.match(run.stderr, /Injected transfer failure/);
    await assert.rejects(access(failed), { code: 'ENOENT' });
    await assert.rejects(access(`${failed}.part`), { code: 'ENOENT' });
    await assert.rejects(access(poster), { code: 'ENOENT' });
    await assert.rejects(access(`${poster}.part`), { code: 'ENOENT' });
  },
  async frames(dir, image) {
    const args = ['--seconds', '3', '--debug-hashes', '0,30,60'];
    const poster = path.join(dir, 'middle.png');
    const chosen = path.join(dir, 'chosen.png');
    const first = await renderClip(dir, image, path.join(dir, 'first.mp4'), ...args, '--seed', '42', '--poster', poster);
    const second = await renderClip(dir, image, path.join(dir, 'second.mp4'), ...args, '--seed', '42', '--poster', chosen, '--poster-frame', '30');
    assert.deepEqual(first.frameHashes, second.frameHashes);
    assert.deepEqual(Object.keys(first.frameHashes), ['0', '30', '60']);
    const hashes = Object.values(first.frameHashes);
    for (const hash of hashes) assert.match(hash, /^[a-f0-9]{64}$/);
    assert.equal(new Set(hashes).size, hashes.length);

    assert.deepEqual(first.frameStats, second.frameStats);
    assert.deepEqual(first.frameStats.map(stats => stats.index), [0, 30, 60]);
    for (const { index, whiteRatio, meanLuma, hueBins } of first.frameStats) {
      assert.ok(whiteRatio >= 0 && whiteRatio < 0.15, `Frame ${index} whiteRatio: ${whiteRatio}`);
      assert.ok(meanLuma > 0.05 && meanLuma < 0.75, `Frame ${index} meanLuma: ${meanLuma}`);
      assert.ok(hueBins >= 5, `Frame ${index} hueBins: ${hueBins}`);
    }

    assert.equal(first.poster, poster);
    assert.equal(second.poster, chosen);
    assert.notEqual(await checkPoster(poster), await checkPoster(chosen));
    const third = await renderClip(dir, image, path.join(dir, 'third.mp4'), ...args, '--seed', '43');
    assert.notEqual(third.frameHashes[30], first.frameHashes[30]);
  }
};

const name = process.argv[2];
if (!Object.hasOwn(cases, name)) throw Error('Usage: export.mjs export|cli|transfer|frames');
await withFixture(cases[name]);
console.log(`OK ${name}`);
