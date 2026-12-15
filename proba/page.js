import * as THREE from 'three';
import { Output, Mp4OutputFormat, StreamTarget, EncodedVideoPacketSource, EncodedPacket } from 'mediabunny';

window.run = async ({ width, height, fps, frames }) => {
  const configs = ['avc1.640028', 'avc1.4d0028', 'avc1.42001f'];
  const base = { width, height, bitrate: 8_000_000, framerate: fps, avc: { format: 'avc' } };
  const supported = [];
  const probe = async codec => {
    try { const result = await VideoEncoder.isConfigSupported({ ...base, codec }); supported.push({ codec, supported: result.supported }); return result.supported; }
    catch { supported.push({ codec, supported: false }); return false; }
  };
  let codec;
  if (typeof VideoEncoder !== 'undefined') {
    for (const candidate of configs) if (await probe(candidate)) { codec = candidate; break; }
    if (!codec) for (const candidate of ['vp09.00.40.08', 'av01.0.08M.08']) await probe(candidate);
  } else for (const candidate of [...configs, 'vp09.00.40.08', 'av01.0.08M.08']) supported.push({ codec: candidate, supported: false });
  if (!codec) return { ok: false, reason: 'no-h264', supported };

  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height; document.body.append(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(width, height); renderer.outputColorSpace = THREE.SRGBColorSpace;
  const gl = renderer.getContext(); const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const glRenderer = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#10152e');
  const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 100); camera.position.z = 5;
  const textureCanvas = document.createElement('canvas'); textureCanvas.width = 512; textureCanvas.height = 768;
  const ctx = textureCanvas.getContext('2d'); const gradient = ctx.createLinearGradient(0, 0, 512, 768);
  gradient.addColorStop(0, '#ff6b95'); gradient.addColorStop(1, '#2947b3'); ctx.fillStyle = gradient; ctx.fillRect(0, 0, 512, 768);
  ctx.fillStyle = 'white'; ctx.font = 'bold 68px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('HOLOREEL', 256, 390);
  const texture = new THREE.CanvasTexture(textureCanvas); texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.ShaderMaterial({ uniforms: { map: { value: texture }, time: { value: 0 } }, vertexShader: 'varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}', fragmentShader: 'uniform sampler2D map; uniform float time; varying vec2 vUv; void main(){vec4 c=texture2D(map,vUv); float s=pow(max(0.0,1.0-abs(vUv.x+vUv.y-1.0-0.5*sin(time))),12.0); gl_FragColor=vec4(c.rgb+vec3(s*0.35),c.a);\n#include <colorspace_fragment>\n}' });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 2.55), material); scene.add(plane);
  const target = new StreamTarget(new WritableStream({ async write({ data, position }) {
    for (let i = 0; i < data.length; i += 512 * 1024) {
      const part = data.subarray(i, i + 512 * 1024); let binary = '';
      for (let j = 0; j < part.length; j += 8192) binary += String.fromCharCode(...part.subarray(j, j + 8192));
      await window.writeChunk(btoa(binary), position + i);
    }
  }}));
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target });
  const source = new EncodedVideoPacketSource('avc'); output.addVideoTrack(source, { frameRate: fps }); await output.start();
  let pending = Promise.resolve(), encoderError;
  const encoder = new VideoEncoder({ output(chunk, metadata) { const packet = EncodedPacket.fromEncodedChunk(chunk); pending = pending.then(() => source.add(packet, metadata)); }, error(error) { encoderError = error; } });
  encoder.configure({ ...base, codec });
  let renderMs = 0, encodeMs = 0;
  for (let i = 0; i < frames; i++) {
    let start = performance.now(); const time = i / fps; plane.rotation.y = Math.sin(time) * 0.4; plane.rotation.z = Math.sin(time * 0.7) * 0.08; material.uniforms.time.value = time; renderer.render(scene, camera); renderMs += performance.now() - start;
    start = performance.now();
    const frame = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round((i + 1) * 1e6 / fps) - Math.round(i * 1e6 / fps), colorSpace: { primaries: 'bt709', transfer: 'iec61966-2-1', matrix: 'rgb', fullRange: true } });
    encoder.encode(frame, { keyFrame: i % 30 === 0 }); frame.close();
    if (encoder.encodeQueueSize > 4) await encoder.flush();
    await pending; if (encoderError) throw encoderError; encodeMs += performance.now() - start;
  }
  const start = performance.now(); await encoder.flush(); await pending; if (encoderError) throw encoderError; encoder.close(); await output.finalize(); encodeMs += performance.now() - start;
  renderer.dispose(); texture.dispose(); material.dispose();
  return { ok: true, glRenderer, codec, frames, width, height, fps, renderMsPerFrame: renderMs / frames, encodeMsPerFrame: encodeMs / frames };
};
