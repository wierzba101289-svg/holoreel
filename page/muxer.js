import {
  BufferSource, BufferTarget, EncodedPacket, EncodedPacketSink,
  EncodedVideoPacketSource, Input, MP4, Mp4OutputFormat, Output
} from 'mediabunny';

export async function createMuxer(fps) {
  // MP4 finalization can rewrite earlier bytes. Transfer the finalized buffer in order.
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target });
  const source = new EncodedVideoPacketSource('avc');
  output.addVideoTrack(source, { frameRate: fps });
  await output.start();
  return {
    addChunk(chunk, metadata) {
      return source.add(EncodedPacket.fromEncodedChunk(chunk), metadata);
    },
    async finalize() {
      await output.finalize();
      return new Uint8Array(target.buffer);
    }
  };
}

export async function countDecodedFrames(bytes) {
  const input = new Input({ source: new BufferSource(bytes), formats: [MP4] });
  let decoder, decoderError, wakeDecoder;
  let frames = 0;
  try {
    const track = await input.getPrimaryVideoTrack();
    const config = await track?.getDecoderConfig();
    if (!config) throw Error('Could not read the MP4 video decoder configuration');
    decoder = new VideoDecoder({
      output(frame) {
        frame.close();
        frames++;
      },
      error(error) {
        decoderError = error;
        wakeDecoder?.();
      }
    });
    decoder.configure(config);
    for await (const packet of new EncodedPacketSink(track).packets()) {
      if (decoderError) throw decoderError;
      decoder.decode(packet.toEncodedVideoChunk());
      if (decoder.decodeQueueSize > 8) {
        await new Promise(resolve => {
          wakeDecoder = resolve;
          decoder.addEventListener('dequeue', resolve, { once: true });
        });
        wakeDecoder = undefined;
      }
    }
    if (decoderError) throw decoderError;
    await decoder.flush();
    return frames;
  } finally {
    if (decoder && decoder.state !== 'closed') decoder.close();
    input.dispose();
  }
}
