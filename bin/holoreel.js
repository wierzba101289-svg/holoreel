#!/usr/bin/env node
import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { comparePath, EXIT, help, parseArgs } from '../src/cli.js';

const maxImageBytes = 50 * 1024 * 1024;

async function validateFiles({ image, out, poster }) {
  const input = await stat(image, { bigint: true }).catch(() => null);
  if (!input?.isFile()) throw Error(`Input image does not exist or is not a file: ${image}`);
  if (input.size > maxImageBytes) throw Error('Input image exceeds 50 MB');
  const output = await stat(out, { bigint: true }).catch(() => null);
  const resolvedOut = output && await realpath(out).catch(() => null);
  if (comparePath(image) === comparePath(out) ||
      (resolvedOut && comparePath(await realpath(image)) === comparePath(resolvedOut)) ||
      (output?.ino && input.ino === output.ino && input.dev === output.dev)) {
    throw Error('Output path must differ from the input image');
  }
  const outputs = poster ? [out, poster] : [out];
  for (const file of outputs) {
    const target = file === out ? output : await stat(file).catch(() => null);
    if (target?.isDirectory()) throw Error(`Output path is a directory: ${file}`);
  }
  if (poster) {
    if (path.extname(poster).toLowerCase() !== '.png') throw Error('Poster path must end in .png');
    if ([image, out].some(file => comparePath(file) === comparePath(poster))) {
      throw Error('Poster path must differ from the input image and MP4 output');
    }
  }
  for (const file of outputs) {
    const folder = path.dirname(file);
    const destination = await stat(folder).catch(() => null);
    if (!destination?.isDirectory()) throw Error(`Output directory does not exist: ${folder}`);
  }
}

function message(error) {
  return String(error.message || error).replace(/\s*[\r\n]+\s*/g, ' ');
}

function reportError(error, json) {
  const reason = message(error);
  if (json) console.log(JSON.stringify({ ok: false, error: reason }));
  console.error(reason);
}

async function main(argv) {
  const json = argv.includes('--json');
  let options;
  try {
    options = parseArgs(argv);
    if (!options.action) await validateFiles(options);
  } catch (error) {
    reportError(error, json);
    return EXIT.usage;
  }

  try {
    if (options.action === 'help') {
      console.log(help);
    } else if (options.action === 'version') {
      const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
      console.log(pkg.version);
    } else if (options.action === 'doctor') {
      const { doctor } = await import('../src/doctor.js');
      return await doctor(undefined, options);
    } else {
      const { render } = await import('../src/render.js');
      if (!options.json) options.onProgress = percent => console.error(`Rendering: ${percent}%`);
      const result = await render(options);
      if (options.json) console.log(JSON.stringify(result));
      else {
        console.error(`Wrote ${result.out} (${result.frames} frames, ${result.bytes} bytes)`);
        if (result.poster) console.error(`Wrote ${result.poster}`);
      }
    }
    return EXIT.success;
  } catch (error) {
    reportError(error, json);
    return error.exitCode ?? EXIT.failure;
  }
}

process.exitCode = await main(process.argv.slice(2));
