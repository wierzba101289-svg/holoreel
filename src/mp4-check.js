import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export function checkMp4(buffer, expected = {}) {
  const invalid = { ok: false, codec: null, width: null, height: null, frames: null, durationMs: null };
  let isMp4 = false;
  try {
    function boxes(start, end) {
      const result = []; let pos = start;
      while (pos < end) {
        if (end - pos < 8) throw Error('truncated box');
        let size = buffer.readUInt32BE(pos), header = 8; const type = buffer.toString('latin1', pos + 4, pos + 8);
        if (size === 1) { if (end - pos < 16) throw Error('truncated box'); const n = buffer.readBigUInt64BE(pos + 8); if (n > BigInt(Number.MAX_SAFE_INTEGER)) throw Error('box too large'); size = Number(n); header = 16; }
        else if (size === 0) size = end - pos;
        if (size < header || pos + size > end) throw Error('invalid box size');
        result.push({ type, start: pos + header, end: pos + size }); pos += size;
      }
      return result;
    }
    const root = boxes(0, buffer.length); isMp4 = root.some(b => b.type === 'ftyp');
    if (!isMp4) return { ...invalid, code: 2 };
    const mediaData = root.filter(b => b.type === 'mdat');
    const mediaBytes = mediaData.reduce((total, b) => total + b.end - b.start, 0);
    const find = (list, type) => { const box = list.find(b => b.type === type); if (!box) throw Error('missing box'); return box; };
    const children = b => boxes(b.start, b.end);
    const read32 = (b, offset) => { if (b.start + offset + 4 > b.end) throw Error('truncated field'); return buffer.readUInt32BE(b.start + offset); };
    const timing = b => { const version = buffer[b.start]; const scaleOffset = version === 1 ? 20 : 12, durationOffset = version === 1 ? 24 : 16; const scale = read32(b, scaleOffset); if (!scale) throw Error('invalid timescale'); let duration; if (version === 1) { if (b.start + durationOffset + 8 > b.end) throw Error('truncated duration'); duration = Number(buffer.readBigUInt64BE(b.start + durationOffset)); } else if (version === 0) duration = read32(b, durationOffset); else throw Error('invalid version'); return duration / scale * 1000; };
    const moov = children(find(root, 'moov')); timing(find(moov, 'mvhd'));
    for (const trak of moov.filter(b => b.type === 'trak')) {
      const track = children(trak); const mdia = children(find(track, 'mdia'));
      const hdlr = find(mdia, 'hdlr'); if (hdlr.start + 12 > hdlr.end) throw Error('truncated handler');
      if (buffer.toString('latin1', hdlr.start + 8, hdlr.start + 12) !== 'vide') continue;
      const tkhd = find(track, 'tkhd'); const version = buffer[tkhd.start]; const dimensionOffset = version === 1 ? 88 : 76; if (version !== 0 && version !== 1) throw Error('invalid version');
      const width = read32(tkhd, dimensionOffset) / 65536, height = read32(tkhd, dimensionOffset + 4) / 65536;
      const durationMs = timing(find(mdia, 'mdhd')); const stbl = children(find(children(find(mdia, 'minf')), 'stbl'));
      const stsd = find(stbl, 'stsd'); if (read32(stsd, 4) < 1) throw Error('missing sample description');
      const entries = boxes(stsd.start + 8, stsd.end); const codec = entries[0]?.type; if (!codec) throw Error('missing codec');
      const stsz = find(stbl, 'stsz'); const sampleSize = read32(stsz, 4), frames = read32(stsz, 8);
      if (!sampleSize && frames > Math.floor((stsz.end - stsz.start - 12) / 4)) throw Error('truncated sample sizes');
      let sampleBytes = sampleSize * frames;
      if (!sampleSize) {
        for (let i = 0; i < frames && sampleBytes <= mediaBytes; i++) sampleBytes += read32(stsz, 12 + i * 4);
      }
      const ok = mediaData.length > 0 && sampleBytes <= mediaBytes &&
        width > 0 && height > 0 && frames > 0 && durationMs > 0 && (expected.width === undefined || width === expected.width) && (expected.height === undefined || height === expected.height) && (expected.frames === undefined || frames === expected.frames) && (expected.fps === undefined || Math.abs(durationMs - frames / expected.fps * 1000) <= Math.max(1, durationMs * 0.001));
      return { ok, codec, width, height, frames, durationMs, code: ok ? 0 : 1 };
    }
    throw Error('missing video track');
  } catch { return { ...invalid, code: isMp4 || (buffer.length >= 8 && buffer.toString('latin1', 4, 8) === 'ftyp') ? 1 : 2 }; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2), file = args.shift(), expected = {};
    if (!file) throw Error('Usage: mp4-check.js <file> [--width N --height N --frames N --fps N]');
    while (args.length) { const key = args.shift(); if (!['--width', '--height', '--frames', '--fps'].includes(key) || !args.length) throw Error('Invalid option'); const n = Number(args.shift()); if (!Number.isFinite(n) || n <= 0) throw Error('Invalid value'); expected[key.slice(2)] = n; }
    const { code, ...result } = checkMp4(await readFile(file), expected); console.log(JSON.stringify(result)); process.exitCode = code;
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
