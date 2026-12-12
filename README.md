# SatisfyLoop

SatisfyLoop is a single-page, browser-based creative coding app that generates oddly satisfying animation videos using real-time physics and procedural audio. Every frame is rendered live from code, and all sound is synthesized with the Web Audio API.

## Features

- **9 built-in scenes**: Bouncing Balls & Pegs, Plinko Chimes, Rotating Rings, Domino Chain, Kinetic Sand Flow, Gear & Pendulum Waves, Morphing Shapes, Marble Run, and Waterfall & Pool.
- **400 animation presets** across 20 subjects, with searchable, animated subject-and-treatment previews plus lighting, speed, gravity, and density variations.
- **Cinematic 3D rendering**: all 20 animation-library subjects use real WebGL geometry, perspective, PBR-style materials, environment reflections, soft shadows, and subject-specific motion. Collision-heavy subjects use fixed-step rigid-body physics for gravity, momentum, and impacts; pendulums use damped motion, while water and kinetic sand use propagating wave simulations. 4K exports composite a balanced 1080p 3D render into the selected output size.
- **Deterministic seeds**: same seed + settings = same simulation.
- **Procedural audio**: collision-triggered notes mapped to musical scales, synth instrument presets, ambient pad, ASMR clicks/whooshes, master compressor/limiter/reverb.
- **Recording/export**: `canvas.captureStream(60)` + `MediaRecorder` with mixed audio. High-bitrate WebM export (Shorts/1080p ~16 Mbps, 4K ~35 Mbps), VP9/Opus preferred with fallbacks.
- **Responsive UI**: phone/tablet-friendly single-column layout, touch-sized controls, safe-area padding, and no horizontal overflow.
- **Presets**: 1080p (16:9), 4K (16:9), 1080x1920 Shorts (9:16).
- **Duration control**: 20–30s recommended for Shorts (default 30s), plus longer options for landscape videos. Batch and scheduled automation clamp Shorts to 20–30s.
- **Auto thumbnail**: captures the most interesting frame during recording and exports a 1280×720 YouTube thumbnail.
- **First-frame hooks**: on-canvas text hooks like “Wait for the ending…” are recorded into the first 1.8 seconds and used on thumbnails.
- **Custom thumbnails**: choose a JPG/PNG, or let the app use the generated hook frame. `thumbnails.set` uploads it; queued retries handle Shorts that are still processing.
- **Audio Library support**: download any free YouTube Audio Library track and mix it into the recording locally, or use the copyright-safe **Nostalgia Vibe** synth preset.
- **Optional MP4 conversion**: in-browser `ffmpeg.wasm` (loaded on demand from CDN).
- **YouTube upload**: OAuth 2.0 + YouTube Data API v3 resumable upload, with editable metadata templates.
- **Animation-first generation**: Randomize, batch recording, and scheduled uploads prioritize the 400 animation presets; batches avoid repeating a preset within the batch, and scheduled uploads use unused presets first.
- **Animation-matched metadata**: generated titles, descriptions, tags, and hooks describe the selected animation instead of an unrelated viral idea.
- **Auto-Generate & Batch mode**: hands-free random animation generation and queued preset exports, including one-click **Upload 24 Shorts Now**.
- **Persistent scheduled automation**: one unique Short every 30 minutes during a 12-hour window (up to 24/day), saved in local storage and resumed after browser restarts. The included Windows task opens `?autohourly=1` on that schedule and pauses after upload errors.
- **OAuth token caching**: avoids repeated consent prompts until the token expires.
- **Keyboard shortcuts**: `Space` pause/play, `R` record/stop, `N` new seed.

> **Quota note:** each YouTube upload costs ~1,600 API units. 24 uploads/day needs ~38,400 units, while a default project allows only 10,000 (~6 uploads/day). Request a quota increase for full automation.

## Tech

- React + Vite (UI)
- HTML5 Canvas 2D (rendering)
- Custom fixed-timestep deterministic physics/helpers (60 FPS simulation)
- Web Audio API (procedural music/SFX)
- MediaRecorder API (recording)
- Optional ffmpeg.wasm (MP4 conversion)

## Setup

### Prerequisites

- Node.js 18+ (recommended 20+)
- npm

### Install

```bash
npm install
```

