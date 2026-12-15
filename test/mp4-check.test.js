import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkMp4 } from '../src/mp4-check.js';

const box = (type, ...parts) => { const data = Buffer.concat(parts); const head = Buffer.alloc(8); head.writeUInt32BE(data.length + 8); head.write(type, 4); return Buffer.concat([head, data]); };
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
function fixture(mediaBytes = 9000, sampleSize = 100) {
  const time = Buffer.alloc(20); time.writeUInt32BE(1000, 12); time.writeUInt32BE(3000, 16);
  const tkhd = Buffer.alloc(84); tkhd.writeUInt32BE(1080 * 65536, 76); tkhd.writeUInt32BE(1920 * 65536, 80);
  const hdlr = Buffer.alloc(12); hdlr.write('vide', 8);
  const stsd = box('stsd', Buffer.alloc(4), u32(1), box('avc1'));
  const sampleSizes = sampleSize ? [] : Array.from({ length: 90 }, () => u32(100));
  const stsz = box('stsz', Buffer.alloc(4), u32(sampleSize), u32(90), ...sampleSizes);
  const boxes = [box('ftyp', Buffer.from('isom0000')), box('moov', box('mvhd', time), box('trak', box('tkhd', tkhd), box('mdia', box('mdhd', time), box('hdlr', hdlr), box('minf', box('stbl', stsd, stsz)))))];
  if (mediaBytes !== null) boxes.push(box('mdat', Buffer.alloc(mediaBytes)));
  return Buffer.concat(boxes);
}
test('reads video metadata and checks expectations', () => { const r = checkMp4(fixture(), { width: 1080, height: 1920, frames: 90, fps: 30 }); assert.deepEqual(r, { ok: true, codec: 'avc1', width: 1080, height: 1920, frames: 90, durationMs: 3000, code: 0 }); });
test('rejects a wrong dimension', () => assert.equal(checkMp4(fixture(), { width: 720 }).code, 1));
test('rejects a non-MP4 file', () => assert.equal(checkMp4(Buffer.from('not mp4')).code, 2));
test('rejects a truncated MP4 file', () => assert.equal(checkMp4(fixture().subarray(0, -3)).code, 1));
test('rejects an MP4 without media data', () => assert.equal(checkMp4(fixture(null)).code, 1));
test('checks media data size against constant and per-sample sizes', () => {
  assert.equal(checkMp4(fixture(8999)).code, 1);
  assert.equal(checkMp4(fixture(8999, 0)).code, 1);
  assert.equal(checkMp4(fixture(9000, 0)).code, 0);
});
