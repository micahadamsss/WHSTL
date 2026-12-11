# TAGR — Tauri spike (React + TypeScript + Radix)

UI-only spike beside the Python/CustomTkinter app in `_profile_integration`. No Python core wired yet.

## What’s in the spike

- Ambient background + frosted `GlassPanel` chrome (unchanged)
- **Vertical slice:** folder picker → scan videos (Rust) → clip bin → select → **HTML5 preview** via `convertFileSrc`
- Tags column still stubbed; Python tagging not wired yet

### Vertical slice flow

1. `npm run tauri dev` (required — browser-only `npm run dev` cannot open folders or play local files)
2. **Choose folder…** — native directory dialog
3. Clips listed (same extensions as Python `video_scanner`: mp4, mov, m4v, avi, mkv, webm)
4. Click a clip → loads in the player; **Play / Pause**
5. Last folder is remembered in `localStorage` and rescanned on launch

## Prerequisites (macOS)

1. **Node.js** 18+ (`node -v`)
2. **Rust** via [rustup](https://rustup.rs/) (`rustc -V`)
3. **Xcode Command Line Tools** (`xcode-select --install` if needed)

## Run

```bash
cd tagr-tauri
npm install
npm run tauri dev
```

First `tauri dev` compiles Rust and may take a few minutes.

### Web-only (no Tauri window)

Faster iteration on layout/CSS:

```bash
npm install
npm run dev
```

Open http://localhost:1420 — backdrop blur may differ slightly from the Tauri webview.

## CTk app unchanged

Keep using:

```bash
python3 run_tagr.py
```

## Next steps (after you approve the look)

1. Tauri **commands** to call Python (sidecar / CLI) or port `app/core` logic to Rust/TS
2. Real folder picker + clip list from disk
3. Video element (e.g. `<video>` ormpv integration)
4. Optional: transparent title bar / vibrancy in `tauri.conf.json`