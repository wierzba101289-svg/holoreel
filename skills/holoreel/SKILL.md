---
name: holoreel
description: Render a vertical MP4 clip (1080x1920, 3-15 s, looping) of a holographic 3D card from one image with the holoreel CLI. Use when the user wants a reel, short, story, or vertical video of a card, cover, album art, screenshot, poster, or collectible card, or asks for a "holographic" or "holo" card clip made from a PNG or JPEG. Also use when they ask to run, debug, or check holoreel.
---

# holoreel

holoreel is a Node CLI that turns one PNG or JPEG into a looping vertical MP4 with a holographic card. It renders in the user's installed Chrome or Edge. It needs no ffmpeg, no API keys, and no network.

Run it from the holoreel repository folder as `node bin/holoreel.js`, or as `holoreel` if the user ran `npm link`. The package is not on npm, so do not run `npx holoreel`. If the folder is missing, ask the user where they cloned it. The clone URL is https://github.com/wierzba101289-svg/holoreel and it needs `npm install` once.

## Steps

1. Check the setup once per session:
   `node bin/holoreel.js --doctor`
   It prints `OK` or `FAIL` lines for the browser, WebGL2, H.264, and a test frame. Exit code 0 means ready. If it fails, go to "When it fails".
2. Render with machine-readable output:
   `node bin/holoreel.js <image> -o <clip.mp4> --json --verify`
   Add `--poster <file.png>` for a still of the middle frame and `--title "<text>"` for a caption under the card. `--seconds <3-15>` sets the length (default 8). `--seed <integer>` changes the animation, so use a new seed for another take.
3. Read stdout, which holds one JSON object, and the exit code.
   - Success: `ok` is `true`, `out` is the MP4 path, and `decodedFrames` equals `frames` (seconds x 30). Tell the user the path, length, and size in `bytes`.
   - Failure: `ok` is `false` and `error` holds the reason.

Check before rendering: the image is a PNG or JPEG of at most 50 MB, and the output folder already exists. holoreel does not create folders.

## Exit codes

| Code | Meaning | What to do |
| --- | --- | --- |
| 0 | Success | Report the result. |
| 1 | Error or interrupted | Read `error`, and retry with `--gl swiftshader` if it mentions WebGL or GL. |
| 2 | Wrong usage | Fix the arguments: image extension, `--seconds` between 3 and 15 whole seconds, existing output folder. |
| 3 | No Chrome or Edge | Ask for the browser path and set `HOLOREEL_BROWSER` to it, or ask the user to install Chrome or Edge. |
| 4 | No H.264 encoder | The browser build lacks H.264. Ask for another Chrome or Edge path and set `HOLOREEL_BROWSER` to it. |
| 5 | Over 300 seconds | Retry with a smaller `--seconds`, or with another `--gl` backend. |

## When it fails

- WebGL2 fails in `--doctor`, or rendering is slow on a machine without a GPU: add `--gl swiftshader`, or set `HOLOREEL_GL=swiftshader` for every run. `--gl angle` is the other alternative.
- `externalRequests` above 0 in the result means the page tried to reach the network and the browser blocked it. The clip is still valid. Mention it to the user.
- A `.part` file next to the output means an earlier run was cut off. Delete it and render again.

## Limits

- One input image per clip, PNG or JPEG only.
- Length 3 to 15 whole seconds, 1080x1920 at 30 fps, MP4 (H.264) only.
- One template, `holo`. There are no other styles, sizes, or formats.
- To combine several images, render each clip separately. holoreel does not join them.
