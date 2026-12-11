# TAGR brand assets

**App and Dock icon:** `logo-source.png` is the full-bleed 1024 master (macOS masks the corners). `npm run icons` builds the Dock `.icns` and the rest of the app icon set from it. The sidebar wordmark is separate and is not replaced by that tile.

```bash
npm run icons
```

That replaces the Dock icon, window icon, and favicons. The sidebar mark is left as it is.