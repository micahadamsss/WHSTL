#!/usr/bin/env python3
"""Sync Tagging Setup + Dashboard from staging into app/."""

from __future__ import annotations

import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent
STAGING = ROOT / "_profile_integration"
APP = ROOT / "app"

COPY = (
    "core/client_profile.py",
    "core/filename_structure.py",
    "core/tag_registry.py",
    "core/tagging_draft.py",
    "ui/widgets/filename_structure_builder.py",
    "ui/widgets/tagging_setup_dialog.py",
    "ui/widgets/filename_structure_builder.py",
    "ui/widgets/tagging_setup_dialog.py",
    "ui/pages/process_videos.py",
    "ui/widgets/tagging_token_panel.py",
    "ui/widgets/labeling_guide_panel.py",
    "ui/widgets/clip_info_panel.py",
    "core/clip_metadata.py",
    "ui/widgets/video_player.py",
    "ui/app_window.py",
    "ui/themes/tagr-purple.json",
    "core/app_paths.py",
)


def main() -> None:
    if not STAGING.is_dir():
        raise SystemExit(f"Missing {STAGING}")
    for rel in COPY:
        src = STAGING / "app" / rel
        dst = APP / rel
        if not src.is_file():
            raise SystemExit(f"Missing staging file: {src}")
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        print(f"copied {rel}")
    print("Done. Restart with: python3 run_whstl.py")


if __name__ == "__main__":
    main()