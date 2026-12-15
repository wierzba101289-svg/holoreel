import { EXIT } from './cli.js';
import { withBrowser } from './render.js';

export async function doctor(report = console.error, { gl } = {}) {
  let browserFound = false;
  try {
    const result = await withBrowser({
      gl,
      onBrowser(version, executable) {
        browserFound = true;
        report(`OK Browser: ${version} (${executable})`);
      }
    }, page => page.evaluate(() => window.runDoctor()));
    report(result.glRenderer ? 'OK WebGL2' : `FAIL WebGL2: ${result.glError}`);
    report(result.glRenderer ? `OK GL renderer: ${result.glRenderer}` : 'FAIL GL renderer: unavailable');
    report(result.codec ? `OK H.264: ${result.codec}` : 'FAIL H.264: no supported encoder');
    report(result.bytes
      ? `OK 1080x1920 frame encode: ${result.bytes} bytes`
      : `FAIL 1080x1920 frame encode: ${result.encodeError || 'encoder or WebGL2 unavailable'}`);
    if (!result.codec) return EXIT.noH264;
    return result.glRenderer && result.bytes ? EXIT.success : EXIT.failure;
  } catch (error) {
    report(`FAIL ${browserFound ? 'Diagnostics' : 'Browser'}: ${error.message}`);
    return error.exitCode ?? EXIT.failure;
  }
}
