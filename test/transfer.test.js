import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, access, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createTransfer, publishTransfers } from '../src/transfer.js';

test('writes ordered chunks and checks the final digest', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'holoreel-')); const out = path.join(dir, 'out.mp4');
  try {
    const transfer = await createTransfer(out); const data = Buffer.from('hello world');
    assert.equal(await transfer.write(data.subarray(0, 5).toString('base64'), 0), 1);
    await assert.rejects(transfer.write(data.toString('base64'), 2));
    await transfer.write(data.subarray(5).toString('base64'), 1);
    const [result] = await publishTransfers([[transfer, createHash('sha256').update(data).digest('hex')]]);
    assert.equal(result.bytes, data.length); assert.deepEqual(await readFile(out), data);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
test('failed digest can be cleaned up', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'holoreel-')); const out = path.join(dir, 'out.mp4');
  try {
    const transfer = await createTransfer(out); await transfer.write(Buffer.from('x').toString('base64'), 0);
    await assert.rejects(publishTransfers([[transfer, 'bad']]), /SHA-256 mismatch/);
    await assert.rejects(access(out)); await assert.rejects(access(`${out}.part`));
  } finally { await rm(dir, { recursive: true, force: true }); }
});
test('does not publish the poster and removes both parts when the MP4 rename fails', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'holoreel-'));
  try {
    const out = path.join(dir, 'out.mp4');
    await mkdir(out);
    const mp4 = await createTransfer(out);
    const poster = await createTransfer(path.join(dir, 'poster.png'));
    const data = Buffer.from('test output');
    for (const transfer of [mp4, poster]) await transfer.write(data.toString('base64'), 0);
    const sha256 = createHash('sha256').update(data).digest('hex');
    await assert.rejects(publishTransfers([[mp4, sha256], [poster, sha256]]), { syscall: 'rename' });
    assert.deepEqual(await readdir(dir), ['out.mp4']);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
test('verifies both parts before publishing either output', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'holoreel-'));
  try {
    const mp4 = await createTransfer(path.join(dir, 'out.mp4'));
    const poster = await createTransfer(path.join(dir, 'poster.png'));
    const data = Buffer.from('test output');
    for (const transfer of [mp4, poster]) await transfer.write(data.toString('base64'), 0);
    const sha256 = createHash('sha256').update(data).digest('hex');
    await assert.rejects(publishTransfers([[mp4, sha256], [poster, 'bad']]), /SHA-256 mismatch/);
    assert.deepEqual(await readdir(dir), []);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
test('preserves both outputs when the MP4 path matches the default poster part', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'holoreel-'));
  try {
    const posterPath = path.join(dir, 'poster.png');
    const mp4Path = `${posterPath}.part`;
    const mp4 = await createTransfer(mp4Path);
    const poster = await createTransfer(posterPath, mp4Path);
    const outputs = [];
    for (const [transfer, text] of [[mp4, 'video'], [poster, 'image']]) {
      await transfer.write(Buffer.from(text).toString('base64'), 0);
      outputs.push([transfer, createHash('sha256').update(text).digest('hex')]);
    }
    await publishTransfers(outputs);
    assert.equal(await readFile(mp4Path, 'utf8'), 'video');
    assert.equal(await readFile(posterPath, 'utf8'), 'image');
    assert.deepEqual((await readdir(dir)).sort(), ['poster.png', 'poster.png.part']);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