### Run (development)

```bash
npm run dev
```

Open the local URL printed by Vite (usually `http://localhost:5173`).

### Build

```bash
npm run build
```

### Preview production build

```bash
npm run preview
```

### Windows scheduled uploads (optional)

Run this once from PowerShell in the project folder to register a daily task that opens the app every 30 minutes from 06:00 to 18:00 local time:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\schedule-hourly.ps1
```

The task opens `https://btechguyindia.github.io/satisfyloop/?autohourly=1` every 30 minutes. Override the defaults with `-StartTime "06:00"`, `-WindowHours 12`, or `-IntervalMinutes 30`. Keep the Windows user session signed in and the PC awake. Before the first scheduled run, enter your YouTube OAuth Client ID in the app and click **Authorize YouTube Uploads**. Google access tokens expire, so this cannot grant permanent unattended access; renewed consent may be needed. YouTube quota or other upload errors pause automation until you restart it in the app.

## Offline behavior

Core generation, audio, rendering, and WebM recording work offline after the app is loaded/built and assets are available. The optional MP4 conversion uses `ffmpeg.wasm` loaded from a CDN on first use, so it requires internet unless you self-host those assets.

## Recording notes

- Click/tap once to enable audio (browser autoplay policy).
- Recording captures the canvas at the selected resolution and mixes audio from the Web Audio graph.
- For long recordings (10+ minutes), MediaRecorder chunks are collected via `timeslice` to reduce memory pressure.
- If VP9/Opus is unsupported, the recorder falls back to other supported WebM codecs.

## YouTube API setup

SatisfyLoop can upload directly to YouTube from the browser using OAuth 2.0 and the YouTube Data API v3.

### 1. Create a Google Cloud project

