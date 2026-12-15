import path from 'node:path';

export const EXIT = { success: 0, failure: 1, usage: 2, noBrowser: 3, noH264: 4, timeout: 5 };

export function comparePath(file) {
  return process.platform === 'win32' ? file.toLowerCase() : file;
}

export const help = `Usage: holoreel <image.png|jpg|jpeg> [options]
       holoreel --doctor [--gl <default|angle|swiftshader>]
       holoreel --help | --version

  -o <file>                           Output path (default: <image>.holoreel.mp4)
  --poster <file.png>                 Save a PNG of the middle frame
  --title <text>                      Add a title
  --seconds <3-15>                    Clip length in whole seconds (default: 8)
  --seed <integer>                    Animation seed (default: 1)
  --template <holo>                   Template (default: holo)
  --gl <default|angle|swiftshader>    Graphics backend (default: default)
  --headful                           Show the browser window
  --json                              Print a JSON result
  --verify                            Decode the MP4 and check its frame count
  --doctor                            Check browser, WebGL2, and H.264 encoding
  --help                              Show this help
  --version                           Show the installed version`;

export function parseArgs(argv) {
  const glEnv = process.env.HOLOREEL_GL;
  const options = { seconds: 8, seed: 1, template: 'holo', title: '', headful: false, json: false, verify: false, debugHashes: [] };
  const doctorIndex = argv.indexOf('--doctor');
  let action, image;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (i === doctorIndex) continue;
    if (doctorIndex !== -1 && arg !== '--gl') throw Error('--doctor only accepts --gl');
    if (['--help', '--version'].includes(arg)) {
      if (argv.length !== 1) throw Error(`${arg} must be used alone`);
      action = arg.slice(2);
      break;
    }
    if (['--headful', '--json', '--verify'].includes(arg)) { options[arg.slice(2)] = true; continue; }
    const keys = {
      '-o': 'out', '--title': 'title', '--seconds': 'seconds', '--seed': 'seed',
      '--template': 'template', '--gl': 'gl', '--debug-hashes': 'debugHashes',
      '--poster': 'poster', '--poster-frame': 'posterFrame'
    };
    if (Object.hasOwn(keys, arg)) {
      if (++i >= argv.length || argv[i].startsWith('--') || argv[i] === '-o') throw Error(`Missing value for ${arg}`);
      options[keys[arg]] = argv[i]; continue;
    }
    if (arg.startsWith('-') || image) throw Error(`Invalid argument: ${arg}`);
    image = arg;
  }
  if (action) return { action };
  if (options.gl === undefined) {
    options.gl = 'default';
    if (glEnv?.trim()) {
      if (!['angle', 'swiftshader'].includes(glEnv)) throw Error('Invalid HOLOREEL_GL value');
      options.gl = glEnv;
    }
  }
  if (!['default', 'angle', 'swiftshader'].includes(options.gl)) throw Error('Invalid option value');
  if (doctorIndex !== -1) return { action: 'doctor', gl: options.gl };
  if (!image || !/\.(png|jpe?g)$/i.test(image)) throw Error('A PNG or JPEG image is required');
  options.image = path.resolve(image);
  options.out = path.resolve(options.out || `${path.basename(image, path.extname(image))}.holoreel.mp4`);
  options.seconds = Number(options.seconds); options.seed = Number(options.seed);
  if (!Number.isInteger(options.seconds) || options.seconds < 3 || options.seconds > 15 || !Number.isSafeInteger(options.seed) || options.template !== 'holo') throw Error('Invalid option value');
  const frames = options.seconds * 30;
  if (typeof options.debugHashes === 'string') {
    if (!/^\d+(,\d+)*$/.test(options.debugHashes)) throw Error('Invalid frame hashes');
    options.debugHashes = options.debugHashes.split(',').map(Number);
    if (options.debugHashes.some(n => !Number.isSafeInteger(n) || n >= frames)) throw Error('Invalid frame index');
  }
  if (options.posterFrame !== undefined) {
    if (!/^\d+$/.test(options.posterFrame) || Number(options.posterFrame) >= frames) {
      throw Error('Invalid poster frame index');
    }
    if (options.poster === undefined) throw Error('--poster-frame requires --poster');
    options.posterFrame = Number(options.posterFrame);
  }
  if (options.poster !== undefined) {
    options.poster = path.resolve(options.poster);
    options.posterFrame ??= Math.floor(frames / 2);
  }
  return options;
}
