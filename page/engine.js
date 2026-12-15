import * as THREE from 'three';
import { countDecodedFrames, createMuxer } from './muxer.js';
import holo from './templates/holo.js';

const width = 1080;
const height = 1920;
const fps = 30;
const profiles = ['avc1.640028', 'avc1.4d0028', 'avc1.42e028'];
const templates = { [holo.name]: holo };

function mulberry32(seed) {
  let state = seed | 0;
  const stream = Math.imul(Math.floor(seed / 4294967296), 0x9e3779b1);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let bits = Math.imul(state ^ (state >>> 15), state | 1) ^ stream;
    bits ^= bits + Math.imul(bits ^ (bits >>> 7), bits | 61);
    return ((bits ^ (bits >>> 14)) >>> 0) / 4294967296;
  };
}

async function findEncoderConfig() {
  if (typeof VideoEncoder === 'undefined') return null;
  for (const codec of profiles) {
    const config = { codec, width, height, bitrate: 8_000_000, framerate: fps, avc: { format: 'avc' } };
    try {
      if ((await VideoEncoder.isConfigSupported(config)).supported) return config;
    } catch { /* Try the next profile. */ }
  }
  return null;
}

function createRenderer() {
  const canvas = document.createElement('canvas');
  document.body.append(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  return renderer;
}

function rendererName(renderer) {
  const gl = renderer.getContext();
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  return gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
}

async function loadTexture(inputToken) {
  const response = await fetch(`/input/${inputToken}`);
  if (!response.ok) throw Error('Could not read input image');
  const blob = await response.blob();
  let bitmap;
  try {
    bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    throw Error('Could not decode image');
  }
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 4096 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return { texture, imageAspect: bitmap.width / bitmap.height };
  } finally {
    bitmap.close();
  }
}

async function encode(canvas, config, frames, drawFrame, onProgress) {
  const muxer = await createMuxer(fps);
  let pending = Promise.resolve();
  let encoderError;
  const encoder = new VideoEncoder({
    output(chunk, metadata) {
      pending = pending.then(() => muxer.addChunk(chunk, metadata)).catch(error => {
        encoderError ??= error;
      });
    },
    error(error) {
      encoderError ??= error;
    }
  });
  try {
    encoder.configure(config);
    let percent = 10;
    for (let i = 0; i < frames; i++) {
      if (encoderError) throw encoderError;
      const readback = drawFrame(i / fps, i);
      if (readback) await readback;
      const timestamp = Math.round(i * 1e6 / fps);
      const frame = new VideoFrame(canvas, {
        timestamp,
        duration: Math.round((i + 1) * 1e6 / fps) - timestamp,
        colorSpace: { primaries: 'bt709', transfer: 'iec61966-2-1', matrix: 'rgb', fullRange: true }
      });
      try {
        encoder.encode(frame, { keyFrame: i % 60 === 0 });
      } finally {
        frame.close();
      }
      if (encoder.encodeQueueSize > 4) await encoder.flush();
      await pending;
      if (onProgress && (i + 1) * 100 >= percent * frames) {
        await onProgress(percent);
        percent += 10;
      }
    }
    if (encoderError) throw encoderError;
    await encoder.flush();
    await pending;
    if (encoderError) throw encoderError;
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
  return muxer.finalize();
}

async function sha256(data) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function sendOutput(bytes, output) {
  const hash = await sha256(bytes);
  // Use several acknowledged writes even for a small clip.
  const chunkSize = Math.min(512 * 1024, Math.ceil(bytes.length / 3));
  for (let offset = 0, sequence = 0; offset < bytes.length; offset += chunkSize, sequence++) {
    const part = bytes.subarray(offset, offset + chunkSize);
    let binary = '';
    for (let i = 0; i < part.length; i += 8192) {
      binary += String.fromCharCode(...part.subarray(i, i + 8192));
    }
    if (await window.writeChunk(output, btoa(binary), sequence) !== sequence + 1) throw Error('Invalid transfer acknowledgement');
  }
  return hash;
}

function measureFrame(index, pixels) {
  let white = 0, red = 0, green = 0, blue = 0;
  const hueCounts = new Uint32Array(12);
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
    if (r >= 250 && g >= 250 && b >= 250) white++;
    red += r;
    green += g;
    blue += b;

    const value = Math.max(r, g, b);
    const chroma = value - Math.min(r, g, b);
    if (value >= 0.25 * 255 && chroma >= 0.35 * value) {
      // HSV hue in units of 60 degrees, with two bins per unit.
      const hue = value === r ? (g - b) / chroma
        : value === g ? 2 + (b - r) / chroma
        : 4 + (r - g) / chroma;
      hueCounts[Math.floor(hue * 2 + 12) % 12]++;
    }
  }
  const count = pixels.length / 4;
  return {
    index,
    whiteRatio: white / count,
    meanLuma: (0.2126 * red + 0.7152 * green + 0.0722 * blue) / (count * 255),
    hueBins: hueCounts.filter(pixelsInBin => pixelsInBin >= 0.02 * count).length
  };
}

