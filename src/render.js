import puppeteer from 'puppeteer-core';
import { browserFlags, findBrowser } from './browser.js';
import { EXIT } from './cli.js';
import { startServer } from './server.js';
import { createTransfer, publishTransfers } from './transfer.js';

const timeoutMs = Number(process.env.HOLOREEL_TEST_TIMEOUT_MS) || 300_000;

function failure(message, code) {
  return Object.assign(Error(message), { exitCode: code });
}

export async function withBrowser(options, run, finish = result => result) {
  const started = performance.now();
  const controller = new AbortController();
  const { signal } = controller;
  const interrupt = () => controller.abort(failure('Interrupted', EXIT.failure));
  const timer = setTimeout(() => controller.abort(failure(`Timed out after ${timeoutMs / 1000} seconds`, EXIT.timeout)), timeoutMs);
  process.on('SIGINT', interrupt);
  try {
    let server, browser, result, browserVersion;
    let externalRequests = 0;
    const executablePath = await findBrowser();
    signal.throwIfAborted();
    if (!executablePath) throw failure('Chrome or Edge not found. Set HOLOREEL_BROWSER to the browser executable.', EXIT.noBrowser);
    try {
      server = await startServer(options.image);
      signal.throwIfAborted();
      const origin = `http://127.0.0.1:${server.address().port}`;
      browser = await puppeteer.launch({
        executablePath,
        headless: !options.headful,
        args: browserFlags(options.gl),
        handleSIGINT: false,
        timeout: timeoutMs,
        protocolTimeout: timeoutMs,
        signal
      });
      browserVersion = await browser.version();
      options.onBrowser?.(browserVersion, executablePath);
      const page = await browser.newPage();
      await page.setRequestInterception(true);
      page.on('request', request => {
        if (request.isInterceptResolutionHandled()) return;
        const url = new URL(request.url());
        if (url.origin === origin || url.protocol === 'data:' ||
            (url.protocol === 'blob:' && url.origin === origin)) {
          return request.continue();
        }
        externalRequests++;
        return request.abort('blockedbyclient');
      });
      await page.goto(origin, { waitUntil: 'load' });
      await page.waitForFunction('typeof window.run === "function" && typeof window.runDoctor === "function"', { signal });
      result = await run(page, signal, server.inputToken);
    } finally {
      try {
        await browser?.close();
      } finally {
        if (server) {
          await new Promise((resolve, reject) => {
            server.close(error => error ? reject(error) : resolve());
            server.closeAllConnections();
          });
        }
      }
    }
    signal.throwIfAborted();
    const output = await finish(result, signal);
    return {
      ...output, browser: executablePath, browserVersion, externalRequests,
      totalMs: performance.now() - started
    };
  } catch (error) {
    signal.throwIfAborted();
    throw error;
  } finally {
    clearTimeout(timer);
    process.off('SIGINT', interrupt);
  }
}

export async function render(options) {
  const { seconds, seed, template, title, verify, debugHashes, poster, posterFrame, onProgress } = options;
  const transfers = new Map();
  let writing = Promise.resolve();
  try {
    return await withBrowser(options, async (page, signal, inputToken) => {
      signal.throwIfAborted();
      transfers.set('mp4', await createTransfer(options.out));
      if (poster) transfers.set('poster', await createTransfer(poster, options.out));
      await page.exposeFunction('writeChunk', (output, base64, sequence) => {
        signal.throwIfAborted();
        const transfer = transfers.get(output);
        if (!transfer) throw Error('Invalid transfer output');
        writing = transfer.write(base64, sequence);
        return writing;
      });
      if (onProgress) await page.exposeFunction('reportProgress', onProgress);
      const result = await page.evaluate(opts => window.run(opts), {
        inputToken, seconds, seed, template, title, verify, debugHashes, posterFrame, progress: Boolean(onProgress)
      });
      if (!result.ok) throw failure(result.message, result.code);
      return result;
    }, async ({ posterSha256, ...result }, signal) => {
      const outputs = [[transfers.get('mp4'), result.sha256]];
      if (poster) outputs.push([transfers.get('poster'), posterSha256]);
      transfers.clear();
      const [file] = await publishTransfers(outputs, signal);
      return { ...result, ...file, out: options.out, ...(poster ? { poster } : {}) };
    });
  } catch (error) {
    await writing.catch(() => {});
    await Promise.allSettled(Array.from(transfers.values(), transfer => transfer.abort()));
    throw error;
  }
}
