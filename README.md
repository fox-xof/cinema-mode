# Cinema Mode 🎬

A Netflix-style local media browser for photos and videos, runs in your browser.

## Quick Start

1. **Double-click** `start.bat`
2. The app opens at `http://127.0.0.1:3456`
3. Click **"选择文件夹"** to pick a folder with photos/videos
4. Browse your media in a Netflix-style grid
5. Click any item to view full-size or play video

## Features

- **Netflix-style UI** — responsive grid layout, thumbnail strip, keyboard navigation
- **Photo viewer** — click to view full-size, arrow keys to navigate, fullscreen support
- **Video player** — built-in HTML5 player with seek, volume, fullscreen
- **PotPlayer integration** — opens instantly in PotPlayer 64-bit if installed
- **Folder browser** — browse all drives and folders to find media
- **Session persistence** — remembers last opened folder
- **Fast streaming** — supports range requests for video seeking

## Keyboard Shortcuts

| Key | Action |
|-----|--------|
| ← / → | Previous / Next media |
| Esc | Close viewer / modal |
| F | Toggle fullscreen |

## Requirements

- Node.js (v14+)
- PotPlayer 64-bit (optional, for external video playback)