async function capturePoster(canvas) {
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob?.size) throw Error('Could not encode the poster PNG');
  return new Uint8Array(await blob.arrayBuffer());
}

window.run = async ({ inputToken, seconds, seed, template, title, verify, debugHashes, posterFrame, progress }) => {
  let renderer, texture;
  try {
    const input = await loadTexture(inputToken);
    texture = input.texture;
    const config = await findEncoderConfig();
    if (!config) return { ok: false, code: 4, message: 'H.264 encoding is unavailable' };
    renderer = createRenderer();
    const glRenderer = rendererName(renderer);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 100);
    camera.position.z = 5;
    const activeTemplate = templates[template];
    await activeTemplate.setup({
      THREE, renderer, scene, camera, width, height, fps, seconds, texture,
      imageAspect: input.imageAspect, title, rng: mulberry32(seed)
    });

    const selected = new Set(debugHashes);
    const frameHashes = {};
    const frameStats = [];
    const gl = renderer.getContext();
    const canvas = renderer.domElement;
    const frames = seconds * fps;
    let posterBytes;
    async function inspectFrame(i) {
      if (selected.has(i)) {
        const pixels = new Uint8Array(width * height * 4);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        frameStats.push(measureFrame(i, pixels));
        frameHashes[i] = await sha256(pixels);
      }
      if (i === posterFrame) posterBytes = await capturePoster(canvas);
    }

    const bytes = await encode(canvas, config, frames, (t, i) => {
      activeTemplate.frame(t, i);
      renderer.render(scene, camera);
      if (selected.has(i) || i === posterFrame) return inspectFrame(i);
    }, progress ? window.reportProgress : undefined);

    const result = { ok: true, frames, seconds, codec: config.codec, glRenderer };
    if (verify) {
      result.decodedFrames = await countDecodedFrames(bytes);
      if (result.decodedFrames !== frames) throw Error(`Decoded ${result.decodedFrames} frames, expected ${frames}`);
    }
    if (selected.size) Object.assign(result, { frameHashes, frameStats });
    result.sha256 = await sendOutput(bytes, 'mp4');
    if (posterBytes) result.posterSha256 = await sendOutput(posterBytes, 'poster');
    return result;
  } catch (error) {
    return { ok: false, code: error.name === 'NotSupportedError' ? 4 : 1, message: error.message };
  } finally {
    texture?.dispose();
    renderer?.dispose();
  }
};

window.runDoctor = async () => {
  let renderer;
  const result = {};
  try {
    try {
      renderer = createRenderer();
      result.glRenderer = rendererName(renderer);
    } catch (error) {
      result.glError = error.message;
    }
    const config = await findEncoderConfig();
    if (config) result.codec = config.codec;
    if (renderer && config) {
      try {
        const bytes = await encode(renderer.domElement, config, 1, () => {
          renderer.setClearColor(0x26395a);
          renderer.clear();
        });
        if (!bytes.length) throw Error('The encoder produced an empty MP4');
        result.bytes = bytes.length;
      } catch (error) {
        result.encodeError = error.message;
        if (error.name === 'NotSupportedError') result.codec = null;
      }
    }
    return result;
  } finally {
    renderer?.dispose();
  }
};