1. Go to [Google Cloud Console](https://console.cloud.google.com/).
2. Create a new project (or select an existing one).
3. Enable **YouTube Data API v3** for the project:
   - APIs & Services → Library → search "YouTube Data API v3" → Enable.

### 2. Configure OAuth consent screen

1. APIs & Services → OAuth consent screen.
2. Choose **External** (for personal/testing use) unless you have a Workspace internal app.
3. Fill in app name, support email, and developer contact.
4. Add scope: `https://www.googleapis.com/auth/youtube.upload`.
5. Add your Google account as a **Test user** while the app is in testing mode.
6. Save.

### 3. Create OAuth Client ID

1. APIs & Services → Credentials → Create Credentials → **OAuth client ID**.
2. Application type: **Web application**.
3. Add Authorized JavaScript origins:
   - `http://localhost:5173` (Vite dev)
   - Any production origin where you host SatisfyLoop
4. Create and copy the Client ID (looks like `xxxx.apps.googleusercontent.com`).

### 4. Use in SatisfyLoop

1. Open SatisfyLoop.
2. In the **YouTube Upload** panel, paste your OAuth Client ID.
3. Record a video.
4. Edit the generated title/description/tags.
5. Choose privacy, category, and "Made for kids" setting.
6. Click **Upload to YouTube** and grant consent.

### Important verification note

Unverified Google API projects in testing mode may upload videos as **private** and can have restricted quota/audience until the app is verified/audited. For public uploads at scale, complete Google's OAuth verification and YouTube API compliance/audit requirements as applicable.

### Manual fallback

If you don't want to configure API access, use **Download Video** + **Copy Metadata** and upload manually in YouTube Studio.

### YouTube Audio Library music

SatisfyLoop cannot download tracks from YouTube Audio Library for you (there is no public API for it), but you can use the **full library** safely:

1. Open YouTube Studio → **Audio Library**.
2. Download a free track you like (e.g. **Spring In My Step** for a nostalgic vibe).
3. In SatisfyLoop → **Audio**, choose that file as the backing track and set its level.
4. The track is decoded and mixed into the recording locally; nothing is uploaded to this app.
5. The track name is added to the generated description. If you prefer, clear the track name field.

For a synthesized alternative with no file download, click **Nostalgia Vibe (copyright-safe)**.

### Custom thumbnails

Auto thumbnails are generated as 1280×720 JPEGs with the first-frame hook. To override one, choose a JPG/PNG in the **YouTube Upload** panel. YouTube sometimes applies Shorts thumbnails only after processing finishes, so failed/early thumbnail uploads are queued and retried automatically while the app is open.

## Determinism

- All simulation randomness uses a seeded PRNG (`seed` field).
- Physics runs on a fixed 60 FPS timestep.
- Reusing the same seed, scene, palette, resolution, and simulation settings reproduces the same animation behavior.

## 10 Extra Scene Ideas

1. **Newton's Cradle Glow** — A row of pendulum balls with energy transfer, soft bloom, and chord arpeggios on impacts.
2. **Bubble Pop Symphony** — Rising bubbles merge/pop at tuned pitches with shimmering caustics.
3. **Magnetic Ferrofluid** — Particle spikes reacting to moving magnetic points with bassy pulses.
4. **Rain on Glass** — Droplets slide, merge, and trigger tiny bell tones; loopable ambient rain.
5. **Spiral Conveyor** — Balls roll along spiraling tracks through gates that play scale steps.
6. **Stacking Blocks Zen** — Soft blocks drop and settle into perfect stacks with muted thuds.
7. **Laser Mirror Maze** — Beams bounce off rotating mirrors, hitting targets that trigger notes.
8. **Water Ripple Chimes** — Droplets hit a pool surface; ripple intersections map to pentatonic notes.
9. **Pendulum Paint** — Phase-aligned pendulums draw evolving symmetric trails with ambient pads.
10. **Clockwork Escapement** — Precision gears and escapement ticks with mechanical ASMR and metallic tones.

## Viral Ideas catalog

The app includes a 290-entry viral idea catalog built from trend research (`scripts/viral-ideas-raw.txt`). Each idea stores the original title, channel, subscriber count, view multiplier, views, and age, plus a derived category and "heat" score.

- Open **Viral Ideas** in the sidebar to search/filter by category and pick an idea, or leave it on **Auto** so every new video (manual, batch, or hourly) gets a fresh hot idea.
- Titles, descriptions, and tags are rewritten into original hook-style titles (e.g. "Guess the Song Before the Last Ball Drops 🎵 #Shorts") instead of the generic `Scene #N - Palette Scale` format. No competitor title is copied verbatim.
- Each idea also supplies a first-frame hook. Toggle it in **Viral Ideas**, or type a custom hook; blank uses the auto hook for that idea/seed.
- To refresh the catalog after editing the raw research file: `node scripts/gen-viral-ideas.cjs`.

### Retitle pack for existing uploads

- Run `npm run retitle-pack` to regenerate `scripts/retitle-pack.csv` and `scripts/retitle-pack.md`.
- The pack contains 12 hook-first replacement titles with first-frame hooks, best-match scenes, descriptions, and tags. Row 1 is mapped to the known `Plinko Chimes #2 - Aurora Pentatonic` title; fill in the other old titles from YouTube Studio before applying manually.
- To apply it automatically, open **YouTube Upload**, enter your OAuth Client ID with YouTube Data API v3 enabled, and click **Retitle First 12 Uploads**. The app fetches your 12 oldest uploads, shows a confirmation preview, then updates titles, descriptions, and tags. This requires the broader `youtube` OAuth scope; uploads continue to work afterwards.

## Project structure

```text
satisfyloop/
  index.html
  package.json
  vite.config.js
  README.md
  LICENSES.md
  src/
    main.jsx
    App.jsx
    styles.css
    engine/
      fixedTimestep.js
      physics.js
      renderer.js
    audio/
      audioEngine.js
      instruments.js
      noise.js
    scenes/
      index.js
      BouncingBalls.js
      Plinko.js
      RotatingRings.js
      DominoChain.js
      KineticSand.js
      GearPendulum.js
      MorphingShapes.js
      MarbleRun.js
      ViralScenes.js
    recording/
      recorder.js
      thumbnail.js
      overlay.js
      ffmpegExport.js
    youtube/
      youtube.js
      metadata.js
    ideas/
      viralIdeas.js
      viralIdeasData.js
    utils/
      rng.js
      palettes.js
      scales.js
      presets.js
      color.js
  scripts/
    gen-viral-ideas.cjs
    gen-retitle-pack.mjs
    retitle-pack.csv
    retitle-pack.md
    viral-ideas-raw.txt
    schedule-hourly.ps1
```
