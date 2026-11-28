# Licenses & Asset Provenance

## Project code

All original SatisfyLoop source code in this repository is provided under the **MIT License** unless otherwise noted.

Copyright (c) 2026 SatisfyLoop contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Audio

- **No external copyrighted audio files are included.**
- All music, ambient layers, and sound effects are generated procedurally at runtime using the Web Audio API (oscillators, filters, envelopes, noise buffers, convolution reverb).
- If a user loads their own external audio in a future extension, they are responsible for ensuring the audio is licensed appropriately (e.g., CC0/public domain) and documenting that license.

## Visuals

- **No AI-generated video or images are included.**
- All visuals are rendered live from code using Canvas 2D drawing and procedural animation/physics.

## Third-party libraries

Runtime/build dependencies declared in `package.json`:

| Package | License | Use |
|---|---:|---|
| react | MIT | UI framework |
| react-dom | MIT | React DOM renderer |
| vite | MIT | Build/dev tool |
| @vitejs/plugin-react | MIT | Vite React plugin |

Optional runtime-loaded CDN asset (not bundled by default):

| Asset | License | Use |
|---|---:|---|
| @ffmpeg/ffmpeg, @ffmpeg/util, @ffmpeg/core | MIT/LGPL-2.1+ (per upstream packages; verify upstream license files before redistribution) | Optional in-browser MP4 conversion, loaded on demand |

> Note: If you redistribute ffmpeg.wasm binaries/assets yourself, include their upstream license notices and comply with their terms.

## Fonts/media

- No bundled third-party font files or media assets. The UI uses system fonts.
