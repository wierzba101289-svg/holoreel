# holoreel

holoreel turns one PNG or JPEG into a vertical MP4 of a holographic 3D card: 1080x1920, 30 fps, H.264, 3 to 15 seconds, looping.

[![holoreel demo: a holographic card](demo/poster.png)](demo/holoreel-demo.mp4)

## Quick start

```bash
git clone https://github.com/wierzba101289-svg/holoreel
cd holoreel && npm install
node bin/holoreel.js my-image.png -o my-reel.mp4
```

Run `npm link` once if you want a `holoreel` command instead of `node bin/holoreel.js`. The package is not published to npm.

## Requirements

- Node.js 22.12 or newer.
- Google Chrome or Microsoft Edge, installed. holoreel renders in your browser, so it needs no ffmpeg, no API keys, and no network access while rendering.

## Usage

```bash
holoreel <image.png|jpg|jpeg> [options]
holoreel --doctor [--gl <default|angle|swiftshader>]
holoreel --help | --version
```

| Option | Description |
| --- | --- |
| `-o <file>` | Output path. Default: `<image>.holoreel.mp4` in the current folder. |
| `--poster <file.png>` | Also save a PNG of the middle frame. Must differ from the input and the MP4. |
| `--title <text>` | Add a title under the card. |
| `--seconds <3-15>` | Clip length in whole seconds. Default: 8. |
| `--seed <integer>` | Animation seed. Default: 1. |
| `--template <holo>` | Template. `holo` is the only one. |
| `--gl <default\|angle\|swiftshader>` | Graphics backend. Default: `default`, or the value of `HOLOREEL_GL` (`angle` or `swiftshader`). |
| `--headful` | Show the browser window. |
| `--json` | Print a JSON result on stdout. |
| `--verify` | Decode the finished MP4 and check its frame count. |
| `--doctor` | Check the browser, WebGL2, and H.264 encoding. Takes `--gl` and no other option. |
| `--help` | Show help. |
| `--version` | Show the installed version. |

The input image must be at most 50 MB, and the output folder must already exist.

### JSON output

With `--json`, stdout holds one JSON object and the progress messages are turned off.

On success:

| Field | Meaning |
| --- | --- |
| `ok` | `true`. |
| `out` | Absolute path of the MP4. |
| `poster` | Absolute path of the PNG. Present only with `--poster`. |
| `frames`, `seconds` | Frame count and clip length. |
| `bytes`, `sha256` | Size and SHA-256 of the MP4. |
| `codec` | H.264 codec string that was used. |
| `decodedFrames` | Frames counted after decoding. Present only with `--verify`. |
| `glRenderer` | WebGL renderer the browser reported. |
| `browser`, `browserVersion` | Path and version of the browser used. |
| `externalRequests` | Network requests the browser blocked. Expected: 0. |
| `totalMs` | Total time in milliseconds. |

On failure: `{"ok":false,"error":"..."}`, and the same message goes to stderr.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Success. |
| 1 | Error, or interrupted with Ctrl+C. |
| 2 | Wrong usage: bad option, bad value, missing image, or missing output folder. |
| 3 | Chrome or Edge not found. |
| 4 | H.264 encoding is unavailable in the browser. |
| 5 | The render ran longer than 300 seconds. |

## Troubleshooting

Start with `holoreel --doctor`. It reports the browser, WebGL2, the GL renderer, H.264 support, and whether it can encode a 1080x1920 frame.

- **Exit code 3.** Set `HOLOREEL_BROWSER` to the full path of a Chrome or Edge executable. An invalid path in `HOLOREEL_BROWSER` also returns exit code 3. Without it, holoreel looks in the usual install locations on Windows, macOS, and Linux.
- **WebGL2 fails or the render is very slow on a machine without a GPU.** Use the software renderer: `--gl swiftshader`, or set `HOLOREEL_GL=swiftshader`. Try `--gl angle` if the default backend fails.
- **Exit code 4.** The browser has no H.264 encoder. Point `HOLOREEL_BROWSER` at another Chrome or Edge install and run `--doctor` again.
- **Exit code 5.** The render did not finish within 300 seconds. Lower `--seconds`, or try another `--gl` backend.

## Use with AI agents

The repository ships an agent skill at `skills/holoreel/SKILL.md`. It tells a coding agent to run `--doctor` first, render with `--json --verify`, and read the exit code.

It is also packaged as a Claude Code plugin (`.claude-plugin/plugin.json`). To install it from this repository:

```
/plugin install holoreel --marketplace wierzba101289-svg/holoreel
```

The plugin adds the skill only. The CLI still runs from a clone, so clone the repository and run `npm install` as shown above.

To load it from a local clone instead:

```bash
claude --plugin-dir ./holoreel
```

## How it works

holoreel starts a local web server on 127.0.0.1 that serves your image and a small page, then opens that page in headless Chrome or Edge. The page draws the card with three.js at 1080x1920 and encodes each frame with the browser's WebCodecs H.264 encoder. Mediabunny packs the frames into an MP4, and the CLI writes the file to disk in verified chunks. The browser blocks every request that does not go to the local server. The motion is periodic over the clip length, so the clip loops without a visible seam.

## Development

```bash
npm install
npm test
```

`npm test` runs the unit tests and needs no browser. The end-to-end scripts need Chrome or Edge:

```bash
npm run t2   # export
npm run t3   # CLI
npm run t4   # file transfer
npm run t5   # frame checks
```

## License

MIT, see [LICENSE](LICENSE). The dependency Mediabunny is licensed under MPL-2.0 and is used without modification.
