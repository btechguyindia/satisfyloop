# SatisfyLoop server-side Shorts uploader

Runs without a browser after one-time consent. It uploads existing non-empty files from `output/shorts`, one every 30 minutes, 48 times per day.

## Commands

```powershell
npm run server-upload -- help
npm run server-upload -- login
npm run server-upload -- check
npm run server-upload -- status
npm run server-upload -- dry-run --slots 8
npm run server-upload -- upload-one
npm run server-upload -- run
npm run server-upload -- install-task
```

## One-time setup

1. In Google Cloud, enable **YouTube Data API v3**.
2. Create/choose an OAuth client. For a **web** client, add this redirect URI:
   `http://127.0.0.1:4179/callback`
   (An installed-app client can use `--installed` and needs no registered redirect.)
3. Run `npm run server-upload -- login`. Paste the client secret if asked, approve YouTube access in the browser, and return to the terminal.
4. Run `npm run server-upload -- check` to confirm the saved refresh token works.

Everything is stored locally in `.server-upload/` (already gitignored). Never commit that folder.

## Schedule

Defaults are in `.server-upload/config.json` after the first run:

- `startAt`: `06:00`
- `intervalMinutes`: `30`
- `dailyTarget`: `48`
- `privacyStatus`: `public` (change to `private`/`unlisted` if wanted)
- `allowRepeats`: `true` (after all existing files are used, cycles repeat with a new `Take N` title)
- `allowUnknownMedia`: `true` (if a file cannot be probed, it is still uploaded with a warning in the log; bad probes such as >3 min or non-vertical are skipped)

The daemon validates YouTube auth once at the start of each daily window, then silently refreshes the access token whenever it expires. No browser popups after `login`.

A new day begins at `startAt`. Slots are `startAt + n * intervalMinutes`. If the daemon starts mid-day, it uploads at the next slot and continues; the remaining slots for that day are fewer.

## Limits and safety

- If YouTube returns `uploadLimitExceeded`, daily quota, or another auth/limit error, the daemon stops cleanly. `state.json` keeps the failed slot and all pending slots; nothing is deleted.
- After the limit resets, run `npm run server-upload -- run --resume-limit` to retry the stopped slot, or just `npm run server-upload -- run` the next day.
- Zero-byte files are never uploaded. Files longer than 3 minutes or not vertical are skipped automatically when the probe can read them.

## Windows autostart (optional)

`npm run server-upload -- install-task` registers a Windows task named `SatisfyLoopServerUpload` that starts the daemon at logon. The PC must be awake and signed in. To start from a different hour:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/install-server-upload-task.ps1 -StartHour 6 -StartMinute 0
```

## Current files

The uploader reads files from `output/shorts` only; it does not generate new videos. Titles/descriptions/tags are derived from each filename and mark the upload as procedural, no AI video, and no copyrighted audio. If a filename matches an `expectedFile` in the content-agent queue, the queued metadata is used instead.

## Content-creator agent

```powershell
npm run content-agent -- help
npm run content-agent -- research
npm run content-agent -- plan --count 48
npm run content-agent -- run --count 48
npm run content-agent -- status
npm run content-agent -- clear --yes
```

`run` does research then planning in one step. Research pulls live YouTube Entertainment trending videos for `US,IN,GB` using the saved OAuth token (no extra API key). Add `--search "oddly satisfying shorts"` for recent high-view search results, but `search.list` costs much more YouTube quota.

The agent writes:

- `.server-upload/research-latest.json` — live trend snapshot and analysis
- `.server-upload/content-queue.jsonl` — new scene configs + metadata, one JSON object per line
- `.server-upload/content-report.md` — readable table of trends -> scenes -> titles

Each queued item includes a ready `settings` object for the existing generator and an `expectedFile` such as `satisfyloop-agent-20261220-01.mp4`. Record/render that file into `output/shorts`; the uploader will pick it up and use its queued title, description, and tags automatically.

### LLM titles (optional)

Deterministic hook-first metadata is always generated. To also let an OpenAI-compatible model rewrite titles/descriptions/tags, set environment variables before running:

```powershell
$env:LLM_API_KEY = "your-api-key"
$env:LLM_MODEL = "gpt-4o-mini"        # optional
$env:LLM_BASE_URL = "https://api.openai.com/v1"  # optional
npm run content-agent -- run --count 48
```

If the LLM call fails, deterministic metadata is kept. The agent never generates AI video or images; it only creates configs and text metadata.
