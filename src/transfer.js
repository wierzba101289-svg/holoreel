import { open, rename, rm, readFile, realpath } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { comparePath } from './cli.js';

export async function createTransfer(out, reservedOutput) {
  let part = `${out}.part`;
  if (reservedOutput && comparePath(path.basename(part)) === comparePath(path.basename(reservedOutput))) {
    const [partDir, reservedDir] = await Promise.all([
      realpath(path.dirname(part)), realpath(path.dirname(reservedOutput))
    ]);
    if (comparePath(partDir) === comparePath(reservedDir)) part = `${out}.poster.part`;
  }
  const file = await open(part, 'wx');
  let next = 0, bytes = 0, closed = false, published = false;
  return {
    async write(base64, sequence) {
      if (sequence !== next || typeof base64 !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64)) throw Error('Invalid chunk');
      const data = Buffer.from(base64, 'base64');
      if (!data.length || data.length > 1024 * 1024) throw Error('Invalid chunk size');
      if (process.env.HOLOREEL_TEST_FAIL_CHUNK && Number(process.env.HOLOREEL_TEST_FAIL_CHUNK) === sequence) throw Error('Injected transfer failure');
      let offset = 0;
      while (offset < data.length) {
        const result = await file.write(data, offset, data.length - offset);
        if (!result.bytesWritten) throw Error('Output write failed');
        offset += result.bytesWritten;
      }
      bytes += data.length;
      return ++next;
    },
    async verify(expected) {
      await file.close(); closed = true;
      const hash = createHash('sha256').update(await readFile(part)).digest('hex');
      if (hash !== expected) throw Error('SHA-256 mismatch');
      return { bytes, sha256: hash };
    },
    async publish() {
      await rename(part, out);
      published = true;
    },
    async abort() {
      if (published) return;
      if (!closed) { await file.close(); closed = true; }
      await rm(part, { force: true });
    }
  };
}

export async function publishTransfers(outputs, signal) {
  try {
    const verified = [];
    for (const [transfer, sha256] of outputs) {
      verified.push(await transfer.verify(sha256));
    }
    for (const [transfer] of outputs) {
      signal?.throwIfAborted();
      await transfer.publish();
    }
    return verified;
  } catch (error) {
    await Promise.allSettled(outputs.map(([transfer]) => transfer.abort()));
    throw error;
  }
}
