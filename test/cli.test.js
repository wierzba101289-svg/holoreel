import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { link, mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { parseArgs } from '../src/cli.js';
import { findBrowser, browserFlags } from '../src/browser.js';
import { startServer } from '../src/server.js';

function runCli(args, env = {}) {
  return spawnSync(process.execPath, ['bin/holoreel.js', ...args], {
    encoding: 'utf8', env: { ...process.env, HOLOREEL_GL: '', ...env }
  });
}

async function tempDir(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'holoreel-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('CLI defaults and options', () => {
  const o = parseArgs(['pictures/photo.JPG', '--seconds', '3', '--seed', '42', '--debug-hashes', '0,30,60']);
  assert.equal(o.out, path.resolve('photo.holoreel.mp4'));
  assert.equal(o.seconds, 3); assert.equal(o.seed, 42); assert.deepEqual(o.debugHashes, [0, 30, 60]);
  assert.deepEqual(parseArgs(['--doctor']), { action: 'doctor', gl: o.gl });
});
test('rejects invalid arguments', () => {
  for (const args of [[], ['x.gif'], ['x.png', '--seconds', '99'], ['x.png', '--gl', 'other'], ['x.png', '--seed', 'NaN'], ['x.png', '--debug-hashes', '999'], ['--doctor', 'x.png']]) assert.throws(() => parseArgs(args));
});
test('doctor accepts --gl and rejects other options with exit code 2', () => {
  assert.deepEqual(parseArgs(['--doctor', '--gl', 'swiftshader']), { action: 'doctor', gl: 'swiftshader' });
  assert.throws(() => parseArgs(['--doctor', '--seconds', '3']), /--doctor only accepts --gl/);
  const result = spawnSync(process.execPath, ['bin/holoreel.js', '--doctor', '--seconds', '3'], {
    encoding: 'utf8'
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /--doctor only accepts --gl/);
});
test('empty or blank HOLOREEL_GL uses the default graphics backend', () => {
  for (const gl of ['', '   ']) {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', "import { parseArgs } from './src/cli.js'; console.log(parseArgs(['x.png']).gl, parseArgs(['--doctor']).gl)"], {
      env: { ...process.env, HOLOREEL_GL: gl }, encoding: 'utf8'
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), 'default default');
  }
});
test('HOLOREEL_GL sets the default graphics backend', () => {
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', "import { parseArgs } from './src/cli.js'; console.log(parseArgs(['x.png']).gl, parseArgs(['--doctor']).gl)"], {
    cwd: process.cwd(), env: { ...process.env, HOLOREEL_GL: 'swiftshader' }, encoding: 'utf8'
  });
  assert.equal(result.status, 0);
  assert.equal(result.stdout.trim(), 'swiftshader swiftshader');
});
test('explicit --gl takes precedence over HOLOREEL_GL', () => {
  for (const gl of ['swiftshader', 'zle']) {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', "import { parseArgs } from './src/cli.js'; console.log(parseArgs(['x.png', '--gl', 'angle']).gl, parseArgs(['--doctor', '--gl', 'angle']).gl)"], {
      env: { ...process.env, HOLOREEL_GL: gl }, encoding: 'utf8'
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), 'angle angle');
  }
});
test('help and version ignore an invalid HOLOREEL_GL', () => {
  const env = { HOLOREEL_GL: 'zle' };
  for (const [option, output] of [['--help', /^Usage:/], ['--version', /^\d+\.\d+\.\d+/]]) {
    const result = runCli([option], env);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, output);
  }
  for (const args of [['--doctor'], ['x.png']]) {
    const result = runCli(args, env);
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /Invalid HOLOREEL_GL value/);
  }
});
test('validates poster paths and frame indices', () => {
  const args = ['x.png', '--seconds', '3', '--poster', 'poster.png'];
  assert.equal(parseArgs(args).poster, path.resolve('poster.png'));
  assert.equal(parseArgs(args).posterFrame, 45);
  assert.equal(parseArgs([...args, '--poster-frame', '0']).posterFrame, 0);
  assert.equal(parseArgs([...args, '--poster-frame', '89']).posterFrame, 89);
  for (const index of ['90', '-1', '1.5']) {
    assert.throws(() => parseArgs([...args, '--poster-frame', index]), /Invalid poster frame index/);
  }
});
test('rejects invalid poster paths before rendering', async t => {
  const image = path.join(await tempDir(t), 'x.png');
  await writeFile(image, 'image');
  for (const [poster, error] of [['poster.jpg', /Poster path must end in \.png/], [image, /Poster path must differ/]]) {
    const result = runCli([image, '--poster', poster]);
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, error);
  }
});
test('rejects identical MP4 and input paths, including aliases', async t => {
  const dir = await tempDir(t);
  const folder = path.join(dir, 'images');
  await mkdir(folder);
  const image = path.join(folder, 'source.png');
  await writeFile(image, 'original');
  const alias = path.join(dir, 'alias');
  await symlink(folder, alias, process.platform === 'win32' ? 'junction' : 'dir');
  const hardLink = path.join(dir, 'hard-link.png');
  await link(image, hardLink);
  const outputs = [image, path.join(alias, 'source.png'), hardLink];
  if (process.platform === 'win32') outputs.push(path.join(folder, 'SOURCE.PNG'));
  for (const out of outputs) {
    const result = runCli([image, '-o', out]);
    assert.equal(result.status, 2, result.stderr);
    assert.equal(result.stderr.trim(), 'Output path must differ from the input image');
  }
  assert.equal(await readFile(image, 'utf8'), 'original');
});
test('rejects directories as MP4 or poster outputs', async t => {
  const dir = await tempDir(t);
  const image = path.join(dir, 'source.png');
  await writeFile(image, 'image');
  for (const [option, name] of [['-o', 'clip.mp4'], ['--poster', 'poster']]) {
    const out = path.join(dir, name);
    await mkdir(out);
    const result = runCli([image, option, out]);
    assert.equal(result.status, 2, result.stderr);
    assert.equal(result.stderr.trim(), `Output path is a directory: ${out}`);
  }
});
test('prints one JSON object for file validation and parser failures', async t => {
  const missing = path.join(await tempDir(t), 'missing.png');
  for (const [args, error] of [
    [[missing], `Input image does not exist or is not a file: ${missing}`],
    [['--bogus'], 'Invalid argument: --bogus']
  ]) {
    const result = runCli([...args, '--json']);
    assert.equal(result.status, 2, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), { ok: false, error });
    assert.equal(result.stderr.trim(), error);
  }
});
test('browser candidates and GPU flags', async () => {
  assert.equal(await findBrowser(['definitely-missing-browser']), null);
  assert.deepEqual(browserFlags('default'), []);
  assert.ok(browserFlags('swiftshader').includes('--use-angle=swiftshader'));
});
test('skips directories in an explicit browser candidate list', async t => {
  const dir = await tempDir(t);
  assert.equal(await findBrowser([dir, process.execPath]), process.execPath);
});
test('rejects a directory or missing file in HOLOREEL_BROWSER', async t => {
  const dir = await tempDir(t);
  const previous = process.env.HOLOREEL_BROWSER;
  t.after(() => {
    if (previous === undefined) delete process.env.HOLOREEL_BROWSER;
    else process.env.HOLOREEL_BROWSER = previous;
  });
  for (const candidate of [dir, path.join(dir, 'missing.exe')]) {
    process.env.HOLOREEL_BROWSER = candidate;
    await assert.rejects(findBrowser(), {
      exitCode: 3, message: `HOLOREEL_BROWSER does not point to a browser executable: ${candidate}`
    });
  }
});
test('serves the input image only with the server token and disables caching', async t => {
  const image = path.join(await tempDir(t), 'source.png');
  await writeFile(image, 'image');
  const server = await startServer(image);
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  const origin = `http://127.0.0.1:${server.address().port}`;
  assert.match(server.inputToken, /^[\da-f]{32}$/);
  for (const route of ['/input', '/input/invalid']) {
    assert.equal((await fetch(origin + route)).status, 404);
  }
  const response = await fetch(`${origin}/input/${server.inputToken}`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(await response.text(), 'image');
});
