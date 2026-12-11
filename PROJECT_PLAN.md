# App Overview: Commercial Sports Video Relabeler

## Core Goal
A desktop app (Mac/Windows) built for sports videographers to automatically process, analyze, and rename video clip folders (up to 120GB+) based on who is in the clip and what play occurred.

## Key Technical Requirements
1. Tech Stack: Tauri (Rust backend + React frontend) OR Python (CustomTkinter/FFmpeg).
2. Local Video Engine: Uses FFmpeg to extract keyframes/video samples without loading heavy files into RAM.
3. Vision AI Integration: Sends extracted frames to Google Gemini 3.6 Flash (or user-selected Vision APIs) using structured JSON prompts.
4. Session Settings: User can configure Home Team (colors, roster), Away Team (colors, roster), and custom File Naming Templates (e.g. [Home]_[Player]_[Action].mp4).
5. Anti-Piracy Licensing: Uses Lemon Squeezy / Keygen.sh hardware-binding (Motherboard/CPU ID lock) to restrict 1 key per PC.